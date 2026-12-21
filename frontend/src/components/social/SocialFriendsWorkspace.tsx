"use client";

import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bot,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Film,
  MessageSquare,
  Pencil,
  QrCode,
  Reply,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { useRoomMovieSearch, type RoomSearchMovie } from "@/components/room/useRoomMovieSearch";
import "./telegram-chat.css";
import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { RealQrCode } from "@/components/ui/RealQrCode";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { VuaPhimBotPane, type VuaPhimBotPaneProps } from "./VuaPhimBotPane";
import { relativeTime } from "@/lib/format";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import {
  blockUser,
  deleteDmMessage,
  DM_REACTION_EMOJIS,
  editDmMessage,
  getPublicSocialProfile,
  listBlockedUsers,
  listDmConversations,
  listDmMessages,
  listFriendRequests,
  listFriends,
  listFriendSuggestions,
  normalizeDmMessage,
  removeFriend,
  respondFriendRequest,
  searchSocialUsers,
  sendDmMessage,
  sendDmTyping,
  sendFriendRequest,
  SocialApiError,
  toggleDmReaction,
  unblockUser,
  type SocialDmConversation,
  type SocialDmMessage,
  type SocialFriend,
  type SocialFriendRequest,
  type SocialProfile,
} from "@/lib/social-api";

// shortcut: giu kieu variant an toan trong luc VuaPhimBotPane.tsx (ngoai pham vi) chua bo sung prop variant
const TypedVuaPhimBotPane = VuaPhimBotPane as ComponentType<
  VuaPhimBotPaneProps & { variant?: "site" | "adult" }
>;

export interface SocialFriendsWorkspaceProps {
  variant?: "site" | "adult";
}

type LeftTab = "all" | "unread" | "friends" | "requests";
type FriendsSubTab = "list" | "suggestions" | "blocks";

const DM_PAGE_SIZE = 50;
const TYPING_SEND_THROTTLE_MS = 1_500;
const TYPING_CLEAR_MS = 4_000;
const GROUP_WINDOW_MS = 5 * 60_000;
const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_LIMIT_PX = 10;
const EDGE_SWIPE_ZONE_PX = 36;
const SWIPE_CLOSE_RATIO = 0.3;
const SWIPE_CLOSE_VELOCITY = 0.45;
const MOVIE_LINK_REGEX = /(?:https?:\/\/[^\s<>"']*)?\/phim\/([a-z0-9-]+)/gi;

function extractMovieSlugs(text: string): string[] {
  const seen = new Set<string>();
  const matches = text.matchAll(MOVIE_LINK_REGEX);
  for (const m of matches) {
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

function renderSafeDmText(text: string): ReactNode {
  const slugs = extractMovieSlugs(text);
  return (
    <>
      <p className="whitespace-pre-wrap break-words">{text}</p>
      {slugs.map((slug) => {
        const title = slugToReadableTitle(slug, text);
        return (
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
                <span className="block truncate text-xs font-bold text-fg">{title}</span>
                <span className="block truncate text-[10px] text-muted">/phim/{slug}</span>
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[10px] font-bold text-brand-fg">
              Xem ngay
              <ExternalLink className="size-3" />
            </span>
          </Link>
        );
      })}
    </>
  );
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

function formatBubbleTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatConvTime(iso: string | null, todayKey: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const key = getLocalDateKey(date);
  if (todayKey && key === todayKey) return formatBubbleTime(iso);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

function sortConversationsDesc(list: SocialDmConversation[]): SocialDmConversation[] {
  return [...list].sort((a, b) => {
    const tA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
    const tB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
    if (tB !== tA) return tB - tA;
    const idA = Number(a.lastMessage?.id ?? 0);
    const idB = Number(b.lastMessage?.id ?? 0);
    return idB - idA;
  });
}

function previewMessageText(msg: SocialDmMessage | null, selfId: string | undefined): string {
  if (!msg) return "Bắt đầu cuộc trò chuyện";
  if (msg.deleted) return "Tin nhắn đã được thu hồi";
  const body = msg.text.trim();
  if (!body) return "Tin nhắn";
  const isMine = Boolean(selfId && msg.senderUserId === selfId);
  return isMine ? `Bạn: ${body}` : body;
}

export function SocialFriendsWorkspace({ variant = "site" }: SocialFriendsWorkspaceProps) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface/60" />}>
      <SocialFriendsWorkspaceInner variant={variant} />
    </Suspense>
  );
}

function SocialFriendsWorkspaceInner({ variant }: { variant: "site" | "adult" }) {
  const isAdult = variant === "adult";
  const searchParams = useSearchParams();
  const queryPeerId = searchParams.get("peer")?.trim() || searchParams.get("dm")?.trim() || "";
  const { user } = useViewerSession();
  const selfUserId = user?.id;

  const [leftTab, setLeftTab] = useState<LeftTab>("all");
  const [friendsSubTab, setFriendsSubTab] = useState<FriendsSubTab>("list");
  const [mobileChatOpen, setMobileChatOpen] = useState(Boolean(queryPeerId));

  const [conversations, setConversations] = useState<SocialDmConversation[]>([]);
  const [friends, setFriends] = useState<SocialFriend[]>([]);
  const [requests, setRequests] = useState<SocialFriendRequest[]>([]);
  const [suggestions, setSuggestions] = useState<SocialFriend[]>([]);
  const [blocked, setBlocked] = useState<SocialFriend[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SocialFriend[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [activePeerId, setActivePeerId] = useState<string>(queryPeerId);
  const [peerProfileCache, setPeerProfileCache] = useState<Record<string, SocialProfile>>({});
  const [dmMessages, setDmMessages] = useState<SocialDmMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);

  const [dmInput, setDmInput] = useState("");
  const [dmBusy, setDmBusy] = useState(false);
  const [replyToMsg, setReplyToMsg] = useState<SocialDmMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<SocialDmMessage | null>(null);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);

  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState("");
  const [movieShareOpen, setMovieShareOpen] = useState(false);
  const [movieQuery, setMovieQuery] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);
  const [botOpen, setBotOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [keyboardLift, setKeyboardLift] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<{
    msg: SocialDmMessage;
    x: number;
    y: number;
    origin: string;
  } | null>(null);

  const [dayKeys, setDayKeys] = useState<{ today: string; yesterday: string }>({
    today: "",
    yesterday: "",
  });

  const detailPaneRef = useRef<HTMLElement | null>(null);
  const inChatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const swipeStateRef = useRef<{
    active: boolean;
    tracking: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastDx: number;
  }>({ active: false, tracking: false, startX: 0, startY: 0, startTime: 0, lastDx: 0 });
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeCloseTimerRef = useRef<number | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const dmEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activePeerIdRef = useRef(activePeerId);
  const mobileChatOpenRef = useRef(mobileChatOpen);
  const friendsRef = useRef(friends);
  const lastQueryPeerRef = useRef(queryPeerId);
  const failedPeerLookupRef = useRef<Set<string>>(new Set());
  const typingClearTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const skipNextAutoScrollRef = useRef(false);

  useEffect(() => {
    activePeerIdRef.current = activePeerId;
  }, [activePeerId]);

  useEffect(() => {
    mobileChatOpenRef.current = mobileChatOpen;
  }, [mobileChatOpen]);

  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);

  // Lift composer khi ban phim ao mo tren iOS / Android qua visualViewport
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

  // Dong context menu khi bam Escape hoac bam ngoai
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
      if (swipeCloseTimerRef.current !== null) window.clearTimeout(swipeCloseTimerRef.current);
    };
  }, []);

  const {
    movies: shareMovies,
    searching: shareSearching,
    error: shareSearchError,
  } = useRoomMovieSearch({ keyword: movieQuery, enabled: movieShareOpen, pageSize: 12 });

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

  // Dong bo ?peer= / ?dm= khi nguoi dung bam thong bao luc dang o san /ban-be
  useEffect(() => {
    if (!queryPeerId || queryPeerId === lastQueryPeerRef.current) return;
    lastQueryPeerRef.current = queryPeerId;
    queueMicrotask(() => {
      setBotOpen(false);
      setActivePeerId(queryPeerId);
      setMobileChatOpen(true);
    });
  }, [queryPeerId]);

  const loadConversations = useCallback(async () => {
    const convs = await listDmConversations().catch(() => []);
    setConversations(sortConversationsDesc(convs));
    return convs;
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [convs, fr, req, sug, blk] = await Promise.all([
        listDmConversations().catch(() => []),
        listFriends().catch(() => []),
        listFriendRequests().catch(() => []),
        listFriendSuggestions().catch(() => []),
        listBlockedUsers().catch(() => []),
      ]);
      const sortedConvs = sortConversationsDesc(convs);
      setConversations(sortedConvs);
      setFriends(fr);
      setRequests(req);
      setSuggestions(sug);
      setBlocked(blk);
      setActivePeerId(
        (prev) => prev || queryPeerId || sortedConvs[0]?.peer.userId || fr[0]?.userId || "",
      );
    } finally {
      setLoading(false);
    }
  }, [queryPeerId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Tim kiem thanh vien theo ten / @handle (debounce 250ms)
  useEffect(() => {
    const q = searchQuery.trim().replace(/^@+/, "").trim();
    if (!q) {
      let active = true;
      queueMicrotask(() => {
        if (!active) return;
        setSearchResults([]);
        setSearchError(null);
        setSearchBusy(false);
      });
      return () => {
        active = false;
      };
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchBusy(true);
      setSearchError(null);
      void searchSocialUsers(q)
        .then((list) => {
          if (!cancelled) {
            setSearchResults(list);
            setSearchError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setSearchResults([]);
            setSearchError(
              err instanceof SocialApiError && err.message
                ? err.message
                : "Không tìm được thành viên. Vui lòng thử lại.",
            );
          }
        })
        .finally(() => {
          if (!cancelled) setSearchBusy(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  // Tai lich su DM khi doi cuoc tro chuyen + xoa unreadCount tren server/client
  useEffect(() => {
    if (!activePeerId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setLoadingThread(true);
      setReplyToMsg(null);
      setEditingMsg(null);
      setSelectedMsgId(null);
      setPeerTyping(false);
      setConversations((prev) =>
        prev.map((c) => (c.peer.userId === activePeerId ? { ...c, unreadCount: 0 } : c)),
      );
    });
    void listDmMessages(activePeerId, { limit: DM_PAGE_SIZE })
      .then((msgs) => {
        if (cancelled) return;
        skipNextAutoScrollRef.current = false;
        setDmMessages(msgs);
        setHasOlderMessages(msgs.length >= DM_PAGE_SIZE);
      })
      .catch(() => {
        if (!cancelled) {
          setDmMessages([]);
          setHasOlderMessages(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activePeerId]);

  // Neu activePeerId chua co thong tin day du, tai ho so de hien avatar & online/lastSeenAt that
  useEffect(() => {
    if (!activePeerId || failedPeerLookupRef.current.has(activePeerId)) return;
    if (peerProfileCache[activePeerId]) return;
    let cancelled = false;
    void getPublicSocialProfile(activePeerId)
      .then((prof) => {
        if (!cancelled && prof?.userId) {
          setPeerProfileCache((prev) => ({ ...prev, [prof.userId]: prof }));
        }
      })
      .catch(() => {
        failedPeerLookupRef.current.add(activePeerId);
      });
    return () => {
      cancelled = true;
    };
  }, [activePeerId, peerProfileCache]);

  const upsertConversationFromMessage = useCallback(
    (msg: SocialDmMessage, peerId: string, bumpUnread: boolean) => {
      let missingPeer = false;
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.peer.userId === peerId);
        if (idx >= 0) {
          const existing = prev[idx];
          const updated: SocialDmConversation = {
            ...existing,
            lastMessage: msg,
            lastMessageAt: msg.createdAt,
            unreadCount: bumpUnread ? existing.unreadCount + 1 : 0,
          };
          const next = [...prev];
          next[idx] = updated;
          return sortConversationsDesc(next);
        }
        const knownPeer = friendsRef.current.find((f) => f.userId === peerId);
        if (!knownPeer) {
          missingPeer = true;
          return prev;
        }
        return sortConversationsDesc([
          {
            peer: knownPeer,
            lastMessage: msg,
            lastMessageAt: msg.createdAt,
            unreadCount: bumpUnread ? 1 : 0,
          },
          ...prev,
        ]);
      });
      if (missingPeer) {
        void loadConversations();
      }
    },
    [loadConversations],
  );

  // SSE realtime: dm, dm_updated, dm_read, dm_typing, notification
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let es: EventSource | null = null;
    let retryTimer: number | null = null;
    let backoffMs = 1000;
    let closed = false;

    const connect = () => {
      if (closed) return;
      es = new EventSource("/api/social/events");

      es.onopen = () => {
        backoffMs = 1000;
      };

      const onDm = (event: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(event.data) as {
            message?: Record<string, unknown>;
          } & Record<string, unknown>;
          const rawMsg = parsed.message ?? parsed;
          if (!rawMsg || (!rawMsg.id && !rawMsg.body && !rawMsg.text)) return;
          const msg = normalizeDmMessage(rawMsg);
          const currentPeer = activePeerIdRef.current;
          const isIncoming = Boolean(msg.senderUserId && msg.senderUserId !== selfUserId);
          const peerId = isIncoming ? msg.senderUserId : msg.receiverUserId;
          const isDesktop = typeof window !== "undefined" && window.innerWidth >= 1024;
          const viewingThisThread =
            Boolean(currentPeer) && peerId === currentPeer && (isDesktop || mobileChatOpenRef.current);

          if (peerId === currentPeer) {
            skipNextAutoScrollRef.current = false;
            setDmMessages((prev) =>
              prev.some((m) => String(m.id) === String(msg.id)) ? prev : [...prev, msg],
            );
            if (isIncoming) {
              setPeerTyping(false);
            }
          }

          if (peerId) {
            upsertConversationFromMessage(msg, peerId, isIncoming && !viewingThisThread);
          }

          // Ghi nhan readAt xuong server khi dang mo dung cuoc tro chuyen de F5 khong hien lai badge
          if (isIncoming && viewingThisThread && currentPeer) {
            void listDmMessages(currentPeer, { limit: 1 }).catch(() => undefined);
          }
        } catch {
          // Bo qua goi SSE loi dinh dang.
        }
      };

      const onDmUpdated = (event: MessageEvent<string>) => {
        try {
          const raw = JSON.parse(event.data) as Record<string, unknown>;
          if (!raw || raw.id === undefined) return;
          const updated = normalizeDmMessage(raw);
          setDmMessages((prev) =>
            prev.map((m) => (String(m.id) === String(updated.id) ? updated : m)),
          );
          setConversations((prev) =>
            prev.map((c) =>
              c.lastMessage && String(c.lastMessage.id) === String(updated.id)
                ? { ...c, lastMessage: updated }
                : c,
            ),
          );
        } catch {
          // Bo qua goi SSE loi dinh dang.
        }
      };

      const onDmRead = (event: MessageEvent<string>) => {
        try {
          const raw = JSON.parse(event.data) as {
            peerUserId?: string;
            readerUserId?: string;
            messageIds?: Array<number | string>;
          };
          const reader = String(raw.readerUserId ?? raw.peerUserId ?? "");
          if (!reader || reader !== activePeerIdRef.current) return;
          const idSet = new Set((raw.messageIds ?? []).map(String));
          if (idSet.size === 0) return;
          setDmMessages((prev) =>
            prev.map((m) => (idSet.has(String(m.id)) ? { ...m, read: true } : m)),
          );
        } catch {
          // Bo qua goi SSE loi dinh dang.
        }
      };

      const onDmTyping = (event: MessageEvent<string>) => {
        try {
          const raw = JSON.parse(event.data) as { senderId?: string; peerUserId?: string };
          const sender = String(raw.senderId ?? raw.peerUserId ?? "");
          if (!sender || sender !== activePeerIdRef.current) return;
          setPeerTyping(true);
          if (typingClearTimerRef.current !== null) {
            window.clearTimeout(typingClearTimerRef.current);
          }
          typingClearTimerRef.current = window.setTimeout(() => {
            setPeerTyping(false);
          }, TYPING_CLEAR_MS);
        } catch {
          // Bo qua goi SSE loi dinh dang.
        }
      };

      const onNotification = (event: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(event.data) as { kind?: string; type?: string; title?: string };
          const kind = parsed.kind || parsed.type || "";
          if (kind === "friend_request" || kind === "friend_accepted") {
            void loadAll();
            if (parsed.title) setNotice(parsed.title);
          }
        } catch {
          // Bo qua goi thong bao loi dinh dang.
        }
      };

      es.addEventListener("dm", onDm as EventListener);
      es.addEventListener("dm_updated", onDmUpdated as EventListener);
      es.addEventListener("dm_read", onDmRead as EventListener);
      es.addEventListener("dm_typing", onDmTyping as EventListener);
      es.addEventListener("notification", onNotification as EventListener);
      es.onerror = () => {
        es?.close();
        es = null;
        if (closed) return;
        const delay = backoffMs;
        backoffMs = Math.min(15_000, backoffMs * 2);
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (typingClearTimerRef.current !== null) window.clearTimeout(typingClearTimerRef.current);
      es?.close();
    };
  }, [loadAll, selfUserId, upsertConversationFromMessage]);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    dmEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [dmMessages.length, peerTyping]);

  const openPeerChat = useCallback((peerId: string) => {
    setBotOpen(false);
    setActivePeerId(peerId);
    setMobileChatOpen(true);
    setSelectedMsgId(null);
    setCtxMenu(null);
    setInChatSearchOpen(false);
    setInChatQuery("");
    setReplyToMsg(null);
    setEditingMsg(null);
    setConversations((prev) =>
      prev.map((c) => (c.peer.userId === peerId ? { ...c, unreadCount: 0 } : c)),
    );
  }, []);

  const handleOpenBot = useCallback(() => {
    setBotOpen(true);
    setMobileChatOpen(true);
    setSelectedMsgId(null);
    setCtxMenu(null);
    setInChatSearchOpen(false);
    setInChatQuery("");
    setReplyToMsg(null);
    setEditingMsg(null);
  }, []);

  const handlePaneTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!mobileChatOpen || typeof window === "undefined" || window.innerWidth >= 1024) return;
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (touch.clientX > EDGE_SWIPE_ZONE_PX) return;
      swipeStateRef.current = {
        active: true,
        tracking: false,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        lastDx: 0,
      };
    },
    [mobileChatOpen],
  );

  const handlePaneTouchMove = useCallback((e: ReactTouchEvent<HTMLElement>) => {
    const s = swipeStateRef.current;
    if (!s.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - s.startX;
    const dy = touch.clientY - s.startY;
    if (!s.tracking) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        s.active = false;
        return;
      }
      if (dx <= 6) return;
      s.tracking = true;
    }
    const clampedDx = Math.max(0, dx);
    s.lastDx = clampedDx;
    const el = detailPaneRef.current;
    if (el) {
      el.dataset.swiping = "true";
      el.style.transform = `translate3d(${clampedDx}px, 0, 0)`;
    }
  }, []);

  const handlePaneTouchEnd = useCallback(() => {
    const s = swipeStateRef.current;
    if (!s.active) return;
    s.active = false;
    const el = detailPaneRef.current;
    if (el) {
      delete el.dataset.swiping;
    }
    if (!s.tracking) return;
    const width = el?.offsetWidth || window.innerWidth || 360;
    const elapsed = Math.max(1, performance.now() - s.startTime);
    const velocity = s.lastDx / elapsed;
    const shouldClose = s.lastDx > width * SWIPE_CLOSE_RATIO || velocity > SWIPE_CLOSE_VELOCITY;
    if (el && shouldClose) {
      el.style.transform = "translate3d(100%, 0, 0)";
      if (swipeCloseTimerRef.current !== null) window.clearTimeout(swipeCloseTimerRef.current);
      swipeCloseTimerRef.current = window.setTimeout(() => {
        swipeCloseTimerRef.current = null;
        setMobileChatOpen(false);
        if (detailPaneRef.current) detailPaneRef.current.style.transform = "";
      }, 280);
    } else if (el) {
      el.style.transform = "translate3d(0, 0, 0)";
      window.setTimeout(() => {
        if (detailPaneRef.current && !detailPaneRef.current.dataset.swiping) {
          detailPaneRef.current.style.transform = "";
        }
      }, 320);
    }
  }, []);

  const openMessageContextMenu = useCallback(
    (msg: SocialDmMessage, clientX: number, clientY: number) => {
      if (msg.deleted) return;
      const vw = typeof window !== "undefined" ? window.innerWidth : 390;
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      const menuW = 248;
      const menuH = 220;
      const left = Math.min(Math.max(8, clientX - menuW / 2), vw - menuW - 8);
      const top = Math.min(Math.max(8, clientY - 12), vh - menuH - 8);
      const originX = clientX > vw / 2 ? "right" : "left";
      const originY = clientY > vh / 2 ? "bottom" : "top";
      setCtxMenu({ msg, x: left, y: top, origin: `${originY} ${originX}` });
      setSelectedMsgId(null);
    },
    [],
  );

  const handleBubbleContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>, msg: SocialDmMessage) => {
      if (msg.deleted) return;
      e.preventDefault();
      e.stopPropagation();
      openMessageContextMenu(msg, e.clientX, e.clientY);
    },
    [openMessageContextMenu],
  );

  const handleBubbleTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>, msg: SocialDmMessage) => {
      if (msg.deleted || e.touches.length !== 1) return;
      const touch = e.touches[0];
      longPressStartRef.current = { x: touch.clientX, y: touch.clientY };
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        openMessageContextMenu(msg, touch.clientX, touch.clientY);
      }, LONG_PRESS_MS);
    },
    [openMessageContextMenu],
  );

  const handleBubbleTouchMove = useCallback((e: ReactTouchEvent<HTMLDivElement>) => {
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

  const handleCopyText = useCallback((text: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => setNotice("Đã sao chép tin nhắn."),
      () => setNotice("Không sao chép được trên trình duyệt này."),
    );
    setCtxMenu(null);
  }, []);

  const handleSendMovieShare = useCallback(
    async (movie: RoomSearchMovie) => {
      if (!activePeerId || dmBusy) return;
      setDmBusy(true);
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const titleLine = `🎬 ${movie.name}${movie.year ? ` (${movie.year})` : ""}`;
        const urlLine = `${origin}/phim/${movie.slug}`;
        const sent = await sendDmMessage(activePeerId, `${titleLine}\n${urlLine}`, null);
        skipNextAutoScrollRef.current = false;
        setDmMessages((prev) =>
          prev.some((m) => String(m.id) === String(sent.id)) ? prev : [...prev, sent],
        );
        upsertConversationFromMessage(sent, activePeerId, false);
        setMovieShareOpen(false);
        setMovieQuery("");
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không chia sẻ được phim.");
      } finally {
        setDmBusy(false);
      }
    },
    [activePeerId, dmBusy, upsertConversationFromMessage],
  );

  const handleLoadOlder = useCallback(async () => {
    if (!activePeerId || loadingOlder || !hasOlderMessages || dmMessages.length === 0) return;
    const oldestId = dmMessages[0].id;
    const box = scrollBoxRef.current;
    const prevHeight = box?.scrollHeight ?? 0;
    const prevScrollTop = box?.scrollTop ?? 0;
    setLoadingOlder(true);
    try {
      const older = await listDmMessages(activePeerId, { beforeId: oldestId, limit: DM_PAGE_SIZE });
      setHasOlderMessages(older.length >= DM_PAGE_SIZE);
      if (older.length > 0) {
        skipNextAutoScrollRef.current = true;
        setDmMessages((prev) => {
          const seen = new Set(prev.map((m) => String(m.id)));
          const uniqueOlder = older.filter((m) => !seen.has(String(m.id)));
          return [...uniqueOlder, ...prev];
        });
        window.requestAnimationFrame(() => {
          const el = scrollBoxRef.current;
          if (el) {
            el.scrollTop = el.scrollHeight - prevHeight + prevScrollTop;
          }
        });
      }
    } catch {
      setNotice("Không tải thêm được tin nhắn cũ.");
    } finally {
      setLoadingOlder(false);
    }
  }, [activePeerId, dmMessages, hasOlderMessages, loadingOlder]);

  const handleInputChange = useCallback(
    (value: string) => {
      setDmInput(value);
      if (!activePeerId || editingMsg || !value.trim()) return;
      const now = Date.now();
      if (now - lastTypingSentRef.current < TYPING_SEND_THROTTLE_MS) return;
      lastTypingSentRef.current = now;
      void sendDmTyping(activePeerId).catch(() => undefined);
    },
    [activePeerId, editingMsg],
  );

  const handleSubmitComposer = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = dmInput.trim();
      if (!activePeerId || !text || dmBusy) return;
      setDmBusy(true);
      try {
        if (editingMsg) {
          const updated = await editDmMessage(activePeerId, editingMsg.id, text);
          setDmMessages((prev) =>
            prev.map((m) => (String(m.id) === String(updated.id) ? updated : m)),
          );
          setConversations((prev) =>
            prev.map((c) =>
              c.lastMessage && String(c.lastMessage.id) === String(updated.id)
                ? { ...c, lastMessage: updated }
                : c,
            ),
          );
          setEditingMsg(null);
          setDmInput("");
        } else {
          const replyId =
            replyToMsg && /^\d+$/.test(String(replyToMsg.id)) ? Number(replyToMsg.id) : null;
          const sent = await sendDmMessage(activePeerId, text, replyId);
          skipNextAutoScrollRef.current = false;
          setDmMessages((prev) =>
            prev.some((m) => String(m.id) === String(sent.id)) ? prev : [...prev, sent],
          );
          upsertConversationFromMessage(sent, activePeerId, false);
          setReplyToMsg(null);
          setDmInput("");
        }
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không gửi được tin nhắn.");
      } finally {
        setDmBusy(false);
      }
    },
    [activePeerId, dmBusy, dmInput, editingMsg, replyToMsg, upsertConversationFromMessage],
  );

  const handleToggleReaction = useCallback(
    async (msgId: string | number, emoji: string) => {
      if (!activePeerId) return;
      try {
        const updated = await toggleDmReaction(activePeerId, msgId, emoji);
        setDmMessages((prev) =>
          prev.map((m) => (String(m.id) === String(updated.id) ? updated : m)),
        );
        setSelectedMsgId(null);
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không thả được cảm xúc.");
      }
    },
    [activePeerId],
  );

  const handleStartReply = useCallback((msg: SocialDmMessage) => {
    setEditingMsg(null);
    setReplyToMsg(msg);
    setSelectedMsgId(null);
    inputRef.current?.focus();
  }, []);

  const handleStartEdit = useCallback((msg: SocialDmMessage) => {
    setReplyToMsg(null);
    setEditingMsg(msg);
    setDmInput(msg.text);
    setSelectedMsgId(null);
    inputRef.current?.focus();
  }, []);

  const handleDeleteMsg = useCallback(
    async (msgId: string | number) => {
      if (!activePeerId) return;
      try {
        const updated = await deleteDmMessage(activePeerId, msgId);
        setDmMessages((prev) =>
          prev.map((m) => (String(m.id) === String(updated.id) ? updated : m)),
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.lastMessage && String(c.lastMessage.id) === String(updated.id)
              ? { ...c, lastMessage: updated }
              : c,
          ),
        );
        if (editingMsg && String(editingMsg.id) === String(msgId)) {
          setEditingMsg(null);
          setDmInput("");
        }
        setSelectedMsgId(null);
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không xoá được tin nhắn.");
      }
    },
    [activePeerId, editingMsg],
  );

  const handleJumpToMessage = useCallback((targetId: number | string) => {
    const key = String(targetId);
    const el = document.getElementById(`dm-msg-${key}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMsgId(key);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === key ? null : prev));
    }, 1500);
  }, []);

  const handleRespondRequest = useCallback(
    async (id: string | number, action: "accept" | "decline" | "cancel") => {
      try {
        await respondFriendRequest(id, action);
        await loadAll();
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không xử lý được lời mời.");
      }
    },
    [loadAll],
  );

  const handleSendRequest = useCallback(
    async (userId: string) => {
      try {
        await sendFriendRequest(userId);
        setNotice("Đã gửi lời mời kết bạn.");
        await loadAll();
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không gửi được lời mời.");
      }
    },
    [loadAll],
  );

  const handleRemoveFriend = useCallback(
    async (userId: string) => {
      try {
        await removeFriend(userId);
        await loadAll();
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không hủy kết bạn được.");
      }
    },
    [loadAll],
  );

  const handleBlock = useCallback(
    async (userId: string) => {
      try {
        await blockUser(userId);
        await loadAll();
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không chặn được người dùng.");
      }
    },
    [loadAll],
  );

  const handleUnblock = useCallback(
    async (userId: string) => {
      try {
        await unblockUser(userId);
        await loadAll();
      } catch (err) {
        setNotice(err instanceof SocialApiError ? err.message : "Không bỏ chặn được.");
      }
    },
    [loadAll],
  );

  const activePeer = useMemo<SocialFriend | null>(() => {
    const cached = peerProfileCache[activePeerId];
    const fromConv = conversations.find((c) => c.peer.userId === activePeerId)?.peer;
    const fromFriends = friends.find((f) => f.userId === activePeerId);
    const base = fromConv ?? fromFriends;
    if (cached) {
      return {
        userId: cached.userId,
        handle: cached.handle || base?.handle || "",
        displayName: cached.displayName || base?.displayName || "Thành viên",
        avatarUrl: cached.avatarUrl ?? base?.avatarUrl ?? null,
        nameTier: cached.nameTier ?? base?.nameTier,
        vipActive: cached.vipActive ?? base?.vipActive,
        communityRole: cached.communityRole ?? base?.communityRole,
        online: Boolean(cached.online ?? base?.online),
        lastSeenAt: cached.lastSeenAt ?? base?.lastSeenAt ?? null,
        roomCode: base?.roomCode ?? null,
      };
    }
    return base ?? null;
  }, [activePeerId, conversations, friends, peerProfileCache]);

  const messageById = useMemo(() => {
    const map = new Map<string, SocialDmMessage>();
    for (const m of dmMessages) {
      map.set(String(m.id), m);
    }
    return map;
  }, [dmMessages]);

  const visibleConversations = useMemo(() => {
    if (leftTab === "unread") {
      return conversations.filter((c) => c.unreadCount > 0);
    }
    return conversations;
  }, [conversations, leftTab]);

  const incomingCount = useMemo(
    () => requests.filter((r) => r.direction === "incoming").length,
    [requests],
  );
  const totalUnreadDm = useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [conversations],
  );
  const unreadConvCount = useMemo(
    () => conversations.filter((c) => c.unreadCount > 0).length,
    [conversations],
  );

  const peerStatusText = useMemo(() => {
    if (peerTyping) return "Đang nhập...";
    if (!activePeer) return "";
    if (activePeer.online) return "Đang hoạt động";
    const seen = activePeer.lastSeenAt ? relativeTime(activePeer.lastSeenAt) : null;
    if (seen) return `Hoạt động ${seen}`;
    return activePeer.handle ? `@${activePeer.handle}` : "Ngoại tuyến";
  }, [activePeer, peerTyping]);

  const handleFeedScroll = useCallback(() => {
    const el = scrollBoxRef.current;
    if (!el) return;
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 140);
  }, []);

  const handleScrollToBottom = useCallback(() => {
    const el = scrollBoxRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  const badgeCls = isAdult ? "bg-rose-600 text-white" : "bg-brand text-brand-fg";
  const accentBtnCls = isAdult
    ? "bg-rose-600 text-white hover:bg-rose-500"
    : "bg-brand text-brand-fg hover:brightness-110";
  const rowBorderCls = isAdult
    ? "border-zinc-800/80 hover:bg-zinc-800/60"
    : "border-border/60 hover:bg-surface-hover";
  const activeRowCls = isAdult
    ? "border-rose-500/50 bg-rose-500/12"
    : "border-brand/45 bg-brand/12";

  const trimmedSearch = searchQuery.trim().replace(/^@+/, "").trim();
  const cleanInChatQuery = inChatQuery.trim().toLowerCase();
  const filteredDmMessages = useMemo(() => {
    if (!cleanInChatQuery) return dmMessages;
    return dmMessages.filter((m) => !m.deleted && m.text.toLowerCase().includes(cleanInChatQuery));
  }, [cleanInChatQuery, dmMessages]);

  const shareProfileHandle = activePeer?.handle || activePeer?.userId || user?.id || "vuaphim";
  const shareProfileUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/u/${encodeURIComponent(shareProfileHandle)}`
      : `/u/${encodeURIComponent(shareProfileHandle)}`;

  const renderPeerRow = (
    item: SocialFriend,
    actions: React.ReactNode,
    highlight = false,
    unreadCount = 0,
    onSelect?: () => void,
  ) => {
    const tierCls = resolveNameTierClass(item.nameTier);
    const badge = resolveRankBadgeLabel(item.nameTier);
    return (
      <div
        key={item.userId}
        role={onSelect ? "button" : undefined}
        tabIndex={onSelect ? 0 : undefined}
        onClick={onSelect}
        onKeyDown={
          onSelect
            ? (e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect();
                }
              }
            : undefined
        }
        className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 transition-colors ${
          onSelect ? "cursor-pointer" : ""
        } ${highlight ? activeRowCls : `${rowBorderCls} bg-canvas/45`}`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="relative shrink-0">
            <UserActionPopover
              userId={item.userId}
              handle={item.handle}
              displayName={item.displayName}
              avatarUrl={item.avatarUrl}
              vipActive={item.vipActive}
              communityRole={item.communityRole}
              adultMode={isAdult}
              isSelf={Boolean(selfUserId && item.userId === selfUserId)}
              triggerClassName="shrink-0 rounded-full"
              ariaLabel={`Thao tác với ${item.displayName}`}
            >
              <AvatarWithFrame
                src={item.avatarUrl}
                alt={item.displayName}
                fallbackText={item.displayName}
                badge={resolveAvatarBadge({
                  vipActive: item.vipActive,
                  communityRole: item.communityRole,
                })}
                size={38}
              />
            </UserActionPopover>
            {item.online && (
              <span
                aria-label="Trực tuyến"
                className="pointer-events-none absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
              />
            )}
          </div>
          <div className="relative z-10 min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className={`truncate text-[13px] ${tierCls || "font-semibold"}`}>
                {item.displayName}
              </span>
              {badge && (
                <span className="shrink-0 rounded-full border border-current/25 px-1.5 py-0.5 text-[9px] font-bold">
                  {badge}
                </span>
              )}
              {unreadCount > 0 && (
                <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                  {unreadCount}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-muted">@{item.handle || item.userId}</p>
          </div>
        </div>
        <div
          className="relative z-10 flex shrink-0 items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        isAdult
          ? "w-full px-0 py-0 lg:px-3 lg:py-3"
          : "w-full px-0 py-0 md:pl-20 lg:py-3 lg:pl-[5.5rem] lg:pr-3"
      }
    >
      {notice && (
        <div
          role="status"
          className="motion-fade-up fixed left-1/2 top-3 z-[60] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/40 bg-surface/95 px-4 py-2 text-xs text-amber-200 shadow-2xl backdrop-blur-md"
        >
          <span className="min-w-0 truncate">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-fg/10"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Khung Telegram Web A full-viewport: sidebar noi ben trai + chat floating glass pill ben phai */}
      <div className="tg-shell tg-wallpaper">
        {/* Cot 1: Sidebar kieu Telegram Web A (search pill + filter pill + danh sach hoi thoai / ban be) */}
        <aside
          className={`${
            mobileChatOpen ? "is-hidden-mobile hidden lg:flex" : "flex"
          } tg-sidebar`}
          aria-label="Danh sách tin nhắn và bạn bè"
        >
          <div className="space-y-2.5 px-3 pb-2 pt-3">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h1 className="flex items-center gap-2 text-[15px] font-extrabold text-fg">
                <Users className={isAdult ? "size-4 text-rose-400" : "size-4 text-brand"} />
                <span>{isAdult ? "Tin nhắn 18+" : "Tin nhắn"}</span>
              </h1>
              {totalUnreadDm > 0 && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                  {totalUnreadDm} chưa đọc
                </span>
              )}
            </div>

            <div className="tg-search-pill">
              <Search className="size-4 shrink-0 text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm admin hoặc @admin..."
                className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Xoá tìm kiếm"
                  className="grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Danh mục tin nhắn"
              className="grid grid-cols-4 gap-1 rounded-full border border-border bg-canvas/75 p-1"
            >
              {(
                [
                  ["all", "Tất cả", 0],
                  ["unread", "Chưa đọc", unreadConvCount],
                  ["friends", "Bạn bè", 0],
                  ["requests", "Lời mời", incomingCount],
                ] as const
              ).map(([id, label, count]) => {
                const active = leftTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setLeftTab(id)}
                    className={`motion-btn inline-flex min-h-[30px] items-center justify-center gap-1 rounded-full px-1 py-1 text-[11px] font-semibold ${
                      active
                        ? isAdult
                          ? "bg-rose-600 text-white shadow-sm"
                          : "bg-brand text-brand-fg shadow-sm"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    {count > 0 && (
                      <span
                        className={`rounded-full px-1 text-[9px] font-bold leading-tight ${
                          active ? "bg-black/25 text-current" : badgeCls
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-4">
            {!trimmedSearch && (
              <button
                type="button"
                onClick={handleOpenBot}
                className={`tg-chat-row mb-1 ${botOpen ? "is-active" : ""}`}
              >
                <span
                  className={`relative grid size-11 shrink-0 place-items-center rounded-full border ${
                    botOpen
                      ? "border-brand-fg/30 bg-brand-fg/15 text-brand-fg"
                      : isAdult
                        ? "border-rose-500/35 bg-rose-500/15 text-rose-400"
                        : "border-brand/35 bg-brand/15 text-brand"
                  }`}
                >
                  <Bot className="size-5" />
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
                  />
                </span>
                <div className="relative z-10 min-w-0 flex-1 pl-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="truncate text-[14px] font-bold">VuaPhim Bot</span>
                      <BadgeCheck className="size-3.5 shrink-0 text-current opacity-90" />
                    </span>
                    <span className="tg-row-muted shrink-0 rounded-full bg-brand/15 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-brand">
                      BOT
                    </span>
                  </div>
                  <p className="tg-row-muted mt-0.5 truncate text-[12px] text-muted">
                    @vuaphimbot · Gợi ý phim thật từ kho
                  </p>
                </div>
              </button>
            )}
            {trimmedSearch ? (
              <div className="space-y-1.5 px-0.5">
                <p className="px-1.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                  {searchBusy ? "Đang tìm thành viên..." : `Kết quả (${searchResults.length})`}
                </p>
                {!searchBusy && searchError ? (
                  <p className="py-8 text-center text-xs text-rose-400">{searchError}</p>
                ) : !searchBusy && searchResults.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted">Không tìm thấy thành viên phù hợp.</p>
                ) : (
                  searchResults.map((item) => {
                    const isAlreadyFriend = friends.some((f) => f.userId === item.userId);
                    return renderPeerRow(
                      item,
                      <>
                        <button
                          type="button"
                          onClick={() => openPeerChat(item.userId)}
                          className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold ${accentBtnCls}`}
                        >
                          <MessageSquare className="size-3.5" />
                          <span>Nhắn</span>
                        </button>
                        {!isAlreadyFriend && item.userId !== selfUserId && (
                          <button
                            type="button"
                            onClick={() => void handleSendRequest(item.userId)}
                            title="Kết bạn"
                            className="grid size-8 place-items-center rounded-full border border-border hover:bg-surface-hover"
                          >
                            <UserPlus className="size-3.5" />
                          </button>
                        )}
                      </>,
                      !botOpen && activePeerId === item.userId,
                      0,
                      () => openPeerChat(item.userId),
                    );
                  })
                )}
              </div>
            ) : loading ? (
              <div className="space-y-2 p-2">
                <div className="skeleton h-16 rounded-2xl" />
                <div className="skeleton h-16 rounded-2xl" />
                <div className="skeleton h-16 rounded-2xl" />
              </div>
            ) : leftTab === "all" || leftTab === "unread" ? (
              visibleConversations.length === 0 ? (
                <div className="m-2 rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted">
                  <p>
                    {leftTab === "unread"
                      ? "Bạn đã đọc hết mọi tin nhắn."
                      : "Chưa có cuộc trò chuyện nào. Hãy tìm kiếm thành viên hoặc mở mục Bạn bè!"}
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {visibleConversations.map((conv) => {
                    const peer = conv.peer;
                    const active = !botOpen && activePeerId === peer.userId;
                    const tierCls = resolveNameTierClass(peer.nameTier);
                    const timeLabel = formatConvTime(conv.lastMessageAt, dayKeys.today);
                    return (
                      <div
                        key={peer.userId}
                        role="button"
                        tabIndex={0}
                        onClick={() => openPeerChat(peer.userId)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openPeerChat(peer.userId);
                          }
                        }}
                        className={`tg-chat-row ${active ? "is-active" : ""}`}
                      >
                        <div className="relative shrink-0">
                          <UserActionPopover
                            userId={peer.userId}
                            handle={peer.handle}
                            displayName={peer.displayName}
                            avatarUrl={peer.avatarUrl}
                            vipActive={peer.vipActive}
                            communityRole={peer.communityRole}
                            adultMode={isAdult}
                            isSelf={Boolean(selfUserId && peer.userId === selfUserId)}
                            triggerClassName="shrink-0 rounded-full"
                            ariaLabel={`Thao tác với ${peer.displayName}`}
                          >
                            <AvatarWithFrame
                              src={peer.avatarUrl}
                              alt={peer.displayName}
                              fallbackText={peer.displayName}
                              badge={resolveAvatarBadge({
                                vipActive: peer.vipActive,
                                communityRole: peer.communityRole,
                              })}
                              size={44}
                            />
                          </UserActionPopover>
                          {peer.online && (
                            <span
                              aria-label="Trực tuyến"
                              className="pointer-events-none absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
                            />
                          )}
                        </div>
                        <div className="relative z-10 min-w-0 flex-1 pl-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-[14px] ${
                                active ? "font-bold text-current" : tierCls || "font-bold text-fg"
                              }`}
                            >
                              {peer.displayName}
                            </span>
                            {timeLabel && (
                              <span
                                suppressHydrationWarning
                                className="tg-row-muted shrink-0 text-[11px] text-muted"
                              >
                                {timeLabel}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p
                              className={`tg-row-muted truncate text-[12.5px] ${
                                conv.unreadCount > 0 ? "font-semibold text-fg" : "text-muted"
                              } ${conv.lastMessage?.deleted ? "italic" : ""}`}
                            >
                              {previewMessageText(conv.lastMessage, selfUserId)}
                            </p>
                            {conv.unreadCount > 0 && (
                              <span className="tg-row-badge inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-brand-fg tabular-nums">
                                {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : leftTab === "friends" ? (
              <div className="space-y-2 px-0.5">
                <div className="flex items-center gap-1 px-0.5">
                  {(
                    [
                      ["list", `Bạn bè (${friends.length})`],
                      ["suggestions", `Gợi ý (${suggestions.length})`],
                      ["blocks", `Chặn (${blocked.length})`],
                    ] as const
                  ).map(([sub, label]) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setFriendsSubTab(sub)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                        friendsSubTab === sub
                          ? isAdult
                            ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                            : "border-brand/50 bg-brand/15 text-brand"
                          : "border-border text-muted hover:text-fg"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {friendsSubTab === "list" ? (
                  friends.length === 0 ? (
                    <p className="py-10 text-center text-xs text-muted">
                      Bạn chưa có bạn bè nào. Xem mục Gợi ý hoặc tìm kiếm ở trên!
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {friends.map((fr) =>
                        renderPeerRow(
                          fr,
                          <>
                            <button
                              type="button"
                              onClick={() => openPeerChat(fr.userId)}
                              title="Nhắn tin"
                              className={`grid size-8 place-items-center rounded-full ${accentBtnCls}`}
                            >
                              <MessageSquare className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Hủy kết bạn"
                              onClick={() => void handleRemoveFriend(fr.userId)}
                              className="grid size-8 place-items-center rounded-full border border-border text-muted hover:bg-surface-hover hover:text-fg"
                            >
                              <UserMinus className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Chặn"
                              onClick={() => void handleBlock(fr.userId)}
                              className="grid size-8 place-items-center rounded-full border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                            >
                              <Ban className="size-3.5" />
                            </button>
                          </>,
                          !botOpen && activePeerId === fr.userId,
                          0,
                          () => openPeerChat(fr.userId),
                        ),
                      )}
                    </div>
                  )
                ) : friendsSubTab === "suggestions" ? (
                  suggestions.length === 0 ? (
                    <p className="py-10 text-center text-xs text-muted">Chưa có gợi ý kết bạn mới.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {suggestions.map((sg) =>
                        renderPeerRow(
                          sg,
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSendRequest(sg.userId)}
                              className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold ${accentBtnCls}`}
                            >
                              <UserPlus className="size-3.5" />
                              <span>Thêm</span>
                            </button>
                            <button
                              type="button"
                              title="Nhắn tin"
                              onClick={() => openPeerChat(sg.userId)}
                              className="grid size-8 place-items-center rounded-full border border-border hover:bg-surface-hover"
                            >
                              <MessageSquare className="size-3.5" />
                            </button>
                          </>,
                          !botOpen && activePeerId === sg.userId,
                          0,
                          () => openPeerChat(sg.userId),
                        ),
                      )}
                    </div>
                  )
                ) : blocked.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted">Danh sách chặn đang trống.</p>
                ) : (
                  <div className="space-y-1.5">
                    {blocked.map((blk) =>
                      renderPeerRow(
                        blk,
                        <button
                          type="button"
                          onClick={() => void handleUnblock(blk.userId)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-semibold hover:bg-surface-hover"
                        >
                          <UserCheck className="size-3.5" />
                          <span>Bỏ chặn</span>
                        </button>,
                      ),
                    )}
                  </div>
                )}
              </div>
            ) : requests.length === 0 ? (
              <p className="py-12 text-center text-xs text-muted">Không có lời mời kết bạn nào.</p>
            ) : (
              <div className="space-y-1.5 px-0.5">
                {requests.map((req) => (
                  <div
                    key={String(req.id)}
                    className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 ${rowBorderCls} bg-canvas/45`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserActionPopover
                        userId={req.userId}
                        handle={req.handle}
                        displayName={req.displayName}
                        avatarUrl={req.avatarUrl}
                        vipActive={req.vipActive}
                        communityRole={req.communityRole}
                        adultMode={isAdult}
                        isSelf={Boolean(selfUserId && req.userId === selfUserId)}
                        triggerClassName="shrink-0 rounded-full"
                        ariaLabel={`Thao tác với ${req.displayName}`}
                      >
                        <AvatarWithFrame
                          src={req.avatarUrl}
                          alt={req.displayName}
                          fallbackText={req.displayName}
                          badge={resolveAvatarBadge({
                            vipActive: req.vipActive,
                            communityRole: req.communityRole,
                          })}
                          size={38}
                        />
                      </UserActionPopover>
                      <div className="min-w-0">
                        <Link
                          href={
                            isAdult
                              ? `/phim18/kenh/${encodeURIComponent(req.handle || req.userId)}`
                              : `/u/${encodeURIComponent(req.handle || req.userId)}`
                          }
                          className={`block truncate text-[13px] hover:underline ${
                            resolveNameTierClass(req.nameTier) || "font-bold"
                          }`}
                        >
                          {req.displayName}
                        </Link>
                        <p className="truncate text-[11px] text-muted">
                          {req.direction === "incoming" ? "Muốn kết bạn" : "Đã gửi lời mời"}
                        </p>
                      </div>
                    </div>
                    {req.direction === "incoming" ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleRespondRequest(req.id, "accept")}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-500"
                        >
                          <Check className="size-3.5" />
                          <span>Đồng ý</span>
                        </button>
                        <button
                          type="button"
                          title="Từ chối"
                          onClick={() => void handleRespondRequest(req.id, "decline")}
                          className="grid size-8 place-items-center rounded-full border border-border hover:bg-surface-hover"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRespondRequest(req.id, "cancel")}
                        className="inline-flex h-8 shrink-0 items-center rounded-full border border-border px-2.5 text-[11px] font-semibold text-muted hover:bg-surface-hover hover:text-fg"
                      >
                        Huỷ
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Cot 2: Khung chat Telegram Web A — header & composer pill NOI DE len feed cuon ben duoi */}
        <section
          ref={detailPaneRef}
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
            <TypedVuaPhimBotPane
              variant={variant}
              onBack={() => setMobileChatOpen(false)}
              viewerUserId={selfUserId ?? null}
            />
          ) : (
          <div className="tg-chat-column">
            {/* Floating Glass Pill Header (1 hang gon gang) */}
            <div className="tg-header-wrap">
              <div className="tg-glass-header">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(false)}
                    aria-label="Quay lại danh sách"
                    className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-fg hover:bg-fg/10 lg:hidden"
                  >
                    <ArrowLeft className="size-5" />
                  </button>
                  {activePeer ? (
                    <>
                      <div className="relative shrink-0">
                        <UserActionPopover
                          userId={activePeer.userId}
                          handle={activePeer.handle}
                          displayName={activePeer.displayName}
                          avatarUrl={activePeer.avatarUrl}
                          vipActive={activePeer.vipActive}
                          communityRole={activePeer.communityRole}
                          adultMode={isAdult}
                          isSelf={Boolean(selfUserId && activePeer.userId === selfUserId)}
                          triggerClassName="shrink-0 rounded-full"
                          ariaLabel={`Thao tác với ${activePeer.displayName}`}
                        >
                          <AvatarWithFrame
                            src={activePeer.avatarUrl}
                            alt={activePeer.displayName}
                            fallbackText={activePeer.displayName}
                            badge={resolveAvatarBadge({
                              vipActive: activePeer.vipActive,
                              communityRole: activePeer.communityRole,
                            })}
                            size={38}
                          />
                        </UserActionPopover>
                        {activePeer.online && (
                          <span
                            aria-label="Trực tuyến"
                            className="pointer-events-none absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-[var(--ux-mint)]"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={
                            isAdult
                              ? `/phim18/kenh/${encodeURIComponent(activePeer.handle || activePeer.userId)}`
                              : `/u/${encodeURIComponent(activePeer.handle || activePeer.userId)}`
                          }
                          className={`block truncate text-[14.5px] hover:underline ${
                            resolveNameTierClass(activePeer.nameTier) || "font-bold text-fg"
                          }`}
                        >
                          {activePeer.displayName}
                        </Link>
                        <p
                          className={`truncate text-[11.5px] ${
                            peerTyping
                              ? isAdult
                                ? "font-medium text-rose-400"
                                : "font-medium text-brand"
                              : activePeer.online
                                ? "text-[var(--ux-mint)]"
                                : "text-muted"
                          }`}
                          suppressHydrationWarning
                        >
                          {peerStatusText}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-bold text-fg">
                        {activePeerId ? `Người dùng ${activePeerId}` : "Chọn một cuộc trò chuyện"}
                      </p>
                      <p className="text-[11.5px] text-muted">Nhắn tin riêng thời gian thực</p>
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="Tìm trong cuộc trò chuyện"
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
                    aria-label="Chia sẻ hồ sơ & mã QR"
                    onClick={() => {
                      setQrCopied(false);
                      setQrOpen(true);
                    }}
                    className="motion-btn grid size-10 place-items-center rounded-full text-fg/80 hover:bg-fg/10"
                  >
                    <QrCode className="size-4" />
                  </button>
                  <Link
                    href={isAdult ? "/phim18/xem-chung" : "/xem-chung"}
                    className={`motion-btn inline-flex h-9 items-center gap-1 rounded-full px-3 text-[11px] font-bold ${
                      isAdult
                        ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                        : "bg-brand/15 text-brand hover:bg-brand/25"
                    }`}
                  >
                    <Video className="size-3.5" />
                    <span className="hidden sm:inline">Xem chung</span>
                  </Link>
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
                    placeholder="Tìm tin nhắn trong hội thoại..."
                    className="h-9 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
                  />
                  {cleanInChatQuery && (
                    <span className="shrink-0 text-[11px] font-bold text-brand">
                      {filteredDmMessages.length}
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

            {/* Noi dung tin nhan cuon chui ben duoi header pill & composer pill */}
            <div
              ref={scrollBoxRef}
              onScroll={handleFeedScroll}
              onClick={() => {
                if (selectedMsgId) setSelectedMsgId(null);
                if (ctxMenu) setCtxMenu(null);
              }}
              className={`tg-feed overflow-x-hidden ${inChatSearchOpen ? "!pt-[130px]" : ""} ${
                replyToMsg || editingMsg ? "!pb-[150px]" : ""
              }`}
            >
              {!activePeerId ? (
                <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-border bg-surface/80 px-6 py-8 text-center">
                  <MessageSquare className="mb-2 size-8 text-brand" />
                  <p className="text-sm font-semibold text-fg">Chọn một cuộc trò chuyện</p>
                  <p className="mt-1 text-xs text-muted">
                    Chọn hội thoại bên trái hoặc tìm thành viên để bắt đầu nhắn tin.
                  </p>
                </div>
              ) : loadingThread ? (
                <div className="space-y-3 py-4">
                  <div className="skeleton h-14 w-3/4 rounded-2xl" />
                  <div className="skeleton ml-auto h-12 w-2/3 rounded-2xl" />
                  <div className="skeleton h-16 w-4/5 rounded-2xl" />
                </div>
              ) : dmMessages.length === 0 ? (
                <div className="my-auto flex flex-col items-center justify-center rounded-2xl border border-border bg-surface/80 px-6 py-8 text-center">
                  <MessageSquare className="mb-2 size-8 text-brand" />
                  <p className="text-sm font-semibold text-fg">Chưa có tin nhắn nào.</p>
                  <p className="mt-1 text-xs text-muted">
                    Hãy gửi lời chào hoặc bấm biểu tượng phim để chia sẻ phim hay!
                  </p>
                </div>
              ) : (
                <div className="flex flex-col">
                  {hasOlderMessages && (
                    <div className="mb-3 flex justify-center">
                      <button
                        type="button"
                        disabled={loadingOlder}
                        onClick={() => void handleLoadOlder()}
                        className="rounded-full border border-border bg-surface/90 px-3.5 py-1 text-[11px] font-semibold text-fg shadow-sm hover:bg-surface-hover disabled:opacity-45"
                      >
                        {loadingOlder ? "Đang tải..." : "Tải tin cũ hơn"}
                      </button>
                    </div>
                  )}

                  {filteredDmMessages.length === 0 && cleanInChatQuery ? (
                    <p className="my-auto rounded-2xl border border-border bg-surface/80 px-6 py-8 text-center text-xs text-muted">
                      Không tìm thấy tin nhắn nào khớp &ldquo;{inChatQuery.trim()}&rdquo;.
                    </p>
                  ) : null}

                  {filteredDmMessages.map((msg, idx) => {
                    const prev = idx > 0 ? filteredDmMessages[idx - 1] : null;
                    const next = idx < filteredDmMessages.length - 1 ? filteredDmMessages[idx + 1] : null;
                    const currDateKey = getLocalDateKey(msg.createdAt);
                    const prevDateKey = prev ? getLocalDateKey(prev.createdAt) : "";
                    const nextDateKey = next ? getLocalDateKey(next.createdAt) : "";
                    const showDateDivider = Boolean(currDateKey && currDateKey !== prevDateKey);
                    const dateLabel = showDateDivider
                      ? formatDateDivider(msg.createdAt, dayKeys.today, dayKeys.yesterday)
                      : "";

                    const prevMs = prev ? Date.parse(prev.createdAt) : Number.NaN;
                    const currMs = Date.parse(msg.createdAt);
                    const nextMs = next ? Date.parse(next.createdAt) : Number.NaN;
                    const groupedWithPrev =
                      Boolean(prev) &&
                      !showDateDivider &&
                      prev?.senderUserId === msg.senderUserId &&
                      Number.isFinite(prevMs) &&
                      Number.isFinite(currMs) &&
                      currMs - prevMs >= 0 &&
                      currMs - prevMs <= GROUP_WINDOW_MS;
                    const groupedWithNext =
                      Boolean(next) &&
                      nextDateKey === currDateKey &&
                      next?.senderUserId === msg.senderUserId &&
                      Number.isFinite(nextMs) &&
                      Number.isFinite(currMs) &&
                      nextMs - currMs >= 0 &&
                      nextMs - currMs <= GROUP_WINDOW_MS;

                    const isSelf = selfUserId
                      ? msg.senderUserId === selfUserId
                      : msg.receiverUserId === activePeerId;
                    const msgKey = String(msg.id);
                    const isSelected = selectedMsgId === msgKey;
                    const isHighlighted = highlightedMsgId === msgKey;
                    const replyTarget =
                      msg.replyToId != null ? messageById.get(String(msg.replyToId)) ?? null : null;
                    const reactionEntries = Object.entries(msg.reactions ?? {}).filter(
                      ([, users]) => users.length > 0,
                    );

                    return (
                      <Fragment key={msgKey}>
                        {showDateDivider && dateLabel && (
                          <span suppressHydrationWarning className="tg-date-pill">
                            {dateLabel}
                          </span>
                        )}

                        <div
                          id={`dm-msg-${msgKey}`}
                          className={`tg-bubble-wrap group ${isSelf ? "is-out" : "is-in"} ${
                            groupedWithPrev ? "mt-1" : "mt-2.5"
                          }`}
                        >
                          {!isSelf && (
                            <div className="w-8 shrink-0 self-end">
                              {!groupedWithNext && activePeer && (
                                <UserActionPopover
                                  userId={activePeer.userId}
                                  handle={activePeer.handle}
                                  displayName={activePeer.displayName}
                                  avatarUrl={activePeer.avatarUrl}
                                  vipActive={activePeer.vipActive}
                                  communityRole={activePeer.communityRole}
                                  adultMode={isAdult}
                                  isSelf={Boolean(selfUserId && activePeer.userId === selfUserId)}
                                  triggerClassName="shrink-0 rounded-full"
                                  ariaLabel={`Thao tác với ${activePeer.displayName}`}
                                >
                                  <AvatarWithFrame
                                    src={activePeer.avatarUrl}
                                    alt={activePeer.displayName}
                                    fallbackText={activePeer.displayName}
                                    badge={resolveAvatarBadge({
                                      vipActive: activePeer.vipActive,
                                      communityRole: activePeer.communityRole,
                                    })}
                                    size={32}
                                  />
                                </UserActionPopover>
                              )}
                            </div>
                          )}

                          <div
                            className={`relative flex min-w-0 flex-col ${
                              isSelf ? "items-end" : "items-start"
                            }`}
                          >
                            {/* Thanh thao tac noi (hover desktop, cham bong bong mobile) */}
                            {!msg.deleted && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`z-20 mb-1 flex-wrap items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 py-0.5 shadow-lg sm:absolute sm:-top-9 sm:mb-0 sm:flex-nowrap ${
                                  isSelf ? "sm:right-0" : "sm:left-0"
                                } ${
                                  isSelected
                                    ? "flex"
                                    : "hidden group-hover:flex"
                                }`}
                              >
                                {DM_REACTION_EMOJIS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleToggleReaction(msg.id, emoji)}
                                    className="grid size-7 place-items-center rounded-full text-sm transition hover:scale-110 hover:bg-white/10"
                                    aria-label={`Thả ${emoji}`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <span className="mx-0.5 h-4 w-px bg-current/15" aria-hidden="true" />
                                <button
                                  type="button"
                                  onClick={() => handleStartReply(msg)}
                                  title="Trả lời"
                                  aria-label="Trả lời"
                                  className="grid size-7 place-items-center rounded-full opacity-80 hover:bg-white/10 hover:opacity-100"
                                >
                                  <Reply className="size-3.5" />
                                </button>
                                {isSelf && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleStartEdit(msg)}
                                      title="Sửa"
                                      aria-label="Sửa tin nhắn"
                                      className="grid size-7 place-items-center rounded-full opacity-80 hover:bg-white/10 hover:opacity-100"
                                    >
                                      <Pencil className="size-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteMsg(msg.id)}
                                      title="Xoá"
                                      aria-label="Xoá tin nhắn"
                                      className="grid size-7 place-items-center rounded-full text-rose-400 opacity-85 hover:bg-rose-500/15 hover:opacity-100"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            )}

                            <div
                              onClick={(e) => {
                                if (msg.deleted) return;
                                e.stopPropagation();
                                setSelectedMsgId((prev) => (prev === msgKey ? null : msgKey));
                              }}
                              onContextMenu={(e) => handleBubbleContextMenu(e, msg)}
                              onTouchStart={(e) => handleBubbleTouchStart(e, msg)}
                              onTouchMove={handleBubbleTouchMove}
                              onTouchEnd={clearLongPress}
                              onTouchCancel={clearLongPress}
                              className={`min-w-0 px-3.5 py-2 text-[14px] leading-relaxed transition ${
                                isSelf ? "tg-bubble-out" : "tg-bubble-in"
                              } ${isHighlighted ? "motion-msg-highlight" : ""} ${
                                msg.deleted ? "cursor-default italic opacity-65" : "cursor-pointer"
                              }`}
                            >
                              {!msg.deleted && msg.replyToId != null && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleJumpToMessage(msg.replyToId as number);
                                  }}
                                  className={`mb-1.5 block w-full rounded-md border-l-2 px-2 py-1 text-left text-[11px] ${
                                    isSelf
                                      ? "border-brand-fg/60 bg-black/15"
                                      : isAdult
                                        ? "border-rose-400 bg-black/25"
                                        : "border-brand bg-black/20"
                                  }`}
                                >
                                  <p className="truncate font-semibold opacity-95">
                                    {replyTarget
                                      ? replyTarget.senderUserId === selfUserId
                                        ? "Bạn"
                                        : (activePeer?.displayName ?? "Thành viên")
                                      : "Tin nhắn trước đó"}
                                  </p>
                                  <p className="truncate opacity-80">
                                    {replyTarget
                                      ? replyTarget.deleted
                                        ? "Tin nhắn đã được thu hồi"
                                        : replyTarget.text
                                      : "Xem tin nhắn gốc"}
                                  </p>
                                </button>
                              )}

                              {msg.deleted ? (
                                <p className="whitespace-pre-wrap break-words">Tin nhắn đã được thu hồi</p>
                              ) : (
                                renderSafeDmText(msg.text)
                              )}

                              <div
                                className={`tg-bubble-muted mt-1 flex items-center gap-1.5 text-[10px] ${
                                  isSelf ? "justify-end" : "justify-start text-muted"
                                }`}
                              >
                                {!msg.deleted && msg.editedAt && (
                                  <span className="italic">đã sửa</span>
                                )}
                                <span suppressHydrationWarning>{formatBubbleTime(msg.createdAt)}</span>
                                {isSelf && !msg.deleted && (
                                  <span
                                    aria-label={msg.read ? "Đã xem" : "Đã gửi"}
                                    title={msg.read ? "Đã xem" : "Đã gửi"}
                                    className={msg.read ? "font-bold text-brand-fg" : "opacity-80"}
                                  >
                                    {msg.read ? "✓✓" : "✓"}
                                  </span>
                                )}
                              </div>
                            </div>

                            {reactionEntries.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {reactionEntries.map(([emoji, users]) => {
                                  const reactedByMe = Boolean(selfUserId && users.includes(selfUserId));
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleToggleReaction(msg.id, emoji);
                                      }}
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                                        reactedByMe
                                          ? isAdult
                                            ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                                            : "border-brand/60 bg-brand/20 text-brand"
                                          : "border-border bg-surface text-fg/85 hover:bg-surface-hover"
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      <span className="tabular-nums text-[10px] font-semibold">
                                        {users.length}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              )}

              {peerTyping && activePeerId && (
                <div className="tg-bubble-wrap is-in mt-2.5">
                  <div className="w-8 shrink-0" />
                  <div
                    aria-label="Đang nhập tin nhắn"
                    className="tg-bubble-in inline-flex items-center gap-1 px-3.5 py-2.5"
                  >
                    <span className="motion-typing-dot size-1.5 rounded-full bg-current/75" />
                    <span className="motion-typing-dot size-1.5 rounded-full bg-current/75 [animation-delay:140ms]" />
                    <span className="motion-typing-dot size-1.5 rounded-full bg-current/75 [animation-delay:280ms]" />
                  </div>
                </div>
              )}

              <div
                ref={dmEndRef}
                className={`h-1 shrink-0 ${replyToMsg || editingMsg ? "scroll-mb-40" : "scroll-mb-24"}`}
              />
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
                {(replyToMsg || editingMsg) && (
                  <div
                    className={`motion-fade-up mb-1.5 flex items-center justify-between gap-2 rounded-2xl border-l-2 px-3 py-1.5 text-xs ${
                      isAdult
                        ? "border-rose-400 bg-canvas/80"
                        : "border-brand bg-canvas/80"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`text-[10px] font-bold ${isAdult ? "text-rose-300" : "text-brand"}`}>
                        {editingMsg
                          ? "Đang chỉnh sửa tin nhắn"
                          : `Đang trả lời ${
                              replyToMsg?.senderUserId === selfUserId
                                ? "chính bạn"
                                : (activePeer?.displayName ?? "Thành viên")
                            }`}
                      </p>
                      <p className="truncate text-[11px] text-muted">
                        {(editingMsg ?? replyToMsg)?.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingMsg) {
                          setEditingMsg(null);
                          setDmInput("");
                        }
                        setReplyToMsg(null);
                      }}
                      aria-label="Huỷ"
                      className="motion-btn grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-fg/10 hover:text-fg"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmitComposer} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!activePeerId || Boolean(editingMsg)}
                    onClick={() => setMovieShareOpen(true)}
                    title="Chia sẻ nhanh một bộ phim"
                    aria-label="Chia sẻ phim"
                    className="motion-btn grid size-10 shrink-0 place-items-center rounded-full text-brand hover:bg-brand/15 disabled:opacity-40"
                  >
                    <Film className="size-5" />
                  </button>
                  <input
                    ref={inputRef}
                    type="text"
                    maxLength={1000}
                    disabled={!activePeerId}
                    value={dmInput}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && (replyToMsg || editingMsg)) {
                        setReplyToMsg(null);
                        if (editingMsg) {
                          setEditingMsg(null);
                          setDmInput("");
                        }
                      }
                    }}
                    placeholder={
                      activePeerId
                        ? editingMsg
                          ? "Nhập nội dung mới..."
                          : "Nhập tin nhắn..."
                        : "Chọn cuộc trò chuyện để nhắn tin"
                    }
                    className="h-10 min-w-0 flex-1 bg-transparent px-2 text-sm text-fg outline-none placeholder:text-muted"
                  />
                  <button
                    type="submit"
                    disabled={!activePeerId || dmBusy || !dmInput.trim()}
                    aria-label={editingMsg ? "Lưu chỉnh sửa" : "Gửi tin nhắn"}
                    className={`motion-btn grid size-10 shrink-0 place-items-center rounded-full shadow-md transition disabled:opacity-40 ${accentBtnCls}`}
                  >
                    {editingMsg ? <Check className="size-4" /> : <Send className="size-4" />}
                  </button>
                </form>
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
          className="tg-context-menu motion-pop-in p-2"
        >
          <div className="mb-1.5 flex items-center justify-between gap-0.5 border-b border-border pb-1.5">
            {DM_REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  void handleToggleReaction(ctxMenu.msg.id, emoji);
                  setCtxMenu(null);
                }}
                aria-label={`Thả ${emoji}`}
                className="motion-btn grid size-8 place-items-center rounded-full text-base transition hover:bg-surface-hover"
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-0.5 text-xs">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleStartReply(ctxMenu.msg);
                setCtxMenu(null);
              }}
              className="motion-btn flex items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
            >
              <Reply className="size-3.5 text-brand" />
              <span>Trả lời</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleCopyText(ctxMenu.msg.text)}
              className="motion-btn flex items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
            >
              <Copy className="size-3.5 text-muted" />
              <span>Sao chép</span>
            </button>
            {(selfUserId
              ? ctxMenu.msg.senderUserId === selfUserId
              : ctxMenu.msg.receiverUserId === activePeerId) && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleStartEdit(ctxMenu.msg);
                    setCtxMenu(null);
                  }}
                  className="motion-btn flex items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover"
                >
                  <Pencil className="size-3.5 text-muted" />
                  <span>Sửa</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void handleDeleteMsg(ctxMenu.msg.id);
                    setCtxMenu(null);
                  }}
                  className="motion-btn flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--ux-danger)] hover:bg-[var(--ux-danger)]/15"
                >
                  <Trash2 className="size-3.5" />
                  <span>Xoá</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal chia se nhanh phim (su dung /api/suggest thong qua useRoomMovieSearch) */}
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
                Chia sẻ phim vào cuộc trò chuyện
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
                    disabled={dmBusy}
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

      {/* Modal QR / Chia se ho so @handle */}
      {qrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chia sẻ hồ sơ"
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
              value={shareProfileUrl}
              size={208}
              alt={`Mã QR hồ sơ @${shareProfileHandle}`}
            />
            <h2 className="mt-3 text-sm font-bold text-fg">
              {activePeer?.displayName || user?.name || "Hồ sơ VuaPhim"}
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-brand">@{shareProfileHandle}</p>
            <p className="mt-2 w-full truncate rounded-full border border-border bg-canvas px-3 py-1.5 text-[11px] text-muted">
              {shareProfileUrl}
            </p>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(shareProfileUrl).then(() => {
                  setQrCopied(true);
                  window.setTimeout(() => setQrCopied(false), 1800);
                });
              }}
              className="motion-btn mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg hover:opacity-90 sm:min-h-[38px]"
            >
              {qrCopied ? <Check className="size-4" /> : <Copy className="size-3.5" />}
              <span>{qrCopied ? "Đã chép liên kết" : "Sao chép liên kết hồ sơ"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
