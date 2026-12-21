package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.AdminSupportReplyInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.DirectWarning;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PersistedUsersState;
import com.rapphim.warehouse.service.admin.AdminUsersModels.SupportMessage;
import com.rapphim.warehouse.service.admin.AdminUsersModels.SupportTicket;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UnifiedUser;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.WarningView;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import static com.rapphim.warehouse.service.admin.AdminUsersModels.appendMessage;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanIsoOrNull;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanText;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.findAdminTicketIndex;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.trimTickets;

/**
 * Xu ly nghiep vu chan IP/Subnet, gui canh bao truc tiep va hoi thoai ho tro (Support Chat).
 */
final class AdminUsersModeration {

    private AdminUsersModeration() {}

    static IpBanEntry findActiveIpBan(List<IpBanEntry> bans, String ip) {
        if (ip == null || ip.isBlank() || bans == null || bans.isEmpty()) return null;
        String normalized = ClientMetaParser.normalizeIp(ip);
        Instant now = Instant.now();
        for (IpBanEntry ban : bans) {
            if (ban == null || isBanExpired(ban, now)) continue;
            if (IpMatcher.matches(normalized, ban.target())) return ban;
        }
        return null;
    }

    static boolean isIpBlocked(List<IpBanEntry> bans, String ip) {
        return findActiveIpBan(bans, ip) != null;
    }

    static boolean isBanExpired(IpBanEntry ban, Instant now) {
        if (ban.expiresAt() == null || ban.expiresAt().isBlank()) return false;
        try {
            return !now.isBefore(Instant.parse(ban.expiresAt()));
        } catch (RuntimeException ex) {
            return false;
        }
    }

    static List<IpBanEntry> buildNextIpBans(List<IpBanEntry> current, IpBanInput input, String actor) {
        if (input == null) throw new IllegalArgumentException("Thiếu thông tin chặn IP.");
        String target = IpMatcher.normalizeTarget(input.target());
        String expiresAt = cleanIsoOrNull(input.expiresAt());
        String reason = cleanText(input.reason(), 240, "Vi phạm quy định hệ thống");
        String nowIso = Instant.now().toString();
        Instant now = Instant.now();

        List<IpBanEntry> next = new ArrayList<>();
        for (IpBanEntry existing : current) {
            if (isBanExpired(existing, now)) continue;
            if (!existing.target().equals(target)) next.add(existing);
        }
        if (next.size() >= AdminUsersModels.MAX_BLOCKED_IPS) {
            throw new IllegalArgumentException("Danh sách chặn IP đã đạt giới hạn " + AdminUsersModels.MAX_BLOCKED_IPS + " mục.");
        }
        next.add(0, new IpBanEntry(UUID.randomUUID().toString(), target, reason, actor, nowIso, expiresAt));
        return List.copyOf(next);
    }

    static List<IpBanEntry> buildNextAutoIpBans(List<IpBanEntry> current,
                                                String targetIp,
                                                String reason,
                                                Instant expiresAt,
                                                String userAgent,
                                                String lastPath) {
        String target = IpMatcher.normalizeTarget(targetIp);
        String cleanReason = cleanText(reason, 240, "Mở DevTools trái phép");
        String cleanUa = cleanText(userAgent, 240, "");
        String cleanPath = cleanText(lastPath, 200, "/");
        Instant now = Instant.now();
        String nowIso = now.toString();
        String expIso = expiresAt != null ? expiresAt.toString() : null;

        List<IpBanEntry> next = new ArrayList<>();
        for (IpBanEntry existing : current) {
            if (isBanExpired(existing, now)) continue;
            if (!existing.target().equals(target)) next.add(existing);
        }
        while (next.size() >= AdminUsersModels.MAX_BLOCKED_IPS) {
            next.remove(next.size() - 1);
        }
        next.add(0, new IpBanEntry(
                UUID.randomUUID().toString(),
                target,
                cleanReason,
                "anti-devtools",
                nowIso,
                expIso,
                cleanUa,
                cleanPath,
                "anti_devtools"
        ));
        return List.copyOf(next);
    }

    static List<DirectWarning> buildNextWarnings(List<DirectWarning> current, String targetShortId,
                                                 String title, String message, String severity, String actor) {
        String cleanMsg = cleanText(message, 400, "");
        if (cleanMsg.isEmpty()) throw new IllegalArgumentException("Nội dung cảnh báo không được để trống.");
        String normSev = (severity != null && AdminUsersModels.VALID_SEVERITIES.contains(severity.trim().toLowerCase(Locale.ROOT)))
                ? severity.trim().toLowerCase(Locale.ROOT) : "warning";

        DirectWarning warning = new DirectWarning(UUID.randomUUID().toString(), targetShortId,
                cleanText(title, 100, "Thông báo từ quản trị viên"), cleanMsg, normSev, actor,
                Instant.now().toString(), List.of());
        List<DirectWarning> next = new ArrayList<>();
        next.add(warning);
        current.stream().limit(AdminUsersModels.MAX_WARNINGS - 1).forEach(next::add);
        return List.copyOf(next);
    }

    static List<WarningView> unreadWarningsFor(List<DirectWarning> warnings, String shortId) {
        return warnings.stream()
                .filter(w -> "all".equals(w.targetShortId()) || w.targetShortId().equals(shortId))
                .filter(w -> "all".equals(shortId) || !w.ackedByShortIds().contains(shortId))
                .map(w -> new WarningView(w.id(), w.targetShortId(), w.title(), w.message(), w.severity(), w.createdAt()))
                .toList();
    }

    static List<DirectWarning> ackWarningList(List<DirectWarning> warnings, String warningId, String shortId) {
        List<DirectWarning> next = new ArrayList<>(warnings.size());
        boolean found = false;
        for (DirectWarning w : warnings) {
            if (w.id().equals(warningId)) {
                found = true;
                if (!"all".equals(w.targetShortId()) && !w.targetShortId().equals(shortId)) {
                    throw new ResourceNotFoundException("WARNING_NOT_FOUND", "Không tìm thấy cảnh báo.");
                }
                List<String> acked = new ArrayList<>(w.ackedByShortIds());
                if (!acked.contains(shortId)) acked.add(shortId);
                next.add(new DirectWarning(w.id(), w.targetShortId(), w.title(), w.message(),
                        w.severity(), w.createdBy(), w.createdAt(), List.copyOf(acked)));
            } else {
                next.add(w);
            }
        }
        if (!found) throw new ResourceNotFoundException("WARNING_NOT_FOUND", "Không tìm thấy cảnh báo.");
        return List.copyOf(next);
    }

    record SupportReadResult(List<SupportTicket> userTickets, List<SupportTicket> updatedAll, boolean dirty) {}

    static SupportReadResult markUserThreadsRead(List<SupportTicket> allTickets, String shortId) {
        List<SupportTicket> userTickets = new ArrayList<>();
        List<SupportTicket> nextAll = new ArrayList<>(allTickets.size());
        boolean dirty = false;
        for (SupportTicket ticket : allTickets) {
            if (ticket.shortId().equals(shortId)) {
                SupportTicket clean = ticket.unreadByUser()
                        ? new SupportTicket(ticket.id(), ticket.shortId(), ticket.userId(),
                                ticket.userName(), ticket.userEmail(), ticket.subject(), ticket.status(),
                                ticket.createdAt(), ticket.updatedAt(), ticket.unreadByAdmin(), false, ticket.messages())
                        : ticket;
                if (ticket.unreadByUser()) dirty = true;
                userTickets.add(clean);
                nextAll.add(clean);
            } else {
                nextAll.add(ticket);
            }
        }
        return new SupportReadResult(List.copyOf(userTickets), List.copyOf(nextAll), dirty);
    }

    static PersistedUsersState appendViewerSupport(PersistedUsersState state, UnifiedUser user,
                                                   String subject, String content) {
        String cleanMsg = cleanText(content, 1000, "");
        if (cleanMsg.isEmpty()) throw new IllegalArgumentException("Nội dung tin nhắn hỗ trợ không được để trống.");
        String now = Instant.now().toString();
        SupportMessage msg = new SupportMessage(UUID.randomUUID().toString(), "viewer", user.name(), cleanMsg, now);

        List<SupportTicket> next = new ArrayList<>(state.supportTickets());
        int matchIdx = -1;
        for (int i = 0; i < next.size(); i++) {
            SupportTicket t = next.get(i);
            if (t.shortId().equals(user.shortId()) && !"closed".equals(t.status())) {
                matchIdx = i;
                break;
            }
        }
        SupportTicket updated = matchIdx >= 0
                ? new SupportTicket(next.get(matchIdx).id(), user.shortId(), user.userId(), user.name(),
                        user.email(), next.get(matchIdx).subject(), "open", next.get(matchIdx).createdAt(),
                        now, true, false, appendMessage(next.get(matchIdx).messages(), msg))
                : new SupportTicket(UUID.randomUUID().toString(), user.shortId(), user.userId(), user.name(),
                        user.email(), cleanText(subject, 120, "Yêu cầu hỗ trợ"), "open", now, now,
                        true, false, List.of(msg));
        if (matchIdx >= 0) next.remove(matchIdx);
        next.add(0, updated);
        trimTickets(next);
        return state.withSupportTickets(List.copyOf(next));
    }

    static List<SupportTicket> filterTickets(List<SupportTicket> all, String status, String q) {
        String normStatus = status == null ? "" : status.trim().toLowerCase(Locale.ROOT);
        String normQ = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        return all.stream()
                .filter(t -> normStatus.isEmpty() || "all".equals(normStatus) || t.status().equalsIgnoreCase(normStatus))
                .filter(t -> normQ.isEmpty() || t.shortId().toLowerCase(Locale.ROOT).contains(normQ)
                        || t.userName().toLowerCase(Locale.ROOT).contains(normQ)
                        || t.subject().toLowerCase(Locale.ROOT).contains(normQ))
                .sorted(Comparator.comparing(SupportTicket::unreadByAdmin).reversed()
                        .thenComparing(SupportTicket::updatedAt, Comparator.reverseOrder()))
                .toList();
    }

    static PersistedUsersState appendAdminSupportReply(PersistedUsersState state, UnifiedUser user,
                                                       AdminSupportReplyInput input, String actor) {
        String content = input != null ? cleanText(input.resolvedMessage(), 1000, "") : "";
        if (content.isEmpty()) throw new IllegalArgumentException("Nội dung phản hồi không được để trống.");
        String now = Instant.now().toString();
        String nextStatus = (input.status() != null && "closed".equalsIgnoreCase(input.status().trim()))
                ? "closed" : "replied";
        SupportMessage reply = new SupportMessage(UUID.randomUUID().toString(), "admin", actor, content, now);

        List<SupportTicket> next = new ArrayList<>(state.supportTickets());
        int matchIdx = findAdminTicketIndex(next, user.shortId(), input.ticketId());
        SupportTicket updated = matchIdx >= 0
                ? new SupportTicket(next.get(matchIdx).id(), user.shortId(), user.userId(), user.name(),
                        user.email(), next.get(matchIdx).subject(), nextStatus, next.get(matchIdx).createdAt(),
                        now, false, true, appendMessage(next.get(matchIdx).messages(), reply))
                : new SupportTicket(UUID.randomUUID().toString(), user.shortId(), user.userId(), user.name(),
                        user.email(), "Tin nhắn từ quản trị viên", nextStatus, now, now, false, true, List.of(reply));
        if (matchIdx >= 0) next.remove(matchIdx);
        next.add(0, updated);
        trimTickets(next);
        return state.withSupportTickets(List.copyOf(next));
    }

    record TicketUpdateResult(SupportTicket ticket, List<SupportTicket> updatedAll, boolean dirty) {}

    static TicketUpdateResult markTicketReadByAdmin(List<SupportTicket> allTickets, String ticketId) {
        if (ticketId == null || ticketId.isBlank()) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        String needle = ticketId.trim();
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        SupportTicket matched = null;
        boolean dirty = false;
        for (SupportTicket t : allTickets) {
            if (t.id().equals(needle)) {
                if (t.unreadByAdmin()) {
                    matched = new SupportTicket(
                            t.id(), t.shortId(), t.userId(), t.userName(), t.userEmail(),
                            t.subject(), t.status(), t.createdAt(), t.updatedAt(),
                            false, t.unreadByUser(), t.messages()
                    );
                    dirty = true;
                } else {
                    matched = t;
                }
                next.add(matched);
            } else {
                next.add(t);
            }
        }
        if (matched == null) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        return new TicketUpdateResult(matched, List.copyOf(next), dirty);
    }

    static TicketUpdateResult closeTicketByAdmin(List<SupportTicket> allTickets, String ticketId) {
        if (ticketId == null || ticketId.isBlank()) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        String needle = ticketId.trim();
        String now = Instant.now().toString();
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        SupportTicket matched = null;
        boolean dirty = false;
        for (SupportTicket t : allTickets) {
            if (t.id().equals(needle)) {
                boolean needsChange = !"closed".equals(t.status()) || t.unreadByAdmin();
                matched = needsChange
                        ? new SupportTicket(
                                t.id(), t.shortId(), t.userId(), t.userName(), t.userEmail(),
                                t.subject(), "closed", t.createdAt(), now,
                                false, t.unreadByUser(), t.messages()
                        )
                        : t;
                dirty |= needsChange;
                next.add(matched);
            } else {
                next.add(t);
            }
        }
        if (matched == null) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        return new TicketUpdateResult(matched, List.copyOf(next), dirty);
    }

    static TicketUpdateResult deleteAdminSupportMessage(List<SupportTicket> allTickets, String ticketId, String messageId) {
        if (ticketId == null || ticketId.isBlank()) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        if (messageId == null || messageId.isBlank()) {
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn cần xoá.");
        }
        String needleTicket = ticketId.trim();
        String needleMsg = messageId.trim();
        String now = Instant.now().toString();
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        SupportTicket updatedTicket = null;
        for (SupportTicket t : allTickets) {
            if (t.id().equals(needleTicket)) {
                List<SupportMessage> nextMsgs = new ArrayList<>(t.messages().size());
                boolean msgFound = false;
                for (SupportMessage m : t.messages()) {
                    if (m.id().equals(needleMsg)) {
                        msgFound = true;
                    } else {
                        nextMsgs.add(m);
                    }
                }
                if (!msgFound) {
                    throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn cần xoá.");
                }
                updatedTicket = new SupportTicket(
                        t.id(), t.shortId(), t.userId(), t.userName(), t.userEmail(),
                        t.subject(), t.status(), t.createdAt(), now,
                        t.unreadByAdmin(), t.unreadByUser(), List.copyOf(nextMsgs)
                );
                next.add(updatedTicket);
            } else {
                next.add(t);
            }
        }
        if (updatedTicket == null) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ.");
        }
        return new TicketUpdateResult(updatedTicket, List.copyOf(next), true);
    }

    static List<SupportTicket> deleteSupportTicketById(List<SupportTicket> allTickets, String ticketId) {
        if (ticketId == null || ticketId.isBlank()) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ cần xoá.");
        }
        String needle = ticketId.trim();
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        boolean found = false;
        for (SupportTicket t : allTickets) {
            if (t.id().equals(needle)) {
                found = true;
            } else {
                next.add(t);
            }
        }
        if (!found) {
            throw new ResourceNotFoundException("TICKET_NOT_FOUND", "Không tìm thấy phiên hỗ trợ cần xoá.");
        }
        return List.copyOf(next);
    }

    record ViewerClearResult(List<SupportTicket> updatedAll, int deletedCount) {}

    static ViewerClearResult clearViewerSupportThreads(List<SupportTicket> allTickets, String shortId) {
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        int removed = 0;
        for (SupportTicket t : allTickets) {
            if (t.shortId().equals(shortId)) {
                removed++;
            } else {
                next.add(t);
            }
        }
        return new ViewerClearResult(List.copyOf(next), removed);
    }

    static List<SupportTicket> deleteViewerSupportMessage(List<SupportTicket> allTickets, String shortId, String messageId) {
        if (messageId == null || messageId.isBlank()) {
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn cần xoá.");
        }
        String needleMsg = messageId.trim();
        String now = Instant.now().toString();
        List<SupportTicket> next = new ArrayList<>(allTickets.size());
        boolean found = false;
        for (SupportTicket t : allTickets) {
            if (t.shortId().equals(shortId)) {
                List<SupportMessage> nextMsgs = new ArrayList<>(t.messages().size());
                boolean msgInTicket = false;
                for (SupportMessage m : t.messages()) {
                    if (m.id().equals(needleMsg)) {
                        msgInTicket = true;
                        found = true;
                    } else {
                        nextMsgs.add(m);
                    }
                }
                if (msgInTicket) {
                    if (!nextMsgs.isEmpty()) {
                        next.add(new SupportTicket(
                                t.id(), t.shortId(), t.userId(), t.userName(), t.userEmail(),
                                t.subject(), t.status(), t.createdAt(), now,
                                t.unreadByAdmin(), t.unreadByUser(), List.copyOf(nextMsgs)
                        ));
                    }
                } else {
                    next.add(t);
                }
            } else {
                next.add(t);
            }
        }
        if (!found) {
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn cần xoá.");
        }
        return List.copyOf(next);
    }

    // Kiem tra cua so thoi gian, trang thai khoa va goi VIP cua tai khoan viewer.

    static boolean isWithinWindow(String isoTimestamp, long windowMs) {
        if (isoTimestamp == null || isoTimestamp.isBlank()) return false;
        try {
            long elapsed = System.currentTimeMillis() - Instant.parse(isoTimestamp).toEpochMilli();
            return elapsed >= 0 && elapsed < windowMs;
        } catch (RuntimeException ex) {
            return false;
        }
    }

    static void checkHardBan(UnifiedUser user) {
        if ("permanent".equals(user.banStatus())) {
            String reason = user.banReason() != null && !user.banReason().isBlank()
                    ? user.banReason() : "Tài khoản đã bị khoá vĩnh viễn.";
            throw new ViewerBannedException(reason, "permanent", null);
        }
        if ("temporary".equals(user.banStatus()) && isTemporaryBanActive(user)) {
            String reason = user.banReason() != null && !user.banReason().isBlank()
                    ? user.banReason() : "Tài khoản đang bị tạm khoá.";
            throw new ViewerBannedException(reason, "temporary", user.banExpiresAt());
        }
    }

    static boolean isCurrentlyHardBanned(UnifiedUser user) {
        return "permanent".equals(user.banStatus())
                || ("temporary".equals(user.banStatus()) && isTemporaryBanActive(user));
    }

    static boolean isTemporaryBanActive(UnifiedUser user) {
        if (user.banExpiresAt() == null) return true;
        try {
            return Instant.now().isBefore(Instant.parse(user.banExpiresAt()));
        } catch (RuntimeException ex) {
            return true;
        }
    }

    static boolean isVipCurrentlyActive(UnifiedUser user) {
        if (!"vip".equals(user.tier())) return false;
        if (user.vipExpiresAt() == null) return true;
        try {
            return Instant.now().isBefore(Instant.parse(user.vipExpiresAt()));
        } catch (RuntimeException ex) {
            return false;
        }
    }

    static String computeGrantedVipExpiry(UnifiedUser user, int days, Instant now) {
        if ("vip".equals(user.tier()) && user.vipExpiresAt() == null) {
            return null;
        }
        Instant base = now;
        if (user.vipExpiresAt() != null) {
            try {
                Instant existing = Instant.parse(user.vipExpiresAt());
                if (existing.isAfter(now)) {
                    base = existing;
                }
            } catch (RuntimeException ignored) {}
        }
        return base.plus(days, ChronoUnit.DAYS).toString();
    }

    static int expireStaleVipUsers(List<UnifiedUser> users, Instant now) {
        int expired = 0;
        String nowIso = now.toString();
        for (int i = 0; i < users.size(); i++) {
            UnifiedUser u = users.get(i);
            if (!"vip".equals(u.tier()) || u.vipExpiresAt() == null) {
                continue;
            }
            boolean isExpired;
            try {
                isExpired = !now.isBefore(Instant.parse(u.vipExpiresAt()));
            } catch (RuntimeException ex) {
                isExpired = true;
            }
            if (isExpired) {
                var logs = AdminUsersModels.prependLog(
                        u.interactionLogs(), "vip_expire", "Gói VIP đã hết hạn", u.currentIp(), nowIso);
                users.set(i, new UnifiedUser(
                        u.shortId(), u.userId(), u.email(), u.name(), u.color(), u.verified(),
                        "free", null, u.banStatus(), u.banReason(), u.banExpiresAt(),
                        u.sessionMinEpoch(), u.lastTokenEpoch(), u.note(),
                        u.currentIp(), u.currentGeo(), u.currentDevice(),
                        u.lastSeenAt(), u.createdAt(), nowIso, u.ipHistory(), logs,
                        u.preferredGenres(), u.personalityLabel(),
                        u.vipThemeEnabled(), u.communityRole(), u.vipBgUrl(), u.pendingIpAlert()
                ));
                expired++;
            }
        }
        return expired;
    }
}
