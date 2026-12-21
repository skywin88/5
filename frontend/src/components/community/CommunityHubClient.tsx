"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellOff,
  Bot,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Film,
  ImagePlus,
  Info,
  Link2,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  X,
} from "lucide-react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { useRoomMovieSearch, type RoomSearchMovie } from "@/components/room/useRoomMovieSearch";
import "@/components/social/telegram-chat.css";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { RealQrCode } from "@/components/ui/RealQrCode";
import { TrashIcon } from "@/components/ui/icons";
import { VuaPhimBotPane } from "@/components/social/VuaPhimBotPane";

const MemeStickerPicker = dynamic(
  () => import("@/components/ui/MemeStickerPicker").then((m) => m.MemeStickerPicker),
  { ssr: false },
);
import { toBackendCommunityGifUrl, toBrowserCommunityGifUrl, uploadCommunityGif } from "@/lib/community";
import { relativeTime } from "@/lib/format";
import {
  MemeStickerGraphic,
  getMemeStickerById,
  recordRecentStickerId,
} from "@/lib/meme-stickers";

type CommunityBadgeKind = "vip" | "mod" | null;

interface CommunityAnnouncement {
  id: string;
  title: string;
  message: string;
  authorName: string;
  authorBadge: CommunityBadgeKind;
  appointedBy: string | null;
  createdAt: string;
}

interface CommunityTopic {
  id: string;
  title: string;
  content: string;
  authorUserId: string | null;
  authorName: string;
  authorShortId: string | null;
  authorColor: string;
  authorAvatarUrl: string | null;
  authorBadge: CommunityBadgeKind;
  appointedBy: string | null;
  pinned: boolean;
  locked: boolean;
  messageCount: number;
  likesCount: number;
  viewerHasLiked: boolean;
  createdAt: string;
}

type TopicFilter = "all" | "day" | "week" | "month";

interface CommunityChatMessage {
  id: string;
  topicId: string | null;
  authorUserId: string | null;
  authorShortId: string | null;
  authorName: string;
  authorColor: string;
  authorAvatarUrl: string | null;
  authorBadge: CommunityBadgeKind;
  appointedBy: string | null;
  text: string;
  gifUrl: string | null;
  stickerId: string | null;
  edited: boolean;
  mine: boolean;
  createdAt: string;
}

const ROOM_MUTE_STORAGE_KEY = "vuaphim_room_muted_v1";

function AdminRoleBadge({ size = "xs" }: { size?: "xs" | "sm" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-violet-300/45 bg-violet-600 font-black leading-none text-white shadow-[0_0_12px_rgba(124,58,237,0.38)] ${
        size === "xs"
          ? "gap-0.5 px-1.5 py-0.5 text-[9px]"
          : "gap-1 px-2.5 py-0.5 text-[10.5px]"
      }`}
    >
      <ShieldCheck className={size === "xs" ? "size-2.5 shrink-0" : "size-3 shrink-0"} />
      <span>Quản Trị Viên</span>
    </span>
  );
}

function readMutedRooms(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ROOM_MUTE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, boolean>)
      : {};
  } catch {
    return {};
  }
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"']+)/gi;
const MOVIE_LINK_REGEX = /(?:https?:\/\/[^\s<>"']*)?\/phim\/([a-z0-9-]+)/gi;
const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_LIMIT_PX = 10;

function extractMovieSlugs(text: string): string[] {
  const seen = new Set<string>();
  for (const m of text.matchAll(MOVIE_LINK_REGEX)) {
    const slug = (m[1] || "").trim().toLowerCase();
    if (slug && !seen.has(slug)) seen.add(slug);
  }
  return Array.from(seen).slice(0, 2);
}

function slugToReadableTitle(slug: string, rawText: string): string {
  const firstLine = rawText.split("\n")[0]?.trim() ?? "";
  if (firstLine && !firstLine.includes("/phim/") && firstLine.length <= 90) {
    return firstLine.replace(/^🎬\s*/, "").trim() || slug;
  }
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function toBadgeInput(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();
  return clean === "moderator" ? "mod" : raw;
}

function renderSafeTextWithLinks(text: string): ReactNode[] {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      try {
        const parsed = new URL(part);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          return (
            <a
              key={idx}
              href={parsed.toString()}
              target="_blank"
              rel="noopener noreferrer nofollow ugc"
              className="text-brand underline break-all hover:opacity-85"
            >
              {part}
            </a>
          );
        }
      } catch {
        // Giu dang van ban thuong neu URL khong hop le.
      }
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function asIsoString(rawTime: unknown, rawMs?: unknown): string {
  if (typeof rawTime === "string" && rawTime.trim()) return rawTime.trim();
  if (typeof rawMs === "number" && Number.isFinite(rawMs) && rawMs > 0) {
    return new Date(rawMs).toISOString();
  }
  return new Date().toISOString();
}

function normalizeAnnouncement(raw: unknown): CommunityAnnouncement | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  const message =
    (typeof item.message === "string" && item.message.trim()) ||
    (typeof item.content === "string" && item.content.trim()) ||
    "";
  if (!message) return null;
  return {
    id: item.id.trim(),
    title: typeof item.title === "string" ? item.title.trim() : "",
    message,
    authorName:
      typeof item.authorName === "string" && item.authorName.trim()
        ? item.authorName.trim()
        : "Điều phối viên",
    authorBadge: resolveAvatarBadge({ badge: toBadgeInput(item.authorBadge ?? item.badge) }) ?? "mod",
    appointedBy:
      typeof item.appointedBy === "string" && item.appointedBy.trim()
        ? item.appointedBy.trim()
        : null,
    createdAt: asIsoString(item.createdAt, item.createdAtMs),
  };
}

function normalizeTopic(raw: unknown): CommunityTopic | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  if (typeof item.title !== "string" || !item.title.trim()) return null;
  const count =
    typeof item.messageCount === "number"
      ? item.messageCount
      : typeof item.replyCount === "number"
        ? item.replyCount
        : 0;
  const rawLikes = typeof item.likesCount === "number" ? item.likesCount : 0;
  return {
    id: item.id.trim(),
    title: item.title.trim(),
    content: typeof item.content === "string" ? item.content.trim() : "",
    authorUserId:
      typeof item.authorUserId === "string" && item.authorUserId.trim()
        ? item.authorUserId.trim()
        : null,
    authorName:
      typeof item.authorName === "string" && item.authorName.trim()
        ? item.authorName.trim()
        : "Thành viên",
    authorShortId: typeof item.authorShortId === "string" ? item.authorShortId : null,
    authorColor: typeof item.authorColor === "string" ? item.authorColor : "brand",
    authorAvatarUrl:
      typeof item.authorAvatarUrl === "string" && item.authorAvatarUrl.trim()
        ? item.authorAvatarUrl.trim()
        : null,
    authorBadge: resolveAvatarBadge({ badge: toBadgeInput(item.authorBadge ?? item.badge) }),
    appointedBy:
      typeof item.appointedBy === "string" && item.appointedBy.trim()
        ? item.appointedBy.trim()
        : null,
    pinned: Boolean(item.pinned),
    locked: Boolean(item.locked),
    messageCount: Math.max(0, count),
    likesCount: Math.max(0, Number.isFinite(rawLikes) ? rawLikes : 0),
    viewerHasLiked: Boolean(item.viewerHasLiked),
    createdAt: asIsoString(item.createdAt, item.createdAtMs),
  };
}

function normalizeChatMessage(raw: unknown, currentUserId: string | null): CommunityChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  const text =
    (typeof item.text === "string" && item.text) ||
    (typeof item.content === "string" && item.content) ||
    "";
  const gifUrl = toBackendCommunityGifUrl(item.gifUrl);
  const stickerId =
    typeof item.stickerId === "string" && item.stickerId.trim()
      ? item.stickerId.trim().toLowerCase()
      : null;
  if (!text.trim() && !gifUrl && !stickerId) return null;
  const authorUserId = typeof item.authorUserId === "string" ? item.authorUserId : null;
  const createdAt = asIsoString(item.createdAt, item.createdAtMs);
  const updatedRaw = typeof item.updatedAt === "string" ? item.updatedAt.trim() : "";
  const createdMs = Date.parse(createdAt);
  const updatedMs = updatedRaw ? Date.parse(updatedRaw) : Number.NaN;
  const hasLaterUpdate =
    Number.isFinite(updatedMs) && Number.isFinite(createdMs)
      ? updatedMs - createdMs > 1000
      : Boolean(updatedRaw && typeof item.createdAt === "string" && updatedRaw !== item.createdAt.trim());
  return {
    id: item.id.trim(),
    topicId: typeof item.topicId === "string" && item.topicId.trim() ? item.topicId.trim() : null,
    authorUserId,
    authorShortId: typeof item.authorShortId === "string" ? item.authorShortId : null,
    authorName:
      typeof item.authorName === "string" && item.authorName.trim()
        ? item.authorName.trim()
        : "Thành viên",
    authorColor: typeof item.authorColor === "string" ? item.authorColor : "brand",
    authorAvatarUrl:
      typeof item.authorAvatarUrl === "string" && item.authorAvatarUrl.trim()
        ? item.authorAvatarUrl.trim()
        : null,
    authorBadge: resolveAvatarBadge({ badge: toBadgeInput(item.authorBadge ?? item.badge) }),
    appointedBy:
      typeof item.appointedBy === "string" && item.appointedBy.trim()
        ? item.appointedBy.trim()
        : null,
    text,
    gifUrl,
    stickerId,
    edited: item.edited === true || hasLaterUpdate,
    mine: Boolean(item.mine) || Boolean(currentUserId && authorUserId === currentUserId),
    createdAt,
  };
}

function extractArray(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray((data as { items?: unknown[] }).items)) {
    return (data as { items: unknown[] }).items;
  }
  return [];
}

function getLocalDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateDivider(iso: string, todayKey: string, yesterdayKey: string): string {
  const key = getLocalDateKey(iso);
  if (!key) return "";
  if (todayKey && key === todayKey) return "Hôm nay";
  if (yesterdayKey && key === yesterdayKey) return "Hôm qua";
  const [y, m, d] = key.split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
}

function sortTopicsPinnedFirst(list: CommunityTopic[]): CommunityTopic[] {
  return [...list].sort((a, b) => {
    const pinDiff = Number(b.pinned) - Number(a.pinned);
    if (pinDiff !== 0) return pinDiff;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

async function fetchCommunityApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  });
  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    message?: string;
    data?: T;
  } | null;
  if (!res.ok || json?.success === false) {
    throw new Error(json?.message?.trim() || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return (json?.data ?? null) as T;
}

/**
 * Trang Dien dan & Phong Chat Cong dong (/cong-dong).
 */
export function CommunityHubClient() {
  const { mode, user, communityRole, vipActive } = useViewerSession();
  const isLoggedIn = mode === "user" && Boolean(user);
  const viewerUserId = user?.id ?? null;
  const isMod = mode === "user" && communityRole === "mod";

  const [announcements, setAnnouncements] = useState<CommunityAnnouncement[]>([]);
  const [topics, setTopics] = useState<CommunityTopic[]>([]);
  const [messages, setMessages] = useState<CommunityChatMessage[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [topicFilter, setTopicFilter] = useState<TopicFilter>("all");
  const [filterNowMs, setFilterNowMs] = useState(0);
  const [dayKeys, setDayKeys] = useState<{ today: string; yesterday: string }>({
    today: "",
    yesterday: "",
  });
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);
  const [sseState, setSseState] = useState<"connecting" | "live" | "error">("connecting");

  const [showAnnouncementForm, setShowAnnouncementForm] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const [submittingAnnouncement, setSubmittingAnnouncement] = useState(false);

  const [showTopicForm, setShowTopicForm] = useState(false);
  const [topicTitle, setTopicTitle] = useState("");
  const [topicContent, setTopicContent] = useState("");
  const [submittingTopic, setSubmittingTopic] = useState(false);

  const [chatDraft, setChatDraft] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [uploadingGif, setUploadingGif] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [likingTopicId, setLikingTopicId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const swipePaneRef = useRef<HTMLElement | null>(null);
  const swipeStateRef = useRef<{
    active: boolean;
    decided: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    startTime: number;
    dx: number;
  }>({ active: false, decided: false, dragging: false, startX: 0, startY: 0, startTime: 0, dx: 0 });
  const [movieShareOpen, setMovieShareOpen] = useState(false);
  const [movieQuery, setMovieQuery] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);
  const [botOpen, setBotOpen] = useState(false);
  const [roomInfoOpen, setRoomInfoOpen] = useState(false);
  const [roomInfoTab, setRoomInfoTab] = useState<"media" | "links" | "gif">("media");
  const [roomInfoCopied, setRoomInfoCopied] = useState(false);
  const [mutedRooms, setMutedRooms] = useState<Record<string, boolean>>(() => readMutedRooms());
  const [keyboardLift, setKeyboardLift] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<{
    msg: CommunityChatMessage;
    x: number;
    y: number;
    origin: string;
  } | null>(null);

  const selectedTopicIdRef = useRef<string | null>(selectedTopicId);
  const viewerUserIdRef = useRef<string | null>(viewerUserId);
  const chatAbortRef = useRef<AbortController | null>(null);
  const knownChatIdsRef = useRef<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const gifInputRef = useRef<HTMLInputElement | null>(null);
  const composerWrapRef = useRef<HTMLDivElement | null>(null);
  const inChatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    selectedTopicIdRef.current = selectedTopicId;
  }, [selectedTopicId]);

  useEffect(() => {
    viewerUserIdRef.current = viewerUserId;
  }, [viewerUserId]);

  // Lift composer khi ban phim ao mo tren mobile qua visualViewport
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        setKeyboardLift(0);
        return;
      }
      const delta = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardLift(delta > 60 ? delta : 0);
    };
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", onResize);
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", onResize);
    };
  }, []);

  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    const onClose = () => setCtxMenu(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [ctxMenu]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const {
    movies: shareMovies,
    searching: shareSearching,
    error: shareSearchError,
  } = useRoomMovieSearch({ keyword: movieQuery, enabled: movieShareOpen, pageSize: 12 });

  const sortedTopics = useMemo(() => sortTopicsPinnedFirst(topics), [topics]);
  const displayedTopics = useMemo(() => {
    if (topicFilter === "all") {
      return sortedTopics;
    }
    const windowMs =
      topicFilter === "day"
        ? 24 * 60 * 60 * 1000
        : topicFilter === "week"
          ? 7 * 24 * 60 * 60 * 1000
          : 30 * 24 * 60 * 60 * 1000;
    return topics
      .filter((topic) => {
        const createdMs = Date.parse(topic.createdAt);
        if (!Number.isFinite(createdMs)) return false;
        if (filterNowMs <= 0) return true;
        return filterNowMs - createdMs <= windowMs;
      })
      .sort((a, b) => {
        const scoreA = a.likesCount * 2 + a.messageCount;
        const scoreB = b.likesCount * 2 + b.messageCount;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
  }, [filterNowMs, sortedTopics, topicFilter, topics]);

  const userHasExistingTopic = useMemo(
    () =>
      Boolean(
        isLoggedIn &&
          !isMod &&
          viewerUserId &&
          topics.some((t) => t.authorUserId === viewerUserId),
      ),
    [isLoggedIn, isMod, topics, viewerUserId],
  );

  const selectedTopic = useMemo(
    () => topics.find((t) => t.id === selectedTopicId) ?? null,
    [selectedTopicId, topics],
  );
  const selectedTopicBadge = useMemo(
    () => (selectedTopic ? resolveAvatarBadge({ badge: selectedTopic.authorBadge }) : null),
    [selectedTopic],
  );
  const viewerStickerUnlocked = Boolean(isLoggedIn && (vipActive || isMod));

  const handleChangeTopicFilter = useCallback((next: TopicFilter) => {
    setFilterNowMs(Date.now());
    setTopicFilter(next);
  }, []);

  const rememberChatMessageIds = useCallback((items: ReadonlyArray<{ id: string }>) => {
    const known = knownChatIdsRef.current;
    for (const item of items) {
      if (!known.has(item.id)) {
        known.add(item.id);
      }
    }
    while (known.size > 2000) {
      const oldest = known.values().next().value;
      if (oldest === undefined) break;
      known.delete(oldest);
    }
  }, []);

  const loadChatForTopic = useCallback(async (topicId: string | null) => {
    chatAbortRef.current?.abort();
    const controller = new AbortController();
    chatAbortRef.current = controller;
    setLoadingChat(true);
    try {
      const qs = topicId ? `?topicId=${encodeURIComponent(topicId)}` : "";
      const raw = await fetchCommunityApi<unknown>(`/api/community/forum/chat${qs}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const list = extractArray(raw)
        .map((entry) => normalizeChatMessage(entry, viewerUserIdRef.current))
        .filter((item): item is CommunityChatMessage => item !== null);
      rememberChatMessageIds(list);
      if (selectedTopicIdRef.current === topicId) {
        setMessages(list);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        return;
      }
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Không tải được tin nhắn cộng đồng.",
      });
    } finally {
      if (chatAbortRef.current === controller) {
        setLoadingChat(false);
      }
    }
  }, [rememberChatMessageIds]);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
    };
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const raw = await fetchCommunityApi<unknown>("/api/community/forum/overview");
      const data = (raw && typeof raw === "object" ? raw : {}) as {
        announcements?: unknown;
        topics?: unknown;
        lobbyMessages?: unknown;
        messages?: unknown;
      };
      setFilterNowMs(Date.now());
      setAnnouncements(
        extractArray(data.announcements)
          .map(normalizeAnnouncement)
          .filter((item): item is CommunityAnnouncement => item !== null),
      );
      setTopics(
        sortTopicsPinnedFirst(
          extractArray(data.topics)
            .map(normalizeTopic)
            .filter((item): item is CommunityTopic => item !== null),
        ),
      );
      const lobbyRaw = data.lobbyMessages ?? data.messages;
      if (selectedTopicIdRef.current === null) {
        const lobbyList = extractArray(lobbyRaw)
          .map((entry) => normalizeChatMessage(entry, viewerUserIdRef.current))
          .filter((item): item is CommunityChatMessage => item !== null);
        rememberChatMessageIds(lobbyList);
        setMessages(lobbyList);
      }
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Không tải được dữ liệu diễn đàn cộng đồng.",
      });
    }
  }, [rememberChatMessageIds]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      await loadOverview();
      if (!cancelled) {
        setLoadingInitial(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadOverview]);

  useEffect(() => {
    const source = new EventSource("/api/community/events");

    const onOpen = () => setSseState("live");
    const onError = () => setSseState("error");

    const onSnapshot = (evt: MessageEvent<string>) => {
      setSseState("live");
      try {
        const data = JSON.parse(evt.data) as {
          announcements?: unknown;
          topics?: unknown;
          lobbyMessages?: unknown;
          messages?: unknown;
        };
        setFilterNowMs(Date.now());
        if (data.announcements) {
          setAnnouncements(
            extractArray(data.announcements)
              .map(normalizeAnnouncement)
              .filter((item): item is CommunityAnnouncement => item !== null),
          );
        }
        if (data.topics) {
          setTopics(
            sortTopicsPinnedFirst(
              extractArray(data.topics)
                .map(normalizeTopic)
                .filter((item): item is CommunityTopic => item !== null),
            ),
          );
        }
        const lobbyRaw = data.lobbyMessages ?? data.messages;
        if (lobbyRaw && selectedTopicIdRef.current === null) {
          const lobbyList = extractArray(lobbyRaw)
            .map((entry) => normalizeChatMessage(entry, viewerUserIdRef.current))
            .filter((item): item is CommunityChatMessage => item !== null);
          rememberChatMessageIds(lobbyList);
          setMessages(lobbyList);
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onAnnouncement = (evt: MessageEvent<string>) => {
      try {
        const parsed = normalizeAnnouncement(JSON.parse(evt.data));
        if (!parsed) return;
        setAnnouncements((prev) => [parsed, ...prev.filter((a) => a.id !== parsed.id)]);
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onAnnouncementDeleted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as { id?: string; announcementId?: string };
        const targetId = (data.id ?? data.announcementId ?? "").trim();
        if (!targetId) return;
        setAnnouncements((prev) => prev.filter((a) => a.id !== targetId));
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onTopic = (evt: MessageEvent<string>) => {
      try {
        const parsed = normalizeTopic(JSON.parse(evt.data));
        if (!parsed) return;
        setFilterNowMs(Date.now());
        setTopics((prev) => sortTopicsPinnedFirst([parsed, ...prev.filter((t) => t.id !== parsed.id)]));
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onTopicLiked = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as {
          id?: string;
          topicId?: string;
          likesCount?: unknown;
          viewerHasLiked?: unknown;
          liked?: unknown;
          actorUserId?: unknown;
          userId?: unknown;
        };
        const targetId = (data.topicId ?? data.id ?? "").trim();
        if (!targetId) return;
        const nextCount =
          typeof data.likesCount === "number" && Number.isFinite(data.likesCount)
            ? Math.max(0, data.likesCount)
            : null;
        const actorId =
          typeof data.actorUserId === "string"
            ? data.actorUserId
            : typeof data.userId === "string"
              ? data.userId
              : null;
        const actorLiked =
          typeof data.viewerHasLiked === "boolean"
            ? data.viewerHasLiked
            : typeof data.liked === "boolean"
              ? data.liked
              : null;
        setTopics((prev) =>
          prev.map((t) => {
            if (t.id !== targetId) return t;
            const sameActor = Boolean(
              actorId && viewerUserIdRef.current && actorId === viewerUserIdRef.current,
            );
            return {
              ...t,
              likesCount: nextCount ?? t.likesCount,
              viewerHasLiked:
                sameActor && actorLiked !== null ? actorLiked : t.viewerHasLiked,
            };
          }),
        );
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onTopicDeleted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as { id?: string; topicId?: string };
        const targetId = (data.id ?? data.topicId ?? "").trim();
        if (!targetId) return;
        setTopics((prev) => prev.filter((t) => t.id !== targetId));
        if (selectedTopicIdRef.current === targetId) {
          setSelectedTopicId(null);
          setMobileChatOpen(false);
          void loadChatForTopic(null);
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChat = (evt: MessageEvent<string>) => {
      try {
        const parsed = normalizeChatMessage(JSON.parse(evt.data), viewerUserIdRef.current);
        if (!parsed) return;
        const alreadyCounted = knownChatIdsRef.current.has(parsed.id);
        rememberChatMessageIds([parsed]);
        if ((parsed.topicId ?? null) === selectedTopicIdRef.current) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === parsed.id)) {
              return prev.map((m) => (m.id === parsed.id ? parsed : m));
            }
            return [...prev, parsed];
          });
        }
        if (parsed.topicId && !alreadyCounted) {
          setTopics((prev) =>
            prev.map((t) =>
              t.id === parsed.topicId ? { ...t, messageCount: t.messageCount + 1 } : t,
            ),
          );
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChatUpdated = (evt: MessageEvent<string>) => {
      try {
        const parsed = normalizeChatMessage(JSON.parse(evt.data), viewerUserIdRef.current);
        if (!parsed) return;
        setMessages((prev) => prev.map((m) => (m.id === parsed.id ? parsed : m)));
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChatDeleted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as { id?: string; messageId?: string };
        const targetId = (data.id ?? data.messageId ?? "").trim();
        if (!targetId) return;
        setMessages((prev) => prev.filter((m) => m.id !== targetId));
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChatCleared = (evt: MessageEvent<string>) => {
      try {
        const data = evt.data ? (JSON.parse(evt.data) as { topicId?: string | null }) : {};
        const clearedTopicId = data.topicId ?? null;
        if (clearedTopicId === selectedTopicIdRef.current || !evt.data) {
          setMessages([]);
        }
      } catch {
        setMessages([]);
      }
    };

    source.addEventListener("open", onOpen);
    source.addEventListener("error", onError);
    source.addEventListener("snapshot", onSnapshot as EventListener);
    source.addEventListener("announcement", onAnnouncement as EventListener);
    source.addEventListener("announcement_created", onAnnouncement as EventListener);
    source.addEventListener("announcement_deleted", onAnnouncementDeleted as EventListener);
    source.addEventListener("topic", onTopic as EventListener);
    source.addEventListener("topic_created", onTopic as EventListener);
    source.addEventListener("topic_updated", onTopic as EventListener);
    source.addEventListener("topic_liked", onTopicLiked as EventListener);
    source.addEventListener("topic_deleted", onTopicDeleted as EventListener);
    source.addEventListener("chat", onChat as EventListener);
    source.addEventListener("chat_message", onChat as EventListener);
    source.addEventListener("message", onChat as EventListener);
    source.addEventListener("chat_edited", onChatUpdated as EventListener);
    source.addEventListener("chat_updated", onChatUpdated as EventListener);
    source.addEventListener("chat_deleted", onChatDeleted as EventListener);
    source.addEventListener("chat_cleared", onChatCleared as EventListener);

    return () => {
      source.removeEventListener("open", onOpen);
      source.removeEventListener("error", onError);
      source.removeEventListener("snapshot", onSnapshot as EventListener);
      source.removeEventListener("announcement", onAnnouncement as EventListener);
      source.removeEventListener("announcement_created", onAnnouncement as EventListener);
      source.removeEventListener("announcement_deleted", onAnnouncementDeleted as EventListener);
      source.removeEventListener("topic", onTopic as EventListener);
      source.removeEventListener("topic_created", onTopic as EventListener);
      source.removeEventListener("topic_updated", onTopic as EventListener);
      source.removeEventListener("topic_liked", onTopicLiked as EventListener);
      source.removeEventListener("topic_deleted", onTopicDeleted as EventListener);
      source.removeEventListener("chat", onChat as EventListener);
      source.removeEventListener("chat_message", onChat as EventListener);
      source.removeEventListener("message", onChat as EventListener);
      source.removeEventListener("chat_edited", onChatUpdated as EventListener);
      source.removeEventListener("chat_updated", onChatUpdated as EventListener);
      source.removeEventListener("chat_deleted", onChatDeleted as EventListener);
      source.removeEventListener("chat_cleared", onChatCleared as EventListener);
      source.close();
    };
  }, [loadChatForTopic, rememberChatMessageIds]);

  useEffect(() => {
    const updateKeys = () => {
      const now = new Date();
      const prev = new Date(now);
      prev.setDate(now.getDate() - 1);
      setDayKeys({
        today: getLocalDateKey(now),
        yesterday: getLocalDateKey(prev),
      });
    };
    updateKeys();
    const timer = window.setInterval(updateKeys, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  useEffect(() => {
    if (!stickerPickerOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (composerWrapRef.current && !composerWrapRef.current.contains(event.target as Node)) {
        setStickerPickerOpen(false);
      }
    }
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [stickerPickerOpen]);

  const handleSelectTopic = useCallback(
    (topicId: string | null) => {
      setBotOpen(false);
      setRoomInfoOpen(false);
      setSelectedTopicId(topicId);
      setMobileChatOpen(true);
      setStickerPickerOpen(false);
      setEditingMsgId(null);
      setConfirmClearChat(false);
      void loadChatForTopic(topicId);
    },
    [loadChatForTopic],
  );

  const handleOpenBot = useCallback(() => {
    setBotOpen(true);
    setRoomInfoOpen(false);
    setMobileChatOpen(true);
    setStickerPickerOpen(false);
    setEditingMsgId(null);
    setConfirmClearChat(false);
  }, []);

  useEffect(() => {
    if (!roomInfoOpen && !qrOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRoomInfoOpen(false);
        setQrOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrOpen, roomInfoOpen]);

  const handleCreateAnnouncement = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!isMod || submittingAnnouncement || !announcementMessage.trim()) return;
      setSubmittingAnnouncement(true);
      setFeedback(null);
      try {
        const createdRaw = await fetchCommunityApi<unknown>("/api/community/announcements", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: announcementTitle.trim() || "Thông báo cộng đồng",
            message: announcementMessage.trim(),
          }),
        });
        const created = normalizeAnnouncement(createdRaw);
        if (created) {
          setAnnouncements((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
        }
        setAnnouncementTitle("");
        setAnnouncementMessage("");
        setShowAnnouncementForm(false);
        setFeedback({ kind: "ok", text: "Đã đăng thông báo tổng tới toàn bộ cộng đồng." });
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không tạo được thông báo tổng.",
        });
      } finally {
        setSubmittingAnnouncement(false);
      }
    },
    [announcementMessage, announcementTitle, isMod, submittingAnnouncement],
  );

  const handleDeleteAnnouncement = useCallback(
    async (id: string) => {
      if (!isMod || busyId) return;
      setBusyId(`ann-${id}`);
      try {
        await fetchCommunityApi<void>(`/api/community/announcements/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không xoá được thông báo.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, isMod],
  );

  const handleCreateTopic = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (
        !isLoggedIn ||
        userHasExistingTopic ||
        submittingTopic ||
        !topicTitle.trim() ||
        !topicContent.trim()
      ) {
        return;
      }
      setSubmittingTopic(true);
      setFeedback(null);
      try {
        const createdRaw = await fetchCommunityApi<unknown>("/api/community/forum/topics", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: topicTitle.trim(),
            content: topicContent.trim(),
          }),
        });
        const created = normalizeTopic(createdRaw);
        if (created) {
          setFilterNowMs(Date.now());
          setTopics((prev) =>
            sortTopicsPinnedFirst([created, ...prev.filter((t) => t.id !== created.id)]),
          );
          handleSelectTopic(created.id);
        }
        setTopicTitle("");
        setTopicContent("");
        setShowTopicForm(false);
        setFeedback({ kind: "ok", text: "Đã mở chủ đề thảo luận mới." });
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không tạo được chủ đề.",
        });
      } finally {
        setSubmittingTopic(false);
      }
    },
    [
      handleSelectTopic,
      isLoggedIn,
      submittingTopic,
      topicContent,
      topicTitle,
      userHasExistingTopic,
    ],
  );

  const handlePatchTopic = useCallback(
    async (topic: CommunityTopic, patch: { pinned?: boolean; locked?: boolean }) => {
      if (!isMod || busyId) return;
      setBusyId(`topic-${topic.id}`);
      try {
        const updatedRaw = await fetchCommunityApi<unknown>(
          `/api/community/forum/topics/${encodeURIComponent(topic.id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(patch),
          },
        );
        const updated = normalizeTopic(updatedRaw) ?? { ...topic, ...patch };
        setTopics((prev) => sortTopicsPinnedFirst(prev.map((t) => (t.id === topic.id ? updated : t))));
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không cập nhật được chủ đề.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, isMod],
  );

  const handleDeleteTopic = useCallback(
    async (topic: CommunityTopic) => {
      if (!isMod || busyId) return;
      setBusyId(`topic-del-${topic.id}`);
      try {
        await fetchCommunityApi<void>(`/api/community/forum/topics/${encodeURIComponent(topic.id)}`, {
          method: "DELETE",
        });
        setTopics((prev) => prev.filter((t) => t.id !== topic.id));
        if (selectedTopicId === topic.id) {
          setSelectedTopicId(null);
          setMobileChatOpen(false);
          void loadChatForTopic(null);
        }
        setFeedback({ kind: "ok", text: "Đã xoá chủ đề." });
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không xoá được chủ đề.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, isMod, loadChatForTopic, selectedTopicId],
  );

  const handleToggleLikeTopic = useCallback(
    async (topic: CommunityTopic) => {
      if (!isLoggedIn) {
        setFeedback({ kind: "err", text: "Vui lòng đăng nhập tài khoản để thả tim chủ đề." });
        return;
      }
      if (likingTopicId === topic.id) return;
      const prevLiked = topic.viewerHasLiked;
      const prevCount = topic.likesCount;
      const optimisticLiked = !prevLiked;
      const optimisticCount = Math.max(0, prevCount + (optimisticLiked ? 1 : -1));

      setLikingTopicId(topic.id);
      setTopics((prev) =>
        prev.map((t) =>
          t.id === topic.id
            ? { ...t, viewerHasLiked: optimisticLiked, likesCount: optimisticCount }
            : t,
        ),
      );

      try {
        const res = await fetchCommunityApi<{
          likesCount?: unknown;
          viewerHasLiked?: unknown;
          liked?: unknown;
        } | null>(`/api/community/forum/topics/${encodeURIComponent(topic.id)}/like`, {
          method: "POST",
        });
        const serverCount =
          res && typeof res.likesCount === "number" && Number.isFinite(res.likesCount)
            ? Math.max(0, res.likesCount)
            : optimisticCount;
        const serverLiked =
          res && typeof res.viewerHasLiked === "boolean"
            ? res.viewerHasLiked
            : res && typeof res.liked === "boolean"
              ? res.liked
              : optimisticLiked;
        setTopics((prev) =>
          prev.map((t) =>
            t.id === topic.id
              ? { ...t, likesCount: serverCount, viewerHasLiked: serverLiked }
              : t,
          ),
        );
      } catch (err) {
        setTopics((prev) =>
          prev.map((t) =>
            t.id === topic.id ? { ...t, viewerHasLiked: prevLiked, likesCount: prevCount } : t,
          ),
        );
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không cập nhật được lượt thích chủ đề.",
        });
      } finally {
        setLikingTopicId(null);
      }
    },
    [isLoggedIn, likingTopicId],
  );

  const postChatPayload = useCallback(
    async (payload: { text: string; stickerId?: string; gifUrl?: string }) => {
      const createdRaw = await fetchCommunityApi<unknown>("/api/community/forum/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...payload,
          ...(selectedTopicId ? { topicId: selectedTopicId } : {}),
        }),
      });
      const created = normalizeChatMessage(createdRaw, viewerUserId);
      if (created) {
        const alreadyCounted = knownChatIdsRef.current.has(created.id);
        rememberChatMessageIds([created]);
        setMessages((prev) =>
          prev.some((m) => m.id === created.id) ? prev : [...prev, created],
        );
        if (created.topicId && !alreadyCounted) {
          setTopics((prev) =>
            prev.map((t) =>
              t.id === created.topicId ? { ...t, messageCount: t.messageCount + 1 } : t,
            ),
          );
        }
      }
    },
    [rememberChatMessageIds, selectedTopicId, viewerUserId],
  );

  const handleSendChat = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = chatDraft.trim();
      if (!isLoggedIn || sendingChat || !text) return;
      if (selectedTopic?.locked && !isMod) return;
      setSendingChat(true);
      setChatDraft("");
      setFeedback(null);
      try {
        await postChatPayload({ text });
      } catch (err) {
        setChatDraft(text);
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không gửi được tin nhắn.",
        });
      } finally {
        setSendingChat(false);
      }
    },
    [chatDraft, isLoggedIn, isMod, postChatPayload, selectedTopic?.locked, sendingChat],
  );

  const handleSelectSticker = useCallback(
    async (stickerId: string) => {
      if (!isLoggedIn || sendingChat || !viewerStickerUnlocked) return;
      if (selectedTopic?.locked && !isMod) return;
      recordRecentStickerId(stickerId);
      setStickerPickerOpen(false);
      setSendingChat(true);
      setFeedback(null);
      try {
        await postChatPayload({ text: "", stickerId });
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không gửi được nhãn dán.",
        });
      } finally {
        setSendingChat(false);
      }
    },
    [isLoggedIn, isMod, postChatPayload, selectedTopic?.locked, sendingChat, viewerStickerUnlocked],
  );

  const handleGifFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (!isLoggedIn || !isMod || uploadingGif || sendingChat) {
        event.target.value = "";
        return;
      }
      setUploadingGif(true);
      setSendingChat(true);
      setFeedback(null);
      const pendingText = chatDraft.trim();
      try {
        const gifUrl = await uploadCommunityGif(file);
        await postChatPayload({ text: pendingText, gifUrl });
        if (pendingText) {
          setChatDraft("");
        }
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không tải được ảnh GIF lên phòng chat.",
        });
      } finally {
        event.target.value = "";
        setUploadingGif(false);
        setSendingChat(false);
      }
    },
    [chatDraft, isLoggedIn, isMod, postChatPayload, sendingChat, uploadingGif],
  );

  const handleSaveEditMessage = useCallback(
    async (event: FormEvent, messageId: string) => {
      event.preventDefault();
      const clean = editingMsgText.trim();
      if (!isMod || !clean || busyId) return;
      setBusyId(`edit-${messageId}`);
      try {
        const updatedRaw = await fetchCommunityApi<unknown>(
          `/api/community/forum/chat/${encodeURIComponent(messageId)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: clean }),
          },
        );
        const updated = normalizeChatMessage(updatedRaw, viewerUserId);
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? (updated ?? { ...m, text: clean, edited: true }) : m)),
        );
        setEditingMsgId(null);
        setEditingMsgText("");
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không sửa được tin nhắn.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, editingMsgText, isMod, viewerUserId],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!isMod || busyId) return;
      setBusyId(`del-${messageId}`);
      try {
        await fetchCommunityApi<void>(`/api/community/forum/chat/${encodeURIComponent(messageId)}`, {
          method: "DELETE",
        });
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không xoá được tin nhắn.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, isMod],
  );

  const handleClearChat = useCallback(async () => {
    if (!isMod || busyId) return;
    if (!confirmClearChat) {
      setConfirmClearChat(true);
      return;
    }
    setBusyId("clear-chat");
    try {
      const qs = selectedTopicId ? `?topicId=${encodeURIComponent(selectedTopicId)}` : "";
      await fetchCommunityApi<void>(`/api/community/forum/chat${qs}`, { method: "DELETE" });
      setMessages([]);
      setConfirmClearChat(false);
      setFeedback({ kind: "ok", text: "Đã xoá sạch toàn bộ tin nhắn trong phòng này." });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Không xoá sạch được tin nhắn.",
      });
    } finally {
      setBusyId(null);
    }
  }, [busyId, confirmClearChat, isMod, selectedTopicId]);

  const openMsgContextMenu = useCallback(
    (msg: CommunityChatMessage, clientX: number, clientY: number) => {
      const vw = typeof window !== "undefined" ? window.innerWidth : 390;
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      const menuW = 216;
      const menuH = 160;
      const left = Math.min(Math.max(8, clientX - menuW / 2), vw - menuW - 8);
      const top = Math.min(Math.max(8, clientY - 12), vh - menuH - 8);
      const originX = clientX > vw / 2 ? "right" : "left";
      const originY = clientY > vh / 2 ? "bottom" : "top";
      setCtxMenu({ msg, x: left, y: top, origin: `${originY} ${originX}` });
    },
    [],
  );

  const handleMsgContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>, msg: CommunityChatMessage) => {
      e.preventDefault();
      e.stopPropagation();
      openMsgContextMenu(msg, e.clientX, e.clientY);
    },
    [openMsgContextMenu],
  );

  const handleMsgTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>, msg: CommunityChatMessage) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      longPressStartRef.current = { x: touch.clientX, y: touch.clientY };
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        openMsgContextMenu(msg, touch.clientX, touch.clientY);
      }, LONG_PRESS_MS);
    },
    [openMsgContextMenu],
  );

  const handleMsgTouchMove = useCallback((e: ReactTouchEvent<HTMLDivElement>) => {
    const start = longPressStartRef.current;
    if (!start || longPressTimerRef.current === null || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > LONG_PRESS_MOVE_LIMIT_PX) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const clearLongPress = useCallback(() => {
    longPressStartRef.current = null;
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const handleSendMovieShare = useCallback(
    async (movie: RoomSearchMovie) => {
      if (!isLoggedIn || sendingChat) return;
      if (selectedTopic?.locked && !isMod) return;
      setSendingChat(true);
      setFeedback(null);
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const titleLine = `🎬 ${movie.name}${movie.year ? ` (${movie.year})` : ""}`;
        const urlLine = `${origin}/phim/${movie.slug}`;
        await postChatPayload({ text: `${titleLine}\n${urlLine}` });
        setMovieShareOpen(false);
        setMovieQuery("");
      } catch (err) {
        setFeedback({
          kind: "err",
          text: err instanceof Error ? err.message : "Không chia sẻ được phim.",
        });
      } finally {
        setSendingChat(false);
      }
    },
    [isLoggedIn, isMod, postChatPayload, selectedTopic?.locked, sendingChat],
  );

  const cleanInChatQuery = inChatQuery.trim().toLowerCase();
  const visibleMessages = useMemo(() => {
    if (!cleanInChatQuery) return messages;
    return messages.filter((m) => m.text.toLowerCase().includes(cleanInChatQuery));
  }, [cleanInChatQuery, messages]);

  const cleanSidebarQuery = sidebarQuery.trim().toLowerCase();
  const sidebarTopics = useMemo(() => {
    if (!cleanSidebarQuery) return displayedTopics;
    return displayedTopics.filter(
      (t) =>
        t.title.toLowerCase().includes(cleanSidebarQuery) ||
        t.content.toLowerCase().includes(cleanSidebarQuery) ||
        t.authorName.toLowerCase().includes(cleanSidebarQuery),
    );
  }, [cleanSidebarQuery, displayedTopics]);

  const handleFeedScroll = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 140);
  }, []);

  const handleScrollToBottom = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  const handlePaneTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!mobileChatOpen || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > 36) return;
      swipeStateRef.current = {
        active: true,
        decided: false,
        dragging: false,
        startX: t.clientX,
        startY: t.clientY,
        startTime: Date.now(),
        dx: 0,
      };
    },
    [mobileChatOpen],
  );

  const handlePaneTouchMove = useCallback((e: ReactTouchEvent<HTMLElement>) => {
    const st = swipeStateRef.current;
    const el = swipePaneRef.current;
    if (!st.active || !el || e.touches.length !== 1) return;
    const t = e.touches[0];
    const moveX = t.clientX - st.startX;
    const moveY = t.clientY - st.startY;
    if (!st.decided) {
      if (Math.abs(moveX) < 8 && Math.abs(moveY) < 8) return;
      st.decided = true;
      if (moveX > 0 && Math.abs(moveX) > Math.abs(moveY) * 1.2) {
        st.dragging = true;
        el.dataset.swiping = "true";
      } else {
        st.active = false;
        return;
      }
    }
    if (st.dragging) {
      st.dx = Math.max(0, moveX);
      el.style.transform = `translate3d(${st.dx}px, 0, 0)`;
    }
  }, []);

  const handlePaneTouchEnd = useCallback(() => {
    const st = swipeStateRef.current;
    const el = swipePaneRef.current;
    if (!st.active) return;
    const width = el?.clientWidth || 390;
    const velocity = st.dx / Math.max(1, Date.now() - st.startTime);
    if (el) {
      delete el.dataset.swiping;
      el.style.transform = "";
    }
    if (st.dragging && (st.dx > width * 0.3 || velocity > 0.45)) {
      setMobileChatOpen(false);
    }
    st.active = false;
    st.dragging = false;
    st.dx = 0;
  }, []);

  const shareUrl =
    typeof window !== "undefined" ? window.location.href : "/cong-dong";

  const roomKey = selectedTopic?.id ?? "lobby";
  const isCurrentRoomMuted = Boolean(mutedRooms[roomKey]);
  const toggleCurrentRoomMute = useCallback(() => {
    setMutedRooms((prev) => {
      const next = { ...prev, [roomKey]: !prev[roomKey] };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(ROOM_MUTE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Bo qua loi storage
        }
      }
      return next;
    });
  }, [roomKey]);

  const roomInfoStats = useMemo(() => {
    const participants = new Set<string>();
    const modMap = new Map<
      string,
      {
        key: string;
        userId: string | null;
        name: string;
        avatarUrl: string | null;
        color: string;
        appointedBy: string | null;
      }
    >();

    for (const msg of messages) {
      const pKey = msg.authorUserId || msg.authorShortId || msg.authorName;
      if (pKey) participants.add(pKey);
      if (msg.authorBadge === "mod" && pKey && !modMap.has(pKey)) {
        modMap.set(pKey, {
          key: pKey,
          userId: msg.authorUserId,
          name: msg.authorName,
          avatarUrl: msg.authorAvatarUrl,
          color: msg.authorColor,
          appointedBy: msg.appointedBy,
        });
      }
    }

    if (!selectedTopic) {
      for (const topic of topics) {
        const tKey = topic.authorUserId || topic.authorShortId || topic.authorName;
        if (tKey) participants.add(tKey);
        if (topic.authorBadge === "mod" && tKey && !modMap.has(tKey)) {
          modMap.set(tKey, {
            key: tKey,
            userId: topic.authorUserId,
            name: topic.authorName,
            avatarUrl: topic.authorAvatarUrl,
            color: topic.authorColor,
            appointedBy: topic.appointedBy,
          });
        }
      }
      for (const ann of announcements) {
        if (ann.authorBadge === "mod" && ann.authorName && !modMap.has(ann.authorName)) {
          modMap.set(ann.authorName, {
            key: ann.authorName,
            userId: null,
            name: ann.authorName,
            avatarUrl: null,
            color: "slate",
            appointedBy: ann.appointedBy,
          });
        }
      }
    } else if (selectedTopic.authorBadge === "mod") {
      const tKey =
        selectedTopic.authorUserId || selectedTopic.authorShortId || selectedTopic.authorName;
      if (tKey && !modMap.has(tKey)) {
        modMap.set(tKey, {
          key: tKey,
          userId: selectedTopic.authorUserId,
          name: selectedTopic.authorName,
          avatarUrl: selectedTopic.authorAvatarUrl,
          color: selectedTopic.authorColor,
          appointedBy: selectedTopic.appointedBy,
        });
      }
    }

    return {
      recentCount: participants.size,
      mods: Array.from(modMap.values()),
    };
  }, [announcements, messages, selectedTopic, topics]);

  // Loc Media / Links / GIF truc tiep tu danh sach tin nhan 24h dang tai
  const roomSharedMedia = useMemo(() => {
    const mediaItems: Array<{
      id: string;
      kind: "movie" | "sticker";
      title: string;
      href?: string;
      stickerId?: string;
      authorName: string;
    }> = [];
    const linkItems: Array<{ id: string; url: string; authorName: string; createdAt: string }> = [];
    const gifItems: Array<{ id: string; src: string; authorName: string }> = [];

    for (const msg of [...messages].reverse()) {
      if (msg.gifUrl) {
        const src = toBrowserCommunityGifUrl(msg.gifUrl);
        if (src) gifItems.push({ id: msg.id, src, authorName: msg.authorName });
      }
      if (msg.stickerId) {
        const sticker = getMemeStickerById(msg.stickerId);
        if (sticker) {
          mediaItems.push({
            id: `st-${msg.id}`,
            kind: "sticker",
            title: sticker.label,
            stickerId: msg.stickerId,
            authorName: msg.authorName,
          });
        }
      }
      if (msg.text) {
        for (const slug of extractMovieSlugs(msg.text)) {
          mediaItems.push({
            id: `mv-${msg.id}-${slug}`,
            kind: "movie",
            title: slugToReadableTitle(slug, msg.text),
            href: `/phim/${encodeURIComponent(slug)}`,
            authorName: msg.authorName,
          });
        }
        for (const match of msg.text.matchAll(URL_SPLIT_REGEX)) {
          const url = match[1]?.trim();
          if (!url) continue;
          try {
            const parsed = new URL(url);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
              linkItems.push({
                id: `lk-${msg.id}-${linkItems.length}`,
                url: parsed.toString(),
                authorName: msg.authorName,
                createdAt: msg.createdAt,
              });
            }
          } catch {
            // Bo qua URL loi
          }
        }
      }
    }

    return { mediaItems, linkItems, gifItems };
  }, [messages]);

  const canDeleteSelectedTopic = Boolean(selectedTopic && isMod);

  return (
    <div className="w-full px-0 py-0 md:pl-20 lg:py-3 lg:pl-[5.5rem] lg:pr-3">
      {/* Khung Telegram Web A full-viewport: sidebar noi ben trai + chat floating glass pill ben phai */}
      <div className="tg-shell tg-wallpaper">
        {/* Cot 1: Sidebar kieu Telegram Web A (search pill + dong chat tron + FAB tao chu de) */}
        <aside
          className={`${
            mobileChatOpen ? "is-hidden-mobile hidden lg:flex" : "flex"
          } tg-sidebar`}
          aria-label="Danh sách phòng và chủ đề"
        >
          <div className="flex items-center gap-2 px-3 pb-2 pt-3">
            <div className="tg-search-pill">
              <Search className="size-4 shrink-0 text-muted" />
              <input
                type="search"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder="Tìm phòng, chủ đề, tác giả..."
                className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
              />
              {sidebarQuery && (
                <button
                  type="button"
                  onClick={() => setSidebarQuery("")}
                  aria-label="Xoá tìm kiếm"
                  className="grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            {isMod && (
              <button
                type="button"
                onClick={() => setShowAnnouncementForm((v) => !v)}
                aria-label="Đăng thông báo tổng"
                title="Đăng thông báo tổng (Mod)"
                className={`motion-btn grid size-10 shrink-0 place-items-center rounded-full border ${
                  showAnnouncementForm
                    ? "border-brand bg-brand text-brand-fg"
                    : "border-border bg-surface-hover text-brand hover:border-brand/60"
                }`}
              >
                <Megaphone className="size-4" />
              </button>
            )}
          </div>

          {feedback && (
            <div
              role={feedback.kind === "err" ? "alert" : "status"}
              className={`motion-fade-up mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                feedback.kind === "err"
                  ? "border-[var(--ux-danger)]/40 bg-[var(--ux-danger)]/12 text-[var(--ux-danger)]"
                  : "border-[var(--ux-mint)]/40 bg-[var(--ux-mint)]/12 text-[var(--ux-mint)]"
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="shrink-0 font-bold underline"
              >
                Ẩn
              </button>
            </div>
          )}

          {/* Thanh loc nhanh kieu Telegram */}
          <div
            role="tablist"
            aria-label="Lọc chủ đề diễn đàn"
            className="mx-3 mb-2 grid grid-cols-4 gap-1 rounded-full border border-border bg-canvas/75 p-1"
          >
            {(
              [
                { id: "all", label: "Tất cả" },
                { id: "day", label: "Ngày" },
                { id: "week", label: "Tuần" },
                { id: "month", label: "Tháng" },
              ] as const
            ).map((tab) => {
              const active = topicFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleChangeTopicFilter(tab.id)}
                  className={`motion-btn rounded-full px-1 py-1.5 text-[11px] font-semibold ${
                    active
                      ? "bg-brand text-brand-fg shadow-sm"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Form tao Thong bao tong cho Mod */}
          {isMod && showAnnouncementForm && (
            <form
              onSubmit={handleCreateAnnouncement}
              className="motion-fade-up mx-3 mb-2 space-y-2 rounded-2xl border border-brand/40 bg-canvas p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-fg">
                  <AdminRoleBadge size="xs" /> Thông báo tổng
                </span>
                <button
                  type="button"
                  onClick={() => setShowAnnouncementForm(false)}
                  className="text-muted hover:text-fg"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <input
                value={announcementTitle}
                onChange={(e) => setAnnouncementTitle(e.target.value)}
                maxLength={120}
                placeholder="Tiêu đề ngắn..."
                className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg outline-none focus:border-brand"
              />
              <textarea
                required
                rows={2}
                value={announcementMessage}
                onChange={(e) => setAnnouncementMessage(e.target.value)}
                maxLength={500}
                placeholder="Nội dung thông báo..."
                className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg outline-none focus:border-brand"
              />
              <button
                type="submit"
                disabled={submittingAnnouncement || !announcementMessage.trim()}
                className="motion-btn w-full rounded-full bg-brand py-1.5 font-bold text-brand-fg disabled:opacity-45"
              >
                {submittingAnnouncement ? "Đang đăng..." : "Đăng thông báo"}
              </button>
            </form>
          )}

          {/* Form tao chu de moi (mo bang FAB +) */}
          {showTopicForm && isLoggedIn && !userHasExistingTopic && (
            <form
              onSubmit={handleCreateTopic}
              className="motion-fade-up mx-3 mb-2 space-y-2 rounded-2xl border border-brand/40 bg-canvas p-3 text-xs"
            >
              <input
                required
                maxLength={140}
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="Tiêu đề chủ đề..."
                className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg outline-none focus:border-brand"
              />
              <textarea
                required
                rows={3}
                maxLength={1000}
                value={topicContent}
                onChange={(e) => setTopicContent(e.target.value)}
                placeholder="Mô tả ngắn hoặc câu hỏi mở đầu..."
                className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg outline-none focus:border-brand"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-muted">Tối đa 1 chủ đề / tài khoản</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowTopicForm(false)}
                    className="motion-btn rounded-full bg-surface-hover px-3 py-1 text-[11px] font-semibold text-fg"
                  >
                    Huỷ
                  </button>
                  <button
                    type="submit"
                    disabled={submittingTopic || !topicTitle.trim() || !topicContent.trim()}
                    className="motion-btn rounded-full bg-brand px-3.5 py-1 text-[11px] font-bold text-brand-fg disabled:opacity-45"
                  >
                    {submittingTopic ? "Đang đăng..." : "Đăng"}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Danh sach dong hoi thoai kieu Telegram Web A */}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-20">
            <button
              type="button"
              onClick={() => handleSelectTopic(null)}
              className={`tg-chat-row mb-0.5 ${!botOpen && selectedTopicId === null ? "is-active" : ""}`}
            >
              <span
                className={`grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold ${
                  !botOpen && selectedTopicId === null
                    ? "bg-brand-fg/15 text-brand-fg"
                    : "bg-brand/18 text-brand"
                }`}
              >
                <MessageSquare className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14.5px] font-bold">Phòng Chat Cộng Đồng</span>
                  <span className="tg-row-muted inline-flex shrink-0 items-center gap-1 text-[11px]">
                    <span
                      className={`size-2 rounded-full ${
                        sseState === "live"
                          ? "motion-pulse-live bg-[var(--ux-mint)]"
                          : sseState === "error"
                            ? "bg-[var(--ux-danger)]"
                            : "motion-pulse-live bg-[var(--ux-warn)]"
                      }`}
                    />
                    Live
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="tg-row-muted truncate text-[12.5px] text-muted">
                    {sseState === "live"
                      ? "Sảnh trò chuyện chung thời gian thực"
                      : sseState === "error"
                        ? "Đang thử nối lại..."
                        : "Đang kết nối SSE..."}
                  </span>
                  <span className="tg-row-badge shrink-0 rounded-full bg-brand px-2 py-0.5 text-[10.5px] font-bold text-brand-fg tabular-nums">
                    {messages.length > 99 ? "99+" : messages.length || "Mới"}
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleOpenBot}
              className={`tg-chat-row mb-0.5 ${botOpen ? "is-active" : ""}`}
            >
              <span
                className={`relative grid size-12 shrink-0 place-items-center rounded-full border ${
                  botOpen
                    ? "border-brand-fg/30 bg-brand-fg/15 text-brand-fg"
                    : "border-brand/35 bg-brand/15 text-brand"
                }`}
              >
                <Bot className="size-5" />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 right-0.5 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-[14px] font-bold">VuaPhim Bot</span>
                    <BadgeCheck className="size-3.5 shrink-0 text-current opacity-90" />
                  </span>
                  <span className="tg-row-muted shrink-0 rounded-full bg-brand/15 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-brand">
                    BOT
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="tg-row-muted truncate text-[12px] text-muted">
                    @vuaphimbot · Gợi ý phim thật từ kho
                  </span>
                </div>
              </div>
            </button>

            {announcements.length > 0 && (
              <div className="my-2 space-y-1.5 px-1">
                {announcements.map((ann) => (
                  <div
                    key={ann.id}
                    className="motion-fade-up rounded-xl border border-brand/35 bg-brand/8 px-3 py-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-bold text-fg">
                        {ann.authorBadge === "vip" ? (
                          <RoleBadgePill badge="vip" size="xs" />
                        ) : (
                          <AdminRoleBadge size="xs" />
                        )}
                        <span className="truncate">{ann.title || "Thông báo tổng"}</span>
                      </span>
                      {isMod && (
                        <button
                          type="button"
                          disabled={busyId === `ann-${ann.id}`}
                          onClick={() => void handleDeleteAnnouncement(ann.id)}
                          aria-label="Xoá thông báo tổng"
                          className="shrink-0 text-[var(--ux-danger)] hover:underline disabled:opacity-45"
                        >
                          <TrashIcon width={12} height={12} />
                        </button>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-muted">{ann.message}</p>
                  </div>
                ))}
              </div>
            )}

            {loadingInitial ? (
              <div className="space-y-2 p-2">
                <div className="skeleton h-16 rounded-2xl" />
                <div className="skeleton h-16 rounded-2xl" />
                <div className="skeleton h-16 rounded-2xl" />
              </div>
            ) : sidebarTopics.length === 0 ? (
              <p className="m-2 rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted">
                {cleanSidebarQuery
                  ? `Không tìm thấy chủ đề khớp "${sidebarQuery.trim()}".`
                  : topicFilter === "all"
                    ? "Chưa có chủ đề diễn đàn nào. Bấm nút + bên dưới để mở chủ đề đầu tiên!"
                    : "Không có chủ đề nổi bật trong khoảng thời gian này."}
              </p>
            ) : (
              sidebarTopics.map((topic) => {
                const active = !botOpen && selectedTopicId === topic.id;
                const topicBadge = resolveAvatarBadge({ badge: topic.authorBadge });
                return (
                  <div key={topic.id} className="group mb-0.5">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectTopic(topic.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectTopic(topic.id);
                        }
                      }}
                      className={`tg-chat-row ${active ? "is-active" : ""}`}
                    >
                      {topic.authorUserId ? (
                        <UserActionPopover
                          userId={topic.authorUserId}
                          displayName={topic.authorName}
                          avatarUrl={topic.authorAvatarUrl}
                          fallbackColor={topic.authorColor}
                          badge={topicBadge}
                          isSelf={Boolean(viewerUserId && topic.authorUserId === viewerUserId)}
                          triggerClassName="shrink-0 rounded-full hover:opacity-90"
                        >
                          <AvatarWithFrame
                            src={topic.authorAvatarUrl}
                            alt={topic.authorName}
                            fallbackText={topic.authorName}
                            fallbackColor={topic.authorColor}
                            badge={topicBadge}
                            size={40}
                          />
                        </UserActionPopover>
                      ) : (
                        <AvatarWithFrame
                          src={topic.authorAvatarUrl}
                          alt={topic.authorName}
                          fallbackText={topic.authorName}
                          fallbackColor={topic.authorColor}
                          badge={topicBadge}
                          size={40}
                        />
                      )}
                      <div className="relative z-10 min-w-0 flex-1 pl-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {topic.pinned && (
                              <span
                                className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-bold uppercase ${
                                  active
                                    ? "bg-brand-fg/20 text-brand-fg"
                                    : "bg-brand/18 text-brand"
                                }`}
                              >
                                Ghim
                              </span>
                            )}
                            <span className="truncate text-[14px] font-semibold">{topic.title}</span>
                          </span>
                          <span
                            suppressHydrationWarning
                            className="tg-row-muted shrink-0 text-[11px] text-muted"
                          >
                            {relativeTime(topic.createdAt) ?? "vừa xong"}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="tg-row-muted truncate text-[12.5px] text-muted">
                            {topic.authorName}: {topic.content || "Chủ đề thảo luận"}
                          </span>
                          <span className="tg-row-badge shrink-0 rounded-full bg-surface-strong px-2 py-0.5 text-[10.5px] font-bold text-fg tabular-nums">
                            {topic.messageCount}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Nut tron FAB kieu Telegram Web A de tao chu de moi */}
          {isLoggedIn && !userHasExistingTopic && (
            <button
              type="button"
              onClick={() => setShowTopicForm((v) => !v)}
              aria-label={showTopicForm ? "Đóng form tạo chủ đề" : "Tạo chủ đề mới"}
              title="Tạo chủ đề thảo luận mới"
              className="tg-fab"
            >
              {showTopicForm ? <X className="size-6" /> : <Plus className="size-6" />}
            </button>
          )}
        </aside>

        {/* Cot 2: Khung chat Telegram Web A — header & composer pill NOI DE len feed cuon ben duoi */}
        <section
          ref={swipePaneRef}
          onTouchStart={handlePaneTouchStart}
          onTouchMove={handlePaneTouchMove}
          onTouchEnd={handlePaneTouchEnd}
          onTouchCancel={handlePaneTouchEnd}
          style={keyboardLift > 0 ? { paddingBottom: keyboardLift } : undefined}
          className={`${
            mobileChatOpen ? "is-open-mobile flex" : "is-closed-mobile hidden lg:flex"
          } tg-chat-pane tg-swipe-pane`}
        >
          {botOpen ? (
            <VuaPhimBotPane onBack={() => setMobileChatOpen(false)} viewerUserId={viewerUserId} />
          ) : (
          <div className="tg-chat-column">
            {/* Floating Glass Pill Header (1 hang gon gang) */}
            <div className="tg-header-wrap">
              <div className="tg-glass-header">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(false)}
                    aria-label="Quay lại danh sách"
                    className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-fg hover:bg-fg/10 lg:hidden"
                  >
                    <ArrowLeft className="size-5" />
                  </button>
                  {selectedTopic ? (
                    <div className={selectedTopicBadge ? "shrink-0 px-2.5 sm:px-3" : "shrink-0"}>
                      {selectedTopic.authorUserId ? (
                        <UserActionPopover
                          userId={selectedTopic.authorUserId}
                          displayName={selectedTopic.authorName}
                          avatarUrl={selectedTopic.authorAvatarUrl}
                          fallbackColor={selectedTopic.authorColor}
                          badge={selectedTopicBadge}
                          isSelf={Boolean(viewerUserId && selectedTopic.authorUserId === viewerUserId)}
                          triggerClassName="shrink-0 rounded-full hover:opacity-90"
                        >
                          <AvatarWithFrame
                            src={selectedTopic.authorAvatarUrl}
                            alt={selectedTopic.authorName}
                            fallbackText={selectedTopic.authorName}
                            fallbackColor={selectedTopic.authorColor}
                            badge={selectedTopicBadge}
                            size={selectedTopicBadge ? 34 : 38}
                          />
                        </UserActionPopover>
                      ) : (
                        <AvatarWithFrame
                          src={selectedTopic.authorAvatarUrl}
                          alt={selectedTopic.authorName}
                          fallbackText={selectedTopic.authorName}
                          fallbackColor={selectedTopic.authorColor}
                          badge={selectedTopicBadge}
                          size={selectedTopicBadge ? 34 : 38}
                        />
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRoomInfoOpen(true)}
                      aria-label="Xem thông tin phòng chat"
                      className="motion-btn grid size-10 shrink-0 place-items-center rounded-full bg-brand/20 text-brand hover:bg-brand/30"
                    >
                      <MessageSquare className="size-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRoomInfoOpen(true)}
                    aria-label="Xem thông tin phòng chat"
                    className="group min-w-0 flex-1 rounded-xl px-1 py-0.5 text-left transition-colors hover:bg-fg/5"
                  >
                    <div className="flex items-center gap-1.5">
                      <h2 className="truncate text-[14.5px] font-bold text-fg group-hover:text-brand">
                        {selectedTopic ? selectedTopic.title : "Phòng Chat Cộng Đồng"}
                      </h2>
                      {selectedTopic?.pinned && (
                        <span className="shrink-0 rounded-full bg-brand/20 px-1.5 py-0.5 text-[9.5px] font-bold text-brand">
                          Ghim
                        </span>
                      )}
                      {selectedTopic?.locked && (
                        <span className="shrink-0 rounded-full bg-[var(--ux-danger)]/20 px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--ux-danger)]">
                          Khoá
                        </span>
                      )}
                      <Info className="size-3.5 shrink-0 text-muted/70 group-hover:text-brand" />
                    </div>
                    <p className="truncate text-[11.5px] text-muted">
                      {selectedTopic
                        ? `${selectedTopic.authorName} · ${selectedTopic.messageCount} bình luận`
                        : `${displayedTopics.length} chủ đề · ${sseState === "live" ? "trực tuyến" : sseState === "error" ? "đang nối lại" : "đang kết nối"}`}
                    </p>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="Tìm trong phòng chat"
                    aria-expanded={inChatSearchOpen}
                    onClick={() => {
                      setInChatSearchOpen((prev) => {
                        const next = !prev;
                        if (!next) setInChatQuery("");
                        else window.setTimeout(() => inChatSearchInputRef.current?.focus(), 40);
                        return next;
                      });
                    }}
                    className={`motion-btn grid size-10 place-items-center rounded-full ${
                      inChatSearchOpen
                        ? "bg-brand/20 text-brand"
                        : "text-fg/80 hover:bg-fg/10"
                    }`}
                  >
                    <Search className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Chia sẻ phòng chat cộng đồng"
                    onClick={() => {
                      setQrCopied(false);
                      setQrOpen(true);
                    }}
                    className="motion-btn grid size-10 place-items-center rounded-full text-fg/80 hover:bg-fg/10"
                  >
                    <QrCode className="size-4" />
                  </button>
                  {selectedTopic && (
                    <button
                      type="button"
                      disabled={likingTopicId === selectedTopic.id}
                      onClick={() => void handleToggleLikeTopic(selectedTopic)}
                      aria-pressed={selectedTopic.viewerHasLiked}
                      className={`motion-btn inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-bold ${
                        selectedTopic.viewerHasLiked
                          ? "bg-rose-500/20 text-rose-300"
                          : "text-muted hover:bg-fg/10 hover:text-fg"
                      }`}
                    >
                      ♥ <span className="tabular-nums">{selectedTopic.likesCount}</span>
                    </button>
                  )}
                  {isMod && messages.length > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleClearChat()}
                      onMouseLeave={() => setConfirmClearChat(false)}
                      className={`motion-btn hidden h-9 shrink-0 items-center rounded-full px-2.5 text-[11px] font-bold sm:inline-flex ${
                        confirmClearChat
                          ? "bg-[var(--ux-danger)] text-white"
                          : "bg-[var(--ux-danger)]/15 text-[var(--ux-danger)]"
                      }`}
                    >
                      {confirmClearChat ? "Xác nhận?" : "Xoá sạch"}
                    </button>
                  )}
                </div>
              </div>

              {inChatSearchOpen && (
                <div className="tg-inchat-search">
                  <Search className="size-4 shrink-0 text-muted" />
                  <input
                    ref={inChatSearchInputRef}
                    type="search"
                    value={inChatQuery}
                    onChange={(e) => setInChatQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setInChatQuery("");
                        setInChatSearchOpen(false);
                      }
                    }}
                    placeholder="Tìm tin nhắn trong phòng..."
                    className="h-9 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
                  />
                  {cleanInChatQuery && (
                    <span className="shrink-0 text-[11px] font-bold text-brand">
                      {visibleMessages.length}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Đóng tìm kiếm"
                    onClick={() => {
                      setInChatQuery("");
                      setInChatSearchOpen(false);
                    }}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-fg/10 hover:text-fg"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Stream tin nhan cuon chui ben duoi header pill & composer pill */}
            <div
              ref={feedRef}
              onScroll={handleFeedScroll}
              onClick={() => {
                if (ctxMenu) setCtxMenu(null);
              }}
              className="tg-feed"
            >
              {selectedTopic && (selectedTopic.content || isMod || canDeleteSelectedTopic) && (
                <div className="motion-fade-up mb-3 rounded-2xl border border-brand/30 bg-surface/90 p-3.5 text-xs shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-brand">
                      {selectedTopic.content ? "Nội dung chủ đề" : "Quản lý chủ đề"}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isMod && (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              void handlePatchTopic(selectedTopic, { pinned: !selectedTopic.pinned })
                            }
                            className="motion-btn rounded-full border border-border bg-canvas/80 px-2.5 py-0.5 text-[11px] font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                          >
                            {selectedTopic.pinned ? "Bỏ ghim" : "Ghim"}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              void handlePatchTopic(selectedTopic, { locked: !selectedTopic.locked })
                            }
                            className="motion-btn rounded-full border border-border bg-canvas/80 px-2.5 py-0.5 text-[11px] font-semibold text-fg hover:border-amber-400/50 disabled:opacity-45"
                          >
                            {selectedTopic.locked ? "Mở khoá" : "Khoá"}
                          </button>
                        </>
                      )}
                      {canDeleteSelectedTopic && (
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => void handleDeleteTopic(selectedTopic)}
                          className="motion-btn rounded-full border border-[var(--ux-danger)]/40 bg-[var(--ux-danger)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ux-danger)] hover:bg-[var(--ux-danger)]/20 disabled:opacity-45"
                        >
                          Xoá chủ đề
                        </button>
                      )}
                    </div>
                  </div>
                  {selectedTopic.content && (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm text-fg/95">
                      {renderSafeTextWithLinks(selectedTopic.content)}
                    </p>
                  )}
                </div>
              )}

              {loadingChat ? (
                <div className="space-y-3 py-4">
                  <div className="skeleton h-14 w-3/4 rounded-2xl" />
                  <div className="skeleton ml-auto h-12 w-2/3 rounded-2xl" />
                  <div className="skeleton h-16 w-4/5 rounded-2xl" />
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-border bg-surface/80 px-6 py-8 text-center">
                  <MessageSquare className="mb-2 size-8 text-brand" />
                  <p className="text-sm font-semibold text-fg">
                    {cleanInChatQuery
                      ? `Không tìm thấy tin nhắn khớp "${inChatQuery.trim()}".`
                      : selectedTopic
                        ? "Chủ đề chưa có bình luận nào."
                        : "Phòng chat đang sẵn sàng."}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Gửi lời chào hoặc bấm biểu tượng phim để chia sẻ phim hay!
                  </p>
                </div>
              ) : (
                visibleMessages.map((msg, idx) => {
                  const prev = idx > 0 ? visibleMessages[idx - 1] : null;
                  const currDateKey = getLocalDateKey(msg.createdAt);
                  const prevDateKey = prev ? getLocalDateKey(prev.createdAt) : "";
                  const showDateDivider = Boolean(currDateKey && currDateKey !== prevDateKey);
                  const dateLabel = showDateDivider
                    ? formatDateDivider(msg.createdAt, dayKeys.today, dayKeys.yesterday)
                    : "";
                  const prevAuthorKey = prev ? (prev.authorUserId ?? prev.authorName) : null;
                  const currAuthorKey = msg.authorUserId ?? msg.authorName;
                  const prevMs = prev ? Date.parse(prev.createdAt) : Number.NaN;
                  const currMs = Date.parse(msg.createdAt);
                  const isGrouped =
                    Boolean(prev) &&
                    !showDateDivider &&
                    prevAuthorKey === currAuthorKey &&
                    Number.isFinite(prevMs) &&
                    Number.isFinite(currMs) &&
                    currMs - prevMs >= 0 &&
                    currMs - prevMs <= 5 * 60_000;
                  const isEditing = editingMsgId === msg.id;
                  const isMine = msg.mine || Boolean(viewerUserId && msg.authorUserId === viewerUserId);
                  const canDeleteThis = isMod;
                  const msgBadge = resolveAvatarBadge({ badge: msg.authorBadge });
                  const sticker = msg.stickerId ? getMemeStickerById(msg.stickerId) : undefined;
                  const gifSrc = msg.gifUrl ? toBrowserCommunityGifUrl(msg.gifUrl) : null;
                  return (
                    <Fragment key={msg.id}>
                      {showDateDivider && dateLabel && (
                        <span suppressHydrationWarning className="tg-date-pill">
                          {dateLabel}
                        </span>
                      )}
                      <div
                        onContextMenu={(e) => handleMsgContextMenu(e, msg)}
                        onTouchStart={(e) => handleMsgTouchStart(e, msg)}
                        onTouchMove={handleMsgTouchMove}
                        onTouchEnd={clearLongPress}
                        onTouchCancel={clearLongPress}
                        className={`tg-bubble-wrap ${isMine ? "is-out" : "is-in"} ${
                          isGrouped ? "mt-1" : "mt-2.5"
                        }`}
                      >
                        {!isMine &&
                          (isGrouped ? (
                            <div className="w-8 shrink-0" aria-hidden="true" />
                          ) : msg.authorUserId ? (
                            <UserActionPopover
                              userId={msg.authorUserId}
                              displayName={msg.authorName}
                              avatarUrl={msg.authorAvatarUrl}
                              fallbackColor={msg.authorColor}
                              badge={msgBadge}
                              isSelf={isMine}
                              triggerClassName="self-end shrink-0 rounded-full hover:opacity-90"
                            >
                              <AvatarWithFrame
                                src={msg.authorAvatarUrl}
                                alt={msg.authorName}
                                fallbackText={msg.authorName}
                                fallbackColor={msg.authorColor}
                                badge={msgBadge}
                                size={32}
                              />
                            </UserActionPopover>
                          ) : (
                            <AvatarWithFrame
                              src={msg.authorAvatarUrl}
                              alt={msg.authorName}
                              fallbackText={msg.authorName}
                              fallbackColor={msg.authorColor}
                              badge={msgBadge}
                              size={32}
                              className="self-end"
                            />
                          ))}
                        <div
                          className={`min-w-0 px-3.5 py-2 ${
                            isMine ? "tg-bubble-out" : "tg-bubble-in"
                          }`}
                        >
                          {!isGrouped && !isMine && (
                            <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                              {msg.authorUserId ? (
                                <UserActionPopover
                                  userId={msg.authorUserId}
                                  displayName={msg.authorName}
                                  avatarUrl={msg.authorAvatarUrl}
                                  fallbackColor={msg.authorColor}
                                  badge={msgBadge}
                                  isSelf={isMine}
                                  triggerClassName="text-xs font-bold text-brand hover:underline"
                                >
                                  <span>{msg.authorName}</span>
                                </UserActionPopover>
                              ) : (
                                <span className="text-xs font-bold text-brand">{msg.authorName}</span>
                              )}
                              {msgBadge === "mod" ? (
                                <AdminRoleBadge size="xs" />
                              ) : msgBadge ? (
                                <RoleBadgePill badge={msgBadge} size="xs" />
                              ) : null}
                            </div>
                          )}

                          {isEditing ? (
                            <form
                              onSubmit={(e) => void handleSaveEditMessage(e, msg.id)}
                              className="mt-1 flex flex-wrap gap-1.5"
                            >
                              <input
                                value={editingMsgText}
                                maxLength={500}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                className="min-h-[36px] min-w-[160px] flex-1 rounded-full border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand"
                              />
                              <button
                                type="submit"
                                disabled={!editingMsgText.trim() || Boolean(busyId)}
                                className="motion-btn rounded-full bg-surface px-3 py-1 text-[11px] font-bold text-fg"
                              >
                                Lưu
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(null);
                                  setEditingMsgText("");
                                }}
                                className="motion-btn rounded-full bg-canvas/50 px-3 py-1 text-[11px] font-semibold text-fg"
                              >
                                Huỷ
                              </button>
                            </form>
                          ) : (
                            <>
                              {msg.text.trim().length > 0 && (
                                <>
                                  <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">
                                    {renderSafeTextWithLinks(msg.text)}
                                  </p>
                                  {extractMovieSlugs(msg.text).map((slug) => (
                                    <Link
                                      key={slug}
                                      href={`/phim/${encodeURIComponent(slug)}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="tg-movie-card"
                                    >
                                      <span className="flex min-w-0 items-center gap-2">
                                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand/15 text-brand">
                                          <Film className="size-4" />
                                        </span>
                                        <span className="min-w-0">
                                          <span className="block truncate text-xs font-bold text-fg">
                                            {slugToReadableTitle(slug, msg.text)}
                                          </span>
                                          <span className="block truncate text-[10px] text-muted">
                                            /phim/{slug}
                                          </span>
                                        </span>
                                      </span>
                                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[10px] font-bold text-brand-fg">
                                        Xem ngay
                                        <ExternalLink className="size-3" />
                                      </span>
                                    </Link>
                                  ))}
                                </>
                              )}
                              {sticker && (
                                <div
                                  className="mt-1 inline-block"
                                  title={`${sticker.label} (${sticker.code})`}
                                >
                                  <MemeStickerGraphic sticker={sticker} size={76} />
                                </div>
                              )}
                              {gifSrc && (
                                <div className="mt-1.5">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={gifSrc}
                                    alt="Ảnh GIF cộng đồng"
                                    loading="lazy"
                                    className="max-h-48 max-w-full rounded-xl bg-black/30 object-contain sm:max-w-[260px]"
                                  />
                                </div>
                              )}
                              <div className="tg-bubble-muted mt-1 flex items-center justify-end gap-2 text-[10px] text-muted">
                                {msg.edited && <span className="italic">đã sửa</span>}
                                <span suppressHydrationWarning>
                                  {relativeTime(msg.createdAt) ?? "vừa xong"}
                                </span>
                                {isMod && msg.text.trim().length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditingMsgText(msg.text);
                                    }}
                                    className="hover:underline"
                                  >
                                    Sửa
                                  </button>
                                )}
                                {canDeleteThis && (
                                  <button
                                    type="button"
                                    disabled={Boolean(busyId)}
                                    onClick={() => void handleDeleteMessage(msg.id)}
                                    className="hover:underline"
                                  >
                                    Xoá
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </Fragment>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Nut cuon xuong cuoi noi kieu Telegram */}
            {showScrollBottom && (
              <button
                type="button"
                onClick={handleScrollToBottom}
                aria-label="Cuộn xuống tin mới nhất"
                className="tg-scroll-fab motion-pop-in"
              >
                <ChevronDown className="size-5" />
              </button>
            )}

            {/* Floating Glass Pill Composer */}
            <div className="tg-composer-dock">
              <div className="tg-glass-composer px-2 py-1.5 sm:px-2.5">
                {!isLoggedIn ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 text-xs">
                    <span className="text-fg">
                      Đăng nhập để nhắn tin &amp; tạo chủ đề mới.
                    </span>
                    <Link
                      href="/login?next=/cong-dong"
                      className="motion-btn shrink-0 rounded-full bg-brand px-4 py-1.5 font-bold text-brand-fg"
                    >
                      Đăng nhập
                    </Link>
                  </div>
                ) : selectedTopic?.locked && !isMod ? (
                  <p className="px-3 py-1.5 text-center text-xs text-[var(--ux-danger)]">
                    Chủ đề này đã bị điều phối viên khoá thảo luận.
                  </p>
                ) : (
                  <div ref={composerWrapRef} className="relative">
                    {stickerPickerOpen && (
                      <MemeStickerPicker
                        unlocked={viewerStickerUnlocked}
                        align="left"
                        onSelect={(stickerId) => void handleSelectSticker(stickerId)}
                        onClose={() => setStickerPickerOpen(false)}
                      />
                    )}
                    <form onSubmit={handleSendChat} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={sendingChat}
                        onClick={() => setMovieShareOpen(true)}
                        aria-label="Chia sẻ phim nhanh"
                        className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-brand hover:bg-brand/15 disabled:opacity-45"
                      >
                        <Film className="size-5" />
                      </button>
                      <button
                        type="button"
                        disabled={sendingChat}
                        onClick={() => setStickerPickerOpen((prev) => !prev)}
                        aria-expanded={stickerPickerOpen}
                        aria-label="Mở kho nhãn dán Meme"
                        className={`motion-btn grid size-10 shrink-0 place-items-center rounded-full disabled:opacity-45 ${
                          stickerPickerOpen
                            ? "bg-brand/20 text-brand"
                            : "text-muted hover:bg-fg/10 hover:text-fg"
                        }`}
                      >
                        <Smile className="size-5" />
                      </button>
                      {isMod && (
                        <>
                          <input
                            ref={gifInputRef}
                            type="file"
                            accept="image/gif,.gif"
                            onChange={(e) => void handleGifFileChange(e)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingGif || sendingChat}
                            onClick={() => gifInputRef.current?.click()}
                            aria-label="Tải ảnh GIF lên (chỉ Mod)"
                            className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-brand hover:bg-brand/15 disabled:opacity-45"
                          >
                            <ImagePlus className="size-5" />
                          </button>
                        </>
                      )}
                      <input
                        type="text"
                        maxLength={500}
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        placeholder={
                          selectedTopic
                            ? `Nhắn vào "${selectedTopic.title}"...`
                            : "Nhắn tin cộng đồng..."
                        }
                        className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm text-fg outline-none placeholder:text-muted"
                      />
                      <button
                        type="submit"
                        disabled={sendingChat || !chatDraft.trim()}
                        aria-label="Gửi tin nhắn"
                        className="motion-btn grid size-10 shrink-0 place-items-center rounded-full bg-brand text-brand-fg shadow-md disabled:opacity-40"
                      >
                        <Send className="size-4" />
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
          )}
        </section>
      </div>

      {/* Menu ngu canh noi (long-press mobile / right-click PC) */}
      {ctxMenu && (
        <div
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: ctxMenu.x, top: ctxMenu.y, transformOrigin: ctxMenu.origin }}
          className="tg-context-menu motion-pop-in p-2 text-xs"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void navigator.clipboard?.writeText(ctxMenu.msg.text || "").then(
                () => setFeedback({ kind: "ok", text: "Đã sao chép tin nhắn." }),
                () => setFeedback({ kind: "err", text: "Không sao chép được." }),
              );
              setCtxMenu(null);
            }}
            className="motion-btn flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
          >
            <Copy className="size-3.5 text-muted" />
            <span>Sao chép</span>
          </button>
          {isMod && ctxMenu.msg.text.trim().length > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setEditingMsgId(ctxMenu.msg.id);
                setEditingMsgText(ctxMenu.msg.text);
                setCtxMenu(null);
              }}
              className="motion-btn flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
            >
              <Pencil className="size-3.5 text-muted" />
              <span>Sửa</span>
            </button>
          )}
          {isMod && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void handleDeleteMessage(ctxMenu.msg.id);
                setCtxMenu(null);
              }}
              className="motion-btn flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--ux-danger)] hover:bg-[var(--ux-danger)]/15"
            >
              <Trash2 className="size-3.5" />
              <span>Xoá</span>
            </button>
          )}
        </div>
      )}

      {/* Modal chia se phim nhanh (/api/suggest qua useRoomMovieSearch) */}
      {movieShareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chia sẻ phim nhanh"
          className="fixed inset-0 z-50 grid place-items-center p-4"
        >
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => setMovieShareOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div className="motion-modal-in relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-fg">
                <Film className="size-4 text-brand" />
                Chia sẻ phim vào Cộng đồng
              </h2>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setMovieShareOpen(false)}
                className="motion-btn grid size-8 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                autoFocus
                value={movieQuery}
                onChange={(e) => setMovieQuery(e.target.value)}
                placeholder="Nhập tên phim (ít nhất 2 ký tự)..."
                className="h-10 w-full rounded-full border border-border bg-canvas pl-9 pr-4 text-xs text-fg outline-none focus:border-brand"
              />
            </div>
            <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
              {movieQuery.trim().length < 2 ? (
                <p className="py-8 text-center text-xs text-muted">Gõ tên phim để tìm kiếm nhanh.</p>
              ) : shareSearching ? (
                <p className="py-8 text-center text-xs text-muted">Đang tìm phim...</p>
              ) : shareSearchError ? (
                <p className="py-6 text-center text-xs text-[var(--ux-danger)]">{shareSearchError}</p>
              ) : shareMovies.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted">Không tìm thấy phim phù hợp.</p>
              ) : (
                shareMovies.map((mv) => (
                  <button
                    key={`${mv.provider}:${mv.slug}`}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => void handleSendMovieShare(mv)}
                    className="motion-btn flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2 text-left transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-fg">{mv.name}</span>
                      <span className="block truncate text-[10px] text-muted">
                        {[mv.year, mv.quality, mv.episodeCurrent].filter(Boolean).join(" · ") || mv.slug}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-brand px-2.5 py-1 text-[10px] font-bold text-brand-fg">
                      Gửi
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Thong tin kenh kieu Telegram (Image 11) */}
      {roomInfoOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thông tin phòng chat"
          className="fixed inset-0 z-50 grid place-items-center p-4"
        >
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => setRoomInfoOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div className="motion-modal-in relative z-10 flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl">
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setRoomInfoOpen(false)}
              className="motion-btn absolute right-3.5 top-3.5 z-10 grid size-8 place-items-center rounded-full bg-canvas/70 text-muted hover:bg-surface-hover hover:text-fg"
            >
              <X className="size-4" />
            </button>

            <div className="overflow-y-auto p-5">
              {/* Avatar tron lon o giua + Ten kenh + So thanh vien */}
              <div className="flex flex-col items-center text-center">
                {selectedTopic ? (
                  <AvatarWithFrame
                    src={selectedTopic.authorAvatarUrl}
                    alt={selectedTopic.authorName}
                    fallbackText={selectedTopic.authorName}
                    fallbackColor={selectedTopic.authorColor}
                    badge={selectedTopicBadge}
                    size={80}
                  />
                ) : (
                  <span className="grid size-20 shrink-0 place-items-center rounded-full border-2 border-brand/35 bg-brand/18 text-brand shadow-lg">
                    <MessageSquare className="size-9" />
                  </span>
                )}

                <h2 className="mt-3 max-w-full truncate text-lg font-extrabold text-fg">
                  {selectedTopic ? selectedTopic.title : "Phòng Chat Cộng Đồng"}
                </h2>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`size-2 rounded-full ${
                        sseState === "live"
                          ? "bg-[var(--ux-mint)]"
                          : sseState === "error"
                            ? "bg-[var(--ux-danger)]"
                            : "bg-[var(--ux-warn)]"
                      }`}
                    />
                    <span className="tabular-nums font-semibold text-fg">
                      {roomInfoStats.recentCount}
                    </span>{" "}
                    thành viên hoạt động
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {selectedTopic
                      ? `${selectedTopic.messageCount} bình luận`
                      : `${topics.length} chủ đề`}
                  </span>
                </div>

                {/* Nut hanh dong nhanh: Thong bao / QR / Sao chep */}
                <div className="mt-4 grid w-full grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={toggleCurrentRoomMute}
                    className={`motion-btn flex flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-[11px] font-semibold ${
                      isCurrentRoomMuted
                        ? "border-border bg-canvas/60 text-muted hover:text-fg"
                        : "border-brand/35 bg-brand/12 text-brand"
                    }`}
                  >
                    {isCurrentRoomMuted ? (
                      <BellOff className="size-4" />
                    ) : (
                      <Bell className="size-4" />
                    )}
                    <span>{isCurrentRoomMuted ? "Đã tắt TB" : "Thông báo"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomInfoOpen(false);
                      setQrCopied(false);
                      setQrOpen(true);
                    }}
                    className="motion-btn flex flex-col items-center gap-1 rounded-2xl border border-border bg-canvas/70 px-2 py-2.5 text-[11px] font-semibold text-fg hover:border-brand/45 hover:text-brand"
                  >
                    <QrCode className="size-4" />
                    <span>Mã QR</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(shareUrl).then(() => {
                        setRoomInfoCopied(true);
                        window.setTimeout(() => setRoomInfoCopied(false), 1800);
                      });
                    }}
                    className="motion-btn flex flex-col items-center gap-1 rounded-2xl border border-border bg-canvas/70 px-2 py-2.5 text-[11px] font-semibold text-fg hover:border-brand/45 hover:text-brand"
                  >
                    {roomInfoCopied ? (
                      <Check className="size-4 text-[var(--ux-mint)]" />
                    ) : (
                      <Copy className="size-4" />
                    )}
                    <span>{roomInfoCopied ? "Đã chép" : "Chép link"}</span>
                  </button>
                </div>
              </div>

              {/* Mo ta + Duong dan phong */}
              <div className="mt-4 space-y-2.5 rounded-2xl border border-border bg-canvas/60 p-3.5 text-xs">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted">
                    Giới thiệu
                  </p>
                  <p className="mt-1 leading-relaxed text-fg/90">
                    {selectedTopic
                      ? selectedTopic.content || "Chủ đề thảo luận cộng đồng VuaPhim."
                      : "Sảnh trò chuyện chung dành cho cộng đồng VuaPhim — thảo luận phim, chia sẻ review và kết bạn xem chung."}
                  </p>
                </div>
                <div className="border-t border-border/70 pt-2.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted">
                    Liên kết phòng
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium text-brand">
                      {shareUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRoomInfoOpen(false);
                        setQrCopied(false);
                        setQrOpen(true);
                      }}
                      aria-label="Mở mã QR liên kết phòng"
                      className="grid size-7 shrink-0 place-items-center rounded-full bg-brand/15 text-brand hover:bg-brand/25"
                    >
                      <QrCode className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Quan Tri Vien / Mod */}
              <div className="mt-4">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
                  <ShieldCheck className="size-3.5 text-brand" />
                  Quản Trị Viên / Mod
                </p>
                {roomInfoStats.mods.length === 0 ? (
                  <p className="rounded-2xl border border-border bg-canvas/60 px-3 py-2.5 text-xs text-muted">
                    Chưa có quản trị viên hiển thị trong tin nhắn gần đây.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {roomInfoStats.mods.map((mod) => (
                      <div
                        key={mod.key}
                        className="flex items-center gap-2.5 rounded-2xl border border-violet-400/25 bg-violet-500/8 px-3 py-2"
                      >
                        <AvatarWithFrame
                          src={mod.avatarUrl}
                          alt={mod.name}
                          fallbackText={mod.name}
                          fallbackColor={mod.color}
                          badge="mod"
                          size={32}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-fg">{mod.name}</span>
                            <AdminRoleBadge size="xs" />
                          </div>
                          <p className="mt-0.5 truncate text-[10.5px] text-muted">
                            Bổ nhiệm bởi {mod.appointedBy || "Hệ thống"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Tab Media | Links | GIF tu tin nhan 24h dang tai */}
              <div className="mt-4 border-t border-border pt-3.5">
                <div
                  role="tablist"
                  aria-label="Nội dung đã chia sẻ trong phòng"
                  className="grid grid-cols-3 gap-1 rounded-full border border-border bg-canvas/75 p-1"
                >
                  {(
                    [
                      { id: "media", label: `Media (${roomSharedMedia.mediaItems.length})` },
                      { id: "links", label: `Links (${roomSharedMedia.linkItems.length})` },
                      { id: "gif", label: `GIF (${roomSharedMedia.gifItems.length})` },
                    ] as const
                  ).map((tab) => {
                    const active = roomInfoTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setRoomInfoTab(tab.id)}
                        className={`motion-btn rounded-full px-2 py-1.5 text-[11px] font-bold ${
                          active
                            ? "bg-brand text-brand-fg shadow-sm"
                            : "text-muted hover:text-fg"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 max-h-52 overflow-y-auto pr-0.5">
                  {roomInfoTab === "media" &&
                    (roomSharedMedia.mediaItems.length === 0 ? (
                      <p className="py-5 text-center text-xs text-muted">
                        Chưa có phim hay nhãn dán nào được chia sẻ trong 24 giờ qua.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {roomSharedMedia.mediaItems.map((item) => {
                          if (item.kind === "movie" && item.href) {
                            return (
                              <Link
                                key={item.id}
                                href={item.href}
                                onClick={() => setRoomInfoOpen(false)}
                                className="flex items-center gap-2.5 rounded-xl border border-border bg-canvas/70 px-3 py-2 text-xs hover:border-brand/50"
                              >
                                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand/15 text-brand">
                                  <Film className="size-4" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-bold text-fg">
                                    {item.title}
                                  </span>
                                  <span className="block truncate text-[10.5px] text-muted">
                                    Chia sẻ bởi {item.authorName}
                                  </span>
                                </span>
                                <ExternalLink className="size-3.5 shrink-0 text-muted" />
                              </Link>
                            );
                          }
                          const sticker = item.stickerId
                            ? getMemeStickerById(item.stickerId)
                            : undefined;
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-2.5 rounded-xl border border-border bg-canvas/70 px-3 py-2 text-xs"
                            >
                              {sticker && <MemeStickerGraphic sticker={sticker} size={36} />}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-fg">{item.title}</p>
                                <p className="truncate text-[10.5px] text-muted">
                                  Nhãn dán · {item.authorName}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}

                  {roomInfoTab === "links" &&
                    (roomSharedMedia.linkItems.length === 0 ? (
                      <p className="py-5 text-center text-xs text-muted">
                        Chưa có liên kết nào được gửi trong 24 giờ qua.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {roomSharedMedia.linkItems.map((item) => (
                          <a
                            key={item.id}
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer nofollow ugc"
                            className="flex items-center gap-2.5 rounded-xl border border-border bg-canvas/70 px-3 py-2 text-xs hover:border-brand/50"
                          >
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand/15 text-brand">
                              <Link2 className="size-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold text-brand">
                                {item.url}
                              </span>
                              <span className="block truncate text-[10.5px] text-muted">
                                {item.authorName} · {relativeTime(item.createdAt) ?? "vừa xong"}
                              </span>
                            </span>
                          </a>
                        ))}
                      </div>
                    ))}

                  {roomInfoTab === "gif" &&
                    (roomSharedMedia.gifItems.length === 0 ? (
                      <p className="py-5 text-center text-xs text-muted">
                        Chưa có ảnh GIF nào được gửi trong 24 giờ qua.
                      </p>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {roomSharedMedia.gifItems.map((item) => (
                          <div
                            key={item.id}
                            className="overflow-hidden rounded-xl border border-border bg-black/40"
                            title={`GIF bởi ${item.authorName}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.src}
                              alt={`GIF bởi ${item.authorName}`}
                              loading="lazy"
                              className="aspect-square w-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal QR / Chia se phong chat */}
      {qrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chia sẻ phòng chat cộng đồng"
          className="fixed inset-0 z-50 grid place-items-center p-4"
        >
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => setQrOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div className="motion-modal-in relative z-10 flex w-full max-w-xs flex-col items-center rounded-2xl border border-border bg-surface p-5 text-center shadow-2xl">
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setQrOpen(false)}
              className="motion-btn absolute right-3 top-3 grid size-8 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-fg"
            >
              <X className="size-4" />
            </button>
            <RealQrCode
              value={shareUrl}
              size={208}
              alt={`Mã QR ${selectedTopic ? selectedTopic.title : "Phòng Chat Cộng Đồng"}`}
            />
            <h2 className="mt-3 text-sm font-bold text-fg">
              {selectedTopic ? selectedTopic.title : "Phòng Chat Cộng Đồng"}
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-brand">VuaPhim Cộng Đồng</p>
            <p className="mt-2 w-full truncate rounded-full border border-border bg-canvas px-3 py-1.5 text-[11px] text-muted">
              {shareUrl}
            </p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(shareUrl).then(() => {
                  setQrCopied(true);
                  window.setTimeout(() => setQrCopied(false), 1800);
                });
              }}
              className="motion-btn mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg hover:opacity-90 sm:min-h-[38px]"
            >
              {qrCopied ? <Check className="size-4" /> : <Copy className="size-3.5" />}
              <span>{qrCopied ? "Đã chép liên kết" : "Sao chép liên kết"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
