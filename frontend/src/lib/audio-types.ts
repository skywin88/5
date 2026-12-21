export interface AudioCategory {
  id: string;
  slug: string;
  name: string;
  description?: string;
  order?: number;
  enabled?: boolean;
}

export interface AudioEpisode {
  id: string;
  channelId?: string;
  channelTitle?: string;
  categoryId?: string;
  title: string;
  description?: string;
  audioUrl: string;
  streamUrl?: string;
  duration?: string;
  durationSec?: number;
  durationText?: string;
  publishedAt?: string;
  episodeNumber?: number;
  coverUrl?: string;
  playCount?: number;
  explicit?: boolean;
}

export interface AudioChannel {
  id: string;
  title: string;
  author?: string;
  description?: string;
  coverUrl: string;
  artworkUrl?: string;
  categoryId: string;
  categoryName?: string;
  sourceType?: "rss" | "apple" | "archive" | "direct" | string;
  rssUrl?: string;
  externalId?: string;
  hidden?: boolean;
  featured?: boolean;
  playCount?: number;
  order?: number;
  episodeCount?: number;
  episodes?: AudioEpisode[];
  updatedAt?: string;
}

export interface AudioHubPayload {
  enabled: boolean;
  title?: string;
  subtitle?: string;
  categories: AudioCategory[];
  channels: AudioChannel[];
  popularEpisodes?: AudioEpisode[];
  totalUniqueEpisodes?: number;
  lastSyncedAt?: string;
  updatedAt?: string;
}

export interface AudioEpisodesPage {
  items: AudioEpisode[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  totalUniqueEpisodes?: number;
  lastSyncedAt?: string;
}

export interface AudioDiscoverItem {
  source: "apple" | "archive" | string;
  externalId: string;
  title: string;
  author: string;
  description?: string;
  coverUrl: string;
  rssUrl?: string;
  streamUrl?: string;
  episodeCount?: number;
  genres?: string[];
}

export interface AudioAdminOverview {
  enabled: boolean;
  categories: AudioCategory[];
  channels: AudioChannel[];
  totalUniqueEpisodes?: number;
  lastSyncedAt?: string | null;
  lastRefreshedAt?: string | null;
}

export interface AudioSyncResult {
  totalUniqueEpisodes?: number;
  totalChannels?: number;
  updatedCovers?: number;
  lastSyncedAt?: string | null;
  message?: string;
}

export const DEFAULT_AUDIO_CATEGORIES: AudioCategory[] = [
  {
    id: "audio-18",
    slug: "audio-18",
    name: "Audio 18+",
    order: 1,
    enabled: false,
  },
  {
    id: "van-hoc-viet-nam",
    slug: "van-hoc-viet-nam",
    name: "Audio Văn học Việt Nam",
    order: 2,
    enabled: true,
  },
  {
    id: "van-hoc-the-gioi",
    slug: "van-hoc-the-gioi",
    name: "Văn học Thế giới / Kinh điển",
    order: 3,
    enabled: true,
  },
  {
    id: "sach-noi-lam-giau",
    slug: "sach-noi-lam-giau",
    name: "Sách nói Làm giàu & Kinh doanh",
    order: 4,
    enabled: true,
  },
  {
    id: "phat-trien-ban-than",
    slug: "phat-trien-ban-than",
    name: "Phát triển bản thân",
    order: 5,
    enabled: true,
  },
  {
    id: "truyen-ngon-tinh",
    slug: "truyen-ngon-tinh",
    name: "Truyện Ngôn tình & Tâm lý",
    order: 6,
    enabled: true,
  },
  {
    id: "truyen-kinh-di-trinh-tham",
    slug: "truyen-kinh-di-trinh-tham",
    name: "Truyện Trinh thám & Kinh dị",
    order: 7,
    enabled: true,
  },
  {
    id: "truyen-kiem-hiep",
    slug: "truyen-kiem-hiep",
    name: "Truyện Kiếm hiệp & Tiên hiệp",
    order: 8,
    enabled: true,
  },
  {
    id: "nghe-truyen-dem-khuya",
    slug: "nghe-truyen-dem-khuya",
    name: "Nghe truyện đêm khuya",
    order: 9,
    enabled: true,
  },
];
