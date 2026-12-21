// Tien ich mau sac va huy hieu thu hang ten nguoi dung theo Top 1/2/3.

export type NameTier = "top1" | "top2" | "top3" | "normal";

export function resolveNameTierFromRank(rank?: number | null): NameTier {
  if (rank === 1) return "top1";
  if (rank === 2) return "top2";
  if (rank === 3) return "top3";
  return "normal";
}

export function normalizeNameTier(raw?: string | null, rank?: number | null): NameTier {
  if (raw === "top1" || raw === "top2" || raw === "top3" || raw === "normal") {
    return raw;
  }
  return resolveNameTierFromRank(rank);
}

export function resolveNameTierClass(tier?: NameTier | string | null): string {
  switch (tier) {
    case "top1":
      return "text-[#ef4444] font-semibold";
    case "top2":
      return "text-[#3b82f6] font-semibold";
    case "top3":
      return "text-[#22c55e] font-semibold";
    default:
      return "";
  }
}

export function resolveRankBadgeLabel(tier?: NameTier | string | null): string | null {
  switch (tier) {
    case "top1":
      return "Top 1";
    case "top2":
      return "Top 2";
    case "top3":
      return "Top 3";
    default:
      return null;
  }
}
