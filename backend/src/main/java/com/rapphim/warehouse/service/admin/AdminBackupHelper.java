package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.service.admin.AdminOpsModels.BackupRestoreResult;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Tien ich xuat va khoi phuc ban sao luu ZIP an toan cho du lieu cau hinh trong {@code dataDir}.
 * Tuyet doi loai tru cac tep chua khoa/bi mat va chan Zip-Slip, zip bomb va JSON hong.
 */
public final class AdminBackupHelper {

    private AdminBackupHelper() {}

    public static final long MAX_ZIP_BYTES = 20L * 1024 * 1024;
    public static final long MAX_UNCOMPRESSED_BYTES = 40L * 1024 * 1024;
    public static final int MAX_ZIP_ENTRIES = 30;

    public static final Set<String> BACKUP_WHITELIST = Set.of(
            "custom-sources.json",
            "admin-state.json",
            "studio-state.json",
            "cms-movies.json",
            "streaming-infra.json",
            "hls-rules.json",
            "rooms-config.json",
            "community-state.json",
            "movie-views.json",
            "analytics-state.json",
            "monetization-state.json",
            "ops-state.json",
            "admin-users.json",
            "media-index.json"
    );

    public static List<String> listAvailableBackupFiles(Path dataDir) {
        if (dataDir == null || !Files.isDirectory(dataDir)) {
            return List.of();
        }
        return BACKUP_WHITELIST.stream()
                .sorted()
                .filter(name -> Files.isRegularFile(dataDir.resolve(name)))
                .toList();
    }

    public static void exportBackupZip(Path dataDir, OutputStream out, ObjectMapper mapper) throws IOException {
        if (out == null) {
            throw new IllegalArgumentException("Thiếu luồng xuất bản sao lưu.");
        }
        List<String> files = listAvailableBackupFiles(dataDir);
        ZipOutputStream zos = new ZipOutputStream(out, StandardCharsets.UTF_8);
        for (String name : files) {
            Path file = dataDir.resolve(name).normalize();
            if (!file.startsWith(dataDir.toAbsolutePath().normalize()) && !file.startsWith(dataDir.normalize())) {
                continue;
            }
            byte[] payload = readExportBytes(name, file, mapper);
            zos.putNextEntry(new ZipEntry(name));
            zos.write(payload);
            zos.closeEntry();
        }
        zos.finish();
        zos.flush();
    }

    public static BackupRestoreResult restoreBackupZip(Path dataDir,
                                                     MultipartFile file,
                                                     ObjectMapper mapper) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn tệp sao lưu ZIP để khôi phục.");
        }
        if (file.getSize() > MAX_ZIP_BYTES) {
            throw new IllegalArgumentException("Tệp sao lưu ZIP vượt quá giới hạn tối đa 20MB.");
        }

        Path root = dataDir.toAbsolutePath().normalize();
        Map<String, byte[]> staged = new LinkedHashMap<>();
        List<String> skippedNames = new ArrayList<>();
        long totalUncompressed = 0L;
        int entryCount = 0;

        try (ZipInputStream zis = new ZipInputStream(file.getInputStream(), StandardCharsets.UTF_8)) {
            ZipEntry entry;
            byte[] buf = new byte[8192];
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    zis.closeEntry();
                    continue;
                }
                entryCount++;
                if (entryCount > MAX_ZIP_ENTRIES) {
                    throw new IllegalArgumentException("Bản sao lưu vượt quá giới hạn tối đa 30 tệp.");
                }

                String rawName = entry.getName();
                if (rawName == null || rawName.isBlank()
                        || rawName.contains("..") || rawName.contains("/") || rawName.contains("\\")) {
                    throw new IllegalArgumentException("Đường dẫn tệp không hợp lệ trong ZIP: " + rawName);
                }

                Path resolved = root.resolve(rawName).normalize();
                if (!resolved.startsWith(root)) {
                    throw new IllegalArgumentException("Phát hiện đường dẫn Zip-Slip không hợp lệ: " + rawName);
                }
                if (!rawName.endsWith(".json") || !BACKUP_WHITELIST.contains(rawName)) {
                    skippedNames.add(rawName);
                    zis.closeEntry();
                    continue;
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                int read;
                while ((read = zis.read(buf)) != -1) {
                    totalUncompressed += read;
                    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
                        throw new IllegalArgumentException("Dung lượng giải nén vượt quá giới hạn 40MB.");
                    }
                    baos.write(buf, 0, read);
                }
                zis.closeEntry();

                byte[] bytes = baos.toByteArray();
                validateJson(rawName, bytes, mapper);
                staged.put(rawName, bytes);
            }
        }

        if (staged.isEmpty()) {
            throw new IllegalArgumentException("Tệp ZIP không chứa tệp cấu hình hợp lệ nào.");
        }

        Files.createDirectories(root);
        List<String> restoredNames = new ArrayList<>(staged.size());
        for (Map.Entry<String, byte[]> item : staged.entrySet()) {
            Path target = root.resolve(item.getKey()).normalize();
            if (!target.startsWith(root)) {
                throw new IllegalArgumentException("Đường dẫn đích không hợp lệ.");
            }
            Path temp = Files.createTempFile(root, ".restore-", ".tmp");
            try {
                Files.write(temp, item.getValue());
                moveAtomically(temp, target);
                restoredNames.add(item.getKey());
            } finally {
                Files.deleteIfExists(temp);
            }
        }
        return new BackupRestoreResult(
                List.copyOf(restoredNames), List.copyOf(skippedNames), restoredNames.size(),
                totalUncompressed, Instant.now().toString(),
                "Đã khôi phục " + restoredNames.size() + " tệp cấu hình.");
    }

    private static byte[] readExportBytes(String name, Path file, ObjectMapper mapper) throws IOException {
        byte[] raw = Files.readAllBytes(file);
        if (!"ops-state.json".equals(name) || mapper == null) {
            return raw;
        }
        try {
            JsonNode tree = mapper.readTree(raw);
            if (tree instanceof ObjectNode root && root.get("smtp") instanceof ObjectNode smtpNode) {
                // Khong bao gio xuat mat khau SMTP vao file ZIP sao luu
                smtpNode.put("password", "");
                return mapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(root);
            }
        } catch (RuntimeException ignored) {}
        return raw;
    }

    private static void validateJson(String name, byte[] bytes, ObjectMapper mapper) {
        if (bytes == null || bytes.length == 0) {
            throw new IllegalArgumentException("Tệp JSON rỗng trong bản sao lưu: " + name);
        }
        try {
            mapper.readTree(bytes);
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("Tệp JSON không hợp lệ trong bản sao lưu (" + name + ").");
        }
    }

    private static void moveAtomically(Path src, Path dst) throws IOException {
        try {
            Files.move(src, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException ex) {
            Files.move(src, dst, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
