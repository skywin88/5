import type { Metadata } from "next";
import { cookies } from "next/headers";

import { AudioHubClient } from "@/components/audio/AudioHubClient";
import { MemberOnlyGate } from "@/components/auth/MemberOnlyGate";
import { maskAudioPayload, normalizeAudioHubResponse } from "@/lib/audio-mask";
import { DEFAULT_AUDIO_CATEGORIES, type AudioHubPayload } from "@/lib/audio-types";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { extractBrandName, fetchPublicSeo } from "@/lib/seo";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  const brand = extractBrandName(seo);
  return {
    title: `Audio & Sách nói · ${brand}`,
    description: `Nghe sách nói làm giàu, phát triển bản thân, truyện audio và truyện đêm khuya miễn phí tại ${brand}.`,
    alternates: { canonical: "/audio" },
  };
}

const EMPTY_HUB: AudioHubPayload = {
  enabled: true,
  title: "Sách Nói, Podcast & Truyện Audio",
  subtitle: "Nghe sách nói kinh doanh, phát triển bản thân và truyện audio xuyên suốt.",
  categories: DEFAULT_AUDIO_CATEGORIES,
  channels: [],
};

async function fetchAudioHub(): Promise<AudioHubPayload> {
  try {
    const res = await fetch(`${INTERNAL_API_BASE}/api/v1/audio/hub`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return EMPTY_HUB;
    const json = (await res.json()) as { data?: unknown };
    const normalized = json?.data ? (normalizeAudioHubResponse(json.data) as AudioHubPayload) : null;
    return normalized ? maskAudioPayload(normalized) : EMPTY_HUB;
  } catch {
    return EMPTY_HUB;
  }
}

export default async function AudioPage() {
  const cookieStore = await cookies();
  const session = await verifyViewerCookie(cookieStore.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return (
      <MemberOnlyGate
        title="Tài khoản Khách không sử dụng được dịch vụ Audio"
        description="Bạn phải đăng ký hoặc đăng nhập tài khoản thành viên mới nghe được kho Audio & Sách nói. Bấm Đăng xuất để chuyển sang trang đăng ký / đăng nhập."
        nextPath="/audio"
      />
    );
  }

  const hub = await fetchAudioHub();
  return <AudioHubClient initialHub={hub} />;
}
