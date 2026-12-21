package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;

import java.text.Normalizer;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Suy luan gu the loai & tinh cach xem phim tu thoi quen (lich su xem, tim kiem,
 * yeu thich, thiet bi va khung gio) kem quy tac mac dinh do Admin dieu chinh.
 */
public final class PersonaAnalyzer {

    private PersonaAnalyzer() {}

    public static final int MAX_GENRES = 5;

    private static final int MAX_GUEST_SIGNAL_ITEMS = 30;

    private static final Map<String, String> GENRE_LABELS = Map.ofEntries(
            Map.entry("hanh-dong", "Hành động"),
            Map.entry("tinh-cam", "Tình cảm"),
            Map.entry("hai-huoc", "Hài hước"),
            Map.entry("kinh-di", "Kinh dị"),
            Map.entry("hoat-hinh", "Hoạt hình"),
            Map.entry("vien-tuong", "Viễn tưởng"),
            Map.entry("co-trang", "Cổ trang"),
            Map.entry("tam-ly", "Tâm lý"),
            Map.entry("hinh-su", "Hình sự"),
            Map.entry("phieu-luu", "Phiêu lưu"),
            Map.entry("vo-thuat", "Võ thuật"),
            Map.entry("bi-an", "Bí ẩn"),
            Map.entry("hoc-duong", "Học đường"),
            Map.entry("tai-lieu", "Tài liệu"),
            Map.entry("khoa-hoc", "Khoa học"),
            Map.entry("chieu-rap", "Chiếu rạp"),
            Map.entry("phim-bo", "Phim bộ"),
            Map.entry("phim-le", "Phim lẻ")
    );

    private static final Map<String, List<String>> KEYWORD_HINTS = Map.ofEntries(
            Map.entry("hanh-dong", List.of(
                    "hanh dong", "action", "chien dau", "ban sung", "sat thu", "dac nhiem", "diep vien", "john wick", "sieu xe")),
            Map.entry("tinh-cam", List.of(
                    "tinh cam", "romance", "ngon tinh", "tong tai", "lang man", "tinh yeu", "bach hop", "dam my", "hon nhan", "yeu duong")),
            Map.entry("hai-huoc", List.of(
                    "hai huoc", "comedy", "phim hai", "vui nhon", "hai nham", "sitcom", "chau tinh tri")),
            Map.entry("kinh-di", List.of(
                    "kinh di", "horror", "ma", "ma quy", "xac song", "zombie", "am anh", "quy du", "tru ta", "linh di")),
            Map.entry("hoat-hinh", List.of(
                    "hoat hinh", "anime", "dong hua", "hoat hoa", "naruto", "one piece", "doraemon", "conan", "dragon ball", "isekai", "manga")),
            Map.entry("vien-tuong", List.of(
                    "vien tuong", "sci-fi", "gia tuong", "fantasy", "xuyen khong", "khong gian", "sieu anh hung", "vu tru", "du hanh thoi gian", "he thong", "marvel")),
            Map.entry("co-trang", List.of(
                    "co trang", "kiem hiep", "tien hiep", "tu tien", "cung dau", "vo hiep", "huyen huyen", "hoang cung", "trieu dinh", "trung sinh")),
            Map.entry("tam-ly", List.of(
                    "tam ly", "drama", "chinh kich", "gia dinh")),
            Map.entry("hinh-su", List.of(
                    "hinh su", "crime", "trinh tham", "toi pham", "canh sat", "pha an", "dieu tra", "vu an", "mafia")),
            Map.entry("phieu-luu", List.of(
                    "phieu luu", "adventure", "tham hiem", "sinh ton")),
            Map.entry("vo-thuat", List.of(
                    "vo thuat", "kungfu", "kung fu", "thieu lam", "vinh xuan", "quyen thuat", "vo su")),
            Map.entry("bi-an", List.of(
                    "bi an", "mystery", "giat gan", "thriller")),
            Map.entry("hoc-duong", List.of(
                    "hoc duong", "school", "thanh xuan vuon truong", "thanh xuan", "hoc sinh", "sinh vien", "cap 3", "dai hoc")),
            Map.entry("tai-lieu", List.of(
                    "tai lieu", "documentary", "phong su", "thien nhien", "lich su", "kham pha")),
            Map.entry("khoa-hoc", List.of(
                    "khoa hoc", "science", "vat ly", "cong nghe", "thien van")),
            Map.entry("phim-bo", List.of(
                    "phim bo", "tap", "series", "season")),
            Map.entry("phim-le", List.of(
                    "phim le", "chieu rap"))
    );

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersonaRules(
            boolean autoInferFromHistory,
            List<String> mobileDefaultGenres,
            List<String> desktopDefaultGenres,
            List<String> nightDefaultGenres,
            String customBannerNote
    ) {
        public static PersonaRules defaults() {
            return new PersonaRules(
                    true,
                    List.of("hanh-dong", "hoat-hinh"),
                    List.of("phim-bo", "tinh-cam"),
                    List.of("kinh-di", "hanh-dong"),
                    ""
            );
        }

        public PersonaRules sanitize() {
            PersonaRules d = defaults();
            return new PersonaRules(
                    autoInferFromHistory,
                    cleanGenres(mobileDefaultGenres, d.mobileDefaultGenres()),
                    cleanGenres(desktopDefaultGenres, d.desktopDefaultGenres()),
                    cleanGenres(nightDefaultGenres, d.nightDefaultGenres()),
                    AdminUsersModels.cleanText(customBannerNote, 160, "")
            );
        }
    }

    public record PersonaAnalysis(
            List<String> inferredGenres,
            List<String> effectiveGenres,
            String personalityLabel,
            String source,
            String deviceCategory
    ) {}

    public record RecommendationView(
            List<String> effectiveGenres,
            List<String> inferredGenres,
            String personalityLabel,
            String source,
            String customBannerNote,
            String deviceCategory
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RecommendationInput(
            List<String> recentKeywords,
            List<String> favoriteCategories,
            List<String> historyCategories,
            List<String> recentTitles
    ) {}

    /**
     * Hop nhat thu vien da luu voi tin hieu tam thoi tu trinh duyet (dac biet cho Khach
     * chua dang nhap hoac nguoi dung moi xem/tim kiem gan day).
     */
    public static ViewerLibrary mergeSignals(ViewerLibrary base, RecommendationInput input) {
        if (input == null) {
            return base != null ? base : ViewerLibrary.empty();
        }
        List<Object> favorites = new ArrayList<>(base != null && base.favorites() != null ? base.favorites() : List.of());
        List<Object> history = new ArrayList<>(base != null && base.history() != null ? base.history() : List.of());
        List<Object> searches = new ArrayList<>(base != null && base.searches() != null ? base.searches() : List.of());

        appendSyntheticCategorySnapshots(input.favoriteCategories(), favorites);
        appendSyntheticCategorySnapshots(input.historyCategories(), history);

        if (input.recentTitles() != null) {
            int count = 0;
            for (String title : input.recentTitles()) {
                if (count >= MAX_GUEST_SIGNAL_ITEMS) break;
                if (title != null && !title.isBlank()) {
                    history.add(Map.of("name", title.trim()));
                    count++;
                }
            }
        }
        if (input.recentKeywords() != null) {
            int count = 0;
            for (String kw : input.recentKeywords()) {
                if (count >= MAX_GUEST_SIGNAL_ITEMS) break;
                if (kw != null && !kw.isBlank()) {
                    searches.add(kw.trim());
                    count++;
                }
            }
        }

        return new ViewerLibrary(
                List.copyOf(favorites),
                List.copyOf(history),
                List.copyOf(searches),
                base != null && base.positions() != null ? base.positions() : Map.of(),
                base != null ? base.updatedAt() : null
        );
    }

    private static void appendSyntheticCategorySnapshots(List<String> categories, List<Object> sink) {
        if (categories == null || categories.isEmpty()) return;
        int count = 0;
        for (String raw : categories) {
            if (count >= MAX_GUEST_SIGNAL_ITEMS) break;
            if (raw == null || raw.isBlank()) continue;
            String slug = normalizeSlug(raw);
            if (!slug.isEmpty() && !"phim-18".equals(slug)) {
                sink.add(Map.of("categories", List.of(Map.of("slug", slug))));
                count++;
            }
        }
    }

    public static PersonaAnalysis analyze(
            List<String> adminPreferredGenres,
            String adminPersonalityLabel,
            ViewerLibrary library,
            String deviceLabel,
            PersonaRules rules,
            int localHour
    ) {
        PersonaRules safeRules = (rules != null ? rules : PersonaRules.defaults()).sanitize();
        String deviceCategory = ClientMetaParser.deviceCategoryFromDeviceLabel(deviceLabel);
        List<String> inferred = inferGenresFromLibrary(library);
        List<String> cleanPinned = cleanGenres(adminPreferredGenres, List.of());

        List<String> effective;
        String source;
        if (!cleanPinned.isEmpty()) {
            effective = cleanPinned;
            source = "admin_override";
        } else if (safeRules.autoInferFromHistory() && !inferred.isEmpty()) {
            effective = inferred;
            source = "watch_habits";
        } else if (localHour >= 21 || localHour < 5) {
            effective = safeRules.nightDefaultGenres();
            source = "device_rule";
        } else if ("Mobile".equals(deviceCategory)) {
            effective = safeRules.mobileDefaultGenres();
            source = "device_rule";
        } else {
            effective = safeRules.desktopDefaultGenres();
            source = "device_rule";
        }

        String customLabel = AdminUsersModels.cleanText(adminPersonalityLabel, 80, "");
        String label = !customLabel.isEmpty()
                ? customLabel
                : buildPersonalityLabel(effective, source, deviceCategory, localHour, library);

        return new PersonaAnalysis(inferred, effective, label, source, deviceCategory);
    }

    public static int currentLocalHour() {
        return LocalTime.now().getHour();
    }

    public static List<String> cleanGenres(List<String> raw, List<String> fallback) {
        if (raw == null || raw.isEmpty()) {
            return fallback;
        }
        Set<String> seen = new LinkedHashSet<>();
        for (String item : raw) {
            if (item == null) continue;
            String slug = normalizeSlug(item);
            if (!slug.isEmpty() && !"phim-18".equals(slug)) {
                seen.add(slug);
            }
            if (seen.size() >= MAX_GENRES) break;
        }
        return seen.isEmpty() ? fallback : List.copyOf(seen);
    }

    static List<String> inferGenresFromLibrary(ViewerLibrary library) {
        if (library == null) {
            return List.of();
        }
        Map<String, Integer> scores = new LinkedHashMap<>();
        scoreSnapshots(library.favorites(), 4, scores);
        scoreSnapshots(library.history(), 3, scores);
        scoreSearches(library.searches(), 2, scores);

        if (scores.isEmpty()) {
            return List.of();
        }
        return scores.entrySet().stream()
                .sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                .limit(3)
                .map(Map.Entry::getKey)
                .toList();
    }

    private static void scoreSnapshots(List<Object> items, int baseWeight, Map<String, Integer> scores) {
        if (items == null) return;
        for (Object obj : items) {
            if (!(obj instanceof Map<?, ?> map)) continue;
            boolean matchedCategory = false;
            Object catsObj = map.get("categories");
            if (catsObj instanceof List<?> cats) {
                for (Object c : cats) {
                    if (c instanceof Map<?, ?> catMap) {
                        Object slugObj = catMap.get("slug");
                        String slug = slugObj != null ? normalizeSlug(String.valueOf(slugObj)) : "";
                        if (!slug.isEmpty() && !"phim-18".equals(slug)) {
                            scores.merge(slug, baseWeight, Integer::sum);
                            matchedCategory = true;
                        }
                    }
                }
            }
            if (!matchedCategory) {
                Object typeObj = map.get("type");
                String type = typeObj != null ? normalizeSlug(String.valueOf(typeObj)) : "";
                if ("hoathinh".equals(type) || "hoat-hinh".equals(type)) {
                    scores.merge("hoat-hinh", baseWeight, Integer::sum);
                } else if ("series".equals(type) || "phim-bo".equals(type)) {
                    scores.merge("phim-bo", Math.max(1, baseWeight - 1), Integer::sum);
                } else if ("single".equals(type) || "phim-le".equals(type)) {
                    scores.merge("phim-le", Math.max(1, baseWeight - 1), Integer::sum);
                }
            }
            Object nameObj = map.get("name");
            if (nameObj != null) {
                scoreKeywords(String.valueOf(nameObj), 1, scores);
            }
        }
    }

    private static void scoreSearches(List<Object> searches, int weight, Map<String, Integer> scores) {
        if (searches == null) return;
        for (Object obj : searches) {
            String kw = null;
            if (obj instanceof String s) {
                kw = s;
            } else if (obj instanceof Map<?, ?> map && map.get("keyword") != null) {
                kw = String.valueOf(map.get("keyword"));
            }
            if (kw != null && !kw.isBlank()) {
                scoreKeywords(kw, weight, scores);
            }
        }
    }

    private static void scoreKeywords(String rawText, int weight, Map<String, Integer> scores) {
        String norm = foldAscii(rawText).replaceAll("[^a-z0-9]+", " ").trim();
        if (norm.isEmpty()) return;
        String padded = " " + norm + " ";
        for (Map.Entry<String, List<String>> entry : KEYWORD_HINTS.entrySet()) {
            for (String hint : entry.getValue()) {
                String cleanHint = hint.replaceAll("[^a-z0-9]+", " ").trim();
                if (!cleanHint.isEmpty() && padded.contains(" " + cleanHint + " ")) {
                    scores.merge(entry.getKey(), weight, Integer::sum);
                    break;
                }
            }
        }
    }

    private static String buildPersonalityLabel(
            List<String> effectiveGenres,
            String source,
            String deviceCategory,
            int localHour,
            ViewerLibrary library
    ) {
        List<String> names = new ArrayList<>();
        for (String slug : effectiveGenres) {
            names.add(GENRE_LABELS.getOrDefault(slug, slug));
            if (names.size() >= 2) break;
        }
        String genrePart = names.isEmpty() ? "Đa thể loại" : String.join(" & ", names);
        if (localHour >= 21 || localHour < 5) {
            return "Cày đêm (" + genrePart + ")";
        }
        if ("watch_habits".equals(source) && library != null && library.history() != null && library.history().size() >= 5) {
            return "Gu " + genrePart + " · Hay cày phim";
        }
        if ("admin_override".equals(source)) {
            return "Ưu tiên " + genrePart;
        }
        return "Hợp " + genrePart;
    }

    private static String normalizeSlug(String raw) {
        String ascii = foldAscii(raw).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        return ascii.length() > 40 ? ascii.substring(0, 40) : ascii;
    }

    private static String foldAscii(String raw) {
        if (raw == null) return "";
        String decomposed = Normalizer.normalize(raw.trim().toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        return decomposed
                .replace('\u0111', 'd')
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replaceAll("\\s+", " ")
                .trim();
    }
}
