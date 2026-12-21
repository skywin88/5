package com.rapphim.warehouse.common;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * Tien ich ghi tep chuoi UTF-8 nguyen tu (ghi tep tam cung thu muc roi move thay the)
 * tranh hong JSON khi crash giua chung hoac ghi dong thoi.
 */
public final class AtomicFiles {

    private AtomicFiles() {}

    public static void writeString(Path target, String content) throws IOException {
        Path absTarget = target.toAbsolutePath();
        Path parent = absTarget.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        String prefix = absTarget.getFileName() != null ? absTarget.getFileName().toString() : "data";
        Path temp = Files.createTempFile(parent != null ? parent : Path.of("."), prefix + ".", ".tmp");
        try {
            Files.writeString(temp, content != null ? content : "", StandardCharsets.UTF_8);
            try {
                Files.move(temp, absTarget, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(temp, absTarget, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
