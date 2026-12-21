import { api } from "@/lib/api";
import { maskExternalImageUrl, maskExternalStreamUrl, maskTvSegmentUrl } from "@/lib/opaque-url";
import type { TvChannel } from "@/lib/types";

const DIRECT_MEDIA_EXT_RE = /\.(?:mp4|mkv|webm|mov|avi|flv)(?:$|[?#])/i;

function maskChannelStreamUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return rawUrl;
  if (DIRECT_MEDIA_EXT_RE.test(trimmed)) {
    return maskTvSegmentUrl(trimmed);
  }
  return maskExternalStreamUrl(trimmed, "tv") ?? trimmed;
}

function maskTvChannels(channels: TvChannel[]): TvChannel[] {
  return channels.map((ch) => ({
    ...ch,
    logo: maskExternalImageUrl(ch.logo),
    url: maskChannelStreamUrl(ch.url),
  }));
}

export async function fetchMaskedTvChannels(): Promise<TvChannel[]> {
  const channels = await api.channels();
  return maskTvChannels(channels);
}
