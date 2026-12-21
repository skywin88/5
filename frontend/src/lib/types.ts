/**
 * Cac kieu du lieu phan anh dung schema cua RapPhim WareHouse API.
 * Doi chieu voi Swagger tai http://localhost:8080/swagger-ui.html
 */

export type ProviderCode =
  | "meophim.com"
  | "meophim.com-s2"
  | "meophim.com-s3"
  | "meophim.com-s4"
  | "meophim.com-s5"
  | "meophim.com-tv"
  | (string & {});

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  timestamp: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface PageResponse<T> {
  items: T[];
  meta: PageMeta;
  provider: ProviderCode;
}

export interface Taxonomy {
  id: string | null;
  name: string;
  slug: string;
}

export interface TmdbRef {
  id: string;
  type: string | null;
  season: number | null;
  voteAverage: number | null;
  voteCount: number | null;
}

export interface ImdbRef {
  id: string;
  voteAverage: number | null;
  voteCount: number | null;
}

export interface MovieSummary {
  id: string;
  slug: string;
  name: string;
  originName: string | null;
  posterUrl: string | null;
  thumbUrl: string | null;
  year: number | null;
  type: string | null;
  quality: string | null;
  lang: string | null;
  time: string | null;
  episodeCurrent: string | null;
  categories: Taxonomy[];
  countries: Taxonomy[];
  tmdb: TmdbRef | null;
  imdb: ImdbRef | null;
  provider: ProviderCode;
  modifiedAt: string | null;
}

export interface Episode {
  name: string | null;
  slug: string | null;
  filename: string | null;
  linkEmbed: string | null;
  linkM3u8: string | null;
  /** File phat truc tiep (mp4/mkv) cua kho rieng; hai nguon cong cong khong co. */
  linkDirect?: string | null;
  /** Cac duong phu de roi, chi kho rieng moi co. */
  subtitles?: Subtitle[];
  /** Danh dau tap bi khoa VIP (tu tap 2 Phim Ngan khi chua kich hoat VIP). */
  vipLocked?: boolean;
}

/** Mot duong phu de di kem tap phim. */
export interface Subtitle {
  label: string;
  lang: string;
  /** Duong dan tren backend, dang "/api/v1/homelab/subtitle?key=..." */
  url: string;
  defaultTrack: boolean;
}

export interface EpisodeServer {
  serverName: string;
  episodes: Episode[];
}

export interface MovieDetail extends Omit<MovieSummary, "categories" | "countries"> {
  content: string | null;
  trailerUrl: string | null;
  status: string | null;
  episodeTotal: string | null;
  actors: string[];
  directors: string[];
  categories: Taxonomy[];
  countries: Taxonomy[];
  servers: EpisodeServer[];
}

/** Mot phim trong ket qua duyet tim tren TheMovieDB. */
export interface TmdbDiscoverItem {
  id: string;
  title: string | null;
  originalTitle: string | null;
  originalLanguage: string | null;
  overview: string | null;
  releaseDate: string | null;
  voteAverage: number | null;
  voteCount: number | null;
  popularity: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  genreIds: number[];
}

/** Mot vai dien lay tu TheMovieDB. */
export interface TmdbCast {
  id: string | null;
  name: string | null;
  character: string | null;
  order: number | null;
  profileUrl: string | null;
}

/** Mot dien vien tren TheMovieDB kem cac phim ho tung dong. */
export interface TmdbPerson {
  id: string;
  name: string | null;
  profileUrl: string | null;
  knownForDepartment: string | null;
  films: TmdbDiscoverItem[];
}

/** Metadata day du cua mot phim tren TheMovieDB. */
export interface TmdbDetail {
  id: string;
  type: string | null;
  title: string | null;
  originalTitle: string | null;
  overview: string | null;
  tagline: string | null;
  homepage: string | null;
  status: string | null;
  releaseDate: string | null;
  runtime: number | null;
  numberOfSeasons: number | null;
  numberOfEpisodes: number | null;
  voteAverage: number | null;
  voteCount: number | null;
  popularity: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  genres: string[];
  countries: string[];
  studios: string[];
  directors: string[];
  cast: TmdbCast[];
  imdbId: string | null;
}

/** Backend da co khoa TMDB hay chua. */
export interface TmdbStatus {
  configured: boolean;
  message: string;
}

export interface ListTypeOption {
  slug: string;
  label: string;
}

/** Tham so chung cho moi truy van danh sach. */
export interface ListParams {
  page?: number;
  limit?: number;
  category?: string;
  country?: string;
  year?: number;
  sortField?: string;
  sortType?: "asc" | "desc";
  provider?: ProviderCode;
}

/** Mot kenh truyen hinh truc tiep (nguon iptv-org, phuc vu qua backend). */
export interface TvChannel {
  id: string;
  name: string;
  logo: string | null;
  group: string | null;
  url: string;
}

export interface Top10PublicItem {
  rank: number;
  pinned: boolean;
  note: string;
  views: number;
  movie: MovieSummary;
}

export interface Top10PublicResponse {
  enabled: boolean;
  title: string;
  subtitle: string;
  fillMode: "hybrid_auto" | "pinned_only" | string;
  items: Top10PublicItem[];
}

/** Mot muc trong bang xep hang xu huong xem nhieu nhat. */
export interface TrendingMovieItem {
  rank: number;
  views: number;
  periodViews: number;
  featured: boolean;
  movie: MovieSummary;
}

/** Cau hinh Turnstile CAPTCHA & Google Login cong khai cho man hinh /login. */
export interface PublicAuthConfig {
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  googleEnabled: boolean;
  googleClientId: string;
}

/** Ho so de xuat the loai & tinh cach xem phim cho nguoi dung / Khach. */
export interface ViewerRecommendations {
  effectiveGenres: string[];
  inferredGenres: string[];
  personalityLabel: string;
  source: "admin_override" | "watch_habits" | "device_rule" | string;
  customBannerNote: string;
  deviceCategory: "Mobile" | "Desktop" | "Other" | string;
}
