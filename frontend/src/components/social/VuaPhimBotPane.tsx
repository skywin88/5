"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Bot,
  Clock,
  Film,
  Heart,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import type {
  BotHistoryResponse,
  BotMovieRecommendation,
  BotQuotaInfo,
  BotRecommendResponse,
  BotScope,
} from "@/app/api/bot/recommend/route";
import { useHydrated } from "@/lib/browser-store";
import { useRecentSearches, useRecentTopics } from "@/lib/library";

export const VUAPHIM_BOT_ID = "@vuaphimbot";

const STORAGE_PREFIX = "vuaphim_bot_history_v3:";
const MAX_SAVED_MESSAGES = 30;

const MAIN_QUICK_CHIPS = [
  "Top 10 hôm nay",
  "Xem nhiều tuần này",
  "Phim giống Mai",
  "Phim thuyết minh hay",
  "Anime mới",
  "Phim ngắn hot",
];

const ADULT_QUICK_CHIPS = [
  "Top hôm nay 18+",
  "Hentai xem nhiều",
  "Video dài mới",
  "Clip ngắn hot",
  "Nhiều lượt thích",
];

interface BotChatMessage {
  id: string;
  role: "user" | "bot";
  text: string;
  sourceQuery?: string;
  offset?: number;
  movies?: BotMovieRecommendation[];
  followUpChips?: string[];
  source?: "gemini" | "catalog";
  errorCode?: string | null;
  createdAt: number;
}

interface MainSignals {
  recentTopics: string[];
  recentSearches: string[];
}

function getStorageKey(viewerUserId: string | null | undefined, variant: BotScope): string {
  return `${STORAGE_PREFIX}${viewerUserId || "guest"}:${variant}`;
}

function getQuickChips(variant: BotScope): string[] {
  return variant === "adult" ? ADULT_QUICK_CHIPS : MAIN_QUICK_CHIPS;
}

function createWelcomeMessage(variant: BotScope): BotChatMessage {
  if (variant === "adult") {
    return {
      id: "welcome-adult",
      role: "bot",
      text: "Xin chào! Mình là trợ lý AI riêng cho khu vực /phim18. Mọi gợi ý đều lấy trực tiếp từ kho 18+ đã xác thực, hoàn toàn tách biệt với trang chính.",
      followUpChips: ADULT_QUICK_CHIPS,
      source: "catalog",
      createdAt: Date.now(),
    };
  }
  return {
    id: "welcome-main",
    role: "bot",
    text: "Xin chào! Mình là @vuaphimbot — trợ lý AI gợi ý phim của VuaPhim. Mọi gợi ý đều gắn trực tiếp với kho phim VuaPhim. Bạn muốn xem thể loại hay tâm trạng gì hôm nay?",
    followUpChips: MAIN_QUICK_CHIPS,
    source: "catalog",
    createdAt: Date.now(),
  };
}

function friendlyErrorNotice(errorCode: string | null | undefined): string | null {
  switch (errorCode) {
    case "BOT_KEY_MISSING":
      return "Chưa cấu hình khoá Gemini AI — đang hiển thị gợi ý thật trực tiếp từ kho.";
    case "BOT_UPSTREAM_ERROR":
      return "Gemini AI tạm thời phản hồi chậm — đang hiển thị gợi ý thật từ kho.";
    case "BOT_QUOTA_EXCEEDED":
      return "Bạn đã dùng hết lượt hỏi Gemini AI hôm nay. Hạn mức sẽ tự động làm mới vào ngày mai.";
    case "ADULT_GATE_REQUIRED":
      return "Vui lòng xác nhận đủ 18 tuổi để sử dụng trợ lý khu vực /phim18.";
    default:
      return null;
  }
}

function formatDuration(sec?: number | null): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatCompactCount(value?: number | null): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.floor(value));
}

function readSavedHistory(storageKey: string): BotChatMessage[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid = parsed
      .filter(
        (m): m is BotChatMessage =>
          Boolean(m) &&
          typeof m === "object" &&
          ((m as BotChatMessage).role === "user" || (m as BotChatMessage).role === "bot") &&
          typeof (m as BotChatMessage).text === "string",
      )
      .slice(-MAX_SAVED_MESSAGES);
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

function saveHistory(storageKey: string, messages: BotChatMessage[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)),
    );
  } catch {
    // Bo qua neu sessionStorage bi day hoac bi chan
  }
}

// Render markdown-lite an toan (khong dung dangerouslySetInnerHTML): **dam** va `ma`
function renderSafeBotText(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-canvas/80 px-1 py-0.5 font-mono text-[12px] text-brand"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function MoviePosterThumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="grid h-20 w-14 shrink-0 place-items-center rounded-lg border border-border bg-canvas text-muted">
        <Film className="size-5" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="h-20 w-14 shrink-0 rounded-lg border border-border bg-canvas object-cover"
    />
  );
}

export interface VuaPhimBotPaneProps {
  onBack?: () => void;
  viewerUserId?: string | null;
  // Chap nhan them "site" de tuong thich SocialFriendsWorkspace (duoc chuan hoa thanh "main")
  variant?: BotScope | "site";
}

export function VuaPhimBotPane({
  onBack,
  viewerUserId = null,
  variant = "main",
}: VuaPhimBotPaneProps) {
  const safeVariant: BotScope = variant === "adult" ? "adult" : "main";
  const key = `${viewerUserId || "guest"}:${safeVariant}`;

  if (safeVariant === "adult") {
    return (
      <VuaPhimBotPaneInner
        key={key}
        onBack={onBack}
        viewerUserId={viewerUserId || null}
        variant="adult"
        mainSignals={undefined}
      />
    );
  }

  return (
    <VuaPhimBotMainWrapper
      key={key}
      onBack={onBack}
      viewerUserId={viewerUserId || null}
    />
  );
}

// Chi doc lich su chu de / tim kiem cua trang chinh trong che do "main"
function VuaPhimBotMainWrapper({
  onBack,
  viewerUserId,
}: {
  onBack?: () => void;
  viewerUserId: string | null;
}) {
  const hydrated = useHydrated();
  const { topics } = useRecentTopics();
  const { searches } = useRecentSearches();

  const mainSignals = useMemo<MainSignals | undefined>(() => {
    if (!hydrated) return undefined;
    return {
      recentTopics: topics.slice(0, 8).map((t) => t.topic).filter(Boolean),
      recentSearches: searches.slice(0, 8).map((s) => s.keyword).filter(Boolean),
    };
  }, [hydrated, searches, topics]);

  return (
    <VuaPhimBotPaneInner
      onBack={onBack}
      viewerUserId={viewerUserId}
      variant="main"
      mainSignals={mainSignals}
    />
  );
}

function VuaPhimBotPaneInner({
  onBack,
  viewerUserId,
  variant,
  mainSignals,
}: {
  onBack?: () => void;
  viewerUserId: string | null;
  variant: BotScope;
  mainSignals?: MainSignals;
}) {
  const isAdult = variant === "adult";
  const quickChips = getQuickChips(variant);
  const storageKey = getStorageKey(viewerUserId, variant);
  const isSignedIn = Boolean(viewerUserId);

  const [messages, setMessages] = useState<BotChatMessage[]>(
    () => readSavedHistory(storageKey) ?? [createWelcomeMessage(variant)],
  );
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(isSignedIn);
  const [quota, setQuota] = useState<BotQuotaInfo | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [retentionHours, setRetentionHours] = useState(48);
  const [lastSource, setLastSource] = useState<"gemini" | "catalog" | null>(null);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string>(() => {
    const saved = readSavedHistory(storageKey);
    if (!saved) return "";
    const lastWithSource = [...saved].reverse().find((m) => m.role === "bot" && m.sourceQuery);
    if (lastWithSource?.sourceQuery) return lastWithSource.sourceQuery;
    const lastUser = [...saved].reverse().find((m) => m.role === "user");
    return lastUser?.text.replace(/^Đổi gợi ý khác:\s*/i, "") ?? "";
  });
  const [lastOffset, setLastOffset] = useState(0);

  const endRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    const controller = new AbortController();
    fetch(`/api/bot/recommend?action=history&scope=${variant}`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<BotHistoryResponse>) : null))
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        if (typeof data.retentionHours === "number" && data.retentionHours > 0) {
          setRetentionHours(data.retentionHours);
        }
        if (data.quota) {
          setQuota(data.quota);
          setQuotaExceeded(data.quota.remaining <= 0);
        }
        if (data.errorCode) {
          setLastErrorCode(data.errorCode);
        }
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          const synced = data.messages.slice(-MAX_SAVED_MESSAGES);
          setMessages(synced);
          const lastWithSource = [...synced].reverse().find((m) => m.role === "bot" && m.sourceQuery);
          if (lastWithSource?.sourceQuery) {
            setLastQuery(lastWithSource.sourceQuery);
          } else {
            const lastUser = [...synced].reverse().find((m) => m.role === "user");
            if (lastUser) setLastQuery(lastUser.text.replace(/^Đổi gợi ý khác:\s*/i, ""));
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingHistory(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [isSignedIn, variant]);

  useEffect(() => {
    saveHistory(storageKey, messages);
  }, [messages, storageKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const askBot = useCallback(
    async (rawQuery: string, opts?: { offset?: number; isRefresh?: boolean }) => {
      const clean = rawQuery.trim();
      if (!clean || busy || quotaExceeded) return;

      const offset = opts?.offset ?? 0;
      const shownSlugs: string[] = [];
      if (opts?.isRefresh || offset > 0) {
        for (const msg of messages) {
          if (msg.sourceQuery === clean && msg.movies) {
            for (const mv of msg.movies) {
              shownSlugs.push(mv.slug);
            }
          }
        }
      }

      const now = Date.now();
      const userLabel = opts?.isRefresh ? `Đổi gợi ý khác: ${clean}` : clean;
      const userMsg: BotChatMessage = {
        id: `u-${now}`,
        role: "user",
        text: userLabel,
        createdAt: now,
      };

      setMessages((prev) => [...prev, userMsg].slice(-MAX_SAVED_MESSAGES));
      setLastQuery(clean);
      setLastOffset(offset);
      setBusy(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/bot/recommend", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            query: clean,
            scope: variant,
            offset,
            excludeSlugs: shownSlugs.slice(-40),
            ...(variant === "main" && mainSignals
              ? {
                  recentTopics: mainSignals.recentTopics,
                  recentSearches: mainSignals.recentSearches,
                }
              : {}),
          }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => null)) as BotRecommendResponse | null;
        if (data?.quota) {
          setQuota(data.quota);
          setQuotaExceeded(data.quota.remaining <= 0);
        }

        const resolvedError = data?.errorCode ?? data?.code ?? null;
        setLastErrorCode(resolvedError);
        if (data?.source) {
          setLastSource(data.source);
        }

        if (res.status === 429 || resolvedError === "BOT_QUOTA_EXCEEDED") {
          setQuotaExceeded(true);
          setMessages((prev) =>
            [
              ...prev,
              {
                id: `q-${Date.now()}`,
                role: "bot" as const,
                text:
                  data?.reply ||
                  "Bạn đã dùng hết lượt hỏi Gemini AI hôm nay. Hạn mức sẽ được làm mới vào ngày mai nhé.",
                source: "catalog" as const,
                errorCode: "BOT_QUOTA_EXCEEDED",
                createdAt: Date.now(),
              },
            ].slice(-MAX_SAVED_MESSAGES),
          );
          return;
        }

        if (res.status === 403 && resolvedError === "ADULT_GATE_REQUIRED") {
          setMessages((prev) =>
            [
              ...prev,
              {
                id: `g-${Date.now()}`,
                role: "bot" as const,
                text:
                  data?.reply ||
                  "Vui lòng xác nhận đủ 18 tuổi để sử dụng trợ lý khu vực /phim18.",
                source: "catalog" as const,
                errorCode: "ADULT_GATE_REQUIRED",
                createdAt: Date.now(),
              },
            ].slice(-MAX_SAVED_MESSAGES),
          );
          return;
        }

        if (!res.ok || !data) {
          throw new Error("BOT_UNAVAILABLE");
        }

        const botMsg: BotChatMessage = {
          id: `b-${Date.now()}`,
          role: "bot",
          text: data.reply || "Mình đã chọn xong vài gợi ý cho bạn:",
          sourceQuery: clean,
          offset,
          movies: Array.isArray(data.movies) ? data.movies : [],
          followUpChips: Array.isArray(data.followUpChips) ? data.followUpChips : quickChips.slice(0, 4),
          source: data.source ?? "catalog",
          errorCode: resolvedError,
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, botMsg].slice(-MAX_SAVED_MESSAGES));
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setLastSource("catalog");
        setLastErrorCode("BOT_UPSTREAM_ERROR");
        setMessages((prev) =>
          [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: "bot" as const,
              text: "Mình chưa kết nối được tới kho dữ liệu lúc này. Bạn bấm thử lại sau vài giây nhé.",
              followUpChips: quickChips.slice(0, 4),
              source: "catalog" as const,
              errorCode: "BOT_UPSTREAM_ERROR",
              createdAt: Date.now(),
            },
          ].slice(-MAX_SAVED_MESSAGES),
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, mainSignals, messages, quickChips, quotaExceeded, variant],
  );

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      const clean = input.trim();
      if (!clean || busy || quotaExceeded) return;
      setInput("");
      void askBot(clean, { offset: 0 });
    },
    [askBot, busy, input, quotaExceeded],
  );

  const handleShuffle = useCallback(() => {
    if (quotaExceeded) return;
    const q = lastQuery || (isAdult ? "Top hôm nay 18+" : "Top 10 hôm nay");
    void askBot(q, { offset: lastOffset + 1, isRefresh: true });
  }, [askBot, isAdult, lastOffset, lastQuery, quotaExceeded]);

  const handleReset = useCallback(() => {
    abortRef.current?.abort();
    setBusy(false);
    setLastQuery("");
    setLastOffset(0);
    setLastErrorCode(null);
    setLastSource(null);
    setMessages([createWelcomeMessage(variant)]);
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // Bo qua loi storage
      }
    }
    if (isSignedIn) {
      void fetch(`/api/bot/recommend?scope=${variant}`, { method: "DELETE", cache: "no-store" }).catch(
        () => undefined,
      );
    }
  }, [isSignedIn, storageKey, variant]);

  const quotaLabel = quota
    ? quota.isVip
      ? `VIP ${quota.remaining}/${quota.limit}`
      : `Còn ${quota.remaining}/${quota.limit} lượt`
    : null;

  const activeNotice = friendlyErrorNotice(lastErrorCode);
  const statusBadgeText = lastSource === "gemini" ? "Gemini AI" : "Gợi ý nhanh từ kho";

  return (
    <div className="tg-chat-column">
      {/* Floating Glass Pill Header */}
      <div className="tg-header-wrap">
        <div className="tg-glass-header">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Quay lại danh sách"
                className="motion-btn grid size-9 shrink-0 place-items-center rounded-full text-fg hover:bg-fg/10 sm:size-10 lg:hidden"
              >
                <ArrowLeft className="size-5" />
              </button>
            )}
            <span className="relative grid size-9 shrink-0 place-items-center rounded-full border border-brand/40 bg-brand/15 text-brand sm:size-10">
              <Bot className="size-5" />
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
              />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[14px] font-bold text-fg sm:text-[14.5px]">
                  {isAdult ? "Trợ lý 18+" : "VuaPhim Bot"}
                </h2>
                <BadgeCheck className="size-4 shrink-0 text-brand" aria-label="Bot chính chủ" />
                {quotaLabel && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      quotaExceeded
                        ? "bg-[var(--ux-danger)]/15 text-[var(--ux-danger)]"
                        : quota?.isVip
                          ? "bg-amber-500/18 text-amber-300"
                          : "bg-brand/15 text-brand"
                    }`}
                  >
                    {quotaLabel}
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-muted sm:text-[11.5px]">
                {isAdult ? "Gợi ý riêng trong kho /phim18" : "Trợ lý AI gợi ý phim VuaPhim"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={busy || quotaExceeded}
              onClick={handleShuffle}
              title="Đổi gợi ý khác"
              aria-label="Đổi gợi ý khác"
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-full bg-brand/15 px-2.5 text-[11px] font-bold text-brand hover:bg-brand/25 disabled:opacity-50 sm:px-3"
            >
              <RefreshCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Đổi gợi ý</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Xoá lịch sử trò chuyện"
              aria-label="Xoá lịch sử trò chuyện"
              className="motion-btn grid size-9 place-items-center rounded-full text-muted hover:bg-fg/10 hover:text-fg"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Feed tin nhan */}
      <div className="tg-feed gap-3">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="tg-date-pill inline-flex items-center gap-1.5">
            <Sparkles className="size-3 text-brand" />
            {statusBadgeText}
          </span>
          <span className="rounded-full border border-border/70 bg-surface/65 px-2.5 py-0.5 text-[10.5px] text-muted">
            {isAdult ? "Kho /phim18 tách biệt" : isSignedIn ? `Lịch sử lưu ${retentionHours} giờ` : "Phiên khách tạm thời"}
          </span>
        </div>

        {activeNotice && !quotaExceeded && (
          <div className="mx-auto flex max-w-[95%] items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
            <AlertTriangle className="size-3.5 shrink-0 text-amber-400" />
            <span>{activeNotice}</span>
          </div>
        )}

        {loadingHistory && (
          <p className="self-center text-[11px] text-muted">Đang đồng bộ lịch sử...</p>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const msgNotice = !isUser ? friendlyErrorNotice(msg.errorCode) : null;
          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed shadow-sm sm:max-w-[82%] ${
                  isUser
                    ? "rounded-br-md bg-brand font-medium text-brand-fg"
                    : "rounded-bl-md border border-border bg-surface text-fg"
                }`}
              >
                {!isUser && msg.source && (
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        msg.source === "gemini"
                          ? "bg-brand/15 text-brand"
                          : "bg-canvas text-muted"
                      }`}
                    >
                      <Sparkles className="size-2.5" />
                      {msg.source === "gemini" ? "Gemini AI" : "Gợi ý nhanh từ kho"}
                    </span>
                  </div>
                )}

                <p className="whitespace-pre-wrap break-words">
                  {isUser ? msg.text : renderSafeBotText(msg.text)}
                </p>

                {msgNotice && msg.errorCode !== "BOT_QUOTA_EXCEEDED" && (
                  <p className="mt-1.5 text-[11px] text-amber-300/90">{msgNotice}</p>
                )}

                {!isUser && msg.movies && msg.movies.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {msg.movies.map((movie) => {
                      const durationLabel = formatDuration(movie.durationSec);
                      const likesLabel = formatCompactCount(movie.likes);
                      return (
                        <Link
                          key={movie.slug}
                          href={movie.href}
                          className="group flex items-center gap-2.5 rounded-xl border border-border bg-canvas/85 p-2 transition-colors duration-150 hover:border-brand/50 hover:bg-surface-hover"
                        >
                          <MoviePosterThumb src={movie.posterUrl} alt={movie.name} />
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-[12.5px] font-bold leading-snug text-fg group-hover:text-brand">
                              {movie.name}
                            </p>
                            {movie.originName && (
                              <p className="mt-0.5 truncate text-[10.5px] text-muted">
                                {movie.originName}
                              </p>
                            )}
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                              {movie.year && (
                                <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-muted">
                                  {movie.year}
                                </span>
                              )}
                              {movie.quality && (
                                <span className="rounded bg-brand/15 px-1.5 py-0.5 font-bold text-brand">
                                  {movie.quality}
                                </span>
                              )}
                              {movie.rating !== null && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-400">
                                  <Star className="size-2.5 fill-current" />
                                  {movie.rating}
                                </span>
                              )}
                              {isAdult && durationLabel && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-surface px-1.5 py-0.5 font-semibold text-muted">
                                  <Clock className="size-2.5" />
                                  {durationLabel}
                                </span>
                              )}
                              {isAdult && likesLabel && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-semibold text-rose-300">
                                  <Heart className="size-2.5" />
                                  {likesLabel}
                                </span>
                              )}
                              {!isAdult && movie.lang && (
                                <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-muted">
                                  {movie.lang}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 truncate text-[10px] font-medium text-brand/90">
                              {movie.reason}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}

                {!isUser && msg.sourceQuery && msg.movies && msg.movies.length > 0 && (
                  <div className="mt-2.5 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={busy || quotaExceeded}
                      onClick={() =>
                        void askBot(msg.sourceQuery ?? quickChips[0], {
                          offset: (msg.offset ?? 0) + 1,
                          isRefresh: true,
                        })
                      }
                      className="motion-btn inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50 hover:text-brand disabled:opacity-50"
                    >
                      <RefreshCw className="size-3" />
                      <span>Đổi gợi ý khác</span>
                    </button>
                  </div>
                )}
              </div>

              {!isUser && msg.followUpChips && msg.followUpChips.length > 0 && !quotaExceeded && (
                <div className="flex max-w-[95%] flex-wrap gap-1.5 pl-0.5">
                  {msg.followUpChips.map((chip) => (
                    <button
                      key={`${msg.id}-${chip}`}
                      type="button"
                      disabled={busy}
                      onClick={() => void askBot(chip, { offset: 0 })}
                      className="motion-btn rounded-full border border-border bg-surface/90 px-3 py-1.5 text-[11.5px] font-semibold text-fg hover:border-brand/60 hover:bg-brand/12 hover:text-brand disabled:opacity-50"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {busy && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-border bg-surface px-4 py-3 text-xs text-muted shadow-sm">
              <span className="size-1.5 animate-pulse rounded-full bg-brand" />
              <span className="size-1.5 animate-pulse rounded-full bg-brand [animation-delay:150ms]" />
              <span className="size-1.5 animate-pulse rounded-full bg-brand [animation-delay:300ms]" />
              <span className="ml-1">
                {isAdult ? "Đang tìm video trong kho 18+..." : "Đang tìm phim phù hợp..."}
              </span>
            </div>
          </div>
        )}

        <div ref={endRef} className="h-1 shrink-0" />
      </div>

      {/* Composer pill noi o day */}
      <div className="tg-composer-dock">
        {quotaExceeded && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-[var(--ux-danger)]/40 bg-surface/95 px-3.5 py-2 text-[11.5px] text-[var(--ux-danger)] shadow-md">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              Đã hết lượt hỏi hôm nay. Hạn mức sẽ tự động làm mới vào ngày mai.
            </span>
          </div>
        )}
        <form onSubmit={handleSubmit} className="tg-glass-composer flex items-center gap-1.5 p-1.5 pl-4">
          <input
            ref={inputRef}
            type="text"
            value={input}
            disabled={quotaExceeded}
            onChange={(e) => setInput(e.target.value)}
            maxLength={200}
            placeholder={
              quotaExceeded
                ? "Bạn đã dùng hết lượt hỏi hôm nay..."
                : isAdult
                  ? "Tìm trong kho 18+: hentai, clip ngắn, nhiều lượt thích..."
                  : "Hỏi @vuaphimbot: phim giống..., thuyết minh 2025, anime mới..."
            }
            className="min-w-0 flex-1 bg-transparent py-2 text-sm text-fg outline-none placeholder:text-muted disabled:opacity-55"
          />
          <button
            type="button"
            disabled={busy || quotaExceeded}
            onClick={handleShuffle}
            aria-label="Đổi gợi ý khác"
            title="Đổi gợi ý khác"
            className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-fg/10 hover:text-brand disabled:opacity-45"
          >
            <RefreshCw className="size-4" />
          </button>
          <button
            type="submit"
            disabled={busy || quotaExceeded || !input.trim()}
            aria-label={isAdult ? "Gửi yêu cầu tìm video" : "Gửi yêu cầu chọn phim"}
            className="motion-btn grid size-10 shrink-0 place-items-center rounded-full bg-brand text-brand-fg hover:opacity-90 disabled:opacity-40"
          >
            <Send className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
