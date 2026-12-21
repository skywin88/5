import { cookies } from "next/headers";
import { cache } from "react";

import { api } from "@/lib/api";
import { toInternalProvider } from "@/lib/provider-server-alias";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

/**
 * Boc React.cache() rieng cho Server Components nham tranh goi trung lap trong cung mot luot SSR
 * (giua RootLayout, generateMetadata va page) ma khong keo React.cache vao bundle client.
 */
export const serverCategories = cache((provider = "") =>
  api.categories(provider || undefined),
);

export const serverCountries = cache((provider = "") =>
  api.countries(provider || undefined),
);

function isShortDramaProvider(internalProvider: string): boolean {
  return internalProvider === "phimngan" || internalProvider.startsWith("short-");
}

export const serverDetail = cache(async (slug: string, provider = "") => {
  const internal = toInternalProvider(provider);
  let extraHeaders: Record<string, string> | undefined;
  if (isShortDramaProvider(internal)) {
    const cookieStore = await cookies().catch(() => null);
    const session = await verifyViewerCookie(cookieStore?.get(VIEWER_COOKIE_NAME)?.value).catch(() => null);
    if (session?.mode === "user" && session.backendToken) {
      extraHeaders = { "x-viewer-token": session.backendToken };
    }
  }
  return api.detail(slug, provider || undefined, extraHeaders);
});
