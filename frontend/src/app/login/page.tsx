import type { Metadata } from "next";

import { LoginGateClient } from "@/components/auth/LoginGateClient";
import { maskExternalImageUrl } from "@/lib/opaque-url";
import type { PublicAuthConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Đăng nhập",
  description: "Đăng nhập, đăng ký tài khoản hoặc vào xem phim ngay với tư cách Khách.",
};

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

interface LoginPageAuthConfig extends PublicAuthConfig {
  forgotPasswordEnabled?: boolean;
  forgotPasswordSmtpReady?: boolean;
}

const FALLBACK_AUTH_CONFIG: LoginPageAuthConfig = {
  turnstileEnabled: false,
  turnstileSiteKey: "",
  googleEnabled: false,
  googleClientId: "",
  forgotPasswordEnabled: true,
  forgotPasswordSmtpReady: false,
};

async function fetchPublicAuthConfig(): Promise<LoginPageAuthConfig> {
  try {
    const res = await fetch(`${BASE}/api/v1/auth/config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return FALLBACK_AUTH_CONFIG;
    }
    const json = (await res.json().catch(() => null)) as {
      data?: Partial<LoginPageAuthConfig>;
    } | null;
    return json?.data ? { ...FALLBACK_AUTH_CONFIG, ...json.data } : FALLBACK_AUTH_CONFIG;
  } catch {
    return FALLBACK_AUTH_CONFIG;
  }
}

async function fetchBackdropPosters(): Promise<string[]> {
  try {
    const res = await fetch(`${BASE}/api/v1/movies/latest?page=1&limit=18`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as {
      data?: { items?: Array<{ posterUrl?: string | null; thumbUrl?: string | null }> };
    } | null;
    const items = Array.isArray(json?.data?.items) ? json.data.items : [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of items) {
      const raw = (item?.posterUrl || item?.thumbUrl || "").trim();
      if (!raw) continue;
      const masked = maskExternalImageUrl(raw)?.trim();
      if (!masked || seen.has(masked)) continue;
      seen.add(masked);
      out.push(masked);
      if (out.length >= 18) break;
    }
    return out;
  } catch {
    return [];
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [params, authConfig, backdropPosters] = await Promise.all([
    searchParams,
    fetchPublicAuthConfig(),
    fetchBackdropPosters(),
  ]);
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;

  return (
    <LoginGateClient
      nextPath={rawNext}
      authConfig={authConfig}
      backdropPosters={backdropPosters}
    />
  );
}
