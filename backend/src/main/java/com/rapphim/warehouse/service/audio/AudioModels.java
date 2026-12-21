package com.rapphim.warehouse.service.audio;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.text.Normalizer;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Mo hinh du lieu cho phan he Sach noi & Truyen Audio cong khai va quan tri.
 */
public final class AudioModels {

    private AudioModels() {}

    public static final String SOURCE_RSS = "rss";
    public static final String SOURCE_ARCHIVE = "archive";

    public static final String CAT_AUDIO_18 = "audio-18";
    public static final String CAT_VAN_HOC_VN = "van-hoc-viet-nam";
    public static final String CAT_VAN_HOC_TG = "van-hoc-the-gioi";
    public static final String CAT_LAM_GIAU = "sach-noi-lam-giau";
    public static final String CAT_PHAT_TRIEN = "phat-trien-ban-than";
    public static final String CAT_NGON_TINH = "truyen-ngon-tinh";
    public static final String CAT_KINH_DI_TRINH_THAM = "truyen-kinh-di-trinh-tham";
    public static final String CAT_KIEM_HIEP = "truyen-kiem-hiep";
    public static final String CAT_DEM_KHUYA = "nghe-truyen-dem-khuya";

    private static final Pattern NON_SLUG = Pattern.compile("[^a-z0-9]+");
    private static final Pattern DIACRITICS = Pattern.compile("\\p{M}+");

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioCategory(
            String id,
            String name,
            String slug,
            String description,
            int order,
            boolean hidden
    ) {
        @JsonCreator
        public static AudioCategory fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("name") String name,
                @JsonProperty("slug") String slug,
                @JsonProperty("description") String description,
                @JsonProperty("order") Integer order,
                @JsonProperty("hidden") Boolean hidden
        ) {
            String cleanName = cleanText(name, 120, "");
            String cleanSlug = toSlug(slug != null && !slug.isBlank() ? slug : (id != null && !id.isBlank() ? id : cleanName));
            String cleanId = (id != null && !id.isBlank()) ? toSlug(id) : cleanSlug;
            return new AudioCategory(
                    cleanId,
                    cleanName.isBlank() ? cleanId : cleanName,
                    cleanSlug.isBlank() ? cleanId : cleanSlug,
                    cleanText(description, 400, ""),
                    order != null ? Math.max(0, order) : 0,
                    Boolean.TRUE.equals(hidden)
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioChannel(
            String id,
            String categoryId,
            String title,
            String author,
            String description,
            String sourceType,
            String feedUrl,
            String coverUrl,
            boolean hidden,
            int order,
            long episodeCountHint,
            String updatedAt,
            boolean featured,
            @JsonInclude(JsonInclude.Include.NON_NULL) AudioEpisode firstEpisode
    ) {
        public AudioChannel(
                String id,
                String categoryId,
                String title,
                String author,
                String description,
                String sourceType,
                String feedUrl,
                String coverUrl,
                boolean hidden,
                int order,
                long episodeCountHint,
                String updatedAt
        ) {
            this(id, categoryId, title, author, description, sourceType, feedUrl, coverUrl,
                    hidden, order, episodeCountHint, updatedAt, false, null);
        }

        public AudioChannel(
                String id,
                String categoryId,
                String title,
                String author,
                String description,
                String sourceType,
                String feedUrl,
                String coverUrl,
                boolean hidden,
                int order,
                long episodeCountHint,
                String updatedAt,
                boolean featured
        ) {
            this(id, categoryId, title, author, description, sourceType, feedUrl, coverUrl,
                    hidden, order, episodeCountHint, updatedAt, featured, null);
        }

        @JsonCreator
        public static AudioChannel fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("categoryId") String categoryId,
                @JsonProperty("title") String title,
                @JsonProperty("author") String author,
                @JsonProperty("description") String description,
                @JsonProperty("sourceType") String sourceType,
                @JsonProperty("feedUrl") String feedUrl,
                @JsonProperty("coverUrl") String coverUrl,
                @JsonProperty("hidden") Boolean hidden,
                @JsonProperty("order") Integer order,
                @JsonProperty("episodeCountHint") Long episodeCountHint,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("featured") Boolean featured,
                @JsonProperty("firstEpisode") AudioEpisode firstEpisode
        ) {
            String cleanTitle = cleanText(title, 180, "");
            String cleanId = (id != null && !id.isBlank()) ? toSlug(id) : toSlug(cleanTitle);
            return new AudioChannel(
                    cleanId,
                    cleanText(categoryId, 80, ""),
                    cleanTitle,
                    cleanText(author, 120, ""),
                    cleanText(description, 800, ""),
                    normalizeSourceType(sourceType),
                    cleanText(feedUrl, 600, ""),
                    cleanText(coverUrl, 600, ""),
                    Boolean.TRUE.equals(hidden),
                    order != null ? Math.max(0, order) : 0,
                    episodeCountHint != null ? Math.max(0L, episodeCountHint) : 0L,
                    cleanText(updatedAt, 64, ""),
                    Boolean.TRUE.equals(featured),
                    firstEpisode
            );
        }

        public AudioChannel withFirstEpisode(AudioEpisode nextFirstEpisode) {
            return new AudioChannel(
                    id, categoryId, title, author, description, sourceType, feedUrl, coverUrl,
                    hidden, order, episodeCountHint, updatedAt, featured, nextFirstEpisode
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioEpisode(
            String id,
            String channelId,
            String title,
            String description,
            String audioUrl,
            String duration,
            String publishedAt,
            String coverUrl,
            String channelTitle,
            String categoryId,
            long playCount,
            boolean explicit
    ) {
        public AudioEpisode(
                String id,
                String channelId,
                String title,
                String description,
                String audioUrl,
                String duration,
                String publishedAt,
                String coverUrl
        ) {
            this(id, channelId, title, description, audioUrl, duration, publishedAt, coverUrl, "", "", 0L, false);
        }

        public AudioEpisode(
                String id,
                String channelId,
                String title,
                String description,
                String audioUrl,
                String duration,
                String publishedAt,
                String coverUrl,
                String channelTitle,
                String categoryId
        ) {
            this(id, channelId, title, description, audioUrl, duration, publishedAt, coverUrl,
                    channelTitle, categoryId, 0L, false);
        }

        @JsonCreator
        public static AudioEpisode fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("channelId") String channelId,
                @JsonProperty("title") String title,
                @JsonProperty("description") String description,
                @JsonProperty("audioUrl") String audioUrl,
                @JsonProperty("duration") String duration,
                @JsonProperty("publishedAt") String publishedAt,
                @JsonProperty("coverUrl") String coverUrl,
                @JsonProperty("channelTitle") String channelTitle,
                @JsonProperty("categoryId") String categoryId,
                @JsonProperty("playCount") Long playCount,
                @JsonProperty("explicit") Boolean explicit
        ) {
            return new AudioEpisode(
                    cleanText(id, 64, ""),
                    cleanText(channelId, 80, ""),
                    cleanText(title, 200, ""),
                    cleanText(description, 600, ""),
                    cleanText(audioUrl, 1000, ""),
                    cleanText(duration, 32, ""),
                    cleanText(publishedAt, 64, ""),
                    cleanText(coverUrl, 600, ""),
                    cleanText(channelTitle, 180, ""),
                    cleanText(categoryId, 80, ""),
                    playCount != null ? Math.max(0L, playCount) : 0L,
                    Boolean.TRUE.equals(explicit)
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioConfig(
            boolean enabled,
            String heroTitle,
            String heroSubtitle
    ) {
        public static AudioConfig defaults() {
            return new AudioConfig(
                    true,
                    "Sách Nói & Truyện Audio",
                    "Tuyển chọn sách nói kinh doanh, văn học Việt Nam & thế giới, truyện audio và Audio 18+ chọn lọc."
            );
        }

        @JsonCreator
        public static AudioConfig fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("heroTitle") String heroTitle,
                @JsonProperty("heroSubtitle") String heroSubtitle
        ) {
            AudioConfig def = defaults();
            return new AudioConfig(
                    enabled != null ? enabled : def.enabled(),
                    cleanText(heroTitle, 160, def.heroTitle()),
                    cleanText(heroSubtitle, 400, def.heroSubtitle())
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioPersistedState(
            AudioConfig config,
            List<AudioCategory> categories,
            List<AudioChannel> channels,
            List<String> hiddenEpisodeIds,
            String lastSyncedAt
    ) {
        public AudioPersistedState {
            config = config != null ? config : AudioConfig.defaults();
            categories = categories != null ? List.copyOf(categories) : List.of();
            channels = channels != null ? List.copyOf(channels) : List.of();
            hiddenEpisodeIds = sanitizeStringList(hiddenEpisodeIds);
            lastSyncedAt = cleanText(lastSyncedAt, 64, "");
        }

        public AudioPersistedState(
                AudioConfig config,
                List<AudioCategory> categories,
                List<AudioChannel> channels,
                List<String> hiddenEpisodeIds
        ) {
            this(config, categories, channels, hiddenEpisodeIds, "");
        }

        @JsonCreator
        public static AudioPersistedState fromJson(
                @JsonProperty("config") AudioConfig config,
                @JsonProperty("categories") List<AudioCategory> categories,
                @JsonProperty("channels") List<AudioChannel> channels,
                @JsonProperty("hiddenEpisodeIds") List<String> hiddenEpisodeIds,
                @JsonProperty("lastSyncedAt") String lastSyncedAt
        ) {
            return new AudioPersistedState(config, categories, channels, hiddenEpisodeIds, lastSyncedAt);
        }

        public static List<AudioCategory> defaultCategories() {
            return List.of(
                    new AudioCategory(CAT_AUDIO_18, "Audio 18+", CAT_AUDIO_18,
                            "Truyện audio 18+ và nội dung dán nhãn trưởng thành (chỉ nhận nội dung 18+ thật).", 1, true),
                    new AudioCategory(CAT_VAN_HOC_VN, "Audio Văn học Việt Nam", CAT_VAN_HOC_VN,
                            "Tác phẩm văn học Việt Nam kinh điển, truyện ngắn và tiểu thuyết chọn lọc.", 2, false),
                    new AudioCategory(CAT_VAN_HOC_TG, "Văn học Thế giới / Kinh điển", CAT_VAN_HOC_TG,
                            "Tuyển tập văn học kinh điển thế giới và kho sách nói LibriVox.", 3, false),
                    new AudioCategory(CAT_LAM_GIAU, "Sách nói Làm giàu & Kinh doanh", CAT_LAM_GIAU,
                            "Tư duy tài chính, quản trị doanh nghiệp và khởi nghiệp thực chiến.", 4, false),
                    new AudioCategory(CAT_PHAT_TRIEN, "Phát triển bản thân", CAT_PHAT_TRIEN,
                            "Kỹ năng sống, thói quen hiệu quả, tâm lý học và học tập suốt đời.", 5, false),
                    new AudioCategory(CAT_NGON_TINH, "Truyện Ngôn tình & Tâm lý", CAT_NGON_TINH,
                            "Truyện ngôn tình, tình cảm lãng mạn và tâm lý xã hội nhiều tập.", 6, false),
                    new AudioCategory(CAT_KINH_DI_TRINH_THAM, "Truyện Trinh thám & Kinh dị", CAT_KINH_DI_TRINH_THAM,
                            "Truyện trinh thám, phá án, linh dị và kinh dị kỳ bí.", 7, false),
                    new AudioCategory(CAT_KIEM_HIEP, "Truyện Kiếm hiệp & Tiên hiệp", CAT_KIEM_HIEP,
                            "Truyện kiếm hiệp, tiên hiệp và huyền huyễn dài tập.", 8, false),
                    new AudioCategory(CAT_DEM_KHUYA, "Nghe truyện đêm khuya", CAT_DEM_KHUYA,
                            "Chương trình đọc truyện đêm khuya VOV, Đài Hà Nội và lưu trữ kinh điển.", 9, false)
            );
        }

        public static AudioPersistedState defaults() {
            String now = Instant.now().toString();
            List<AudioCategory> defaultCategories = defaultCategories();

            List<AudioChannel> defaultChannels = List.of(
                    ch("fonos-thu-vien-sach-noi", CAT_PHAT_TRIEN, "Thư Viện Sách Nói", "Fonos",
                            "Tuyển tập tóm tắt và giới thiệu sách nói chất lượng cao từ Fonos.",
                            SOURCE_RSS, "https://feeds.transistor.fm/thu-vien-sach-noi-fonos", "", 1, now, true),
                    ch("fonos-phat-trien-ban-than", CAT_PHAT_TRIEN, "Phát Triển Bản Thân", "Fonos",
                            "Các đầu sách truyền cảm hứng và rèn luyện năng lực cá nhân.",
                            SOURCE_RSS, "https://feeds.transistor.fm/phat-tri-n-b-n-than", "", 2, now, false),
                    ch("sach-noi-kinh-doanh", CAT_LAM_GIAU, "Sách Nói Kinh Doanh", "Business Audiobook",
                            "Tổng hợp sách nói kinh doanh, đầu tư và tư duy làm giàu.",
                            SOURCE_RSS, "https://anchor.fm/s/67f14638/podcast/rss", "", 3, now, true),
                    ch("khoi-nghiep-kinh-doanh", CAT_LAM_GIAU, "Khởi Nghiệp & Kinh Doanh", "Lê Mạnh Tuân",
                            "Chia sẻ kinh nghiệm khởi nghiệp, vận hành và mở rộng mô hình kinh doanh.",
                            SOURCE_RSS, "https://anchor.fm/s/40b0742c/podcast/rss", "", 4, now, false),
                    ch("nghe-thuat-kinh-doanh-nhat-ban", CAT_LAM_GIAU, "Nghệ Thuật Kinh Doanh Nhật Bản", "Fosllea",
                            "Triết lý quản trị, Kaizen và tinh thần thương nhân Nhật Bản.",
                            SOURCE_RSS, "https://anchor.fm/s/45fca810/podcast/rss", "", 5, now, false),
                    ch("sach-hay-nen-doc", CAT_PHAT_TRIEN, "Sách Hay Nên Đọc", "Sách Hay Nên Đọc",
                            "Những cuốn sách giá trị giúp mở rộng góc nhìn và nâng cao tri thức.",
                            SOURCE_RSS, "https://anchor.fm/s/116ebff0c/podcast/rss", "", 6, now, false),
                    ch("review-sach-hay", CAT_PHAT_TRIEN, "Review Sách Hay", "Review Sách Hay",
                            "Đánh giá, đúc kết ý chính các cuốn sách nổi bật nhiều lĩnh vực.",
                            SOURCE_RSS, "https://anchor.fm/s/e670d988/podcast/rss", "", 7, now, false),
                    ch("dai-ha-noi-nghe-truyen-dem-khuya", CAT_DEM_KHUYA, "Đài Hà Nội | Nghe truyện đêm khuya",
                            "Đài Phát thanh Truyền hình Hà Nội",
                            "Tuyển tập truyện ngắn văn học phát sóng đêm khuya trên Đài Hà Nội.",
                            SOURCE_RSS, "https://anchor.fm/s/e75b3a50/podcast/rss", "", 8, now, true),
                    ch("vov-live-nghe-truyen-dem-khuya", CAT_DEM_KHUYA, "VOV Live | Nghe truyện đêm khuya", "VOV Live",
                            "Giọng đọc truyện đêm khuya quen thuộc của Đài Tiếng nói Việt Nam.",
                            SOURCE_RSS, "https://anchor.fm/s/1177db9b0/podcast/rss", "", 9, now, true),
                    ch("truyen-audio-suu-tam", CAT_NGON_TINH, "Truyện Audio Sưu Tầm", "Truyện Audio Sưu Tầm",
                            "Tuyển tập nhiều bộ truyện audio hấp dẫn được đọc truyền cảm.",
                            SOURCE_RSS, "https://anchor.fm/s/ccc8a36c/podcast/rss", "", 10, now, false),
                    ch("co-chan-nhan-audio", CAT_KIEM_HIEP, "Cổ Chân Nhân Audio", "Cổ Chân Nhân",
                            "Bộ truyện huyền huyễn Cổ Chân Nhân bản audio đầy đủ các chương.",
                            SOURCE_RSS, "https://anchor.fm/s/10a478c30/podcast/rss", "", 11, now, true),
                    ch("mao-son-troc-quy-nhan-audio", CAT_KINH_DI_TRINH_THAM, "Mao Sơn Tróc Quỷ Nhân Audio",
                            "Mao Sơn Tróc Quỷ Nhân",
                            "Truyện linh dị kỳ bí Mao Sơn Tróc Quỷ Nhân qua giọng đọc audio.",
                            SOURCE_RSS, "https://anchor.fm/s/7785fa08/podcast/rss", "", 12, now, false),
                    ch("ma-thoi-den-audio", CAT_KINH_DI_TRINH_THAM, "Ma Thổi Đèn Audio", "Ma Thổi Đèn",
                            "Hành trình trộm mộ phiêu lưu kinh điển Ma Thổi Đèn bản audio.",
                            SOURCE_RSS, "https://anchor.fm/s/10a480b24/podcast/rss", "", 13, now, false),
                    ch("truyendemkhuyavov2020", CAT_DEM_KHUYA, "Truyện Đêm Khuya VOV Archive",
                            "Đài Tiếng Nói Việt Nam (VOV)",
                            "Kho lưu trữ các số Đọc truyện đêm khuya VOV năm 2020 trên Internet Archive.",
                            SOURCE_ARCHIVE, "truyendemkhuyavov2020",
                            "https://archive.org/services/img/truyendemkhuyavov2020", 14, now, false),
                    ch("sach-noi-chat-luong-cao", CAT_PHAT_TRIEN, "Sách Nói Chất Lượng Cao", "Sách Nói Chất Lượng Cao",
                            "Kho sách nói chọn lọc về tâm lý, kỹ năng sống, lịch sử và tri thức tổng hợp.",
                            SOURCE_RSS, "https://anchor.fm/s/4fc2edb4/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts122/v4/00/91/1a/00911afa-31dc-8606-5a07-7293b6f41e77/mza_13957892149825781491.jpg/600x600bb.jpg",
                            15, now, false),
                    ch("pham-thanh-long-radio", CAT_LAM_GIAU, "Phạm Thành Long Radio", "Phạm Thành Long",
                            "Phát triển kinh doanh, xây dựng đội nhóm và phát triển con người thực chiến.",
                            SOURCE_RSS, "https://radio.long.vn/feed.xml",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts114/v4/6a/fe/0e/6afe0ee6-c96c-f9a7-a375-155e7947ff47/mza_13996206825175428417.jpg/600x600bb.jpg",
                            16, now, false),
                    ch("top-kinh-doanh", CAT_LAM_GIAU, "Top Kinh Doanh", "Top Kinh Doanh",
                            "Chiến lược quản trị, bán hàng và tư duy doanh nhân hiện đại.",
                            SOURCE_RSS, "https://anchor.fm/s/67194238/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts125/v4/f1/84/50/f18450f0-bfa8-6907-aeeb-d7937a046517/mza_12878224956747599262.jpg/600x600bb.jpg",
                            17, now, false),
                    ch("9-phut-kinh-doanh-dot-pha", CAT_LAM_GIAU, "9 Phút Kinh Doanh Đột Phá", "Kinh Doanh Đột Phá",
                            "Bài học ngắn gọn về marketing, tài chính và tăng trưởng doanh thu.",
                            SOURCE_RSS, "https://anchor.fm/s/5ad8db78/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts115/v4/12/92/57/12925775-0cf9-7d06-d9e2-dedb029dac0e/mza_16032451566499763999.jpg/600x600bb.jpg",
                            18, now, false),
                    ch("tai-chinh-kinh-doanh", CAT_LAM_GIAU, "Tài Chính & Kinh Doanh", "Tài Chính Kinh Doanh",
                            "Phân tích tài chính cá nhân, đầu tư và kinh tế vĩ mô dễ hiểu.",
                            SOURCE_RSS, "https://anchor.fm/s/6a069144/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts115/v4/c9/b4/8b/c9b48b24-cd0a-4682-9888-0c69686a6ecd/mza_4587360825708001018.jpg/600x600bb.jpg",
                            19, now, false),
                    ch("de-che-kinh-doanh-chau-a", CAT_LAM_GIAU, "Đế Chế - Kinh Doanh Tại Châu Á", "Đế Chế Kinh Doanh",
                            "Câu chuyện gây dựng các tập đoàn và thương hiệu lớn tại châu Á.",
                            SOURCE_RSS, "https://anchor.fm/s/e4d0093c/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/13/11/31/13113180-ffa6-6399-b279-bfd3b8911d1b/mza_3905200841226778127.jpg/600x600bb.jpg",
                            20, now, false),
                    ch("sach-noi-lich-su", CAT_PHAT_TRIEN, "Sách Nói Lịch Sử", "Sách Nói Lịch Sử",
                            "Khám phá lịch sử Việt Nam và thế giới qua giọng đọc truyền cảm.",
                            SOURCE_RSS, "https://anchor.fm/s/112560fb4/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/21/df/9f/21df9ffd-0b17-d3a4-e9a2-36d993ecf8ee/mza_6034884050588877815.jpg/600x600bb.jpg",
                            21, now, false),
                    ch("sach-noi-moi-ngay", CAT_PHAT_TRIEN, "Sách Nói Mỗi Ngày", "Sách Nói Mỗi Ngày",
                            "Đúc kết sách hay giúp rèn luyện tư duy và thói quen tích cực mỗi ngày.",
                            SOURCE_RSS, "https://anchor.fm/s/5ea3402c/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts115/v4/ba/9f/1a/ba9f1a1d-6bfb-530b-6303-66ee884d0b51/mza_16803850575201838309.jpg/600x600bb.jpg",
                            22, now, false),
                    ch("dnh-audio-phat-trien-ban-than", CAT_PHAT_TRIEN, "DNH - Audio Phát Triển Bản Thân", "DNH Audio",
                            "Chia sẻ bài học phát triển bản thân, giao tiếp và quản trị cảm xúc.",
                            SOURCE_RSS, "https://anchor.fm/s/42f0b6d4/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts114/v4/28/f0/dd/28f0dd7b-0520-bfa6-eed3-9a50f8c04b06/mza_4921528335587476409.jpg/600x600bb.jpg",
                            23, now, false),
                    ch("tu-chan-lieu-thien-quan-audio", CAT_KIEM_HIEP, "Tu Chân Liêu Thiên Quần Audio",
                            "Tu Chân Liêu Thiên Quần",
                            "Truyện audio tiên hiệp hài hước Tu Chân Liêu Thiên Quần.",
                            SOURCE_RSS, "https://anchor.fm/s/10a3d48d8/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/7b/f3/04/7bf304c8-b2c5-a23d-ac3e-db9687582704/mza_16117432866602154488.jpg/600x600bb.jpg",
                            24, now, false),
                    ch("trung-sinh-chi-toi-cuong-kiem-than", CAT_KIEM_HIEP,
                            "Trùng Sinh Chi Tối Cường Kiếm Thần Audio", "Tối Cường Kiếm Thần",
                            "Truyện audio huyền huyễn, kiếm hiệp kỳ ảo nhiều tập.",
                            SOURCE_RSS, "https://anchor.fm/s/10a3d8884/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/f5/a0/74/f5a07491-be14-f07b-b17b-82671036eb92/mza_8290756425505269144.jpg/600x600bb.jpg",
                            25, now, false),
                    ch("doc-truyen-kinh-dien-dem-khuya", CAT_VAN_HOC_VN, "Đọc Truyện Kinh Điển Đêm Khuya",
                            "Đọc Truyện Kinh Điển",
                            "Tuyển chọn truyện ngắn văn học kinh điển đọc chậm rãi trước giờ ngủ.",
                            SOURCE_RSS, "https://anchor.fm/s/17a0e7ec/podcast/rss",
                            "https://is1-ssl.mzstatic.com/image/thumb/Podcasts116/v4/ba/8e/34/ba8e3477-24f8-1952-5c14-0acfba062ad2/mza_17737587195522816825.jpg/600x600bb.jpg",
                            26, now, true),
                    ch("doctruyendemkhuyavov", CAT_DEM_KHUYA, "Đọc Truyện Đêm Khuya VOV Archive (Cập nhật)",
                            "Đài Tiếng Nói Việt Nam (VOV)",
                            "Lưu trữ mở rộng các tập Đọc truyện đêm khuya VOV trên Internet Archive.",
                            SOURCE_ARCHIVE, "doctruyendemkhuyavov",
                            "https://archive.org/services/img/doctruyendemkhuyavov", 27, now, false),
                    ch("librivox-count-of-monte-cristo", CAT_VAN_HOC_TG, "The Count of Monte Cristo (LibriVox)",
                            "Alexandre Dumas",
                            "Bá tước Monte Cristo - tiểu thuyết phiêu lưu kinh điển thế giới bản LibriVox.",
                            SOURCE_RSS, "https://librivox.org/rss/1414", "", 28, now, true),
                    ch("librivox-pride-and-prejudice", CAT_VAN_HOC_TG, "Pride and Prejudice (LibriVox)",
                            "Jane Austen",
                            "Kiêu hãnh và Định kiến - tác phẩm văn học Anh kinh điển bản LibriVox.",
                            SOURCE_RSS, "https://librivox.org/rss/65", "", 29, now, false),
                    ch("librivox-sherlock-holmes", CAT_KINH_DI_TRINH_THAM, "The Adventures of Sherlock Holmes (LibriVox)",
                            "Arthur Conan Doyle",
                            "Tuyển tập truyện trinh thám kinh điển Sherlock Holmes bản LibriVox.",
                            SOURCE_RSS, "https://librivox.org/rss/45", "", 30, now, false)
            );

            return new AudioPersistedState(AudioConfig.defaults(), defaultCategories, defaultChannels, List.of(), "");
        }

        private static AudioChannel ch(
                String id,
                String categoryId,
                String title,
                String author,
                String description,
                String sourceType,
                String feedUrl,
                String coverUrl,
                int order,
                String updatedAt,
                boolean featured
        ) {
            return new AudioChannel(id, categoryId, title, author, description, sourceType,
                    feedUrl, coverUrl, false, order, 0L, updatedAt, featured);
        }
    }

    public record AudioDiscoverItem(
            String title,
            String author,
            String sourceType,
            String feedUrl,
            String coverUrl,
            int episodeCount,
            String genre,
            boolean explicit
    ) {
        public AudioDiscoverItem(
                String title,
                String author,
                String sourceType,
                String feedUrl,
                String coverUrl,
                int episodeCount,
                String genre
        ) {
            this(title, author, sourceType, feedUrl, coverUrl, episodeCount, genre, false);
        }
    }

    public record AudioHubResponse(
            AudioConfig config,
            List<AudioCategory> categories,
            List<AudioChannel> channels,
            List<AudioEpisode> latestPreview,
            List<AudioEpisode> popularEpisodes,
            long totalUniqueEpisodes,
            String lastSyncedAt
    ) {
        public AudioHubResponse(
                AudioConfig config,
                List<AudioCategory> categories,
                List<AudioChannel> channels,
                List<AudioEpisode> latestPreview
        ) {
            this(config, categories, channels, latestPreview, List.of(), 0L, "");
        }

        public AudioHubResponse(
                AudioConfig config,
                List<AudioCategory> categories,
                List<AudioChannel> channels,
                List<AudioEpisode> latestPreview,
                long totalUniqueEpisodes,
                String lastSyncedAt
        ) {
            this(config, categories, channels, latestPreview, List.of(), totalUniqueEpisodes, lastSyncedAt);
        }
    }

    public record AudioChannelDetailResponse(
            AudioChannel channel,
            AudioCategory category,
            List<AudioEpisode> episodes,
            int total
    ) {}

    public record AudioEpisodesPageResponse(
            List<AudioEpisode> items,
            int page,
            int limit,
            long total,
            int totalPages,
            long totalUniqueEpisodes,
            String lastSyncedAt
    ) {}

    public record AudioPlayResponse(
            String id,
            long playCount
    ) {}

    public record AudioSyncSummary(
            int totalChannels,
            int syncedChannels,
            int failedChannels,
            long totalUniqueEpisodes,
            String lastSyncedAt,
            int updatedCovers
    ) {}

    public record AudioAdminBundle(
            AudioConfig config,
            List<AudioCategory> categories,
            List<AudioChannel> channels,
            List<String> hiddenEpisodeIds,
            long totalUniqueEpisodes,
            String lastSyncedAt
    ) {
        public AudioAdminBundle(
                AudioConfig config,
                List<AudioCategory> categories,
                List<AudioChannel> channels,
                List<String> hiddenEpisodeIds
        ) {
            this(config, categories, channels, hiddenEpisodeIds, 0L, "");
        }
    }

    public record AudioAdminChannelEpisodes(
            AudioChannel channel,
            List<AudioEpisode> episodes,
            List<String> hiddenEpisodeIds
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioChannelPatchInput(
            Boolean hidden,
            Integer order,
            String categoryId,
            String title,
            String author,
            String description,
            String coverUrl,
            String feedUrl,
            String sourceType,
            Boolean featured
    ) {
        public AudioChannelPatchInput(
                Boolean hidden,
                Integer order,
                String categoryId,
                String title,
                String author,
                String description,
                String coverUrl,
                String feedUrl,
                String sourceType
        ) {
            this(hidden, order, categoryId, title, author, description, coverUrl, feedUrl, sourceType, null);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AudioEpisodeVisibilityInput(
            String episodeId,
            Boolean hidden
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedAudioCatalog(
            String savedAt,
            Map<String, List<AudioEpisode>> episodesByChannel
    ) {
        public PersistedAudioCatalog {
            savedAt = cleanText(savedAt, 64, "");
            episodesByChannel = episodesByChannel != null ? episodesByChannel : Map.of();
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedAudioViews(
            Map<String, Long> episodePlays,
            Map<String, Long> channelPlays
    ) {
        public PersistedAudioViews {
            episodePlays = episodePlays != null ? episodePlays : Map.of();
            channelPlays = channelPlays != null ? channelPlays : Map.of();
        }
    }

    public static String normalizeSourceType(String raw) {
        if (raw != null && SOURCE_ARCHIVE.equalsIgnoreCase(raw.trim())) {
            return SOURCE_ARCHIVE;
        }
        return SOURCE_RSS;
    }

    public static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return fallback;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    public static String toSlug(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String normalized = Normalizer.normalize(raw.trim(), Normalizer.Form.NFD);
        normalized = DIACRITICS.matcher(normalized).replaceAll("");
        normalized = normalized.replace('đ', 'd').replace('Đ', 'd');
        String lower = normalized.toLowerCase(Locale.ROOT);
        String slug = NON_SLUG.matcher(lower).replaceAll("-");
        slug = slug.replaceAll("^-+|-+$", "");
        if (slug.length() > 80) {
            slug = slug.substring(0, 80).replaceAll("-+$", "");
        }
        return slug;
    }

    private static List<String> sanitizeStringList(List<String> items) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        Set<String> clean = new LinkedHashSet<>();
        for (String item : items) {
            if (item != null && !item.isBlank()) {
                clean.add(item.trim());
            }
        }
        return Collections.unmodifiableList(List.copyOf(clean));
    }
}
