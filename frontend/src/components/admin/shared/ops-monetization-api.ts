import { AdminApiError, adminFetch } from "./admin-api";
import type {
  AdPartnerContract,
  AdPartnerContractInput,
  AnalyticsOverview,
  AnalyticsPeriod,
  BackupRestoreResult,
  CronJobState,
  FirewallConfig,
  GiftcodeCreateInput,
  GiftcodeEntry,
  MonetizationOverview,
  OpsOverview,
  PaymentTransaction,
  SeoConfig,
  SmtpConfigInput,
  SmtpConfigView,
  TransactionCreateInput,
  TransactionPatchInput,
  VipPlan,
  VipPlanInput,
} from "./ops-monetization-types";

// Helper tai tep nhi phan hoac CSV qua proxy co xac thuc cookie HttpOnly.
async function downloadAuthenticatedBlob(url: string, fallbackFileName: string): Promise<string> {
  const res = await fetch(url, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
  });

  if (!res.ok) {
    const parsed = (await res.json().catch(() => null)) as {
      message?: string;
      code?: string;
      details?: string[];
    } | null;
    throw new AdminApiError(
      parsed?.message?.trim() || `Không tải được tệp (HTTP ${res.status}).`,
      res.status,
      parsed?.code ?? "DOWNLOAD_ERROR",
      Array.isArray(parsed?.details) ? parsed.details : [],
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = /filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i.exec(disposition);
  const fileName = match?.[1] ? decodeURIComponent(match[1]) : fallbackFileName;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return fileName;
}

// ------------------------------------------------------------------ Analytics (v2)

export async function getAnalyticsOverview(
  period: AnalyticsPeriod = "14d",
): Promise<AnalyticsOverview> {
  const sp = new URLSearchParams({ period });
  return adminFetch<AnalyticsOverview>(`/api/admin/v2/analytics/overview?${sp.toString()}`);
}

export async function exportAnalyticsCsv(period: AnalyticsPeriod = "14d"): Promise<string> {
  const sp = new URLSearchParams({ period });
  return downloadAuthenticatedBlob(
    `/api/admin/v2/analytics/export.csv?${sp.toString()}`,
    `vuaphim-analytics-${period}.csv`,
  );
}

export async function resetAnalyticsOverview(): Promise<AnalyticsOverview | null> {
  return adminFetch<AnalyticsOverview | null>("/api/admin/v2/analytics/reset", {
    method: "POST",
  });
}

// ------------------------------------------------------------------ Monetization & VIP Finance (v2)

export async function getMonetizationOverview(): Promise<MonetizationOverview> {
  const data = await adminFetch<Partial<MonetizationOverview> | null>(
    "/api/admin/v2/monetization/overview",
  );
  return {
    plans: Array.isArray(data?.plans) ? data.plans : [],
    giftcodes: Array.isArray(data?.giftcodes) ? data.giftcodes : [],
    redemptions: Array.isArray(data?.redemptions) ? data.redemptions : [],
    transactions: Array.isArray(data?.transactions) ? data.transactions : [],
    contracts: Array.isArray(data?.contracts) ? data.contracts : [],
    summary: {
      activePlans: data?.summary?.activePlans ?? 0,
      activeGiftcodes: data?.summary?.activeGiftcodes ?? 0,
      totalGiftcodeRedemptions: data?.summary?.totalGiftcodeRedemptions ?? 0,
      confirmedRevenueVnd: data?.summary?.confirmedRevenueVnd ?? 0,
      pendingTransactions: data?.summary?.pendingTransactions ?? 0,
      activeContracts: data?.summary?.activeContracts ?? 0,
      monthlyContractRevenueVnd: data?.summary?.monthlyContractRevenueVnd ?? 0,
    },
  };
}

export async function saveVipPlan(input: VipPlanInput): Promise<VipPlan> {
  return adminFetch<VipPlan>("/api/admin/v2/monetization/plans", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteVipPlan(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/monetization/plans/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function createGiftcode(input: GiftcodeCreateInput): Promise<GiftcodeEntry[]> {
  const res = await adminFetch<
    | GiftcodeEntry
    | GiftcodeEntry[]
    | { items?: GiftcodeEntry[]; created?: GiftcodeEntry[] }
    | null
  >("/api/admin/v2/monetization/giftcodes", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (Array.isArray(res)) return res;
  if (res && "items" in res && Array.isArray(res.items)) return res.items;
  if (res && "created" in res && Array.isArray(res.created)) return res.created;
  if (res && "code" in res) return [res];
  return [];
}

export async function toggleGiftcodeActive(id: string, active: boolean): Promise<GiftcodeEntry> {
  return adminFetch<GiftcodeEntry>(
    `/api/admin/v2/monetization/giftcodes/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ active }),
    },
  );
}

export async function deleteGiftcode(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/monetization/giftcodes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function createTransaction(
  input: TransactionCreateInput,
): Promise<PaymentTransaction> {
  return adminFetch<PaymentTransaction>("/api/admin/v2/monetization/transactions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchTransactionStatus(
  id: string,
  input: TransactionPatchInput,
): Promise<PaymentTransaction> {
  return adminFetch<PaymentTransaction>(
    `/api/admin/v2/monetization/transactions/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export async function savePartnerContract(
  input: AdPartnerContractInput,
): Promise<AdPartnerContract> {
  return adminFetch<AdPartnerContract>("/api/admin/v2/monetization/contracts", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deletePartnerContract(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/monetization/contracts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Ops: SEO, Firewall, Cron, SMTP & Backup (v2)

export async function getOpsOverview(): Promise<OpsOverview> {
  const data = await adminFetch<OpsOverview>("/api/admin/v2/ops/overview");
  return {
    ...data,
    crons: Array.isArray(data?.crons) ? data.crons : [],
    backupFiles: Array.isArray(data?.backupFiles) ? data.backupFiles : [],
  };
}

export async function saveSeoConfig(config: SeoConfig): Promise<SeoConfig> {
  return adminFetch<SeoConfig>("/api/admin/v2/ops/seo", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function saveFirewallConfig(config: FirewallConfig): Promise<FirewallConfig> {
  return adminFetch<FirewallConfig>("/api/admin/v2/ops/firewall", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function saveSmtpConfig(config: SmtpConfigInput): Promise<SmtpConfigView> {
  return adminFetch<SmtpConfigView>("/api/admin/v2/ops/smtp", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function testSmtpConfig(
  toEmail: string,
): Promise<{ sent: boolean; toEmail: string }> {
  return adminFetch<{ sent: boolean; toEmail: string }>("/api/admin/v2/ops/smtp/test", {
    method: "POST",
    body: JSON.stringify({ toEmail }),
  });
}

export async function runCronJob(id: string): Promise<CronJobState> {
  return adminFetch<CronJobState>(`/api/admin/v2/ops/crons/${encodeURIComponent(id)}/run`, {
    method: "POST",
  });
}

export async function toggleCronJob(
  id: string,
  enabled: boolean,
  intervalMinutes?: number,
): Promise<CronJobState> {
  return adminFetch<CronJobState>(`/api/admin/v2/ops/crons/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      enabled,
      ...(typeof intervalMinutes === "number" ? { intervalMinutes } : {}),
    }),
  });
}

export async function exportBackupZip(): Promise<string> {
  return downloadAuthenticatedBlob("/api/admin/v2/ops/backup/export.zip", "vuaphim-backup.zip");
}

export async function restoreBackupZip(file: File): Promise<BackupRestoreResult> {
  const formData = new FormData();
  formData.append("file", file);
  return adminFetch<BackupRestoreResult>("/api/admin/v2/ops/backup/restore", {
    method: "POST",
    body: formData,
  });
}
