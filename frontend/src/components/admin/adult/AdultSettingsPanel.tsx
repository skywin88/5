"use client";

import { Plus, Save } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import type {
  AdultApprovalMode,
  AdultPreviewMobileMode,
  AdultSettings,
  BankChannel,
  CryptoChannel,
  PayoutChannelsConfig,
} from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import {
  getAdminPayoutChannels,
  getAdultSettings,
  updateAdminPayoutChannels,
  updateAdultSettings,
} from "../shared/adult-admin-api";

interface AdultSettingsPanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const FEATURE_TOGGLES: Array<{ key: keyof AdultSettings; label: string }> = [
  { key: "enabled", label: "BẬT phân hệ Phim 18+ (/phim18)" },
  { key: "reelsEnabled", label: "Clip ngắn (Reels 18+)" },
  { key: "moviesEnabled", label: "Phim 18+ (Video dài)" },
  { key: "hentaiEnabled", label: "Chuyên mục Hentai" },
  { key: "roomsEnabled", label: "Phòng Xem Chung 18+" },
  { key: "communityEnabled", label: "Cộng đồng & Bình luận 18+" },
  { key: "leaderboardEnabled", label: "Bảng xếp hạng đóng góp" },
  { key: "nowWatchingEnabled", label: "Mục Đang xem lúc này" },
  { key: "topTodayEnabled", label: "Top thịnh hành trong ngày" },
  { key: "dmEnabled", label: "Nhắn tin riêng (DM)" },
  { key: "imagesEnabled", label: "Bộ sưu tập ảnh" },
  { key: "tvModeEnabled", label: "Chế độ TV / Màn hình lớn" },
  { key: "quickExitEscEnabled", label: "Phím Esc Thoát nhanh" },
  { key: "allowPublicProfiles", label: "Cho phép trang cá nhân công khai (/u)" },
  { key: "allowPublicBackgrounds", label: "Cho phép ảnh nền hồ sơ công khai" },
  { key: "socialFriendsEnabled", label: "Hệ thống Kết bạn (Social Friends)" },
  { key: "socialDmEnabled", label: "Nhắn tin bạn bè (Social DM)" },
  { key: "payoutEnabled", label: "Bật chức năng Rút tiền Uploader" },
];

const KNOWN_EWALLETS = ["MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay"];

export function AdultSettingsPanel({
  canEdit,
  round,
  onNotify,
  onRefresh,
}: AdultSettingsPanelProps) {
  const [settings, setSettings] = useState<AdultSettings | null>(null);
  const [payoutConfig, setPayoutConfig] = useState<PayoutChannelsConfig | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingPayouts, setSavingPayouts] = useState(false);
  const [newBankName, setNewBankName] = useState("");
  const [newBankCode, setNewBankCode] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [data, channelsRes] = await Promise.all([
          getAdultSettings(),
          getAdminPayoutChannels()
            .then((value) => ({ ok: true as const, value }))
            .catch((reason: unknown) => ({ ok: false as const, reason })),
        ]);
        if (!cancelled) {
          setSettings({
            ...data,
            payoutEnabled: data.payoutEnabled !== false,
            payoutNotice: data.payoutNotice ?? "",
          });
          if (channelsRes.ok) {
            setPayoutConfig(channelsRes.value);
            setPayoutError(null);
          } else {
            const err = channelsRes.reason;
            const msg =
              err instanceof AdminApiError
                ? err.status === 403
                  ? `Không đủ quyền đọc cấu hình kênh chi trả (403): ${err.message}`
                  : err.message
                : "Không tải được cấu hình kênh chi trả.";
            setPayoutError(msg);
            setPayoutConfig({
              enabledEwallets: data.enabledEwallets ?? KNOWN_EWALLETS,
              banks: data.banks ?? [],
              cryptoChannels: data.cryptoChannels ?? [],
              cryptoVndRate: data.cryptoVndRate ?? 25500,
            });
          }
        }
      } catch (err) {
        if (!cancelled) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không tải được cài đặt 18+.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onNotify, round]);

  const handleSave = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canEdit || !settings || saving) return;
      setSaving(true);
      try {
        // Khoa cung approvalMode chi duoc manual_all hoac trusted_skip, khong bao gio off.
        const safeApprovalMode: AdultApprovalMode =
          settings.approvalMode === "trusted_skip" ? "trusted_skip" : "manual_all";
        const serializedR2Hours = Array.isArray(settings.r2SyncHours)
          ? settings.r2SyncHours.join(",")
          : settings.r2SyncHours;
        const saved = await updateAdultSettings({
          ...settings,
          r2SyncHours: serializedR2Hours,
          approvalMode: safeApprovalMode,
        });
        setSettings(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu toàn bộ cài đặt phân hệ Phim 18+.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Lưu cài đặt thất bại.");
      } finally {
        setSaving(false);
      }
    },
    [canEdit, onNotify, onRefresh, saving, settings],
  );

  const handleSavePayouts = useCallback(async () => {
    if (!canEdit || !payoutConfig || savingPayouts) return;
    setSavingPayouts(true);
    try {
      const saved = await updateAdminPayoutChannels({
        enabledEwallets: payoutConfig.enabledEwallets,
        banks: payoutConfig.banks,
        cryptoChannels: payoutConfig.cryptoChannels,
        cryptoVndRate: Math.max(1000, Number(payoutConfig.cryptoVndRate) || 25500),
      });
      setPayoutConfig(saved);
      broadcastLiveConfigSync();
      onNotify("ok", "Đã lưu cấu hình kênh chi trả (Ví, Ngân hàng VN & Crypto).");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Lưu kênh chi trả thất bại.");
    } finally {
      setSavingPayouts(false);
    }
  }, [canEdit, onNotify, onRefresh, payoutConfig, savingPayouts]);

  const toggleEwallet = useCallback((wallet: string) => {
    setPayoutConfig((prev) => {
      if (!prev) return prev;
      const exists = prev.enabledEwallets.includes(wallet);
      const next = exists
        ? prev.enabledEwallets.filter((w) => w !== wallet)
        : [...prev.enabledEwallets, wallet];
      return { ...prev, enabledEwallets: next };
    });
  }, []);

  const toggleBank = useCallback((bankId: string) => {
    setPayoutConfig((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        banks: prev.banks.map((b: BankChannel) =>
          b.id === bankId ? { ...b, enabled: !b.enabled } : b,
        ),
      };
    });
  }, []);

  const handleAddBank = useCallback(() => {
    const name = newBankName.trim();
    const code = newBankCode.trim().toUpperCase();
    if (!name || !code) return;
    const id = code.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    setPayoutConfig((prev) => {
      if (!prev) return prev;
      if (prev.banks.some((b) => b.id === id || b.code.toUpperCase() === code)) {
        return prev;
      }
      return {
        ...prev,
        banks: [...prev.banks, { id, name, code, enabled: true }],
      };
    });
    setNewBankName("");
    setNewBankCode("");
  }, [newBankCode, newBankName]);

  const updateCryptoChannel = useCallback(
    (id: string, patch: Partial<CryptoChannel>) => {
      setPayoutConfig((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          cryptoChannels: prev.cryptoChannels.map((c) =>
            c.id === id ? { ...c, ...patch } : c,
          ),
        };
      });
    },
    [],
  );

  if (loading || !settings) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <section className="rounded-2xl border border-border bg-surface/80 p-5">
        <h3 className="text-sm font-bold text-fg">Công tắc tính năng & Cổng 18+</h3>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_TOGGLES.map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg"
            >
              <span className={item.key === "enabled" ? "font-bold text-brand" : ""}>
                {item.label}
              </span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={Boolean(settings[item.key])}
                onChange={(e) =>
                  setSettings((prev) => (prev ? { ...prev, [item.key]: e.target.checked } : prev))
                }
                className="size-4 accent-rose-600"
              />
            </label>
          ))}
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Chế độ kiểm duyệt (không thể tắt)
          </label>
          <select
            disabled={!canEdit}
            value={settings.approvalMode === "trusted_skip" ? "trusted_skip" : "manual_all"}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, approvalMode: e.target.value as AdultApprovalMode } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="manual_all">manual_all — Duyệt thủ công tất cả</option>
            <option value="trusted_skip">trusted_skip — Trusted Uploader đăng thẳng</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            URL Thoát nhanh (Esc / Panic)
          </label>
          <input
            type="text"
            disabled={!canEdit}
            value={settings.neutralExitUrl}
            onChange={(e) =>
              setSettings((prev) => (prev ? { ...prev, neutralExitUrl: e.target.value } : prev))
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Thời hạn Cookie Cổng 18+ (ngày)
          </label>
          <input
            type="number"
            min={1}
            max={365}
            disabled={!canEdit}
            value={settings.gateCookieTtlDays}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, gateCookieTtlDays: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Thời gian duyệt dự kiến (giờ)
          </label>
          <input
            type="text"
            disabled={!canEdit}
            value={settings.reviewEtaHours}
            onChange={(e) =>
              setSettings((prev) => (prev ? { ...prev, reviewEtaHours: e.target.value } : prev))
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Số thành viên tối đa Phòng Xem Chung (2–10)
          </label>
          <input
            type="number"
            min={2}
            max={10}
            disabled={!canEdit}
            value={settings.roomsMaxMembers}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, roomsMaxMembers: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Max Clip ngắn (giây)
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.maxReelDurationSec}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, maxReelDurationSec: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Max Clip ngắn (MB)
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.maxReelSizeMb}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, maxReelSizeMb: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Max Phim 18+ (giây)
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.maxMovieDurationSec}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, maxMovieDurationSec: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Max Phim 18+ (MB)
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.maxMovieSizeMb}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, maxMovieSizeMb: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Trọng số Đăng bài
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.rankUploadWeight}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, rankUploadWeight: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Trọng số Lượt xem
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.rankViewWeight}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, rankViewWeight: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Trọng số Lượt thích
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.rankLikeWeight}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, rankLikeWeight: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Trọng số Điểm phạt
          </label>
          <input
            type="number"
            disabled={!canEdit}
            value={settings.rankPenaltyWeight}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, rankPenaltyWeight: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Đuôi Segment HLS
          </label>
          <select
            disabled={!canEdit}
            value={settings.hlsSegmentExt === "ts" ? "ts" : "jpg"}
            onChange={(e) =>
              setSettings((prev) => (prev ? { ...prev, hlsSegmentExt: e.target.value } : prev))
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="jpg">.jpg (ngụy trang)</option>
            <option value="ts">.ts (chuẩn MPEG-TS)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Độ dài Segment (2–6s)
          </label>
          <input
            type="number"
            min={2}
            max={6}
            disabled={!canEdit}
            value={settings.hlsSegmentSeconds}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, hlsSegmentSeconds: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Độ phân giải mục tiêu (px)
          </label>
          <input
            type="number"
            min={360}
            max={2160}
            disabled={!canEdit}
            value={settings.hlsTargetHeight}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, hlsTargetHeight: Number(e.target.value) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Thù lao RPM (VNĐ / 1.000 lượt xem)
          </label>
          <input
            type="number"
            min={0}
            max={1000000}
            step={500}
            disabled={!canEdit}
            value={settings.rpmVnd ?? 0}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, rpmVnd: Math.max(0, Number(e.target.value)) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Mức rút ví tối thiểu (VNĐ)
          </label>
          <input
            type="number"
            min={0}
            max={50000000}
            step={5000}
            disabled={!canEdit}
            value={settings.minPayoutVnd ?? 50000}
            onChange={(e) =>
              setSettings((prev) =>
                prev ? { ...prev, minPayoutVnd: Math.max(0, Number(e.target.value)) } : prev,
              )
            }
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
        </div>
        <div className="sm:col-span-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-semibold text-muted">
              Ghi chú / Thông báo trang Rút tiền Uploader
            </label>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                settings.payoutEnabled !== false
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-rose-500/15 text-rose-300"
              }`}
            >
              {settings.payoutEnabled !== false ? "Đang MỞ rút tiền" : "Đang TẠM NGƯNG rút tiền"}
            </span>
          </div>
          <textarea
            rows={2}
            maxLength={500}
            disabled={!canEdit}
            value={settings.payoutNotice ?? ""}
            onChange={(e) =>
              setSettings((prev) => (prev ? { ...prev, payoutNotice: e.target.value } : prev))
            }
            placeholder="Ví dụ: Lịch đối soát & chi trả định kỳ vào thứ 6 hàng tuần..."
            className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
          />
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Cài đặt Preview /phim18 &amp; Worker FFmpeg
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Cấu hình xem trước inline đè lên poster cho /phim18 (tách biệt hoàn toàn với Popup Trang chủ) và thông số cắt clip FFmpeg + R2.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span className="font-semibold">Bật Preview Inline (/phim18)</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={settings.adultPreviewEnabled !== false}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewEnabled: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>Desktop: Rê chuột</span>
            <input
              type="checkbox"
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              checked={settings.adultPreviewDesktopEnabled !== false}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewDesktopEnabled: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>TV D-pad (Focus 400ms)</span>
            <input
              type="checkbox"
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              checked={settings.adultPreviewTvEnabled !== false}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewTvEnabled: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>Thanh tiến trình mảnh</span>
            <input
              type="checkbox"
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              checked={settings.adultPreviewProgressBar !== false}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewProgressBar: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>FFmpeg Reel 4 đoạn</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={Boolean(settings.adultPreviewReelMode)}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewReelMode: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>Sinh thêm bản .webm</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={Boolean(settings.adultPreviewGenerateWebm)}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewGenerateWebm: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>Cắt preview từ .m3u8 ngoài</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={Boolean(settings.adultPreviewGenerateFromM3u8)}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewGenerateFromM3u8: e.target.checked } : prev,
                )
              }
              className="size-4 accent-amber-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2.5 text-xs text-fg">
            <span>Fallback FFmpeg cục bộ</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={settings.adultPreviewLocalFfmpegFallback !== false}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewLocalFfmpegFallback: e.target.checked } : prev,
                )
              }
              className="size-4 accent-sky-500"
            />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Chế độ Mobile (/phim18)
            </label>
            <select
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              value={settings.adultPreviewMobileMode ?? "viewport"}
              onChange={(e) =>
                setSettings((prev) =>
                  prev
                    ? {
                        ...prev,
                        adultPreviewMobileMode: e.target.value as AdultPreviewMobileMode,
                      }
                    : prev,
                )
              }
              className="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
            >
              <option value="viewport">Giữa màn hình (Viewport)</option>
              <option value="longpress">Nhấn giữ (Long-Press)</option>
              <option value="off">Tắt trên Mobile</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Độ trễ Hover (ms)
            </label>
            <input
              type="number"
              min={150}
              max={2000}
              step={10}
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              value={settings.adultPreviewHoverDelayMs ?? 300}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewHoverDelayMs: Number(e.target.value) } : prev,
                )
              }
              className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Nhấn giữ Mobile (ms)
            </label>
            <input
              type="number"
              min={250}
              max={1200}
              step={25}
              disabled={!canEdit || settings.adultPreviewEnabled === false}
              value={settings.adultPreviewLongPressMs ?? 500}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewLongPressMs: Number(e.target.value) } : prev,
                )
              }
              className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Thời lượng clip (3–6s)
            </label>
            <input
              type="number"
              min={3}
              max={6}
              disabled={!canEdit}
              value={settings.adultPreviewDurationSec ?? 4}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewDurationSec: Number(e.target.value) } : prev,
                )
              }
              className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Chiều rộng tối đa (360–720px)
            </label>
            <input
              type="number"
              min={360}
              max={720}
              step={16}
              disabled={!canEdit}
              value={settings.adultPreviewMaxWidth ?? 480}
              onChange={(e) =>
                setSettings((prev) =>
                  prev ? { ...prev, adultPreviewMaxWidth: Number(e.target.value) } : prev,
                )
              }
              className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
            />
          </div>
        </div>
      </section>

      {canEdit && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-6 text-xs font-bold text-brand-fg shadow-md hover:brightness-110 disabled:opacity-50"
          >
            <Save className="size-4" />
            <span>{saving ? "Đang lưu..." : "Lưu cài đặt Phim 18+"}</span>
          </button>
        </div>
      )}

      {payoutError && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
          {payoutError}
        </div>
      )}

      {payoutConfig && (
        <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-fg">
                Kênh chi trả: Ví điện tử, Ngân hàng VN & Crypto / Binance
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Cấu hình các kênh Uploader được phép chọn khi tạo yêu cầu rút thù lao.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={savingPayouts}
                onClick={() => void handleSavePayouts()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Save className="size-3.5" />
                <span>{savingPayouts ? "Đang lưu..." : "Lưu kênh chi trả"}</span>
              </button>
            )}
          </div>

          {/* Vi dien tu */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-fg">Ví điện tử đang bật</p>
            <div className="flex flex-wrap gap-2">
              {Array.from(new Set([...KNOWN_EWALLETS, ...payoutConfig.enabledEwallets])).map(
                (wallet) => {
                  const active = payoutConfig.enabledEwallets.includes(wallet);
                  return (
                    <label
                      key={wallet}
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                        active
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                          : "border-border bg-canvas/70 text-muted"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={active}
                        onChange={() => toggleEwallet(wallet)}
                        className="size-3.5 accent-emerald-500"
                      />
                      <span>{wallet}</span>
                    </label>
                  );
                },
              )}
            </div>
          </div>

          {/* Ngan hang VN */}
          <div className="space-y-2.5 border-t border-border/60 pt-4">
            <p className="text-xs font-semibold text-fg">
              Ngân hàng Việt Nam ({payoutConfig.banks.filter((b) => b.enabled).length}/
              {payoutConfig.banks.length} đang bật)
            </p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {payoutConfig.banks.map((bank) => (
                <label
                  key={bank.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2 text-xs text-fg"
                >
                  <span className="truncate">
                    <strong className="text-sky-300">{bank.code}</strong> · {bank.name}
                  </span>
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={bank.enabled}
                    onChange={() => toggleBank(bank.id)}
                    className="size-3.5 accent-sky-500"
                  />
                </label>
              ))}
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newBankCode}
                  onChange={(e) => setNewBankCode(e.target.value)}
                  placeholder="Mã NH (VD: TPB)"
                  className="h-8 w-32 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg"
                />
                <input
                  type="text"
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  placeholder="Tên ngân hàng (VD: TPBank)"
                  className="h-8 min-w-[200px] flex-1 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg"
                />
                <button
                  type="button"
                  onClick={handleAddBank}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-canvas px-3 text-xs font-semibold text-fg hover:border-brand"
                >
                  <Plus className="size-3.5" />
                  <span>Thêm ngân hàng</span>
                </button>
              </div>
            )}
          </div>

          {/* Crypto / Binance */}
          <div className="space-y-3 border-t border-border/60 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-fg">Kênh Crypto / Binance</p>
              <label className="flex items-center gap-2 text-xs text-muted">
                <span>Tỷ giá quy đổi (VNĐ / 1 USDT):</span>
                <input
                  type="number"
                  min={1000}
                  step={100}
                  disabled={!canEdit}
                  value={payoutConfig.cryptoVndRate}
                  onChange={(e) =>
                    setPayoutConfig((prev) =>
                      prev ? { ...prev, cryptoVndRate: Number(e.target.value) } : prev,
                    )
                  }
                  className="h-8 w-32 rounded-lg border border-border bg-canvas px-2.5 text-xs font-bold text-fg"
                />
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {payoutConfig.cryptoChannels.map((ch) => (
                <div
                  key={ch.id}
                  className="space-y-2 rounded-xl border border-border bg-canvas/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-fg">{ch.label}</p>
                      <p className="text-[11px] text-muted">
                        {ch.coin} · {ch.network}
                        {ch.requiresUid ? " · UID" : ""}
                        {ch.requiresAddress ? " · Địa chỉ ví" : ""}
                        {ch.requiresMemo ? " · Memo" : ""}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={ch.enabled}
                      onChange={(e) => updateCryptoChannel(ch.id, { enabled: e.target.checked })}
                      className="size-4 accent-amber-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[11px] text-muted">
                      Tối thiểu (VNĐ)
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        disabled={!canEdit}
                        value={ch.minVnd}
                        onChange={(e) =>
                          updateCryptoChannel(ch.id, {
                            minVnd: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg"
                      />
                    </label>
                    <label className="block text-[11px] text-muted">
                      Phí (%)
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={0.1}
                        disabled={!canEdit}
                        value={ch.feePct}
                        onChange={(e) =>
                          updateCryptoChannel(ch.id, {
                            feePct: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </form>
  );
}
