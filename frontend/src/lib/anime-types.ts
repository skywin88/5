import type { AnimeSeasonCode, HeroSlideItem, HeroStudioConfig } from "@/lib/studio-types";
import type { MovieSummary } from "@/lib/types";

export interface SeasonalAnimeCard {
  id: string;
  title: string;
  originTitle: string | null;
  format: string | null;
  episodes: number | null;
  scorePercent: number | null;
  coverUrl: string | null;
  bannerUrl: string | null;
  siteUrl: string | null;
  watchProvider: string | null;
  watchSlug: string | null;
  tmdbLogoUrl: string | null;
  year?: number | null;
  quality?: string | null;
  lang?: string | null;
  modifiedAt?: string | null;
}

export interface AnimeRankItem {
  rank: number;
  id: string;
  title: string;
  subtitle: string;
  format: string;
  episodeLabel: string;
  scoreLabel: string;
  coverUrl: string;
  backdropUrl: string;
  watchProvider: string | null;
  watchSlug: string | null;
  customNote: string;
}

export interface AnimeScheduleItem {
  id: string;
  dayOfWeek: number;
  timeHHmm: string;
  airingAtEpochSec: number;
  title: string;
  episodeLabel: string;
  scoreLabel: string;
  posterUrl: string;
  watchProvider: string | null;
  watchSlug: string | null;
  custom: boolean;
}

export interface AnimeDaySchedule {
  dayOfWeek: number;
  label: string;
  shortLabel: string;
  items: AnimeScheduleItem[];
}

export interface AnimeHubPayload {
  enabled: boolean;
  featuredSeason: AnimeSeasonCode;
  featuredYear: number;
  heroSlides: HeroSlideItem[];
  latestUpdated: MovieSummary[];
  trendingMovies: MovieSummary[];
  topRatedMovies: MovieSummary[];
  animeMovies: MovieSummary[];
  seasonalItems: SeasonalAnimeCard[];
  rankTrending: AnimeRankItem[];
  rankRating: AnimeRankItem[];
  rankSeasonal: AnimeRankItem[];
  weeklySchedule: AnimeDaySchedule[];
  genres: string[];
  heroDisplayMode?: "slider" | "static" | "video";
  heroAutoplay?: boolean;
  heroMutedByDefault?: boolean;
  heroLoop?: boolean;
  heroDetails?: Array<MovieSummary & { content?: string | null }>;
  hero?: HeroStudioConfig | null;
}
