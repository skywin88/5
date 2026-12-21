"use client";

import { createElement, type CSSProperties, type ReactNode } from "react";

export type MemeStickerCategoryId =
  | "pepe"
  | "cat"
  | "doge"
  | "anime"
  | "cinema"
  | "viet_meme";

export type StickerArchetype = "pepe" | "cat" | "doge" | "anime" | "cinema" | "viet";

export type StickerExpression =
  | "happy"
  | "cry"
  | "angry"
  | "shock"
  | "smug"
  | "pray"
  | "sad"
  | "love"
  | "clown"
  | "cool"
  | "blank"
  | "sweat"
  | "bonk"
  | "wink"
  | "scream"
  | "sleep"
  | "dizzy"
  | "sus";

export type StickerProp =
  | "none"
  | "knife"
  | "ban"
  | "popcorn"
  | "crown"
  | "sunglasses"
  | "tea"
  | "fire"
  | "heart"
  | "clown_wig"
  | "halo"
  | "thumbs_up"
  | "bonk_bat"
  | "ticket"
  | "oscar"
  | "megaphone"
  | "tear_stream"
  | "question"
  | "exclamation"
  | "sparkle"
  | "mic"
  | "camera"
  | "clapper"
  | "star"
  | "ghost"
  | "money"
  | "coffee"
  | "pillow"
  | "hammer"
  | "leaf";

export interface MemeStickerCategory {
  id: MemeStickerCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  representativeId: string;
}

export interface MemeSticker {
  id: string;
  code: string;
  label: string;
  category: MemeStickerCategoryId;
  archetype: StickerArchetype;
  expression: StickerExpression;
  prop: StickerProp;
  caption?: string;
  bg: string;
  accent: string;
  keywords: string[];
  searchBlob: string;
}

type RawStickerTuple = readonly [
  id: string,
  label: string,
  expression: StickerExpression,
  prop: StickerProp,
  caption: string,
  accent: string,
  keywords: string,
];

export const MEME_STICKER_CATEGORIES: readonly MemeStickerCategory[] = [
  {
    id: "pepe",
    label: "Ếch Pepe",
    shortLabel: "Pepe",
    description: "Bộ sưu tập Pepe kinh điển đủ mọi sắc thái",
    representativeId: "pepe_pray",
  },
  {
    id: "cat",
    label: "Mèo Meme",
    shortLabel: "Mèo",
    description: "Hoàng thượng meme từ Pop Cat tới Banana Cat",
    representativeId: "cat_pop",
  },
  {
    id: "doge",
    label: "Doge & Cheems",
    shortLabel: "Doge",
    description: "Shiba hài hước, gậy Bonk và Much Wow",
    representativeId: "doge_bonk",
  },
  {
    id: "anime",
    label: "Anime Vibe",
    shortLabel: "Anime",
    description: "Biểu cảm Chibi Nani, Sugoi, Ayaya siêu cưng",
    representativeId: "anime_nani",
  },
  {
    id: "cinema",
    label: "VuaPhim & Rạp",
    shortLabel: "Rạp phim",
    description: "Phản ứng cày phim, bắp nước và Tuyệt đối điện ảnh",
    representativeId: "cinema_absolute",
  },
  {
    id: "viet_meme",
    label: "Việt Meme",
    shortLabel: "Việt Meme",
    description: "Ngôn ngữ mạng Việt Nam mặn mòi bắt trend",
    representativeId: "viet_ao_that_day",
  },
];

const PEPE_RAW: readonly RawStickerTuple[] = [
  ["pepe_pray", "Pepe Cầu Nguyện", "pray", "halo", "PRAY", "#fde047", "cau nguyen pray amen may man"],
  ["pepe_knife", "Pepe Cầm Dao", "angry", "knife", "CHÉM", "#ef4444", "cam dao chem doa nat"],
  ["pepe_ban", "Pepe Cấm Cửa", "angry", "ban", "BAN", "#dc2626", "ban cam khoa mom"],
  ["pepe_clown", "Pepe Chú Hề", "clown", "clown_wig", "HỀ", "#f97316", "chu he clown ngu ngoc"],
  ["pepe_cry", "Pepe Khóc Lóc", "cry", "tear_stream", "HUHU", "#38bdf8", "khoc buon huhu cry"],
  ["pepe_sip", "Pepe Nhấp Trà", "smug", "tea", "HÓNG", "#34d399", "uong tra hong bien sip tea"],
  ["pepe_fine", "Pepe Ổn Áp", "sweat", "fire", "ỔN", "#fb923c", "this is fine on ap chay nha"],
  ["pepe_yes", "Pepe Gật Đầu", "happy", "thumbs_up", "CHUẨN", "#22c55e", "yes dong y chuan ok"],
  ["pepe_no", "Pepe Từ Chối", "blank", "ban", "KHÔNG", "#ef4444", "no khong tu choi"],
  ["pepe_cool", "Pepe Kính Râm", "cool", "sunglasses", "CHILL", "#a855f7", "ngau kinh ram chill cool"],
  ["pepe_cozy", "Pepe Cuộn Chăn", "sleep", "pillow", "ẤM", "#60a5fa", "cozy am ap cuon chan ngu"],
  ["pepe_shock", "Pepe Sốc Nặng", "shock", "exclamation", "SỐC", "#facc15", "shock soc hoang hon"],
  ["pepe_sweat", "Pepe Toát Mồ Hôi", "sweat", "none", "RUN", "#38bdf8", "toat mo hoi lo lang sweat"],
  ["pepe_king", "Pepe Quốc Vương", "smug", "crown", "KING", "#eab308", "vua king crown quy toc"],
  ["pepe_love", "Pepe Bắn Tim", "love", "heart", "YÊU", "#fb7185", "love yeu tim heart"],
  ["pepe_wink", "Pepe Nháy Mắt", "wink", "sparkle", "HEHE", "#4ade80", "nhay mat wink tinh nghich"],
  ["pepe_sus", "Pepe Nghi Ngờ", "sus", "question", "SUS", "#f59e0b", "nghi ngo sus tham do"],
  ["pepe_dizzy", "Pepe Chóng Mặt", "dizzy", "none", "LÚ", "#c084fc", "chong mat lu lan dizzy"],
  ["pepe_scream", "Pepe Gào Thét", "scream", "exclamation", "ÁÁÁ", "#f43f5e", "gao thet la het scream"],
  ["pepe_popcorn", "Pepe Ăn Bắp", "happy", "popcorn", "HÓNG", "#fbbf24", "an bap xem drama popcorn"],
  ["pepe_money", "Pepe Đại Gia", "smug", "money", "GIÀU", "#10b981", "tien dai gia giau sang money"],
  ["pepe_coffee", "Pepe Cà Phê Sáng", "blank", "coffee", "TỈNH", "#d97706", "ca phe sang tinh tao coffee"],
  ["pepe_hammer", "Pepe Búa Tạ", "angry", "hammer", "GÕ", "#ef4444", "bua ta go dau ban hammer"],
  ["pepe_ghost", "Pepe Hồn Ma", "shock", "ghost", "MA", "#94a3b8", "hon ma bay mau ghost"],
  ["pepe_star", "Pepe Tỏa Sáng", "happy", "star", "VIP", "#facc15", "toa sang ngoi sao star"],
  ["pepe_mic", "Pepe Hát Hò", "happy", "mic", "HÁT", "#ec4899", "hat kara mic ca si"],
  ["pepe_camera", "Pepe Chụp Lén", "sus", "camera", "TÁCH", "#38bdf8", "chup len bang chung camera"],
  ["pepe_sad", "Pepe Thất Tình", "sad", "tear_stream", "BUỒN", "#60a5fa", "buon ba that tinh sad"],
  ["pepe_smug", "Pepe Đắc Ý", "smug", "none", "HÊHÊ", "#22c55e", "dac y khinh bi smug"],
  ["pepe_fire", "Pepe Cháy Phố", "cool", "fire", "CHÁY", "#f97316", "chay qua dinh fire lit"],
  ["pepe_halo", "Pepe Thiên Thần", "pray", "halo", "NGOAN", "#fef08a", "thien than ngoan hien halo"],
  ["pepe_mega", "Pepe Loa Phường", "scream", "megaphone", "LOA", "#ef4444", "loa phuong thong bao megaphone"],
  ["pepe_sleep", "Pepe Ngủ Gật", "sleep", "pillow", "ZZZ", "#818cf8", "ngu gat buon ngu sleep"],
  ["pepe_bonk", "Pepe Bị Gõ", "bonk", "bonk_bat", "BONK", "#f59e0b", "bi go bonk dau"],
  ["pepe_leaf", "Pepe Thư Giãn", "happy", "leaf", "CHILL", "#4ade80", "thu gian thien nhien leaf"],
  ["pepe_sparkle", "Pepe Lấp Lánh", "love", "sparkle", "XINH", "#f472b6", "lap lanh toa sang sparkle"],
  ["pepe_clapper", "Pepe Đạo Diễn", "cool", "clapper", "CUT", "#a855f7", "dao dien quay phim clapper"],
  ["pepe_ticket", "Pepe Vé VIP", "happy", "ticket", "VÉ", "#eab308", "ve xem phim vip ticket"],
  ["pepe_oscar", "Pepe Đoạt Cúp", "happy", "oscar", "CUP", "#facc15", "giai thuong oscar chien thang"],
  ["pepe_question", "Pepe Hỏi Chấm", "blank", "question", "HẢ?", "#38bdf8", "hoi cham thac mac question"],
];

const CAT_RAW: readonly RawStickerTuple[] = [
  ["cat_pop", "Mèo Pop Cat", "shock", "none", "POP", "#f472b6", "pop cat ha mom meo"],
  ["cat_cry_thumb", "Mèo Khóc Giơ Ngón", "cry", "thumbs_up", "ỔN MÀ", "#38bdf8", "meo khoc gio ngon cai ok"],
  ["cat_smudge", "Mèo Bàn Ăn Smudge", "angry", "none", "HỨ", "#e2e8f0", "smudge cat ban an cao nhau"],
  ["cat_huh", "Mèo Hả Gì Cơ", "blank", "question", "HUH?", "#fbbf24", "huh cat meo ngao ngo"],
  ["cat_banana", "Mèo Chuối Khóc", "cry", "tear_stream", "HUHU", "#facc15", "banana cat meo chuoi khoc"],
  ["cat_maxwell", "Mèo Xoay Maxwell", "happy", "sparkle", "QUẨY", "#c084fc", "maxwell cat xoay tron quay"],
  ["cat_side_eye", "Mèo Liếc Xéo", "sus", "none", "LIẾC", "#fb923c", "side eye cat liec xeo nghi ngo"],
  ["cat_beluga", "Mèo Beluga", "smug", "none", "HEHE", "#94a3b8", "beluga cat meo lich lam"],
  ["cat_happy", "Mèo Happy Nhảy", "happy", "heart", "VUI", "#4ade80", "happy cat meo nhay mua vui"],
  ["cat_bonk", "Mèo Bị Bonk", "bonk", "bonk_bat", "BONK", "#f97316", "bonk cat meo bi go"],
  ["cat_angry", "Mèo Xù Lông", "angry", "exclamation", "CÀO", "#ef4444", "angry kitty xu long cao"],
  ["cat_cool", "Mèo Đeo Kính", "cool", "sunglasses", "NGẦU", "#6366f1", "meo deo kinh ngau cool"],
  ["cat_love", "Mèo Ôm Tim", "love", "heart", "IU", "#fb7185", "meo om tim yeu love"],
  ["cat_sleep", "Mèo Cuộn Ngủ", "sleep", "pillow", "NGỦ", "#818cf8", "meo ngu ngon sleep"],
  ["cat_pray", "Mèo Chắp Tay", "pray", "halo", "XIN", "#fde047", "meo chap tay cau xin pray"],
  ["cat_king", "Hoàng Thượng", "smug", "crown", "BOSS", "#eab308", "hoang thuong boss meo vua"],
  ["cat_tea", "Mèo Uống Trà", "smug", "tea", "CHILL", "#34d399", "meo uong tra chill"],
  ["cat_coffee", "Mèo Ngái Ngủ", "sweat", "coffee", "MỆT", "#d97706", "meo ca phe ngai ngu"],
  ["cat_popcorn", "Mèo Ăn Bắp", "happy", "popcorn", "XEM", "#fbbf24", "meo an bap xem phim"],
  ["cat_knife", "Mèo Rút Dao", "angry", "knife", "NÉ", "#dc2626", "meo cam dao doa"],
  ["cat_clown", "Mèo Làm Hề", "clown", "clown_wig", "NGÁO", "#f97316", "meo lam he ngao"],
  ["cat_dizzy", "Mèo Hoa Mắt", "dizzy", "none", "XOAY", "#a855f7", "meo chong mat hoa mat"],
  ["cat_scream", "Mèo Hét Toáng", "scream", "exclamation", "MEOW", "#f43f5e", "meo het toang scream"],
  ["cat_wink", "Mèo Nháy Mắt", "wink", "sparkle", "XINH", "#ec4899", "meo nhay mat wink"],
  ["cat_sad", "Mèo Buồn Thiu", "sad", "tear_stream", "TỦI", "#60a5fa", "meo buon tui than sad"],
  ["cat_fire", "Mèo Bùng Cháy", "cool", "fire", "CHÁY", "#f97316", "meo bung chay fire"],
  ["cat_ban", "Mèo Cấm Sờ", "angry", "ban", "CẤM", "#ef4444", "meo cam so ban"],
  ["cat_money", "Mèo Thần Tài", "happy", "money", "LỘC", "#10b981", "meo than tai tien loc"],
  ["cat_ghost", "Mèo Bóng Ma", "shock", "ghost", "ÙA", "#cbd5e1", "meo ma doat hon"],
  ["cat_star", "Mèo Siêu Sao", "happy", "star", "SAO", "#facc15", "meo sieu sao star"],
  ["cat_mic", "Mèo Hát Hay", "happy", "mic", "MEO", "#f472b6", "meo cam mic hat"],
  ["cat_camera", "Mèo Tự Sướng", "wink", "camera", "SELFIE", "#38bdf8", "meo chup anh selfie"],
  ["cat_hammer", "Mèo Cầm Búa", "angry", "hammer", "ĐẬP", "#ef4444", "meo cam bua dap"],
  ["cat_sweat", "Mèo Sợ Hãi", "sweat", "none", "RUN", "#38bdf8", "meo so hai toat mo hoi"],
  ["cat_megaphone", "Mèo Gọi Sen", "scream", "megaphone", "SEN ƠI", "#fb923c", "meo goi sen doi an"],
  ["cat_halo", "Mèo Ngoan Hiền", "pray", "halo", "NGOAN", "#fef08a", "meo ngoan hien thien than"],
  ["cat_clapper", "Mèo Quay Phim", "cool", "clapper", "ACTION", "#a855f7", "meo quay phim dao dien"],
  ["cat_ticket", "Mèo Mua Vé", "happy", "ticket", "VÉ", "#eab308", "meo mua ve xem phim"],
  ["cat_oscar", "Mèo Đoạt Giải", "happy", "oscar", "WIN", "#facc15", "meo doat giai oscar"],
  ["cat_leaf", "Mèo Cỏ Bạc Hà", "dizzy", "leaf", "PHÊ", "#4ade80", "meo catnip phe co"],
];

const DOGE_RAW: readonly RawStickerTuple[] = [
  ["doge_bonk", "Cheems Gậy Bonk", "bonk", "bonk_bat", "BONK!", "#f59e0b", "bonk cheems gay go"],
  ["doge_buff", "Doge Cơ Bắp", "cool", "fire", "MẠNH", "#ef4444", "buff doge co bap manh me"],
  ["doge_wow", "Doge Much Wow", "happy", "sparkle", "WOW", "#facc15", "much wow doge kinh ngac"],
  ["doge_sad", "Cheems Tủi Thân", "sad", "tear_stream", "BUỒN", "#60a5fa", "such sad cheems tui than"],
  ["doge_fine", "Chó Cháy Nhà", "sweat", "fire", "FINE", "#fb923c", "this is fine cho chay nha"],
  ["doge_sus", "Doge Nghi Ngờ", "sus", "question", "HẢ?", "#fbbf24", "sus doge nghi ngo liec"],
  ["doge_heart", "Shiba Bắn Tim", "love", "heart", "YÊU", "#fb7185", "shiba heart yeu thuong"],
  ["doge_wink", "Shiba Nháy Mắt", "wink", "sparkle", "HEHE", "#f59e0b", "shiba wink nhay mat"],
  ["doge_cry", "Cheems Khóc Nhè", "cry", "tear_stream", "HUHU", "#38bdf8", "cheems khoc nhe cry"],
  ["doge_angry", "Doge Nổi Quạu", "angry", "exclamation", "GỪ", "#ef4444", "doge gian du gu"],
  ["doge_cool", "Doge Kính Đen", "cool", "sunglasses", "CHẤT", "#8b5cf6", "doge kinh den chat ngau"],
  ["doge_pray", "Cheems Xin Lỗi", "pray", "halo", "XIN", "#fde047", "cheems xin loi cau nguyen"],
  ["doge_clown", "Cheems Làm Hề", "clown", "clown_wig", "HỀ", "#f97316", "cheems chu he clown"],
  ["doge_king", "Doge Hoàng Đế", "smug", "crown", "KING", "#eab308", "doge hoang de vua"],
  ["doge_money", "Doge Coin Giàu", "smug", "money", "TO MOON", "#10b981", "doge coin tien to the moon"],
  ["doge_coffee", "Cheems Thức Khuya", "sweat", "coffee", "NGÁP", "#d97706", "cheems ca phe thuc khuya"],
  ["doge_sleep", "Shiba Ngủ Say", "sleep", "pillow", "ZZZ", "#818cf8", "shiba ngu ngon sleep"],
  ["doge_knife", "Cheems Cầm Dao", "angry", "knife", "CHÉM", "#dc2626", "cheems cam dao doa"],
  ["doge_ban", "Doge Cấm Cửa", "angry", "ban", "CÚT", "#ef4444", "doge cam cua ban"],
  ["doge_thumbs", "Doge Duyệt Nhanh", "happy", "thumbs_up", "DUYỆT", "#22c55e", "doge gio ngon cai duyet"],
  ["doge_popcorn", "Doge Ăn Bắp", "happy", "popcorn", "HÓNG", "#fbbf24", "doge an bap hong bien"],
  ["doge_tea", "Doge Uống Trà", "smug", "tea", "CHILL", "#34d399", "doge uong tra thu gian"],
  ["doge_shock", "Cheems Hoảng Hốt", "shock", "exclamation", "ỐI", "#facc15", "cheems hoang hot shock"],
  ["doge_dizzy", "Cheems Lú Lẫn", "dizzy", "none", "LÚ", "#c084fc", "cheems lu lan chong mat"],
  ["doge_scream", "Doge Sủa Vang", "scream", "megaphone", "GÂU", "#f43f5e", "doge sua vang scream"],
  ["doge_ghost", "Doge Hồn Bay", "shock", "ghost", "BAY", "#94a3b8", "doge bay mau ghost"],
  ["doge_star", "Shiba Ngôi Sao", "happy", "star", "SAO", "#facc15", "shiba ngoi sao toa sang"],
  ["doge_mic", "Cheems Rapper", "cool", "mic", "RAP", "#ec4899", "cheems cam mic rap"],
  ["doge_camera", "Doge Phóng Viên", "sus", "camera", "SOI", "#38bdf8", "doge chup anh soi"],
  ["doge_hammer", "Doge Búa Thẩm Phán", "angry", "hammer", "PHẠT", "#ef4444", "doge cam bua phat"],
  ["doge_halo", "Cheems Thánh Thiện", "pray", "halo", "HIỀN", "#fef08a", "cheems thanh thien halo"],
  ["doge_blank", "Cheems Đứng Hình", "blank", "none", "...", "#94a3b8", "cheems dung hinh can loi"],
  ["doge_smug", "Doge Cười Đểu", "smug", "none", "HEHE", "#f59e0b", "doge cuoi deu smug"],
  ["doge_sweat", "Cheems Căng Thẳng", "sweat", "none", "CĂNG", "#38bdf8", "cheems cang thang run"],
  ["doge_sparkle", "Shiba Lung Linh", "love", "sparkle", "CƯNG", "#f472b6", "shiba lung linh de thuong"],
  ["doge_clapper", "Doge Quay Phim", "cool", "clapper", "PHIM", "#a855f7", "doge quay phim"],
  ["doge_ticket", "Shiba Vé Đôi", "happy", "ticket", "VÉ", "#eab308", "shiba ve xem phim"],
  ["doge_oscar", "Doge Tượng Vàng", "happy", "oscar", "OSCAR", "#facc15", "doge tuong vang oscar"],
  ["doge_leaf", "Shiba Thảnh Thơi", "happy", "leaf", "CHILL", "#4ade80", "shiba thanh thoi thu gian"],
  ["doge_question", "Cheems Thắc Mắc", "blank", "question", "SAO?", "#38bdf8", "cheems thac mac hoi cham"],
];

const ANIME_RAW: readonly RawStickerTuple[] = [
  ["anime_nani", "Nani?! Sốc", "shock", "exclamation", "NANI?!", "#ef4444", "nani cai gi soc anime"],
  ["anime_sugoi", "Sugoi Tuyệt Vời", "happy", "sparkle", "SUGOI", "#facc15", "sugoi tuyet voi anime"],
  ["anime_ayaya", "Ayaya Đáng Yêu", "happy", "star", "AYAYA", "#f472b6", "ayaya dang yeu cute anime"],
  ["anime_uwu", "UwU Mềm Mại", "love", "heart", "UwU", "#fb7185", "uwu de thuong mem mai"],
  ["anime_owo", "OwO Tò Mò", "shock", "sparkle", "OwO", "#38bdf8", "owo to mo mat to"],
  ["anime_ara", "Ara Ara~", "smug", "sparkle", "ARA~", "#c084fc", "ara ara chi gai smug"],
  ["anime_gambare", "Gambare Cố Lên", "happy", "fire", "CỐ LÊN", "#f97316", "gambare co len co vu"],
  ["anime_baka", "Baka Đồ Ngốc", "angry", "exclamation", "BAKA!", "#f43f5e", "baka do ngoc tsundere"],
  ["anime_nosebleed", "Máu Mũi Phụt", "love", "heart", "XỊT", "#e11d48", "mau mui nosebleed me man"],
  ["anime_sparkle", "Mắt Lấp Lánh", "love", "sparkle", "XINH", "#fbbf24", "mat lap lanh toa sang"],
  ["anime_senpai", "Senpai Notice Me", "pray", "heart", "SENPAI", "#ec4899", "senpai tien boi yeu"],
  ["anime_omaewa", "Omae Wa Mou", "cool", "fire", "OMAE", "#dc2626", "omae wa mou shindeiru ngau"],
  ["anime_cry", "Chibi Khóc Nhè", "cry", "tear_stream", "HUHU", "#38bdf8", "chibi khoc nhe anime"],
  ["anime_sweat", "Chibi Ngại Ngùng", "sweat", "none", "NGẠI", "#60a5fa", "chibi ngai ngung do mat"],
  ["anime_smug", "Chibi Đắc Thắng", "smug", "none", "HEHE", "#a855f7", "chibi dac thang anya smug"],
  ["anime_sus", "Anya Nghi Hoặc", "sus", "none", "HẢ?", "#f472b6", "anya nghi hoac cuoi nhech"],
  ["anime_angry", "Chibi Phồng Má", "angry", "none", "HỨ!", "#fb7185", "chibi phong ma gian doi"],
  ["anime_sleep", "Chibi Buồn Ngủ", "sleep", "pillow", "NGỦ", "#818cf8", "chibi buon ngu nem"],
  ["anime_bonk", "Chibi Bị Gõ", "bonk", "bonk_bat", "BONK", "#f59e0b", "chibi bi go dau"],
  ["anime_cool", "Sensei Ngầu Lòi", "cool", "sunglasses", "SENSEI", "#6366f1", "sensei ngau loi kinh den"],
  ["anime_pray", "Chibi Cầu Xin", "pray", "halo", "XIN", "#fde047", "chibi cau xin chap tay"],
  ["anime_king", "Ma Vương Xuất Hiện", "smug", "crown", "BOSS", "#eab308", "ma vuong vuong mien boss"],
  ["anime_tea", "Trà Chiều Waifu", "happy", "tea", "TRÀ", "#34d399", "tra chieu waifu thu gian"],
  ["anime_coffee", "Cà Phê Deadline", "dizzy", "coffee", "DEAD", "#d97706", "ca phe chay deadline"],
  ["anime_knife", "Yandere Cầm Dao", "smug", "knife", "YANDERE", "#dc2626", "yandere cam dao nguy hiem"],
  ["anime_ban", "Phong Ấn Chi Thuật", "angry", "ban", "PHONG", "#ef4444", "phong an ban cam"],
  ["anime_clown", "Chibi Ngáo Ngơ", "clown", "clown_wig", "NGÁO", "#f97316", "chibi ngao ngo he"],
  ["anime_scream", "Power Up La Hét", "scream", "fire", "AURA", "#facc15", "power up la het sieu xay da"],
  ["anime_ghost", "Hồn Xuất Xác", "shock", "ghost", "THOÁT", "#94a3b8", "hon xuat xac ngat xiu"],
  ["anime_mic", "Idol Sân Khấu", "happy", "mic", "IDOL", "#ec4899", "idol hat san khau"],
  ["anime_wink", "Wink Nháy Mắt", "wink", "star", "CHU~", "#f472b6", "wink nhay mat ban tim"],
  ["anime_sad", "Mưa Rơi Trong Lòng", "sad", "tear_stream", "BUỒN", "#60a5fa", "buon ba co don anime"],
  ["anime_thumbs", "Oke Luôn Bạn Ei", "happy", "thumbs_up", "YOSH!", "#22c55e", "yosh ok duyet"],
  ["anime_popcorn", "Hóng Tập Mới", "happy", "popcorn", "TẬP MỚI", "#fbbf24", "hong tap moi anime"],
  ["anime_question", "Lú Đầu Chấm Hỏi", "blank", "question", "???", "#38bdf8", "lu dau cham hoi"],
  ["anime_money", "Rich Otaku", "smug", "money", "FIG", "#10b981", "otaku giau mua figure"],
  ["anime_halo", "Thiên Sứ Giáng Trần", "pray", "halo", "ANGEL", "#fef08a", "thien su angel halo"],
  ["anime_hammer", "Búa 100 Tấn", "angry", "hammer", "100T", "#ef4444", "bua 100 tan anime"],
  ["anime_camera", "Paparazzi Chụp", "wink", "camera", "FLASH", "#38bdf8", "chup anh flash"],
  ["anime_leaf", "Ninja Lá Ẩn Thân", "cool", "leaf", "SHINOBI", "#22c55e", "ninja lang la shinobi"],
];

const CINEMA_RAW: readonly RawStickerTuple[] = [
  ["cinema_absolute", "Tuyệt Đối Điện Ảnh", "happy", "oscar", "CINEMA", "#facc15", "tuyet doi dien anh absolute cinema"],
  ["cinema_popcorn", "Bắp Nước Sẵn Sàng", "happy", "popcorn", "BẮP", "#fbbf24", "bap nuoc san sang xem phim"],
  ["cinema_twist", "Plot Twist Cực Căng", "shock", "exclamation", "TWIST", "#ef4444", "plot twist lat keo soc"],
  ["cinema_cringe", "Ngượng Chín Mặt", "sweat", "none", "CRINGE", "#fb923c", "cringe nguong chin mat"],
  ["cinema_peak", "Đỉnh Cao Điện Ảnh", "cool", "fire", "PEAK", "#f97316", "peak fiction dinh cao"],
  ["cinema_skip", "Bỏ Qua Intro", "smug", "thumbs_up", "SKIP", "#38bdf8", "skip intro tua nhanh"],
  ["cinema_spoiler", "Cảnh Báo Spoiler", "angry", "ban", "SPOIL", "#dc2626", "spoiler canh bao tiet lo"],
  ["cinema_oscar", "Xứng Đáng Oscar", "happy", "oscar", "OSCAR", "#eab308", "xung dang oscar giai thuong"],
  ["cinema_hype", "Hype 100%", "scream", "fire", "HYPE", "#f43f5e", "hype 100 phan tram mong cho"],
  ["cinema_ten", "Chấm 10/10", "happy", "star", "10/10", "#22c55e", "10 diem tuyet doi"],
  ["cinema_zero", "Chấm 0 Điểm", "clown", "thumbs_up", "0/10", "#ef4444", "0 diem phim te"],
  ["cinema_cry", "Khóc Hết Nước Mắt", "cry", "tear_stream", "CẢM ĐỘNG", "#38bdf8", "khoc cam dong phim hay"],
  ["cinema_sleep", "Phim Buồn Ngủ Quá", "sleep", "pillow", "NGỦ", "#818cf8", "buon ngu phim chan"],
  ["cinema_ghost", "Phim Kinh Dị Quá", "shock", "ghost", "SỢ MA", "#94a3b8", "kinh di so ma giat minh"],
  ["cinema_ticket", "Lên Vé Xem Chung", "happy", "ticket", "VÀO RẠP", "#eab308", "len ve xem chung phong"],
  ["cinema_clapper", "Bấm Máy Action", "cool", "clapper", "ACTION", "#a855f7", "bam may quay action"],
  ["cinema_camera", "Góc Quay Đỉnh", "cool", "camera", "GÓC MÁY", "#38bdf8", "goc quay cinematography"],
  ["cinema_mic", "Lồng Tiếng Hay", "happy", "mic", "THUYẾT", "#ec4899", "long tieng thuyet minh vietsub"],
  ["cinema_love", "Đẩy Thuyền OTP", "love", "heart", "OTP", "#fb7185", "day thuyen otp tinh cam"],
  ["cinema_angry", "Kết Phim Như Đấm", "angry", "hammer", "KẾT TỆ", "#ef4444", "ket phim te bad ending"],
  ["cinema_sus", "Nghi Hung Thủ Này", "sus", "question", "HUNG THỦ", "#f59e0b", "nghi ngo hung thu trinh tham"],
  ["cinema_dizzy", "Hack Não Cực Mạnh", "dizzy", "question", "HACK NÃO", "#c084fc", "hack nao xoan nao"],
  ["cinema_crown", "Phim Quốc Dân", "smug", "crown", "TOP 1", "#eab308", "top 1 phim quoc dan"],
  ["cinema_tea", "Bình Luận Sau Phim", "smug", "tea", "BÀN LUẬN", "#34d399", "binh luan ban luan sau phim"],
  ["cinema_coffee", "Cày Xuyên Đêm", "sweat", "coffee", "CÀY ĐÊM", "#d97706", "cay phim xuyen dem"],
  ["cinema_sunglasses", "Nhân Vật Chính Ngầu", "cool", "sunglasses", "MAIN", "#6366f1", "main ngau nhan vat chinh"],
  ["cinema_knife", "Phản Diện Gánh Team", "smug", "knife", "VILLAIN", "#dc2626", "phan dien villain ganh team"],
  ["cinema_bonk", "Xử Lý Kẻ Spoil", "bonk", "bonk_bat", "NO SPOIL", "#f59e0b", "xu ly ke spoil bonk"],
  ["cinema_megaphone", "Kêu Gọi Vào Phòng", "scream", "megaphone", "VÀO ĐÂY", "#fb923c", "keu goi vao phong xem chung"],
  ["cinema_halo", "Nhân Vật Thánh Thiện", "pray", "halo", "THIỆN", "#fef08a", "nhan vat hien thanh thien"],
  ["cinema_money", "Kinh Phí Khủng", "smug", "money", "BOM TẤN", "#10b981", "bom tan kinh phi khung"],
  ["cinema_sparkle", "Kỹ Xảo Mãn Nhãn", "happy", "sparkle", "CGI", "#f472b6", "ky xao man nhan cgi"],
  ["cinema_sad", "Nhân Vật Bay Màu", "sad", "tear_stream", "RIP", "#60a5fa", "nhan vat chet rip buon"],
  ["cinema_pray", "Cầu Cho Main Sống", "pray", "none", "ĐỪNG CHẾT", "#fde047", "cau cho main song pray"],
  ["cinema_wink", "Cameo Bất Ngờ", "wink", "star", "CAMEO", "#4ade80", "cameo bat ngo easter egg"],
  ["cinema_blank", "Chờ Phần Tiếp Theo", "blank", "none", "PHẦN 2?", "#94a3b8", "cho phan 2 ss2"],
  ["cinema_ban", "Cấm Tua Bỏ Đoạn", "angry", "ban", "NO SKIP", "#ef4444", "cam tua xem ky"],
  ["cinema_scream", "Jumpscare Hú Hồn", "scream", "exclamation", "GIẬT", "#f43f5e", "jumpscare hu hon kinh di"],
  ["cinema_fire", "Nhạc Phim Cháy Quá", "cool", "fire", "OST", "#f97316", "ost nhac phim chay"],
  ["cinema_leaf", "Phim Chữa Lành", "happy", "leaf", "CHỮA", "#4ade80", "healing chua lanh binh yen"],
];

const VIET_MEME_RAW: readonly RawStickerTuple[] = [
  ["viet_ao_that_day", "Ảo Thật Đấy", "shock", "question", "ẢO ĐẤY", "#38bdf8", "ao that day bat ngo kho tin"],
  ["viet_et_o_et", "Ét Ô Ét (SOS)", "scream", "megaphone", "ÉT Ô ÉT", "#ef4444", "et o et sos cuu voi"],
  ["viet_u_la_troi", "U Là Trời", "shock", "exclamation", "U LÀ TRỜI", "#f472b6", "u la troi bat ngo"],
  ["viet_khum", "Khum Nhé", "smug", "ban", "KHUM", "#a855f7", "khum khong nhe"],
  ["viet_qua_dinh", "Quá Đỉnh Luôn", "happy", "fire", "ĐỈNH", "#f97316", "qua dinh luon xuat sac"],
  ["viet_het_cuu", "Hết Cứu Rồi", "dizzy", "ghost", "HẾT CỨU", "#94a3b8", "het cuu bo tay"],
  ["viet_mai_keo", "Mãi Keo Nha", "love", "heart", "MÃI KEO", "#fb7185", "mai keo ben nhau yeu"],
  ["viet_toi_cong_chuyen", "Tới Công Chuyện", "smug", "sunglasses", "TỚI CHUYỆN", "#eab308", "toi cong chuyen roi"],
  ["viet_can_loi", "Cạn Lời Luôn", "blank", "none", "CẠN LỜI", "#64748b", "can loi khong noi nen loi"],
  ["viet_hay_lam_em", "Hay Lắm Em Ơi", "happy", "thumbs_up", "HAY LẮM", "#22c55e", "hay lam em oi khen"],
  ["viet_chiu_chet", "Chịu Chết Thôi", "sweat", "none", "CHỊU", "#60a5fa", "chiu chet bo tay"],
  ["viet_che", "Chê Nhé", "smug", "none", "CHÊ", "#ef4444", "che bai khong thich"],
  ["viet_cham_hoi", "Chấm Hỏi Nhẹ", "blank", "question", "???", "#38bdf8", "cham hoi nhe thac mac"],
  ["viet_xui_ca_na", "Xui Cà Na", "sad", "tear_stream", "XUI", "#818cf8", "xui ca na den dui"],
  ["viet_keo_ly", "Keo Lỳ Tái Châu", "cool", "sparkle", "KEO LỲ", "#ec4899", "keo ly tai chau dep"],
  ["viet_over_hop", "Over Hợp Luôn", "happy", "thumbs_up", "HỢP", "#10b981", "over hop qua hop"],
  ["viet_xu_ca_na", "Xứ Cà Na", "cry", "tear_stream", "XU", "#38bdf8", "xu ca na buon"],
  ["viet_co_len", "Cố Lên Bạn Êi", "happy", "star", "CỐ LÊN", "#facc15", "co len ban oi dong vien"],
  ["viet_binh_tinh", "Bình Tĩnh Nào", "pray", "tea", "TĨNH", "#34d399", "binh tinh uong tra"],
  ["viet_xin_nhe", "Xịn Nhẹ Nha", "cool", "crown", "XỊN", "#eab308", "xin nhe sang xin min"],
  ["viet_gion_hoai", "Giỡn Hoài À", "wink", "none", "GIỠN À", "#fbbf24", "gion hoai dua vui"],
  ["viet_tui_gi_dau", "Tủi Gì Đâu Á", "sad", "tear_stream", "TỦI", "#60a5fa", "tui than buon"],
  ["viet_tam_linh", "Tâm Linh Đấy", "pray", "halo", "LINH", "#fde047", "tam linh khong dua duoc dau"],
  ["viet_giai_cuu", "Giải Cứu Bé", "scream", "exclamation", "CỨU", "#f43f5e", "giai cuu khan cap"],
  ["viet_luon_leo", "Lươn Lẹo Quá", "sus", "none", "LƯƠN", "#f59e0b", "luon leo xao quyet"],
  ["viet_no_hope", "Vô Vọng Rồi", "blank", "ghost", "NOPE", "#94a3b8", "vo vong het hy vong"],
  ["viet_chot_don", "Chốt Đơn Luôn", "happy", "money", "CHỐT", "#10b981", "chot don mua ngay"],
  ["viet_khong_gian", "Không Giận Đâu", "angry", "knife", "KO GIẬN", "#dc2626", "khong gian dau ma cam dao"],
  ["viet_di_ngu", "Đi Ngủ Đi Bạn", "sleep", "pillow", "NGỦ ĐI", "#818cf8", "di ngu khuya roi"],
  ["viet_ca_phe", "Cà Phê Đá Không", "happy", "coffee", "CÀ PHÊ", "#d97706", "ca phe sua da"],
  ["viet_bo_tay", "Bó Tay Toàn Tập", "clown", "none", "BÓ TAY", "#f97316", "bo tay toan tap"],
  ["viet_danh_bonk", "Gõ Nhẹ Cái Đầu", "bonk", "bonk_bat", "CỐC", "#f59e0b", "go nhe cai dau bonk"],
  ["viet_la_ca", "La Cà Hóng Hớt", "sus", "popcorn", "HÓNG", "#fbbf24", "hong hot drama"],
  ["viet_cam_on", "Cảm Ơn Đã Xem", "pray", "heart", "CẢM ƠN", "#fb7185", "cam on thank you"],
  ["viet_quay_len", "Quẩy Lên Anh Em", "cool", "mic", "QUẨY", "#ec4899", "quay len nhac soi dong"],
  ["viet_chup_man_hinh", "Lưu Làm Bằng Chứng", "smug", "camera", "CAP LẠI", "#38bdf8", "chup man hinh cap lai"],
  ["viet_bua_to", "Ăn Búa Nha Bạn", "angry", "hammer", "ĂN BÚA", "#ef4444", "an bua go dau"],
  ["viet_dep_trai", "Đẹp Trai Có Gì Sai", "cool", "sunglasses", "CHUẨN", "#6366f1", "dep trai ngau cool"],
  ["viet_tinh_tao", "Tỉnh Táo Lên Nào", "sweat", "coffee", "TỈNH", "#d97706", "tinh tao len"],
  ["viet_chill_phe", "Chill Phết Đấy", "happy", "leaf", "CHILL", "#4ade80", "chill phet thu gian"],
];

const CATEGORY_BACKDROPS: Record<MemeStickerCategoryId, string> = {
  pepe: "#16261d",
  cat: "#241d29",
  doge: "#272016",
  anime: "#231b2e",
  cinema: "#172030",
  viet_meme: "#281b21",
};

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

function hydrateCategory(
  rawList: readonly RawStickerTuple[],
  category: MemeStickerCategoryId,
  archetype: StickerArchetype,
): MemeSticker[] {
  const bg = CATEGORY_BACKDROPS[category];
  return rawList.map(([id, label, expression, prop, caption, accent, kw]) => {
    const code = `:${id}:`;
    const keywords = kw.split(/\s+/).filter(Boolean);
    const searchBlob = normalizeSearchText(`${id} ${code} ${label} ${caption} ${kw}`);
    return {
      id,
      code,
      label,
      category,
      archetype,
      expression,
      prop,
      caption: caption || undefined,
      bg,
      accent,
      keywords,
      searchBlob,
    };
  });
}

/**
 * Kho 240 nhan dan Meme doc quyen (40 nhan dan x 6 chu de) render bang SVG vector,
 * khong phu thuoc CDN ben ngoai va khong bao gio vo anh.
 */
export const MEME_STICKERS: readonly MemeSticker[] = [
  ...hydrateCategory(PEPE_RAW, "pepe", "pepe"),
  ...hydrateCategory(CAT_RAW, "cat", "cat"),
  ...hydrateCategory(DOGE_RAW, "doge", "doge"),
  ...hydrateCategory(ANIME_RAW, "anime", "anime"),
  ...hydrateCategory(CINEMA_RAW, "cinema", "cinema"),
  ...hydrateCategory(VIET_MEME_RAW, "viet_meme", "viet"),
];

const STICKER_BY_ID = new Map<string, MemeSticker>(
  MEME_STICKERS.map((sticker) => [sticker.id, sticker]),
);

/**
 * Tra cuu nhan dan theo id hoac ma `:id:`.
 */
export function getMemeStickerById(rawId: string | null | undefined): MemeSticker | undefined {
  if (!rawId) return undefined;
  const normalized = rawId.trim().replace(/^:+|:+$/g, "").toLowerCase();
  return STICKER_BY_ID.get(normalized);
}

/**
 * Loc danh sach nhan dan theo tu khoa (ho tro co dau / khong dau / ma `:code:`) va danh muc.
 */
export function searchMemeStickers(
  query: string,
  category?: MemeStickerCategoryId | "all" | "recent",
): MemeSticker[] {
  const q = normalizeSearchText(query).replace(/^:+|:+$/g, "");
  const base =
    category && category !== "all" && category !== "recent"
      ? MEME_STICKERS.filter((item) => item.category === category)
      : MEME_STICKERS;

  if (!q) return [...base];
  return base.filter((item) => item.searchBlob.includes(q));
}

export const RECENT_STICKERS_STORAGE_KEY = "rapphim.memeStickers.recent.v1";
const MAX_RECENT_STICKERS = 24;

export function readRecentStickerIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STICKERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === "string" && STICKER_BY_ID.has(id))
      .slice(0, MAX_RECENT_STICKERS);
  } catch {
    return [];
  }
}

export function recordRecentStickerId(stickerId: string): string[] {
  const clean = stickerId.trim().replace(/^:+|:+$/g, "").toLowerCase();
  if (!STICKER_BY_ID.has(clean)) return readRecentStickerIds();
  const prev = readRecentStickerIds().filter((id) => id !== clean);
  const next = [clean, ...prev].slice(0, MAX_RECENT_STICKERS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RECENT_STICKERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bo qua neu trinh duyet chan localStorage.
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* Vector SVG Renderer: ve nhan vat, bieu cam, phu kien va nhan chu sac net   */
/* -------------------------------------------------------------------------- */

type SvgAttrValue = string | number | undefined;
type SvgAttrs = Record<string, SvgAttrValue>;
type SvgChild = SvgNode | string | null | undefined;

interface SvgNode {
  tag: "g" | "ellipse" | "circle" | "rect" | "polygon" | "path" | "text";
  attrs?: SvgAttrs;
  children?: SvgChild[];
}

function h(tag: SvgNode["tag"], attrs?: SvgAttrs, ...children: SvgChild[]): SvgNode {
  return { tag, attrs, children };
}

function svgNodeToReact(node: SvgChild, key: string): ReactNode {
  if (node == null) return null;
  if (typeof node === "string") return node;
  const childElements = node.children?.map((child, idx) => svgNodeToReact(child, `${key}-${idx}`));
  return createElement(
    node.tag,
    { key, ...(node.attrs ?? {}) },
    ...(childElements ?? []),
  );
}

function buildArchetypeHead(archetype: StickerArchetype, accent: string): SvgNode {
  switch (archetype) {
    case "pepe":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 32, cy: 36, rx: 20, ry: 16, fill: "#4d9e45", stroke: "#1b3b18", strokeWidth: 1.8 }),
        h("ellipse", { cx: 24, cy: 23, rx: 7, ry: 6, fill: "#4d9e45", stroke: "#1b3b18", strokeWidth: 1.6 }),
        h("ellipse", { cx: 38, cy: 23, rx: 7, ry: 6, fill: "#4d9e45", stroke: "#1b3b18", strokeWidth: 1.6 }),
        h("ellipse", { cx: 32, cy: 43, rx: 16, ry: 8, fill: "#67b85f", fillOpacity: 0.45 }),
      );
    case "cat":
      return h(
        "g",
        undefined,
        h("polygon", { points: "14,26 17,11 28,20", fill: "#f8fafc", stroke: "#334155", strokeWidth: 1.8, strokeLinejoin: "round" }),
        h("polygon", { points: "50,26 47,11 36,20", fill: "#f8fafc", stroke: "#334155", strokeWidth: 1.8, strokeLinejoin: "round" }),
        h("polygon", { points: "17,24 19,14 25,20", fill: "#fda4af" }),
        h("polygon", { points: "47,24 45,14 39,20", fill: "#fda4af" }),
        h("ellipse", { cx: 32, cy: 35, rx: 19, ry: 16, fill: "#f8fafc", stroke: "#334155", strokeWidth: 1.8 }),
        h("path", { d: "M11 34 L19 35 M11 38 L19 38 M53 34 L45 35 M53 38 L45 38", stroke: "#64748b", strokeWidth: 1.3, strokeLinecap: "round" }),
      );
    case "doge":
      return h(
        "g",
        undefined,
        h("polygon", { points: "14,25 18,10 29,19", fill: "#d97706", stroke: "#78350f", strokeWidth: 1.8, strokeLinejoin: "round" }),
        h("polygon", { points: "50,25 46,10 35,19", fill: "#d97706", stroke: "#78350f", strokeWidth: 1.8, strokeLinejoin: "round" }),
        h("ellipse", { cx: 32, cy: 35, rx: 19.5, ry: 16.5, fill: "#f59e0b", stroke: "#78350f", strokeWidth: 1.8 }),
        h("ellipse", { cx: 32, cy: 40, rx: 14, ry: 10.5, fill: "#fef3c7" }),
        h("ellipse", { cx: 32, cy: 35, rx: 3.4, ry: 2.4, fill: "#1e293b" }),
      );
    case "anime":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 32, cy: 36, rx: 17, ry: 15, fill: "#ffe4d6", stroke: "#3f2a2a", strokeWidth: 1.7 }),
        h("path", {
          d: "M14 32 C14 16 24 11 32 11 C40 11 50 16 50 32 C46 24 41 21 37 25 C34 19 29 19 26 25 C22 21 17 24 14 32 Z",
          fill: accent,
          stroke: "#1e1b4b",
          strokeWidth: 1.6,
          strokeLinejoin: "round",
        }),
        h("ellipse", { cx: 21, cy: 38, rx: 3, ry: 1.6, fill: "#fb7185", fillOpacity: 0.65 }),
        h("ellipse", { cx: 43, cy: 38, rx: 3, ry: 1.6, fill: "#fb7185", fillOpacity: 0.65 }),
      );
    case "cinema":
      return h(
        "g",
        undefined,
        h("rect", { x: 13, y: 16, width: 38, height: 34, rx: 10, fill: "#1e293b", stroke: accent, strokeWidth: 2 }),
        h("path", { d: "M13 24 H51", stroke: accent, strokeWidth: 2 }),
        h("path", { d: "M19 16 L24 24 M29 16 L34 24 M39 16 L44 24", stroke: "#f8fafc", strokeWidth: 2 }),
        h("ellipse", { cx: 32, cy: 37, rx: 13, ry: 10, fill: "#fde68a" }),
      );
    case "viet":
      return h(
        "g",
        undefined,
        h("circle", { cx: 32, cy: 35, r: 19, fill: "#fef08a", stroke: "#713f12", strokeWidth: 1.8 }),
        h("ellipse", { cx: 21, cy: 38, rx: 3.2, ry: 1.7, fill: "#f43f5e", fillOpacity: 0.4 }),
        h("ellipse", { cx: 43, cy: 38, rx: 3.2, ry: 1.7, fill: "#f43f5e", fillOpacity: 0.4 }),
      );
  }
}

function buildFaceExpression(expression: StickerExpression, archetype: StickerArchetype): SvgNode {
  const eyeY = archetype === "pepe" ? 26 : archetype === "cinema" ? 34 : 30;
  const mouthY = archetype === "pepe" ? 41 : archetype === "cinema" ? 43 : 41;

  switch (expression) {
    case "happy":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY} Q25 ${eyeY - 4} 29 ${eyeY}`, fill: "none", stroke: "#111827", strokeWidth: 2.4, strokeLinecap: "round" }),
        h("path", { d: `M35 ${eyeY} Q39 ${eyeY - 4} 43 ${eyeY}`, fill: "none", stroke: "#111827", strokeWidth: 2.4, strokeLinecap: "round" }),
        h("path", { d: `M24 ${mouthY - 1} Q32 ${mouthY + 7} 40 ${mouthY - 1} Z`, fill: "#ef4444", stroke: "#111827", strokeWidth: 1.6 }),
      );
    case "cry":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 25, cy: eyeY, rx: 3.8, ry: 3.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("ellipse", { cx: 39, cy: eyeY, rx: 3.8, ry: 3.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("circle", { cx: 25, cy: eyeY + 0.5, r: 1.7, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY + 0.5, r: 1.7, fill: "#111827" }),
        h("path", { d: `M23 ${eyeY + 3} V${eyeY + 13} M26 ${eyeY + 3} V${eyeY + 13}`, stroke: "#38bdf8", strokeWidth: 2, strokeLinecap: "round" }),
        h("path", { d: `M38 ${eyeY + 3} V${eyeY + 13} M41 ${eyeY + 3} V${eyeY + 13}`, stroke: "#38bdf8", strokeWidth: 2, strokeLinecap: "round" }),
        h("path", { d: `M26 ${mouthY + 3} Q32 ${mouthY - 3} 38 ${mouthY + 3}`, fill: "none", stroke: "#111827", strokeWidth: 2, strokeLinecap: "round" }),
      );
    case "angry":
      return h(
        "g",
        undefined,
        h("path", { d: `M20 ${eyeY - 3} L28 ${eyeY} M44 ${eyeY - 3} L36 ${eyeY}`, stroke: "#111827", strokeWidth: 2.4, strokeLinecap: "round" }),
        h("circle", { cx: 25, cy: eyeY + 2, r: 2.1, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY + 2, r: 2.1, fill: "#111827" }),
        h("path", { d: `M25 ${mouthY + 2} Q32 ${mouthY - 2} 39 ${mouthY + 2}`, fill: "none", stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round" }),
      );
    case "shock":
      return h(
        "g",
        undefined,
        h("circle", { cx: 24.5, cy: eyeY, r: 4.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.6 }),
        h("circle", { cx: 39.5, cy: eyeY, r: 4.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.6 }),
        h("circle", { cx: 24.5, cy: eyeY, r: 1.6, fill: "#111827" }),
        h("circle", { cx: 39.5, cy: eyeY, r: 1.6, fill: "#111827" }),
        h("ellipse", { cx: 32, cy: mouthY + 1, rx: 4.2, ry: 5, fill: "#991b1b", stroke: "#111827", strokeWidth: 1.7 }),
      );
    case "smug":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 25, cy: eyeY, rx: 3.8, ry: 2.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("ellipse", { cx: 39, cy: eyeY, rx: 3.8, ry: 2.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("circle", { cx: 26, cy: eyeY, r: 1.6, fill: "#111827" }),
        h("circle", { cx: 40, cy: eyeY, r: 1.6, fill: "#111827" }),
        h("path", { d: `M21 ${eyeY - 3} H29 M35 ${eyeY - 3} H43`, stroke: "#111827", strokeWidth: 1.8, strokeLinecap: "round" }),
        h("path", { d: `M25 ${mouthY} Q33 ${mouthY + 4} 40 ${mouthY - 2}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
      );
    case "pray":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY + 1} Q25 ${eyeY - 2} 29 ${eyeY + 1}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
        h("path", { d: `M35 ${eyeY + 1} Q39 ${eyeY - 2} 43 ${eyeY + 1}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
        h("path", { d: `M28 ${mouthY} Q32 ${mouthY + 3} 36 ${mouthY}`, fill: "none", stroke: "#111827", strokeWidth: 1.8, strokeLinecap: "round" }),
        h("path", { d: "M29 52 L32 42 L35 52 Z", fill: "#fef3c7", stroke: "#78350f", strokeWidth: 1.4, strokeLinejoin: "round" }),
      );
    case "sad":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY - 2} L28 ${eyeY - 4} M43 ${eyeY - 2} L36 ${eyeY - 4}`, stroke: "#111827", strokeWidth: 1.8, strokeLinecap: "round" }),
        h("circle", { cx: 25, cy: eyeY + 1, r: 2.4, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY + 1, r: 2.4, fill: "#111827" }),
        h("circle", { cx: 24.2, cy: eyeY, r: 0.9, fill: "#ffffff" }),
        h("circle", { cx: 38.2, cy: eyeY, r: 0.9, fill: "#ffffff" }),
        h("path", { d: `M26 ${mouthY + 3} Q32 ${mouthY - 2} 38 ${mouthY + 3}`, fill: "none", stroke: "#111827", strokeWidth: 2, strokeLinecap: "round" }),
      );
    case "love":
      return h(
        "g",
        undefined,
        h("path", {
          d: `M22 ${eyeY} C22 ${eyeY - 3} 25 ${eyeY - 3} 25 ${eyeY - 1} C25 ${eyeY - 3} 28 ${eyeY - 3} 28 ${eyeY} C28 ${eyeY + 2.5} 25 ${eyeY + 4} 25 ${eyeY + 4} C25 ${eyeY + 4} 22 ${eyeY + 2.5} 22 ${eyeY} Z`,
          fill: "#e11d48",
        }),
        h("path", {
          d: `M36 ${eyeY} C36 ${eyeY - 3} 39 ${eyeY - 3} 39 ${eyeY - 1} C39 ${eyeY - 3} 42 ${eyeY - 3} 42 ${eyeY} C42 ${eyeY + 2.5} 39 ${eyeY + 4} 39 ${eyeY + 4} C39 ${eyeY + 4} 36 ${eyeY + 2.5} 36 ${eyeY} Z`,
          fill: "#e11d48",
        }),
        h("path", { d: `M26 ${mouthY} Q32 ${mouthY + 5} 38 ${mouthY}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
      );
    case "clown":
      return h(
        "g",
        undefined,
        h("circle", { cx: 25, cy: eyeY, r: 2.4, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY, r: 2.4, fill: "#111827" }),
        h("circle", { cx: 32, cy: eyeY + 5, r: 4.3, fill: "#ef4444", stroke: "#7f1d1d", strokeWidth: 1.2 }),
        h("path", { d: `M24 ${mouthY + 1} Q32 ${mouthY + 6} 40 ${mouthY + 1}`, fill: "none", stroke: "#dc2626", strokeWidth: 2.4, strokeLinecap: "round" }),
      );
    case "cool":
      return h(
        "g",
        undefined,
        h("rect", { x: 17, y: eyeY - 4, width: 12, height: 7, rx: 2, fill: "#0f172a", stroke: "#e2e8f0", strokeWidth: 1.2 }),
        h("rect", { x: 35, y: eyeY - 4, width: 12, height: 7, rx: 2, fill: "#0f172a", stroke: "#e2e8f0", strokeWidth: 1.2 }),
        h("path", { d: `M29 ${eyeY - 1} H35`, stroke: "#e2e8f0", strokeWidth: 1.5 }),
        h("path", { d: `M26 ${mouthY} Q33 ${mouthY + 4} 39 ${mouthY - 1}`, fill: "none", stroke: "#111827", strokeWidth: 2, strokeLinecap: "round" }),
      );
    case "blank":
      return h(
        "g",
        undefined,
        h("circle", { cx: 25, cy: eyeY, r: 2.3, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY, r: 2.3, fill: "#111827" }),
        h("path", { d: `M26 ${mouthY + 1} H38`, stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round" }),
      );
    case "sweat":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 25, cy: eyeY, rx: 3.4, ry: 3, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("ellipse", { cx: 39, cy: eyeY, rx: 3.4, ry: 3, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("circle", { cx: 25, cy: eyeY, r: 1.4, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY, r: 1.4, fill: "#111827" }),
        h("path", { d: "M47 22 C49 26 50 28 47 30 C44 28 45 26 47 22 Z", fill: "#38bdf8", stroke: "#0284c7", strokeWidth: 0.9 }),
        h("path", {
          d: `M26 ${mouthY + 1} Q29 ${mouthY - 1} 32 ${mouthY + 1} Q35 ${mouthY + 3} 38 ${mouthY + 1}`,
          fill: "none",
          stroke: "#111827",
          strokeWidth: 2,
          strokeLinecap: "round",
        }),
      );
    case "bonk":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY - 2} L28 ${eyeY + 2} M28 ${eyeY - 2} L21 ${eyeY + 2}`, stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round" }),
        h("path", { d: `M36 ${eyeY - 2} L43 ${eyeY + 2} M43 ${eyeY - 2} L36 ${eyeY + 2}`, stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round" }),
        h("ellipse", { cx: 32, cy: 17, rx: 5.5, ry: 3.5, fill: "#fb7185", stroke: "#881337", strokeWidth: 1.3 }),
        h("path", { d: `M26 ${mouthY + 2} Q32 ${mouthY - 1} 38 ${mouthY + 2}`, fill: "none", stroke: "#111827", strokeWidth: 2, strokeLinecap: "round" }),
      );
    case "wink":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY} Q25 ${eyeY - 3} 29 ${eyeY}`, fill: "none", stroke: "#111827", strokeWidth: 2.3, strokeLinecap: "round" }),
        h("circle", { cx: 39, cy: eyeY, r: 2.7, fill: "#111827" }),
        h("circle", { cx: 38.2, cy: eyeY - 0.8, r: 0.9, fill: "#ffffff" }),
        h("path", { d: `M26 ${mouthY} Q32 ${mouthY + 5} 38 ${mouthY - 1}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
      );
    case "scream":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY - 2} L28 ${eyeY + 1} L21 ${eyeY + 3}`, fill: "none", stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }),
        h("path", { d: `M43 ${eyeY - 2} L36 ${eyeY + 1} L43 ${eyeY + 3}`, fill: "none", stroke: "#111827", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }),
        h("ellipse", { cx: 32, cy: mouthY + 1, rx: 6, ry: 5.5, fill: "#991b1b", stroke: "#111827", strokeWidth: 1.8 }),
      );
    case "sleep":
      return h(
        "g",
        undefined,
        h("path", { d: `M21 ${eyeY + 1} Q25 ${eyeY + 4} 29 ${eyeY + 1}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
        h("path", { d: `M35 ${eyeY + 1} Q39 ${eyeY + 4} 43 ${eyeY + 1}`, fill: "none", stroke: "#111827", strokeWidth: 2.1, strokeLinecap: "round" }),
        h("circle", { cx: 32, cy: mouthY + 1, r: 2.2, fill: "#111827" }),
        h("text", { x: 45, y: 18, fontSize: 9, fontWeight: 900, fill: "#93c5fd" }, "Z"),
      );
    case "dizzy":
      return h(
        "g",
        undefined,
        h("circle", { cx: 25, cy: eyeY, r: 3.6, fill: "none", stroke: "#111827", strokeWidth: 1.8 }),
        h("circle", { cx: 39, cy: eyeY, r: 3.6, fill: "none", stroke: "#111827", strokeWidth: 1.8 }),
        h("circle", { cx: 25, cy: eyeY, r: 1.2, fill: "#111827" }),
        h("circle", { cx: 39, cy: eyeY, r: 1.2, fill: "#111827" }),
        h("path", {
          d: `M25 ${mouthY + 1} Q28 ${mouthY - 2} 32 ${mouthY + 1} Q36 ${mouthY + 4} 39 ${mouthY + 1}`,
          fill: "none",
          stroke: "#111827",
          strokeWidth: 2,
          strokeLinecap: "round",
        }),
      );
    case "sus":
      return h(
        "g",
        undefined,
        h("ellipse", { cx: 25, cy: eyeY, rx: 4, ry: 2.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("ellipse", { cx: 39, cy: eyeY, rx: 4, ry: 2.2, fill: "#ffffff", stroke: "#111827", strokeWidth: 1.5 }),
        h("circle", { cx: 27, cy: eyeY, r: 1.5, fill: "#111827" }),
        h("circle", { cx: 41, cy: eyeY, r: 1.5, fill: "#111827" }),
        h("path", { d: `M27 ${mouthY + 1} H37`, stroke: "#111827", strokeWidth: 2, strokeLinecap: "round" }),
      );
  }
}

function buildPropOverlay(prop: StickerProp): SvgNode | null {
  switch (prop) {
    case "none":
      return null;
    case "knife":
      return h(
        "g",
        { transform: "translate(43, 31) rotate(18)" },
        h("polygon", { points: "4,0 10,12 2,13", fill: "#e2e8f0", stroke: "#475569", strokeWidth: 1 }),
        h("rect", { x: 2, y: 13, width: 6, height: 6, rx: 1.5, fill: "#78350f" }),
      );
    case "ban":
      return h(
        "g",
        { transform: "translate(42, 8)" },
        h("circle", { cx: 8, cy: 8, r: 7, fill: "#dc2626", stroke: "#ffffff", strokeWidth: 1.5 }),
        h("path", { d: "M4 4 L12 12", stroke: "#ffffff", strokeWidth: 2.2, strokeLinecap: "round" }),
      );
    case "popcorn":
      return h(
        "g",
        { transform: "translate(41, 35)" },
        h("polygon", { points: "2,6 14,6 12,18 4,18", fill: "#ef4444", stroke: "#ffffff", strokeWidth: 1 }),
        h("circle", { cx: 5, cy: 5, r: 2.8, fill: "#fef08a" }),
        h("circle", { cx: 9, cy: 4, r: 3, fill: "#fde047" }),
        h("circle", { cx: 12, cy: 6, r: 2.5, fill: "#fef08a" }),
      );
    case "crown":
      return h("path", {
        d: "M20 14 L18 5 L26 10 L32 3 L38 10 L46 5 L44 14 Z",
        fill: "#facc15",
        stroke: "#92400e",
        strokeWidth: 1.2,
        strokeLinejoin: "round",
      });
    case "sunglasses":
      return h(
        "g",
        { transform: "translate(42, 9)" },
        h("polygon", { points: "8,0 10,5 15,5 11,8 12,13 8,10 4,13 5,8 1,5 6,5", fill: "#fde047" }),
      );
    case "tea":
      return h(
        "g",
        { transform: "translate(42, 37)" },
        h("rect", { x: 2, y: 4, width: 11, height: 10, rx: 2.5, fill: "#ffffff", stroke: "#334155", strokeWidth: 1.2 }),
        h("path", { d: "M13 6 C16 6 16 11 13 11", fill: "none", stroke: "#ffffff", strokeWidth: 1.5 }),
        h("rect", { x: 3.5, y: 5.5, width: 8, height: 3, fill: "#22c55e" }),
      );
    case "fire":
      return h("path", {
        d: "M49 52 C43 52 41 46 44 41 C45 43 47 43 47 39 C51 41 53 45 52 48 C54 46 55 44 55 44 C57 48 54 52 49 52 Z",
        fill: "#f97316",
        stroke: "#fde047",
        strokeWidth: 1,
      });
    case "heart":
      return h("path", {
        d: "M48 13 C48 9 52 8 54 11 C56 8 60 9 60 13 C60 17 54 21 54 21 C54 21 48 17 48 13 Z",
        fill: "#f43f5e",
        stroke: "#ffe4e6",
        strokeWidth: 1,
      });
    case "clown_wig":
      return h(
        "g",
        undefined,
        h("circle", { cx: 15, cy: 21, r: 6, fill: "#ef4444" }),
        h("circle", { cx: 49, cy: 21, r: 6, fill: "#3b82f6" }),
        h("circle", { cx: 24, cy: 13, r: 6, fill: "#facc15" }),
        h("circle", { cx: 40, cy: 13, r: 6, fill: "#22c55e" }),
      );
    case "halo":
      return h("ellipse", { cx: 32, cy: 9, rx: 12, ry: 3.2, fill: "none", stroke: "#fde047", strokeWidth: 2.4 });
    case "thumbs_up":
      return h(
        "g",
        { transform: "translate(44, 34)" },
        h("rect", { x: 2, y: 7, width: 11, height: 9, rx: 2, fill: "#fde047", stroke: "#78350f", strokeWidth: 1.2 }),
        h("path", { d: "M5 7 L7 1 C8.5 1 9.5 2.5 9 7", fill: "#fde047", stroke: "#78350f", strokeWidth: 1.2 }),
      );
    case "bonk_bat":
      return h(
        "g",
        { transform: "translate(40, 8) rotate(32)" },
        h("rect", { x: 6, y: 0, width: 6, height: 22, rx: 3, fill: "#d97706", stroke: "#78350f", strokeWidth: 1.2 }),
      );
    case "ticket":
      return h(
        "g",
        { transform: "translate(41, 37) rotate(-10)" },
        h("rect", { x: 0, y: 2, width: 16, height: 10, rx: 2, fill: "#eab308", stroke: "#78350f", strokeWidth: 1.2 }),
        h("path", { d: "M5 2 V12", stroke: "#78350f", strokeWidth: 1, strokeDasharray: "2 1.5" }),
      );
    case "oscar":
      return h(
        "g",
        { transform: "translate(44, 30)" },
        h("circle", { cx: 7, cy: 4, r: 3, fill: "#facc15" }),
        h("path", { d: "M4 8 H10 L9 18 H5 Z", fill: "#eab308", stroke: "#92400e", strokeWidth: 1 }),
        h("rect", { x: 3, y: 18, width: 8, height: 3, fill: "#78350f" }),
      );
    case "megaphone":
      return h(
        "g",
        { transform: "translate(41, 35) rotate(-14)" },
        h("polygon", { points: "1,6 13,1 13,13 1,8", fill: "#ef4444", stroke: "#ffffff", strokeWidth: 1 }),
        h("rect", { x: 3, y: 9, width: 3, height: 5, fill: "#1e293b" }),
      );
    case "tear_stream":
      return h("path", { d: "M12 31 C10 34 9 37 12 38 C15 37 14 34 12 31 Z", fill: "#38bdf8" });
    case "question":
      return h("text", { x: 46, y: 20, fontSize: 15, fontWeight: 900, fill: "#38bdf8", stroke: "#0f172a", strokeWidth: 0.6 }, "?");
    case "exclamation":
      return h("text", { x: 48, y: 20, fontSize: 16, fontWeight: 900, fill: "#facc15", stroke: "#78350f", strokeWidth: 0.6 }, "!");
    case "sparkle":
      return h(
        "g",
        { fill: "#fef08a" },
        h("path", { d: "M50 7 L51.5 11.5 L56 13 L51.5 14.5 L50 19 L48.5 14.5 L44 13 L48.5 11.5 Z" }),
        h("path", { d: "M12 10 L13 13 L16 14 L13 15 L12 18 L11 15 L8 14 L11 13 Z" }),
      );
    case "mic":
      return h(
        "g",
        { transform: "translate(45, 33) rotate(15)" },
        h("circle", { cx: 6, cy: 4, r: 4, fill: "#94a3b8", stroke: "#1e293b", strokeWidth: 1.2 }),
        h("rect", { x: 4.5, y: 8, width: 3, height: 10, rx: 1.2, fill: "#1e293b" }),
      );
    case "camera":
      return h(
        "g",
        { transform: "translate(41, 37)" },
        h("rect", { x: 1, y: 3, width: 15, height: 11, rx: 2.5, fill: "#334155", stroke: "#e2e8f0", strokeWidth: 1.1 }),
        h("circle", { cx: 8.5, cy: 8.5, r: 3.2, fill: "#38bdf8", stroke: "#ffffff", strokeWidth: 1 }),
      );
    case "clapper":
      return h(
        "g",
        { transform: "translate(41, 36)" },
        h("rect", { x: 1, y: 4, width: 15, height: 11, rx: 2, fill: "#0f172a", stroke: "#e2e8f0", strokeWidth: 1.1 }),
        h("path", { d: "M1 7 H16", stroke: "#facc15", strokeWidth: 1.5 }),
      );
    case "star":
      return h("polygon", {
        points: "50,6 52,11 57,11 53,14 54,19 50,16 46,19 47,14 43,11 48,11",
        fill: "#facc15",
        stroke: "#92400e",
        strokeWidth: 0.9,
      });
    case "ghost":
      return h(
        "g",
        { transform: "translate(44, 10)", opacity: 0.92 },
        h("path", { d: "M7 2 C3 2 1 5 1 9 V16 L4 14 L7 16 L10 14 L13 16 V9 C13 5 11 2 7 2 Z", fill: "#e2e8f0" }),
        h("circle", { cx: 5, cy: 8, r: 1.2, fill: "#0f172a" }),
        h("circle", { cx: 9, cy: 8, r: 1.2, fill: "#0f172a" }),
      );
    case "money":
      return h(
        "g",
        { transform: "translate(41, 37) rotate(-8)" },
        h("rect", { x: 0, y: 2, width: 16, height: 10, rx: 2, fill: "#10b981", stroke: "#ecfdf5", strokeWidth: 1 }),
        h("text", { x: 8, y: 9.5, textAnchor: "middle", fontSize: 7, fontWeight: 900, fill: "#ecfdf5" }, "$"),
      );
    case "coffee":
      return h(
        "g",
        { transform: "translate(42, 37)" },
        h("rect", { x: 2, y: 4, width: 11, height: 10, rx: 2, fill: "#92400e", stroke: "#fef3c7", strokeWidth: 1.1 }),
        h("path", { d: "M13 6 C16 6 16 11 13 11", fill: "none", stroke: "#fef3c7", strokeWidth: 1.4 }),
      );
    case "pillow":
      return h("rect", { x: 7, y: 42, width: 14, height: 9, rx: 3, fill: "#a5b4fc", stroke: "#312e81", strokeWidth: 1.2 });
    case "hammer":
      return h(
        "g",
        { transform: "translate(41, 12) rotate(28)" },
        h("rect", { x: 0, y: 0, width: 14, height: 6, rx: 1.5, fill: "#94a3b8", stroke: "#1e293b", strokeWidth: 1.1 }),
        h("rect", { x: 5, y: 6, width: 4, height: 14, rx: 1.5, fill: "#92400e" }),
      );
    case "leaf":
      return h("path", {
        d: "M44 19 C44 10 53 7 57 9 C57 16 51 20 44 19 Z",
        fill: "#22c55e",
        stroke: "#dcfce7",
        strokeWidth: 1,
      });
  }
}

function buildStickerLayers(sticker: MemeSticker): SvgNode[] {
  const layers: SvgNode[] = [
    h("rect", {
      x: 2,
      y: 2,
      width: 60,
      height: 60,
      rx: 15,
      fill: sticker.bg,
      stroke: sticker.accent,
      strokeOpacity: 0.45,
      strokeWidth: 1.6,
    }),
    h("circle", { cx: 32, cy: 30, r: 22, fill: sticker.accent, fillOpacity: 0.14 }),
    buildArchetypeHead(sticker.archetype, sticker.accent),
    buildFaceExpression(sticker.expression, sticker.archetype),
  ];

  const propNode = buildPropOverlay(sticker.prop);
  if (propNode) layers.push(propNode);

  if (sticker.caption) {
    layers.push(
      h(
        "g",
        undefined,
        h("rect", {
          x: 9,
          y: 49.5,
          width: 46,
          height: 11.5,
          rx: 5.5,
          fill: "#0b0d13",
          fillOpacity: 0.9,
          stroke: sticker.accent,
          strokeWidth: 1.2,
        }),
        h(
          "text",
          {
            x: 32,
            y: 57.6,
            textAnchor: "middle",
            fontSize: sticker.caption.length > 6 ? "6.6" : "7.6",
            fontWeight: 900,
            letterSpacing: "0.03em",
            fill: "#ffffff",
          },
          sticker.caption,
        ),
      ),
    );
  }

  return layers;
}

export interface MemeStickerGraphicProps {
  sticker: MemeSticker;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Ve nhan dan Meme bang SVG vector nhe, sac net o moi kich thuoc.
 */
export function MemeStickerGraphic({
  sticker,
  size = 44,
  className = "",
  style,
}: MemeStickerGraphicProps) {
  const layers = buildStickerLayers(sticker);
  return createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 64 64",
      role: "img",
      "aria-label": sticker.label,
      className: `shrink-0 select-none ${className}`,
      style,
    },
    ...layers.map((layer, idx) => svgNodeToReact(layer, `${sticker.id}-${idx}`)),
  );
}
