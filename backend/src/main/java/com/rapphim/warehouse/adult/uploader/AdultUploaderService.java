package com.rapphim.warehouse.adult.uploader;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.adult.social.SocialService.ProfilePatchInput;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;

/**
 * Xu ly dang ky quyen nguoi dong gop cho /phim18
 * (da bo thu thap anh CCCD/selfie va khong yeu cau xac minh OTP Gmail).
 */
@Service
public class AdultUploaderService {

    public static final long MAX_KYC_FILE_BYTES = 8L * 1024 * 1024;
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final List<String> APPROVED_UPLOADER_CATEGORIES = List.of("REELS", "MOVIE_18");

    private final AdultWarehouseStore store;
    private final AdultProperties adultProperties;
    private final AdultSettingsService settingsService;
    private final R2S3Client r2Client;
    private final ObjectProvider<AdminOpsService> adminOpsProvider;
    private final AdminOpsService directAdminOps;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<SocialService> socialServiceProvider;

    @Autowired
    public AdultUploaderService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            ObjectProvider<AdminOpsService> adminOpsProvider,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<SocialService> socialServiceProvider
    ) {
        this(store, adultProperties, settingsService, r2Client, adminOpsProvider, null,
                viewerAuthProvider, adminUsersProvider, socialServiceProvider);
    }

    public AdultUploaderService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            ObjectProvider<AdminOpsService> adminOpsProvider
    ) {
        this(store, adultProperties, settingsService, r2Client, adminOpsProvider, null, null, null, null);
    }

    public AdultUploaderService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            AdminOpsService directAdminOps
    ) {
        this(store, adultProperties, settingsService, r2Client, null, directAdminOps, null, null, null);
    }

    private AdultUploaderService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            ObjectProvider<AdminOpsService> adminOpsProvider,
            AdminOpsService directAdminOps,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<SocialService> socialServiceProvider
    ) {
        this.store = store;
        this.adultProperties = adultProperties;
        this.settingsService = settingsService;
        this.r2Client = r2Client;
        this.adminOpsProvider = adminOpsProvider;
        this.directAdminOps = directAdminOps;
        this.viewerAuthProvider = viewerAuthProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.socialServiceProvider = socialServiceProvider;
    }

    public record AccountProfilePatchInput(String displayName, String handle, String bio) {}

    public record UploaderApplicationSummary(
            long id,
            String userId,
            String email,
            String fullName,
            String status,
            boolean trustedUploader,
            String reviewerActor,
            String rejectReason,
            String reviewedAt,
            String kycPurgeAt,
            String createdAt,
            String updatedAt
    ) {}

    public record UploaderStatusView(
            String status,
            boolean trusted,
            int strikeCount,
            List<String> approvedCategories,
            Long applicationId,
            String rejectReason,
            String reviewedAt,
            String userId,
            String displayName,
            String avatarUrl,
            String handle,
            boolean vipActive,
            String communityRole,
            String email,
            boolean emailVerified,
            String dobOnFile,
            Integer birthYear,
            String adultConfirmedAt,
            String uploaderStatus,
            boolean trustedUploader,
            UploaderApplicationSummary application
    ) {
        public UploaderStatusView(
                String status,
                boolean trusted,
                int strikeCount,
                List<String> approvedCategories,
                Long applicationId,
                String rejectReason,
                String reviewedAt
        ) {
            this(status, trusted, strikeCount, approvedCategories, applicationId, rejectReason, reviewedAt,
                    "", "", "", "", false, "member", "", false, null, null, null,
                    status, trusted, null);
        }
    }

    public UploaderApplicationRecord apply(
            String userId,
            String rawFullName,
            String rawEmail,
            boolean agreedTerms
    ) {
        return apply(userId, rawFullName, rawEmail, agreedTerms, null, null);
    }

    public UploaderApplicationRecord apply(
            String userId,
            String rawFullName,
            String rawEmail,
            boolean agreedTerms,
            MultipartFile idDoc,
            MultipartFile selfie
    ) {
        requireUserId(userId);
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth != null && viewerAuth.findAccountById(userId) != null && !viewerAuth.isAdultEligible(userId)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "AGE_18_REQUIRED",
                    "Tài khoản phải xác minh đủ 18 tuổi trước khi đăng ký Người đóng góp."
            );
        }
        if (!agreedTerms) {
            throw new IllegalArgumentException("Bạn phải đồng ý điều khoản dành cho người đóng góp 18+.");
        }
        String fullName = cleanText(rawFullName, 120, "");
        if (fullName.isEmpty()) {
            throw new IllegalArgumentException("Họ và tên không được để trống.");
        }
        String email = normalizeAndValidateEmail(rawEmail);

        Optional<UploaderApplicationRecord> latestOpt = store.findLatestApplicationByUserId(userId);
        if (latestOpt.isPresent()) {
            String curStatus = latestOpt.get().status();
            if ("revoked".equalsIgnoreCase(curStatus)) {
                throw new AdultStatusException(
                        HttpStatus.FORBIDDEN,
                        "UPLOADER_REVOKED",
                        "Tài khoản đóng góp của bạn đã bị thu hồi quyền đăng tải."
                );
            }
            if ("approved".equalsIgnoreCase(curStatus)) {
                throw new IllegalArgumentException("Tài khoản của bạn đã được duyệt làm người đóng góp.");
            }
            if ("pending".equalsIgnoreCase(curStatus)) {
                throw new IllegalArgumentException("Hồ sơ đăng ký người đóng góp của bạn đang chờ xét duyệt.");
            }
        }

        // Da bo thu thap/ma hoa anh CCCD & selfie theo Spec 008.
        String idKey = "";
        String selfieKey = "";
        String now = nowIso();

        UploaderApplicationRecord created = store.write(m -> {
            long id = m.nextApplicationId++;
            int carryStrikes = latestOpt.map(UploaderApplicationRecord::strikeCount).orElse(0);
            UploaderApplicationRecord rec = new UploaderApplicationRecord(
                    id, userId, email, fullName, idKey, selfieKey,
                    "pending", false, carryStrikes, null, null, null, null, now, now
            );
            m.applications.add(rec);
            return rec;
        });

        store.syncApplicationToDb(created);
        return created;
    }

    public UploaderStatusView me(String userId) {
        requireUserId(userId);
        Optional<UploaderApplicationRecord> latest = store.findLatestApplicationByUserId(userId);

        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        ViewerAccount acc = viewerAuth != null ? viewerAuth.findAccountById(userId) : null;
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(userId) : null;

        String handle = "";
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            if (userId.equals(sp.userId()) && hasText(sp.handle())) {
                handle = sp.handle();
                break;
            }
        }

        String displayName = acc != null && hasText(acc.displayName()) ? acc.displayName() : "";
        String avatarUrl = acc != null && hasText(acc.resolvedAvatarUrl()) ? acc.resolvedAvatarUrl() : "";
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole()) ? extras.communityRole() : "member";
        String dobOnFile = acc != null && hasText(acc.dob()) ? acc.dob() : null;
        Integer birthYear = parseBirthYear(dobOnFile);
        String adultConfirmedAt = acc != null && hasText(acc.adultConfirmedAt()) ? acc.adultConfirmedAt() : null;

        if (latest.isEmpty()) {
            String fallbackEmail = acc != null && hasText(acc.email()) ? acc.email() : "";
            return new UploaderStatusView(
                    "none", false, 0, List.of(), null, null, null,
                    userId, displayName, avatarUrl, handle, vipActive, communityRole,
                    fallbackEmail, !fallbackEmail.isEmpty(), dobOnFile, birthYear, adultConfirmedAt,
                    "none", false, null
            );
        }

        UploaderApplicationRecord app = latest.get();
        List<String> cats = "approved".equalsIgnoreCase(app.status())
                ? APPROVED_UPLOADER_CATEGORIES
                : List.of();
        String resolvedEmail = acc != null && hasText(acc.email()) ? acc.email() : app.email();
        boolean emailVerified = hasText(resolvedEmail);
        UploaderApplicationSummary appSummary = new UploaderApplicationSummary(
                app.id(), app.userId(), app.email(), app.fullName(),
                app.status(), app.trusted(), app.reviewerActor(),
                app.rejectReason(), app.reviewedAt(), app.kycPurgeAt(),
                app.createdAt(), app.updatedAt()
        );
        return new UploaderStatusView(
                app.status(),
                app.trusted(),
                app.strikeCount(),
                cats,
                app.id(),
                app.rejectReason(),
                app.reviewedAt(),
                userId,
                displayName,
                avatarUrl,
                handle,
                vipActive,
                communityRole,
                resolvedEmail,
                emailVerified,
                dobOnFile,
                birthYear,
                adultConfirmedAt,
                app.status(),
                app.trusted(),
                appSummary
        );
    }

    /** Dong bo cap nhat ten hien thi va ho so xa hoi (@handle, bio) tu /phim18/tai-khoan. */
    public UploaderStatusView updateAccountProfile(String userId, AccountProfilePatchInput input) {
        requireUserId(userId);
        if (input != null) {
            ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
            if (viewerAuth != null && hasText(input.displayName())) {
                viewerAuth.updateDisplayNameByUserId(userId, input.displayName());
            }
            SocialService socialService = socialServiceProvider != null ? socialServiceProvider.getIfAvailable() : null;
            if (socialService != null && (input.handle() != null || input.bio() != null)) {
                socialService.updateProfile(userId, new ProfilePatchInput(input.handle(), input.bio()));
            }
        }
        return me(userId);
    }

    private static Integer parseBirthYear(String dob) {
        if (!hasText(dob) || dob.length() < 4) {
            return null;
        }
        try {
            int year = Integer.parseInt(dob.substring(0, 4));
            return (year >= 1900 && year <= 2100) ? year : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    public Path kycFallbackDir() {
        return store.dataDir().resolve("adult-kyc-fallback");
    }

    private static void requireUserId(String userId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập để sử dụng tính năng người đóng góp.");
        }
    }

    private static String normalizeAndValidateEmail(String rawEmail) {
        String email = rawEmail == null ? "" : rawEmail.trim().toLowerCase(Locale.ROOT);
        if (email.isEmpty() || email.length() > 160 || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new IllegalArgumentException("Địa chỉ email không hợp lệ.");
        }
        return email;
    }
}
