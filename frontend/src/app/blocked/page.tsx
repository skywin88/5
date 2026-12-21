import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { BlockedCountdownClient } from "@/components/security/BlockedCountdownClient";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

interface AccessCheckPayload {
  blocked?: boolean;
  ip?: string;
  reason?: string;
  expiresAt?: string | number | null;
}

function pickForwardHeader(hdrs: Headers, key: string): string | null {
  const val = hdrs.get(key)?.trim();
  return val ? val : null;
}

interface AccessCheckResult {
  payload: AccessCheckPayload | null;
  checkedOk: boolean;
  serverNowMs: number;
}

async function fetchAccessCheck(hdrs: Headers): Promise<AccessCheckResult> {
  const forwardHeaders: Record<string, string> = { accept: "application/json" };

  for (const key of ["cf-connecting-ip", "x-real-ip", "x-forwarded-for", "user-agent"]) {
    const val = pickForwardHeader(hdrs, key);
    if (val) forwardHeaders[key] = val;
  }

  let payload: AccessCheckPayload | null = null;
  let checkedOk = false;

  try {
    const res = await fetch(`${INTERNAL_API_BASE}/api/v1/layout/access-check`, {
      cache: "no-store",
      headers: forwardHeaders,
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      checkedOk = true;
      const json = (await res.json().catch(() => null)) as
        | { data?: AccessCheckPayload }
        | AccessCheckPayload
        | null;
      if (json && typeof json === "object") {
        payload =
          "data" in json && json.data && typeof json.data === "object"
            ? json.data
            : (json as AccessCheckPayload);
      }
    }
  } catch {
    // Giu trang thai an toan neu backend tam thoi khoi dong lai.
  }

  return { payload, checkedOk, serverNowMs: Date.now() };
}

export default async function BlockedPage() {
  const hdrs = await headers();
  const { payload, checkedOk, serverNowMs } = await fetchAccessCheck(hdrs);

  if (checkedOk && payload && payload.blocked === false) {
    redirect("/");
  }

  const fallbackIp =
    pickForwardHeader(hdrs, "cf-connecting-ip") ??
    pickForwardHeader(hdrs, "x-real-ip") ??
    pickForwardHeader(hdrs, "x-forwarded-for")?.split(",")[0]?.trim() ??
    "Không xác định";

  const ip = typeof payload?.ip === "string" && payload.ip.trim() ? payload.ip.trim() : fallbackIp;
  const reason =
    typeof payload?.reason === "string" && payload.reason.trim()
      ? payload.reason.trim()
      : "Vi phạm chính sách bảo vệ chống DevTools / thu thập dữ liệu.";

  return (
    <BlockedCountdownClient
      ip={ip}
      reason={reason}
      expiresAt={payload?.expiresAt ?? null}
      serverNowMs={serverNowMs}
    />
  );
}
