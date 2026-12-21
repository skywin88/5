package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Mo hinh du lieu, hang so gioi han bo nho va ham chuan hoa cho goi VIP,
 * ma qua tang (Giftcode), giao dich thanh toan va hop dong quang cao ({@code monetization-state.json}).
 */
public final class AdminMonetizationModels {

    private AdminMonetizationModels() {}

    public static final int MAX_PLANS = 20;
    public static final int MAX_GIFTCODES = 300;
    public static final int MAX_TX = 500;
    public static final int MAX_CONTRACTS = 100;

    public static final Set<String> VALID_TX_TYPES = Set.of(
            "bank_transfer", "momo", "zalopay", "card", "giftcode", "manual"
    );
    public static final Set<String> VALID_TX_STATUSES = Set.of(
            "pending", "confirmed", "failed", "refunded"
    );
    public static final Set<String> VALID_CONTRACT_STATUSES = Set.of(
            "active", "paused", "ended"
    );

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record VipPlan(
            String id,
            String code,
            String name,
            long priceVnd,
            int durationDays,
            String description,
            List<String> features,
            String badge,
            boolean active,
            int sortOrder,
            String updatedAt
    ) {
        @JsonCreator
        public static VipPlan fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("code") String code,
                @JsonProperty("name") String name,
                @JsonProperty("priceVnd") Long priceVnd,
                @JsonProperty("durationDays") Integer durationDays,
                @JsonProperty("description") String description,
                @JsonProperty("features") List<String> features,
                @JsonProperty("badge") String badge,
                @JsonProperty("active") Boolean active,
                @JsonProperty("sortOrder") Integer sortOrder,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new VipPlan(
                    id,
                    cleanCode(code, ""),
                    cleanText(name, 80, "Gói VIP"),
                    priceVnd == null ? 0L : Math.max(0L, priceVnd),
                    durationDays == null ? 30 : clampInt(durationDays, 1, 3650),
                    cleanText(description, 240, ""),
                    cleanFeatures(features),
                    cleanText(badge, 40, ""),
                    active == null || active,
                    sortOrder == null ? 10 : clampInt(sortOrder, 0, 999),
                    updatedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record VipPlanInput(
            String id,
            String code,
            String name,
            Long priceVnd,
            Integer durationDays,
            String description,
            List<String> features,
            String badge,
            Boolean active,
            Integer sortOrder
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record GiftcodeRedemption(String shortId, String userName, String redeemedAt) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Giftcode(
            String id,
            String code,
            String planCode,
            int durationDays,
            int maxUses,
            int usedCount,
            boolean active,
            String expiresAt,
            String note,
            String createdBy,
            String createdAt,
            List<GiftcodeRedemption> redemptions
    ) {
        public Giftcode(
                String id, String code, String planCode, int durationDays, int maxUses, int usedCount,
                boolean active, String expiresAt, String note, String createdBy, String createdAt
        ) {
            this(id, code, planCode, durationDays, maxUses, usedCount,
                    active, expiresAt, note, createdBy, createdAt, List.of());
        }

        @JsonCreator
        public static Giftcode fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("code") String code,
                @JsonProperty("planCode") String planCode,
                @JsonProperty("durationDays") Integer durationDays,
                @JsonProperty("maxUses") Integer maxUses,
                @JsonProperty("usedCount") Integer usedCount,
                @JsonProperty("active") Boolean active,
                @JsonProperty("expiresAt") String expiresAt,
                @JsonProperty("note") String note,
                @JsonProperty("createdBy") String createdBy,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("redemptions") List<GiftcodeRedemption> redemptions
        ) {
            List<GiftcodeRedemption> cleanRedemptions = redemptions == null
                    ? List.of()
                    : redemptions.stream().filter(r -> r != null && r.shortId() != null && !r.shortId().isBlank()).toList();
            return new Giftcode(
                    id,
                    cleanGiftcode(code),
                    cleanCode(planCode, "vip-30d"),
                    durationDays == null ? 30 : clampInt(durationDays, 1, 3650),
                    maxUses == null ? 1 : clampInt(maxUses, 1, 10_000),
                    usedCount == null ? 0 : Math.max(0, usedCount),
                    active == null || active,
                    cleanIsoOrNullQuiet(expiresAt),
                    cleanText(note, 200, ""),
                    cleanText(createdBy, 60, "admin"),
                    createdAt,
                    cleanRedemptions
            );
        }

        public Giftcode withActive(boolean nextActive) {
            return new Giftcode(id, code, planCode, durationDays, maxUses, usedCount,
                    nextActive, expiresAt, note, createdBy, createdAt,
                    redemptions == null ? List.of() : redemptions);
        }

        public Giftcode withUsedIncremented() {
            return new Giftcode(id, code, planCode, durationDays, maxUses, usedCount + 1,
                    active, expiresAt, note, createdBy, createdAt,
                    redemptions == null ? List.of() : redemptions);
        }

        public Giftcode withRedemption(String shortId, String userName, String redeemedAt) {
            List<GiftcodeRedemption> next = new ArrayList<>(redemptions != null ? redemptions : List.of());
            next.add(0, new GiftcodeRedemption(
                    cleanText(shortId, 32, ""),
                    cleanText(userName, 60, ""),
                    redeemedAt
            ));
            return new Giftcode(id, code, planCode, durationDays, maxUses, usedCount + 1,
                    active, expiresAt, note, createdBy, createdAt, List.copyOf(next));
        }

        public boolean hasRedeemedBy(String shortId) {
            if (shortId == null || shortId.isBlank() || redemptions == null) {
                return false;
            }
            for (GiftcodeRedemption r : redemptions) {
                if (r != null && r.shortId() != null && r.shortId().equalsIgnoreCase(shortId.trim())) {
                    return true;
                }
            }
            return false;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CreateOrderInput(String planCode, String paymentMethod, String note) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record GiftcodeCreateInput(
            String prefix,
            String code,
            String planCode,
            Integer durationDays,
            Integer maxUses,
            String expiresAt,
            Integer count,
            String note
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record GiftcodeToggleInput(Boolean active) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RedeemGiftcodeInput(String code) {}

    public record RedeemResult(
            String code,
            String planCode,
            int durationDays,
            boolean vipActive,
            String vipExpiresAt,
            String tier
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PaymentTransaction(
            String id,
            String userShortId,
            String userId,
            String userName,
            String planCode,
            int durationDays,
            long amountVnd,
            String type,
            String status,
            String referenceCode,
            String note,
            String actor,
            String createdAt,
            String updatedAt
    ) {
        @JsonCreator
        public static PaymentTransaction fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("userShortId") String userShortId,
                @JsonProperty("userId") String userId,
                @JsonProperty("userName") String userName,
                @JsonProperty("planCode") String planCode,
                @JsonProperty("durationDays") Integer durationDays,
                @JsonProperty("amountVnd") Long amountVnd,
                @JsonProperty("type") String type,
                @JsonProperty("status") String status,
                @JsonProperty("referenceCode") String referenceCode,
                @JsonProperty("note") String note,
                @JsonProperty("actor") String actor,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new PaymentTransaction(
                    id,
                    cleanText(userShortId, 32, ""),
                    cleanText(userId, 64, ""),
                    cleanText(userName, 60, ""),
                    cleanCode(planCode, "vip-30d"),
                    durationDays == null ? 30 : clampInt(durationDays, 1, 3650),
                    amountVnd == null ? 0L : Math.max(0L, amountVnd),
                    normalizeChoice(type, VALID_TX_TYPES, "manual"),
                    normalizeChoice(status, VALID_TX_STATUSES, "pending"),
                    cleanText(referenceCode, 80, ""),
                    cleanText(note, 240, ""),
                    cleanText(actor, 60, "system"),
                    createdAt,
                    updatedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TransactionCreateInput(
            String userShortId,
            String planCode,
            Integer durationDays,
            Long amountVnd,
            String type,
            String status,
            String referenceCode,
            String note
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TransactionPatchInput(String status, String note) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdContract(
            String id,
            String partnerName,
            String contactInfo,
            String placement,
            long monthlyFeeVnd,
            String startAt,
            String endAt,
            String status,
            String linkedAdId,
            String note,
            String updatedAt
    ) {
        @JsonCreator
        public static AdContract fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("partnerName") String partnerName,
                @JsonProperty("contactInfo") String contactInfo,
                @JsonProperty("placement") String placement,
                @JsonProperty("monthlyFeeVnd") Long monthlyFeeVnd,
                @JsonProperty("startAt") String startAt,
                @JsonProperty("endAt") String endAt,
                @JsonProperty("status") String status,
                @JsonProperty("linkedAdId") String linkedAdId,
                @JsonProperty("note") String note,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new AdContract(
                    id,
                    cleanText(partnerName, 100, "Đối tác"),
                    cleanText(contactInfo, 160, ""),
                    cleanText(placement, 60, "header_banner"),
                    monthlyFeeVnd == null ? 0L : Math.max(0L, monthlyFeeVnd),
                    cleanIsoOrNullQuiet(startAt),
                    cleanIsoOrNullQuiet(endAt),
                    normalizeChoice(status, VALID_CONTRACT_STATUSES, "active"),
                    cleanText(linkedAdId, 64, ""),
                    cleanText(note, 240, ""),
                    updatedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdContractInput(
            String id,
            String partnerName,
            String contactInfo,
            String placement,
            Long monthlyFeeVnd,
            String startAt,
            String endAt,
            String status,
            String linkedAdId,
            String note
    ) {}

    public record MonetizationSummary(
            int activePlans,
            int activeGiftcodes,
            int totalGiftcodeRedemptions,
            long confirmedRevenueVnd,
            int pendingTransactions,
            int activeContracts,
            long monthlyContractRevenueVnd
    ) {}

    public record GiftcodeRedemptionEntry(
            String id,
            String code,
            String planCode,
            int durationDays,
            String userShortId,
            String userName,
            String redeemedAt
    ) {}

    public record MonetizationOverview(
            List<VipPlan> plans,
            List<Giftcode> giftcodes,
            List<GiftcodeRedemptionEntry> redemptions,
            List<PaymentTransaction> transactions,
            List<AdContract> contracts,
            MonetizationSummary summary
    ) {
        // Ham dung tuong thich 5 tham so cho caller cu
        public MonetizationOverview(
                List<VipPlan> plans,
                List<Giftcode> giftcodes,
                List<PaymentTransaction> transactions,
                List<AdContract> contracts,
                MonetizationSummary summary
        ) {
            this(plans, giftcodes, List.of(), transactions, contracts, summary);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedMonetizationState(
            List<VipPlan> plans,
            List<Giftcode> giftcodes,
            List<PaymentTransaction> transactions,
            List<AdContract> contracts
    ) {
        public static PersistedMonetizationState defaults() {
            return new PersistedMonetizationState(defaultPlans(), List.of(), List.of(), List.of());
        }

        public PersistedMonetizationState normalized() {
            List<VipPlan> cleanPlans = (plans == null || plans.isEmpty())
                    ? defaultPlans()
                    : plans.stream().filter(p -> p != null && p.code() != null && !p.code().isBlank())
                            .limit(MAX_PLANS).toList();
            List<Giftcode> cleanCodes = giftcodes == null ? List.of()
                    : giftcodes.stream().filter(g -> g != null && g.code() != null && !g.code().isBlank())
                            .limit(MAX_GIFTCODES).toList();
            List<PaymentTransaction> cleanTx = transactions == null ? List.of()
                    : transactions.stream().filter(t -> t != null && t.id() != null && !t.id().isBlank())
                            .limit(MAX_TX).toList();
            List<AdContract> cleanContracts = contracts == null ? List.of()
                    : contracts.stream().filter(c -> c != null && c.id() != null && !c.id().isBlank())
                            .limit(MAX_CONTRACTS).toList();
            return new PersistedMonetizationState(cleanPlans, cleanCodes, cleanTx, cleanContracts);
        }
    }

    public static List<VipPlan> defaultPlans() {
        String now = Instant.now().toString();
        return List.of(
                new VipPlan("plan-vip-30d", "vip-30d", "VIP 30 Ngày", 49_000L, 30,
                        "Trải nghiệm xem phim không quảng cáo trọn 1 tháng.",
                        List.of("Ẩn toàn bộ quảng cáo", "Chất lượng 4K & ưu tiên máy chủ", "Huy hiệu VIP"),
                        "Phổ biến", true, 1, now),
                new VipPlan("plan-vip-90d", "vip-90d", "VIP 90 Ngày", 129_000L, 90,
                        "Gói quý tiết kiệm 12% so với gia hạn từng tháng.",
                        List.of("Ẩn toàn bộ quảng cáo", "Chất lượng 4K & ưu tiên máy chủ", "Hỗ trợ ưu tiên"),
                        "Tiết kiệm", true, 2, now),
                new VipPlan("plan-vip-365d", "vip-365d", "VIP 365 Ngày", 399_000L, 365,
                        "Gói cả năm tối ưu chi phí cho mọt phim chính hiệu.",
                        List.of("Ẩn toàn bộ quảng cáo", "Chất lượng 4K & ưu tiên máy chủ", "Đặc quyền phòng xem chung"),
                        "Tốt nhất", true, 3, now)
        );
    }

    private static List<String> cleanFeatures(List<String> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<String> out = new ArrayList<>();
        for (String s : raw) {
            if (out.size() >= 8) break;
            String clean = cleanText(s, 80, "");
            if (!clean.isEmpty()) out.add(clean);
        }
        return List.copyOf(out);
    }

    static String cleanCode(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        String clean = raw.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_-]", "");
        if (clean.isEmpty()) return fallback;
        return clean.length() > 40 ? clean.substring(0, 40) : clean;
    }

    static String cleanGiftcode(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String clean = raw.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9-]", "");
        return clean.length() > 32 ? clean.substring(0, 32) : clean;
    }

    static String cleanIsoOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("Định dạng thời gian ISO không hợp lệ: " + raw);
        }
    }

    static String cleanIsoOrNullQuiet(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            return null;
        }
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static String normalizeChoice(String value, Set<String> allowed, String fallback) {
        if (value == null) return fallback;
        String clean = value.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(clean) ? clean : fallback;
    }

    static int clampInt(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }
}
