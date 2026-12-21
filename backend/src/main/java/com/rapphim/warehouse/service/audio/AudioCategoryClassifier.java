package com.rapphim.warehouse.service.audio;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.service.audio.AudioModels.CAT_AUDIO_18;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_DEM_KHUYA;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_KIEM_HIEP;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_KINH_DI_TRINH_THAM;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_LAM_GIAU;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_NGON_TINH;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_PHAT_TRIEN;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_VAN_HOC_TG;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_VAN_HOC_VN;

/**
 * Bo phan loai chu de sach noi / truyen audio va bo loc nghiem ngat cho Audio 18+.
 */
final class AudioCategoryClassifier {

    private AudioCategoryClassifier() {}

    private static final Pattern DIACRITICS_PATTERN = Pattern.compile("\\p{M}+");
    private static final Pattern NON_ALNUM_SPACE_PATTERN = Pattern.compile("[^a-z0-9\\s]+");
    private static final Pattern MULTI_SPACE_PATTERN = Pattern.compile("\\s+");
    private static final Pattern ADULT_18_PLUS_PATTERN = Pattern.compile("(?<!\\d)18\\s*\\+");

    private static final List<String> BLOCKED_SPAM_KEYWORDS = List.of(
            "ca cuoc", "nha cai", "hb88", "kubet", "789bet", "hi88", "jun88", "fb88",
            "tai xiu", "lo de", "ban ca", "no hu", "casino", "soi cau"
    );

    private static final List<String> ADULT_EXCLUSION_KEYWORDS = List.of(
            "ngon tinh", "dam my", "bach hop", "kinh di", "truyen ma", "linh di",
            "trinh tham", "vov", "dai ha noi", "tin tuc", "thoi su",
            "kiem hiep", "tien hiep", "lam giau", "kinh doanh", "phat trien ban than"
    );

    private static final List<String> ADULT_STRONG_KEYWORDS = List.of(
            "nguoi lon", "erotica", "adult story", "adult audio", "truyen sex",
            "tinh duc", "nsfw", "18 plus"
    );

    private static final List<String> ADULT_CONTEXT_KEYWORDS = List.of(
            "truyen", "story", "stories", "adult", "erotica", "nguoi lon", "goi cam", "tinh cam"
    );

    private static final List<String> VOV_DEM_KHUYA_STRICT_KEYWORDS = List.of(
            "vov", "dai ha noi", "nghe truyen dem khuya", "doc truyen dem khuya"
    );

    private static final List<String> DEM_KHUYA_KEYWORDS = List.of(
            "dem khuya", "radio dem", "ke chuyen dem",
            "truoc gio ngu", "doc truyen dem"
    );

    private static final List<String> VAN_HOC_VN_KEYWORDS = List.of(
            "van hoc viet nam", "ho bieu chanh", "nam cao", "vu trong phung",
            "nguyen nhat anh", "to hoai", "ngo tat to", "nguyen tuan", "thach lam",
            "khai hung", "nhat linh", "kim lan", "nguyen ngoc tu", "ma van khang",
            "nguyen huy thiep", "chi pheo", "tat den", "so do", "de men phieu luu ky",
            "dat rung phuong nam", "truyen ngan viet nam", "tieu thuyet viet nam",
            "van hoc vn"
    );

    private static final List<String> KIEM_HIEP_KEYWORDS = List.of(
            "kiem hiep", "tien hiep", "huyen huyen", "tu tien", "vo hiep",
            "kim dung", "co long", "co chan nhan", "tu chan", "kiem than",
            "de ton", "dau pha", "pham nhan tu tien", "than dieu",
            "thien long bat bo", "tieu ngao giang ho", "y thien do long ky"
    );

    private static final List<String> KINH_DI_TRINH_THAM_KEYWORDS = List.of(
            "kinh di", "trinh tham", "linh di", "truyen ma", "ma thoi den",
            "mao son", "tham tu", "sherlock", "agatha", "pha an", "vu an",
            "ky bi", "am anh", "co mo", "nguyen ngoc ngan", "horror", "mystery", "thriller"
    );

    private static final List<String> NGON_TINH_KEYWORDS = List.of(
            "ngon tinh", "dam my", "bach hop", "tinh cam", "sung ngot",
            "xuyen khong", "trong sinh", "cung dau", "lang man", "romance",
            "truyen audio suu tam"
    );

    private static final List<String> VAN_HOC_TG_KEYWORDS = List.of(
            "librivox", "van hoc the gioi", "van hoc kinh dien", "kinh dien the gioi",
            "classic literature", "world literature", "shakespeare", "dickens",
            "tolstoy", "dostoevsky", "victor hugo", "mark twain", "jane austen",
            "hemingway", "dumas", "monte cristo", "pride and prejudice", "public domain"
    );

    private static final List<String> LAM_GIAU_KEYWORDS = List.of(
            "lam giau", "kinh doanh", "tai chinh", "dau tu", "chung khoan",
            "khoi nghiep", "quan tri", "marketing", "ban hang", "doanh nhan",
            "kinh te", "bat dong san", "business", "entrepreneur", "investing", "wealth"
    );

    private static final List<String> PHAT_TRIEN_KEYWORDS = List.of(
            "phat trien ban than", "ky nang song", "tu duy", "thoi quen",
            "tam ly hoc", "giao tiep", "lanh dao", "thien", "dac nhan tam",
            "lich su", "sach noi", "self help", "mindset", "review sach"
    );

    static String classifyCategory(
            String title,
            String author,
            String description,
            String genre,
            boolean explicitTag,
            String fallbackCategoryId
    ) {
        String rawLower = foldKeepSymbols(safe(title) + " " + safe(author) + " " + safe(description) + " " + safe(genre));
        String norm = normalizeText(rawLower);

        // Luat Audio 18+ nghiem ngat: tuyet doi khong tron Ngon tinh / Dam my / Kinh di / VOV
        if (isStrictAdult18(rawLower, norm, explicitTag)) {
            return CAT_AUDIO_18;
        }

        if (containsAny(norm, VOV_DEM_KHUYA_STRICT_KEYWORDS)) {
            return CAT_DEM_KHUYA;
        }
        if (containsAny(norm, VAN_HOC_VN_KEYWORDS)) {
            return CAT_VAN_HOC_VN;
        }
        if (containsAny(norm, KIEM_HIEP_KEYWORDS)) {
            return CAT_KIEM_HIEP;
        }
        if (containsAny(norm, KINH_DI_TRINH_THAM_KEYWORDS)) {
            return CAT_KINH_DI_TRINH_THAM;
        }
        if (containsAny(norm, NGON_TINH_KEYWORDS)) {
            return CAT_NGON_TINH;
        }
        if (containsAny(norm, DEM_KHUYA_KEYWORDS)) {
            return CAT_DEM_KHUYA;
        }
        if (containsAny(norm, VAN_HOC_TG_KEYWORDS)) {
            return CAT_VAN_HOC_TG;
        }
        if (containsAny(norm, LAM_GIAU_KEYWORDS)) {
            return CAT_LAM_GIAU;
        }
        if (containsAny(norm, PHAT_TRIEN_KEYWORDS)) {
            return CAT_PHAT_TRIEN;
        }

        if (fallbackCategoryId != null && !fallbackCategoryId.isBlank() && !CAT_AUDIO_18.equals(fallbackCategoryId)) {
            return fallbackCategoryId;
        }
        return CAT_PHAT_TRIEN;
    }

    static boolean isStrictAdult18(String rawFoldedLower, String normalizedText, boolean explicitTag) {
        if (containsAny(normalizedText, ADULT_EXCLUSION_KEYWORDS)) {
            return false;
        }
        if (ADULT_18_PLUS_PATTERN.matcher(rawFoldedLower).find()) {
            return true;
        }
        if (containsAny(normalizedText, ADULT_STRONG_KEYWORDS)) {
            return true;
        }
        return explicitTag && containsAny(normalizedText, ADULT_CONTEXT_KEYWORDS);
    }

    static boolean isBlockedSpamTitle(String title) {
        String norm = normalizeText(title);
        if (norm.isBlank()) {
            return true;
        }
        return containsAny(norm, BLOCKED_SPAM_KEYWORDS);
    }

    static String normalizeText(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String folded = foldKeepSymbols(raw);
        String alnum = NON_ALNUM_SPACE_PATTERN.matcher(folded).replaceAll(" ");
        return MULTI_SPACE_PATTERN.matcher(alnum).replaceAll(" ").trim();
    }

    static String foldKeepSymbols(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String decomposed = Normalizer.normalize(raw.trim(), Normalizer.Form.NFD);
        String noMarks = DIACRITICS_PATTERN.matcher(decomposed).replaceAll("");
        return noMarks.replace('đ', 'd').replace('Đ', 'd').toLowerCase(Locale.ROOT);
    }

    private static boolean containsAny(String haystack, List<String> needles) {
        if (haystack == null || haystack.isEmpty()) {
            return false;
        }
        for (String needle : needles) {
            if (haystack.contains(needle)) {
                return true;
            }
        }
        return false;
    }

    private static String safe(String raw) {
        return raw != null ? raw : "";
    }
}
