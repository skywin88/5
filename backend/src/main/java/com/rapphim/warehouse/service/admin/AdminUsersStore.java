package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpHistoryEntry;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PersistedUsersState;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UnifiedUser;
import com.rapphim.warehouse.service.admin.ClientMetaParser.ParsedClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanIsoOrNullQuiet;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanText;

/**
 * Luu tru nguyen tu tep {@code admin-users.json}, di tru ban ghi cu tu {@code admin-state.json},
 * dong bo tai khoan tu {@code ViewerAuthService} va cap phat ShortID {@code USR-XXXXXX}.
 */
final class AdminUsersStore {

    private static final Logger log = LoggerFactory.getLogger(AdminUsersStore.class);
    private static final String SHORT_ID_CHARS = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final SecureRandom random = new SecureRandom();

    AdminUsersStore(AdminProperties adminProperties, ObjectMapper mapper) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
    }

    Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    PersistedUsersState loadOrDefault() {
        Path path = dataDir().resolve("admin-users.json");
        if (!Files.exists(path)) {
            return PersistedUsersState.defaults();
        }
        try {
            PersistedUsersState loaded = mapper.readValue(path.toFile(), PersistedUsersState.class);
            return loaded == null ? PersistedUsersState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[admin-users] Tep {} hong ({}), dung trang thai mac dinh.", path, ex.getMessage());
            return PersistedUsersState.defaults();
        }
    }

    void writeToDisk(PersistedUsersState target) throws IOException {
        Path file = dataDir().resolve("admin-users.json");
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "admin-users", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), target);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    void migrateLegacyMembers(List<UnifiedUser> target) {
        Path legacyFile = dataDir().resolve("admin-state.json");
        if (!Files.exists(legacyFile)) {
            return;
        }
        try {
            JsonNode members = mapper.readTree(legacyFile.toFile()).path("members");
            if (!members.isArray()) {
                return;
            }
            String now = Instant.now().toString();
            for (JsonNode m : members) {
                String id = m.path("id").asText("");
                if (id.isEmpty() || findByUserId(target, id) != null) {
                    continue;
                }
                boolean banned = m.path("banned").asBoolean(false);
                target.add(new UnifiedUser(
                        generateUniqueShortId(target), id, "",
                        cleanText(m.path("name").asText(""), 40, "Thành viên"),
                        "brand", false,
                        "vip".equalsIgnoreCase(m.path("tier").asText("free")) ? "vip" : "free",
                        cleanIsoOrNullQuiet(m.path("vipExpiresAt").asText(null)),
                        banned ? "permanent" : "none",
                        cleanText(m.path("banReason").asText(""), 240, ""), null, 0L, 0L,
                        cleanText(m.path("note").asText(""), 400, ""), "local", "Nội bộ", "Không rõ",
                        m.path("updatedAt").asText(now), now, m.path("updatedAt").asText(now),
                        List.of(), List.of()
                ));
            }
        } catch (RuntimeException ex) {
            log.warn("[admin-users] Loi doc legacy members: {}", ex.getMessage());
        }
    }

    boolean reconcileViewerAccounts(List<UnifiedUser> target, ViewerAuthService viewerAuthService) {
        boolean changed = false;
        String now = Instant.now().toString();
        for (ViewerAccount acc : viewerAuthService.snapshotAccounts()) {
            if (findByUserIdOrEmail(target, acc.id(), acc.email()) == null) {
                target.add(newUnifiedUser(target, acc.id(), acc.email(), acc.displayName(),
                        acc.color(), ClientMetaParser.parse(null, null, null),
                        acc.createdAt() != null ? acc.createdAt() : now));
                changed = true;
            }
        }
        return changed;
    }

    UnifiedUser ensureAccountEntry(List<UnifiedUser> list, ViewerAccount account, String now) {
        UnifiedUser existing = findByUserIdOrEmail(list, account.id(), account.email());
        if (existing != null) {
            return existing;
        }
        UnifiedUser created = newUnifiedUser(list, account.id(), account.email(), account.displayName(),
                account.color(), ClientMetaParser.parse(null, null, null), now);
        list.add(created);
        return created;
    }

    UnifiedUser newUnifiedUser(List<UnifiedUser> existingList, String userId, String email,
                               String name, String color, ParsedClient client, String now) {
        return newUnifiedUser(existingList, userId, email, name, color, client, now, 0L);
    }

    UnifiedUser newUnifiedUser(List<UnifiedUser> existingList, String userId, String email,
                               String name, String color, ParsedClient client, String now, long tokenEpochMs) {
        List<IpHistoryEntry> history = "local".equals(client.ip()) && client.userAgent().isEmpty()
                ? List.of()
                : List.of(new IpHistoryEntry(client.ip(), client.geo(), client.device(),
                        client.os(), client.browser(), client.userAgent(), now));
        return new UnifiedUser(generateUniqueShortId(existingList), userId, email, name, color,
                false, "free", null, "none", "", null, tokenEpochMs, tokenEpochMs, "",
                client.ip(), client.geo(), client.device(), now, now, now, history, List.of(),
                List.of(), "", true, "none", null, null, now, null);
    }

    String generateUniqueShortId(List<UnifiedUser> existingList) {
        Set<String> used = new HashSet<>();
        for (UnifiedUser u : existingList) {
            used.add(u.shortId());
        }
        for (int attempt = 0; attempt < 50; attempt++) {
            StringBuilder sb = new StringBuilder("USR-");
            for (int i = 0; i < 6; i++) {
                sb.append(SHORT_ID_CHARS.charAt(random.nextInt(SHORT_ID_CHARS.length())));
            }
            String candidate = sb.toString();
            if (!used.contains(candidate)) {
                return candidate;
            }
        }
        return "USR-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
    }

    static UnifiedUser findByUserId(List<UnifiedUser> list, String userId) {
        if (userId == null || userId.isBlank()) return null;
        for (UnifiedUser u : list) {
            if (userId.equals(u.userId())) return u;
        }
        return null;
    }

    static UnifiedUser findByUserIdOrEmail(List<UnifiedUser> list, String userId, String email) {
        UnifiedUser byId = findByUserId(list, userId);
        if (byId != null) return byId;
        if (email != null && !email.isBlank()) {
            for (UnifiedUser u : list) {
                if (email.equalsIgnoreCase(u.email())) return u;
            }
        }
        return null;
    }

    static void upsertUser(List<UnifiedUser> list, UnifiedUser item) {
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).shortId().equals(item.shortId())) {
                list.set(i, item);
                return;
            }
        }
        list.add(0, item);
    }

    static long nextStrictEpoch(UnifiedUser current) {
        long floor = Math.max(current.sessionMinEpoch(), current.lastTokenEpoch());
        return Math.max(System.currentTimeMillis() + 1, floor + 1);
    }
}
