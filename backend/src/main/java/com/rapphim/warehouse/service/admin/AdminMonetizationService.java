package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.AdContract;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.AdContractInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.CreateOrderInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.Giftcode;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.GiftcodeCreateInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.GiftcodeRedemption;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.GiftcodeRedemptionEntry;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.MonetizationOverview;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.MonetizationSummary;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.PaymentTransaction;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.PersistedMonetizationState;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.RedeemResult;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.TransactionCreateInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.VipPlan;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.VipPlanInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserDetailView;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserSummaryView;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.MAX_CONTRACTS;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.MAX_GIFTCODES;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.MAX_PLANS;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.MAX_TX;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.VALID_CONTRACT_STATUSES;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.VALID_TX_STATUSES;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.VALID_TX_TYPES;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.clampInt;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.cleanCode;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.cleanGiftcode;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.cleanIsoOrNull;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.cleanText;
import static com.rapphim.warehouse.service.admin.AdminMonetizationModels.normalizeChoice;

/**
 * Quan ly goi VIP, ma qua tang (Giftcode), giao dich thanh toan va hop dong quang cao
 * luu ben vung nguyen tu tai {@code monetization-state.json}.
 */
@Service
public class AdminMonetizationService {

    private static final Logger log = LoggerFactory.getLogger(AdminMonetizationService.class);
    private static final String CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final Supplier<AdminUsersService> usersSup;
    private final Supplier<ViewerAuthService> viewerAuthSup;
    private final SecureRandom random = new SecureRandom();

    private volatile PersistedMonetizationState state;

    public AdminMonetizationService(AdminProperties adminProperties,
                                    ObjectMapper mapper,
                                    AdminUsersService usersService,
                                    ViewerAuthService viewerAuthService) {
        this(adminProperties, mapper, () -> usersService, () -> viewerAuthService);
    }

    @Autowired
    public AdminMonetizationService(AdminProperties adminProperties,
                                    ObjectMapper mapper,
                                    ObjectProvider<AdminUsersService> usersProvider,
                                    ObjectProvider<ViewerAuthService> viewerAuthProvider) {
        this(adminProperties, mapper,
                () -> usersProvider != null ? usersProvider.getIfAvailable() : null,
                () -> viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null);
    }

    private AdminMonetizationService(AdminProperties adminProperties,
                                     ObjectMapper mapper,
                                     Supplier<AdminUsersService> usersSup,
                                     Supplier<ViewerAuthService> viewerAuthSup) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.usersSup = usersSup;
        this.viewerAuthSup = viewerAuthSup;
        this.state = loadOrDefault();
    }

    // ------------------------------------------------------------------ Public & Overview

    public List<VipPlan> listPublicPlans() {
        return state.plans().stream()
                .filter(VipPlan::active)
                .sorted(Comparator.comparingInt(VipPlan::sortOrder).thenComparingInt(VipPlan::durationDays))
                .toList();
    }

    public synchronized MonetizationOverview getOverview() {
        List<VipPlan> plans = state.plans().stream()
                .sorted(Comparator.comparingInt(VipPlan::sortOrder).thenComparingInt(VipPlan::durationDays))
                .toList();
        int activePlans = (int) plans.stream().filter(VipPlan::active).count();
        int activeGiftcodes = (int) state.giftcodes().stream().filter(Giftcode::active).count();
        int redemptions = state.giftcodes().stream().mapToInt(Giftcode::usedCount).sum();
        long confirmedRev = state.transactions().stream()
                .filter(t -> "confirmed".equals(t.status()))
                .mapToLong(PaymentTransaction::amountVnd).sum();
        int pendingTx = (int) state.transactions().stream()
                .filter(t -> "pending".equals(t.status())).count();
        int activeContracts = (int) state.contracts().stream()
                .filter(c -> "active".equals(c.status())).count();
        long contractRev = state.contracts().stream()
                .filter(c -> "active".equals(c.status()))
                .mapToLong(AdContract::monthlyFeeVnd).sum();

        List<GiftcodeRedemptionEntry> flatRedemptions = new ArrayList<>();
        for (Giftcode g : state.giftcodes()) {
            if (g.redemptions() == null) continue;
            int idx = 0;
            for (GiftcodeRedemption r : g.redemptions()) {
                if (r == null) continue;
                String entryId = g.id() + ":" + idx + ":" + (r.shortId() == null ? "" : r.shortId());
                flatRedemptions.add(new GiftcodeRedemptionEntry(
                        entryId,
                        g.code(),
                        g.planCode(),
                        g.durationDays(),
                        r.shortId(),
                        r.userName(),
                        r.redeemedAt()
                ));
                idx++;
            }
        }
        flatRedemptions.sort(Comparator.comparing(
                (GiftcodeRedemptionEntry e) -> e.redeemedAt() == null ? "" : e.redeemedAt(),
                Comparator.reverseOrder()
        ));

        return new MonetizationOverview(
                plans,
                state.giftcodes(),
                List.copyOf(flatRedemptions),
                state.transactions(),
                state.contracts(),
                new MonetizationSummary(activePlans, activeGiftcodes, redemptions,
                        confirmedRev, pendingTx, activeContracts, contractRev)
        );
    }

    // ------------------------------------------------------------------ VIP Plans

    public synchronized boolean planExists(String idOrCode) {
        if (idOrCode == null || idOrCode.isBlank()) return false;
        String needle = idOrCode.trim();
        return state.plans().stream().anyMatch(p -> p.id().equals(needle) || p.code().equalsIgnoreCase(needle));
    }

    public synchronized VipPlan savePlan(VipPlanInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin gói VIP.");
        }
        String code = cleanCode(input.code(), "");
        if (code.isEmpty()) {
            throw new IllegalArgumentException("Mã gói VIP không hợp lệ.");
        }
        String name = cleanText(input.name(), 80, "");
        if (name.isEmpty()) {
            throw new IllegalArgumentException("Tên gói VIP không được để trống.");
        }
        if (input.priceVnd() != null && input.priceVnd() < 0) {
            throw new IllegalArgumentException("Giá gói VIP không được âm.");
        }
        int days = input.durationDays() == null ? 30 : input.durationDays();
        if (days < 1 || days > 3650) {
            throw new IllegalArgumentException("Thời hạn gói VIP phải từ 1 đến 3650 ngày.");
        }

        List<VipPlan> current = state.plans();
        VipPlan existing = current.stream()
                .filter(p -> (input.id() != null && !input.id().isBlank() && p.id().equals(input.id().trim()))
                        || p.code().equalsIgnoreCase(code))
                .findFirst().orElse(null);

        if (existing == null && current.size() >= MAX_PLANS) {
            throw new IllegalArgumentException("Đã đạt giới hạn tối đa " + MAX_PLANS + " gói VIP.");
        }

        VipPlan saved = VipPlan.fromJson(
                existing != null ? existing.id() : "plan-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10),
                code,
                name,
                input.priceVnd() != null ? input.priceVnd() : (existing != null ? existing.priceVnd() : 49_000L),
                days,
                input.description() != null ? input.description() : (existing != null ? existing.description() : ""),
                input.features() != null ? input.features() : (existing != null ? existing.features() : List.of()),
                input.badge() != null ? input.badge() : (existing != null ? existing.badge() : ""),
                input.active() != null ? input.active() : (existing == null || existing.active()),
                input.sortOrder() != null ? input.sortOrder() : (existing != null ? existing.sortOrder() : current.size() + 1),
                Instant.now().toString()
        );

        List<VipPlan> next = new ArrayList<>(current.size() + 1);
        for (VipPlan p : current) {
            if (existing != null && p.id().equals(existing.id())) continue;
            next.add(p);
        }
        next.add(saved);
        persistAndSwap(new PersistedMonetizationState(List.copyOf(next), state.giftcodes(), state.transactions(), state.contracts()));
        return saved;
    }

    public synchronized boolean deletePlan(String idOrCode) {
        if (idOrCode == null || idOrCode.isBlank()) return false;
        String needle = idOrCode.trim();
        List<VipPlan> next = state.plans().stream()
                .filter(p -> !(p.id().equals(needle) || p.code().equalsIgnoreCase(needle)))
                .toList();
        if (next.size() == state.plans().size()) return false;
        persistAndSwap(new PersistedMonetizationState(next, state.giftcodes(), state.transactions(), state.contracts()));
        return true;
    }

    // ------------------------------------------------------------------ Giftcodes

    public synchronized List<Giftcode> createGiftcodes(GiftcodeCreateInput input, String actor) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin tạo mã quà tặng.");
        }
        int count = input.count() == null ? 1 : clampInt(input.count(), 1, 20);
        if (state.giftcodes().size() + count > MAX_GIFTCODES) {
            throw new IllegalArgumentException("Danh sách mã quà tặng đã đạt giới hạn tối đa " + MAX_GIFTCODES + " mã.");
        }
        String planCode = cleanCode(input.planCode(), "vip-30d");
        int durationDays = resolveDurationDays(planCode, input.durationDays());
        int maxUses = input.maxUses() == null ? 1 : clampInt(input.maxUses(), 1, 10_000);
        String expiresAt = cleanIsoOrNull(input.expiresAt());
        String note = cleanText(input.note(), 200, "");
        String safeActor = cleanText(actor, 60, "admin");
        String now = Instant.now().toString();

        Set<String> existingCodes = new HashSet<>();
        for (Giftcode g : state.giftcodes()) existingCodes.add(g.code());

        String explicitCode = cleanGiftcode(input.code());
        String prefix = cleanGiftcode(input.prefix());
        if (prefix.isEmpty()) prefix = "VIP";

        List<Giftcode> created = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            String codeVal = (count == 1 && !explicitCode.isEmpty())
                    ? explicitCode : generateUniqueCode(prefix, existingCodes);
            if (!existingCodes.add(codeVal)) {
                throw new IllegalArgumentException("Mã quà tặng '" + codeVal + "' đã tồn tại.");
            }
            created.add(new Giftcode(
                    "gc-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                    codeVal, planCode, durationDays, maxUses, 0, true, expiresAt, note, safeActor, now
            ));
        }

        List<Giftcode> next = new ArrayList<>(created.size() + state.giftcodes().size());
        next.addAll(created);
        next.addAll(state.giftcodes());
        persistAndSwap(new PersistedMonetizationState(state.plans(), List.copyOf(next), state.transactions(), state.contracts()));
        return List.copyOf(created);
    }

    public synchronized Giftcode toggleGiftcode(String idOrCode, Boolean active) {
        if (idOrCode == null || idOrCode.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã quà tặng cần cập nhật.");
        }
        String needle = idOrCode.trim();
        Giftcode updated = null;
        List<Giftcode> next = new ArrayList<>(state.giftcodes().size());
        for (Giftcode g : state.giftcodes()) {
            if (g.id().equals(needle) || g.code().equalsIgnoreCase(needle)) {
                boolean nextActive = active != null ? active : !g.active();
                updated = g.withActive(nextActive);
                next.add(updated);
            } else {
                next.add(g);
            }
        }
        if (updated == null) {
            throw new ResourceNotFoundException("GIFTCODE_NOT_FOUND", "Không tìm thấy mã quà tặng.");
        }
        persistAndSwap(new PersistedMonetizationState(state.plans(), List.copyOf(next), state.transactions(), state.contracts()));
        return updated;
    }

    public synchronized boolean deleteGiftcode(String idOrCode) {
        if (idOrCode == null || idOrCode.isBlank()) return false;
        String needle = idOrCode.trim();
        List<Giftcode> next = state.giftcodes().stream()
                .filter(g -> !(g.id().equals(needle) || g.code().equalsIgnoreCase(needle)))
                .toList();
        if (next.size() == state.giftcodes().size()) return false;
        persistAndSwap(new PersistedMonetizationState(state.plans(), next, state.transactions(), state.contracts()));
        return true;
    }

    public synchronized RedeemResult redeemGiftcode(String viewerToken, String rawCode, String clientIp) {
        AdminUsersService users = requireUsersService();
        ViewerAuthService viewerAuth = viewerAuthSup.get();
        if (viewerAuth == null) {
            throw new IllegalStateException("Dịch vụ xác thực người xem chưa sẵn sàng.");
        }
        users.assertIpNotBlocked(clientIp);
        String userId = viewerAuth.authenticateTokenUserId(viewerToken);
        String shortId = users.getUserDetail(userId).user().shortId();

        String code = cleanGiftcode(rawCode);
        if (code.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng nhập mã quà tặng.");
        }

        int matchIdx = -1;
        for (int i = 0; i < state.giftcodes().size(); i++) {
            if (state.giftcodes().get(i).code().equalsIgnoreCase(code)) {
                matchIdx = i;
                break;
            }
        }
        if (matchIdx < 0) {
            throw new ResourceNotFoundException("GIFTCODE_NOT_FOUND", "Mã quà tặng không tồn tại.");
        }

        Giftcode target = state.giftcodes().get(matchIdx);
        if (!target.active()) {
            throw new IllegalArgumentException("Mã quà tặng đã bị vô hiệu hóa.");
        }
        if (target.expiresAt() != null && !Instant.now().isBefore(Instant.parse(target.expiresAt()))) {
            throw new IllegalArgumentException("Mã quà tặng đã hết hạn sử dụng.");
        }
        if (target.usedCount() >= target.maxUses()) {
            throw new IllegalArgumentException("Mã quà tặng đã hết lượt sử dụng.");
        }
        if (target.hasRedeemedBy(shortId)) {
            throw new IllegalArgumentException("Bạn đã sử dụng mã quà tặng này rồi.");
        }

        String now = Instant.now().toString();
        UserSummaryView granted = users.grantVipByDays(userId, target.durationDays(), "Đổi mã " + target.code(), "giftcode");
        List<Giftcode> nextCodes = new ArrayList<>(state.giftcodes());
        nextCodes.set(matchIdx, target.withRedemption(granted.shortId(), granted.name(), now));

        PaymentTransaction tx = new PaymentTransaction(
                "tx-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                granted.shortId(), granted.userId(), granted.name(),
                target.planCode(), target.durationDays(), 0L,
                "giftcode", "confirmed", target.code(),
                "Kích hoạt bằng mã quà tặng", "viewer", now, now
        );
        List<PaymentTransaction> nextTx = prependTxBounded(tx);
        persistAndSwap(new PersistedMonetizationState(state.plans(), List.copyOf(nextCodes), nextTx, state.contracts()));
        return new RedeemResult(target.code(), target.planCode(), target.durationDays(),
                granted.vipActive(), granted.vipExpiresAt(), granted.tier());
    }

    /** Nguoi xem tao don nang cap VIP trang thai pending voi ma tham chieu 99P-... */
    public synchronized PaymentTransaction createViewerOrder(String viewerToken, CreateOrderInput input, String clientIp) {
        AdminUsersService users = requireUsersService();
        ViewerAuthService viewerAuth = viewerAuthSup.get();
        if (viewerAuth == null) {
            throw new IllegalStateException("Dịch vụ xác thực người xem chưa sẵn sàng.");
        }
        users.assertIpNotBlocked(clientIp);
        String userId = viewerAuth.authenticateTokenUserId(viewerToken);

        String planCode = input != null ? cleanCode(input.planCode(), "") : "";
        if (planCode.isEmpty()) {
            throw new IllegalArgumentException("Vui lòng chọn gói VIP cần đăng ký.");
        }
        VipPlan matchedPlan = state.plans().stream()
                .filter(p -> p.code().equalsIgnoreCase(planCode) && p.active())
                .findFirst()
                .orElse(null);
        if (matchedPlan == null) {
            throw new IllegalArgumentException("Gói VIP không tồn tại hoặc hiện không khả dụng.");
        }

        String rawMethod = input != null ? input.paymentMethod() : null;
        String txType = normalizeChoice(rawMethod, VALID_TX_TYPES, "bank_transfer");
        if ("giftcode".equals(txType)) {
            txType = "bank_transfer";
        }

        UserSummaryView user = users.getUserDetail(userId).user();
        String now = Instant.now().toString();
        String txId = "tx-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String refCode = generateOrderReference();

        PaymentTransaction tx = new PaymentTransaction(
                txId, user.shortId(), user.userId(), user.name(),
                matchedPlan.code(), matchedPlan.durationDays(), matchedPlan.priceVnd(),
                txType, "pending", refCode,
                cleanText(input != null ? input.note() : null, 240, ""),
                "viewer", now, now
        );
        List<PaymentTransaction> nextTx = prependTxBounded(tx);
        persistAndSwap(new PersistedMonetizationState(state.plans(), state.giftcodes(), nextTx, state.contracts()));
        return tx;
    }

    /** Danh sach don nang cap VIP cua nguoi xem hien tai. */
    public synchronized List<PaymentTransaction> listViewerOrders(String viewerToken) {
        ViewerAuthService viewerAuth = viewerAuthSup.get();
        if (viewerAuth == null) {
            throw new IllegalStateException("Dịch vụ xác thực người xem chưa sẵn sàng.");
        }
        String userId = viewerAuth.authenticateTokenUserId(viewerToken);
        AdminUsersService users = usersSup.get();
        String shortId = users != null ? users.shortIdForUser(userId) : null;
        return state.transactions().stream()
                .filter(t -> userId.equals(t.userId()) || (shortId != null && shortId.equals(t.userShortId())))
                .toList();
    }

    // ------------------------------------------------------------------ Transactions & Contracts

    public synchronized PaymentTransaction createTransaction(TransactionCreateInput input, String actor) {
        if (input == null || input.userShortId() == null || input.userShortId().isBlank()) {
            throw new IllegalArgumentException("Thiếu mã người dùng cho giao dịch.");
        }
        if (input.amountVnd() != null && input.amountVnd() < 0) {
            throw new IllegalArgumentException("Số tiền giao dịch không được âm.");
        }
        String type = normalizeChoice(input.type(), VALID_TX_TYPES, "manual");
        String status = (input.status() == null || input.status().isBlank())
                ? "pending"
                : input.status().trim().toLowerCase(Locale.ROOT);
        if (!"pending".equals(status) && !"confirmed".equals(status)) {
            throw new IllegalArgumentException("Trạng thái khởi tạo chỉ chấp nhận pending hoặc confirmed.");
        }

        AdminUsersService users = requireUsersService();
        UserDetailView userDetail = users.getUserDetail(input.userShortId().trim());
        UserSummaryView user = userDetail.user();

        String planCode = cleanCode(input.planCode(), "vip-30d");
        int days = resolveDurationDays(planCode, input.durationDays());
        long amount = input.amountVnd() != null ? input.amountVnd() : resolvePlanPrice(planCode);
        String now = Instant.now().toString();
        String safeActor = cleanText(actor, 60, "admin");
        String txId = "tx-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);

        if ("confirmed".equals(status)) {
            users.grantVipByDays(user.shortId(), days, "Giao dịch " + txId, safeActor);
        }

        PaymentTransaction tx = new PaymentTransaction(
                txId, user.shortId(), user.userId(), user.name(),
                planCode, days, amount, type, status,
                cleanText(input.referenceCode(), 80, ""),
                cleanText(input.note(), 240, ""),
                safeActor, now, now
        );
        List<PaymentTransaction> nextTx = prependTxBounded(tx);
        persistAndSwap(new PersistedMonetizationState(state.plans(), state.giftcodes(), nextTx, state.contracts()));
        return tx;
    }

    public synchronized PaymentTransaction updateTransactionStatus(String id, String nextStatusRaw, String actor, String note) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã giao dịch.");
        }
        String nextStatus = nextStatusRaw == null ? "" : nextStatusRaw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_TX_STATUSES.contains(nextStatus)) {
            throw new IllegalArgumentException("Trạng thái giao dịch không hợp lệ.");
        }

        int idx = -1;
        for (int i = 0; i < state.transactions().size(); i++) {
            if (state.transactions().get(i).id().equals(id.trim())) {
                idx = i;
                break;
            }
        }
        if (idx < 0) {
            throw new ResourceNotFoundException("TX_NOT_FOUND", "Không tìm thấy giao dịch.");
        }

        PaymentTransaction current = state.transactions().get(idx);
        boolean validTransition = ("pending".equals(current.status())
                && ("confirmed".equals(nextStatus) || "failed".equals(nextStatus)))
                || ("confirmed".equals(current.status()) && "refunded".equals(nextStatus));
        if (!validTransition) {
            throw new IllegalArgumentException("Không thể chuyển trạng thái giao dịch từ '"
                    + current.status() + "' sang '" + nextStatus + "'.");
        }

        String safeActor = cleanText(actor, 60, "admin");
        if ("confirmed".equals(nextStatus)) {
            requireUsersService().grantVipByDays(current.userShortId(), current.durationDays(),
                    "Xác nhận giao dịch " + current.id(), safeActor);
        }

        PaymentTransaction updated = new PaymentTransaction(
                current.id(), current.userShortId(), current.userId(), current.userName(),
                current.planCode(), current.durationDays(), current.amountVnd(), current.type(),
                nextStatus, current.referenceCode(),
                note != null && !note.isBlank() ? cleanText(note, 240, current.note()) : current.note(),
                safeActor, current.createdAt(), Instant.now().toString()
        );
        List<PaymentTransaction> nextTx = new ArrayList<>(state.transactions());
        nextTx.set(idx, updated);
        persistAndSwap(new PersistedMonetizationState(state.plans(), state.giftcodes(), List.copyOf(nextTx), state.contracts()));
        return updated;
    }

    public synchronized boolean contractExists(String id) {
        if (id == null || id.isBlank()) return false;
        return state.contracts().stream().anyMatch(c -> c.id().equals(id.trim()));
    }

    public synchronized AdContract saveContract(AdContractInput input) {
        if (input == null || input.partnerName() == null || input.partnerName().isBlank()) {
            throw new IllegalArgumentException("Tên đối tác quảng cáo không được để trống.");
        }
        if (input.monthlyFeeVnd() != null && input.monthlyFeeVnd() < 0) {
            throw new IllegalArgumentException("Giá trị hợp đồng tháng không được âm.");
        }
        String startAt = cleanIsoOrNull(input.startAt());
        String endAt = cleanIsoOrNull(input.endAt());
        if (startAt != null && endAt != null && Instant.parse(endAt).isBefore(Instant.parse(startAt))) {
            throw new IllegalArgumentException("Ngày kết thúc hợp đồng phải sau ngày bắt đầu.");
        }

        List<AdContract> current = state.contracts();
        AdContract existing = (input.id() != null && !input.id().isBlank())
                ? current.stream().filter(c -> c.id().equals(input.id().trim())).findFirst().orElse(null)
                : null;
        if (existing == null && current.size() >= MAX_CONTRACTS) {
            throw new IllegalArgumentException("Đã đạt giới hạn tối đa " + MAX_CONTRACTS + " hợp đồng.");
        }

        AdContract saved = new AdContract(
                existing != null ? existing.id() : "ctr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                cleanText(input.partnerName(), 100, "Đối tác"),
                cleanText(input.contactInfo(), 160, ""),
                cleanText(input.placement(), 60, "header_banner"),
                input.monthlyFeeVnd() != null ? input.monthlyFeeVnd() : (existing != null ? existing.monthlyFeeVnd() : 0L),
                startAt != null ? startAt : (existing != null ? existing.startAt() : null),
                endAt != null ? endAt : (existing != null ? existing.endAt() : null),
                normalizeChoice(input.status(), VALID_CONTRACT_STATUSES, existing != null ? existing.status() : "active"),
                cleanText(input.linkedAdId(), 64, ""),
                cleanText(input.note(), 240, ""),
                Instant.now().toString()
        );

        List<AdContract> next = new ArrayList<>(current.size() + 1);
        next.add(saved);
        for (AdContract c : current) {
            if (existing != null && c.id().equals(existing.id())) continue;
            next.add(c);
        }
        persistAndSwap(new PersistedMonetizationState(state.plans(), state.giftcodes(), state.transactions(), List.copyOf(next)));
        return saved;
    }

    public synchronized boolean deleteContract(String id) {
        if (id == null || id.isBlank()) return false;
        List<AdContract> next = state.contracts().stream().filter(c -> !c.id().equals(id.trim())).toList();
        if (next.size() == state.contracts().size()) return false;
        persistAndSwap(new PersistedMonetizationState(state.plans(), state.giftcodes(), state.transactions(), next));
        return true;
    }

    public synchronized void reloadFromDisk() {
        this.state = loadOrDefault();
    }

    // ------------------------------------------------------------------ Helpers & Luu tru nguyen tu

    private AdminUsersService requireUsersService() {
        AdminUsersService svc = usersSup.get();
        if (svc == null) {
            throw new IllegalStateException("Dịch vụ quản lý người dùng chưa sẵn sàng.");
        }
        return svc;
    }

    private int resolveDurationDays(String planCode, Integer explicitDays) {
        if (explicitDays != null && explicitDays > 0) {
            return clampInt(explicitDays, 1, 3650);
        }
        for (VipPlan plan : state.plans()) {
            if (plan.code().equalsIgnoreCase(planCode)) {
                return plan.durationDays();
            }
        }
        return 30;
    }

    private long resolvePlanPrice(String planCode) {
        for (VipPlan plan : state.plans()) {
            if (plan.code().equalsIgnoreCase(planCode)) {
                return plan.priceVnd();
            }
        }
        return 0L;
    }

    private List<PaymentTransaction> prependTxBounded(PaymentTransaction tx) {
        List<PaymentTransaction> next = new ArrayList<>(Math.min(MAX_TX, state.transactions().size() + 1));
        next.add(tx);
        state.transactions().stream().limit(MAX_TX - 1L).forEach(next::add);
        return List.copyOf(next);
    }

    private String generateOrderReference() {
        StringBuilder sb = new StringBuilder("99P-");
        for (int i = 0; i < 8; i++) {
            sb.append(CODE_CHARS.charAt(random.nextInt(CODE_CHARS.length())));
        }
        return sb.toString();
    }

    private String generateUniqueCode(String prefix, Set<String> existing) {
        String cleanPrefix = prefix.length() > 12 ? prefix.substring(0, 12) : prefix;
        for (int attempt = 0; attempt < 50; attempt++) {
            StringBuilder sb = new StringBuilder(cleanPrefix).append('-');
            for (int i = 0; i < 8; i++) {
                sb.append(CODE_CHARS.charAt(random.nextInt(CODE_CHARS.length())));
            }
            String candidate = sb.toString();
            if (!existing.contains(candidate)) return candidate;
        }
        return cleanPrefix + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private Path stateFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("monetization-state.json");
    }

    private PersistedMonetizationState loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            return PersistedMonetizationState.defaults();
        }
        try {
            PersistedMonetizationState loaded = mapper.readValue(path.toFile(), PersistedMonetizationState.class);
            return loaded == null ? PersistedMonetizationState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[monetization] Tep {} hong ({}), dung cau hinh mac dinh.", path, ex.getMessage());
            return PersistedMonetizationState.defaults();
        }
    }

    private void persistAndSwap(PersistedMonetizationState next) {
        try {
            writeToDisk(next);
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu gói VIP xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedMonetizationState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, "monetization-state", ".tmp");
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
}
