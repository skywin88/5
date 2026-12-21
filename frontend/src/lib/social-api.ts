import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import { normalizeNameTier, type NameTier } from "./name-tier";

export class SocialApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "SOCIAL_API_ERROR") {
    super(message);
    this.name = "SocialApiError";
    this.status = status;
    this.code = code;
  }
}

export interface SocialProfile {
  userId: string;
  handle: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  nameTier?: NameTier;
  rankTier?: string | null;
  rankColor?: string | null;
  vipActive?: boolean;
  communityRole?: string | null;
  gifAllowed?: boolean;
  avatarCrop?: ImageCropBox | null;
  bgCrop?: ImageCropBox | null;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  relationshipStatus?: string | null;
  sexualOrientation?: string | null;
  dob?: string | null;
  adultVerified?: boolean;
  subscriberCount?: number;
  isSubscribed?: boolean;
  hideBackgroundPublic?: boolean;
  socialLocked?: boolean;
  profileVisibility?: string;
  whoCanFriendRequest?: string;
  whoCanInviteRoom?: string;
  showOnline?: boolean;
  isFriend?: boolean;
  friendStatus?: "none" | "friends" | "outgoing" | "incoming" | "pending_sent" | "pending_received" | "self" | "guest" | "blocked" | string;
  friendshipStatus?: string;
  blockedByMe?: boolean;
  blockedMe?: boolean;
  friendCount?: number;
  mutualCount?: number;
  canDm?: boolean;
  canInviteRoom?: boolean;
  online?: boolean;
  lastSeenAt?: string | null;
}

export interface SocialProfilePatchPayload {
  handle?: string;
  bio?: string;
  country?: string;
  city?: string;
  gender?: string;
  relationshipStatus?: string;
  sexualOrientation?: string;
  dob?: string;
  avatarCrop?: ImageCropBox;
  bgCrop?: ImageCropBox;
  hideBackgroundPublic?: boolean;
  displayName?: string;
}

export interface SocialFriend {
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  nameTier?: NameTier;
  vipActive?: boolean;
  communityRole?: string | null;
  online?: boolean;
  lastSeenAt?: string | null;
  roomCode?: string | null;
}

export interface SocialFriendRequest {
  id: string | number;
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  nameTier?: NameTier;
  vipActive?: boolean;
  communityRole?: string | null;
  direction: "incoming" | "outgoing";
  createdAt: string;
}

export const DM_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;

export interface SocialDmMessage {
  id: string | number;
  senderUserId: string;
  receiverUserId: string;
  text: string;
  createdAt: string;
  read?: boolean;
  replyToId?: number | null;
  reactions?: Record<string, string[]>;
  editedAt?: string | null;
  deleted?: boolean;
}

export interface SocialDmConversation {
  peer: SocialFriend;
  lastMessage: SocialDmMessage | null;
  unreadCount: number;
  lastMessageAt: string | null;
}

export interface SocialNotificationItem {
  id: string | number;
  type: "friend_request" | "friend_accepted" | "dm" | "room_invite" | "system" | string;
  actorUserId?: string;
  actorName?: string;
  actorHandle?: string;
  actorAvatarUrl?: string | null;
  nameTier?: NameTier;
  title: string;
  body?: string;
  href?: string;
  roomCode?: string | null;
  read: boolean;
  createdAt: string;
}

interface Envelope<T> {
  success?: boolean;
  code?: string;
  message?: string;
  data?: T;
}

const DEFAULT_CROP: ImageCropBox = { x: 50, y: 50, scale: 1 };

function normalizeCrop(raw: Partial<ImageCropBox> | null | undefined): ImageCropBox {
  if (!raw || typeof raw !== "object") return DEFAULT_CROP;
  return {
    x: typeof raw.x === "number" && Number.isFinite(raw.x) ? Math.min(100, Math.max(0, raw.x)) : 50,
    y: typeof raw.y === "number" && Number.isFinite(raw.y) ? Math.min(100, Math.max(0, raw.y)) : 50,
    scale:
      typeof raw.scale === "number" && Number.isFinite(raw.scale)
        ? Math.min(5, Math.max(1, raw.scale))
        : 1,
  };
}

function normalizeUserSummary(raw: Record<string, unknown>): SocialFriend {
  const rankTier = typeof raw.rankTier === "string" ? raw.rankTier : undefined;
  const rawNameTier = typeof raw.nameTier === "string" ? raw.nameTier : rankTier;
  return {
    userId: String(raw.userId ?? ""),
    handle: typeof raw.handle === "string" ? raw.handle : "",
    displayName: typeof raw.displayName === "string" && raw.displayName.trim() ? raw.displayName : "Thành viên",
    avatarUrl: typeof raw.avatarUrl === "string" && raw.avatarUrl.trim() ? raw.avatarUrl.trim() : null,
    nameTier: normalizeNameTier(rawNameTier),
    vipActive: Boolean(raw.vipActive),
    communityRole:
      typeof raw.communityRole === "string" && raw.communityRole.trim()
        ? raw.communityRole.trim().toLowerCase()
        : null,
    online: typeof raw.online === "boolean" ? raw.online : undefined,
    lastSeenAt: typeof raw.lastSeenAt === "string" ? raw.lastSeenAt : null,
    roomCode: typeof raw.roomCode === "string" ? raw.roomCode : null,
  };
}

export function normalizeSocialProfile(raw: SocialProfile | Record<string, unknown>): SocialProfile {
  const item = raw as SocialProfile & Record<string, unknown>;
  const friendshipStatus = String(item.friendshipStatus ?? item.friendStatus ?? "none");
  const mappedStatus =
    friendshipStatus === "pending_sent"
      ? "outgoing"
      : friendshipStatus === "pending_received"
        ? "incoming"
        : friendshipStatus;

  return {
    ...item,
    userId: String(item.userId ?? ""),
    handle: typeof item.handle === "string" ? item.handle : "",
    displayName: typeof item.displayName === "string" ? item.displayName : "",
    bio: typeof item.bio === "string" ? item.bio : "",
    avatarUrl: typeof item.avatarUrl === "string" && item.avatarUrl.trim() ? item.avatarUrl.trim() : null,
    bannerUrl: typeof item.bannerUrl === "string" && item.bannerUrl.trim() ? item.bannerUrl.trim() : null,
    nameTier: normalizeNameTier((item.nameTier as string | undefined) ?? item.rankTier),
    vipActive: Boolean(item.vipActive),
    communityRole: typeof item.communityRole === "string" ? item.communityRole.toLowerCase() : "none",
    gifAllowed: Boolean(item.gifAllowed),
    avatarCrop: normalizeCrop(item.avatarCrop),
    bgCrop: normalizeCrop(item.bgCrop),
    country: typeof item.country === "string" ? item.country : "",
    city: typeof item.city === "string" ? item.city : "",
    gender: typeof item.gender === "string" ? item.gender : "",
    relationshipStatus: typeof item.relationshipStatus === "string" ? item.relationshipStatus : "",
    sexualOrientation: typeof item.sexualOrientation === "string" ? item.sexualOrientation : "",
    dob: typeof item.dob === "string" && item.dob.trim() ? item.dob.trim() : null,
    adultVerified: Boolean(item.adultVerified),
    subscriberCount: typeof item.subscriberCount === "number" ? item.subscriberCount : 0,
    isSubscribed: Boolean(item.isSubscribed),
    hideBackgroundPublic: Boolean(item.hideBackgroundPublic),
    socialLocked: Boolean(item.socialLocked),
    friendshipStatus,
    friendStatus: mappedStatus,
    isFriend: Boolean(item.isFriend ?? friendshipStatus === "friends"),
    canDm:
      typeof item.canDm === "boolean"
        ? item.canDm
        : !item.socialLocked && friendshipStatus !== "self" && friendshipStatus !== "blocked",
    canInviteRoom:
      typeof item.canInviteRoom === "boolean"
        ? item.canInviteRoom
        : item.whoCanInviteRoom !== "nobody" && friendshipStatus !== "self",
    online: Boolean(item.online),
  };
}

function normalizeReactions(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [emoji, users] of Object.entries(raw as Record<string, unknown>)) {
    const key = emoji.trim();
    if (!key || !Array.isArray(users)) continue;
    const clean = users.filter((u): u is string => typeof u === "string" && u.trim().length > 0);
    if (clean.length > 0) {
      out[key] = clean;
    }
  }
  return out;
}

export function normalizeDmMessage(raw: Record<string, unknown>): SocialDmMessage {
  const sender = String(raw.senderUserId ?? raw.senderId ?? "");
  const receiver = String(raw.receiverUserId ?? raw.recipientId ?? "");
  const deleted = Boolean(raw.deleted);
  const text = deleted ? "" : String(raw.text ?? raw.body ?? "");
  const read = typeof raw.read === "boolean" ? raw.read : Boolean(raw.readAt);
  const replyRaw = raw.replyToId;
  const replyToId =
    typeof replyRaw === "number" && Number.isFinite(replyRaw) && replyRaw > 0
      ? replyRaw
      : typeof replyRaw === "string" && /^\d+$/.test(replyRaw)
        ? Number(replyRaw)
        : null;
  return {
    id: (raw.id as string | number) ?? `${sender}-${Date.now()}`,
    senderUserId: sender,
    receiverUserId: receiver,
    text,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    read,
    replyToId,
    reactions: deleted ? {} : normalizeReactions(raw.reactions),
    editedAt: typeof raw.editedAt === "string" && raw.editedAt.trim() ? raw.editedAt.trim() : null,
    deleted,
  };
}

async function socialFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type") && !(init.body instanceof FormData)) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers,
  });

  const parsed = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || parsed?.success === false) {
    throw new SocialApiError(
      parsed?.message?.trim() || `Lỗi dịch vụ xã hội (HTTP ${res.status}).`,
      res.status,
      parsed?.code ?? "SOCIAL_API_ERROR",
    );
  }
  return (parsed?.data ?? parsed ?? null) as T;
}

export async function getMySocialProfile(): Promise<SocialProfile> {
  const data = await socialFetch<Record<string, unknown>>("/api/social/me/profile");
  return normalizeSocialProfile(data);
}

export async function updateMySocialProfile(payload: SocialProfilePatchPayload): Promise<SocialProfile> {
  const data = await socialFetch<Record<string, unknown>>("/api/social/me/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return normalizeSocialProfile(data);
}

export async function updateMySocialPrivacy(payload: {
  profileVisibility?: string;
  whoCanFriendRequest?: string;
  whoCanInviteRoom?: string;
  showOnline?: boolean;
}): Promise<SocialProfile> {
  const data = await socialFetch<Record<string, unknown>>("/api/social/me/privacy", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return normalizeSocialProfile(data);
}

export async function getPublicSocialProfile(handle: string): Promise<SocialProfile> {
  const data = await socialFetch<Record<string, unknown>>(
    `/api/social/users/${encodeURIComponent(handle)}`,
  );
  return normalizeSocialProfile(data);
}

export async function searchSocialUsers(query: string): Promise<SocialFriend[]> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
  const data = await socialFetch<Array<Record<string, unknown>>>(`/api/social/users/search${qs}`);
  return Array.isArray(data) ? data.map(normalizeUserSummary) : [];
}

export async function listFriends(): Promise<SocialFriend[]> {
  const data = await socialFetch<Array<Record<string, unknown>>>("/api/social/friends");
  return Array.isArray(data) ? data.map(normalizeUserSummary) : [];
}

export async function listFriendRequests(): Promise<SocialFriendRequest[]> {
  const data = await socialFetch<
    | SocialFriendRequest[]
    | {
        incoming?: Array<{ id: string | number; user?: Record<string, unknown>; createdAt?: string }>;
        outgoing?: Array<{ id: string | number; user?: Record<string, unknown>; createdAt?: string }>;
      }
  >("/api/social/friends/requests");

  if (Array.isArray(data)) {
    return data;
  }

  const out: SocialFriendRequest[] = [];
  if (Array.isArray(data?.incoming)) {
    for (const item of data.incoming) {
      const user = normalizeUserSummary(item.user ?? {});
      out.push({
        id: item.id,
        userId: user.userId,
        handle: user.handle,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        nameTier: user.nameTier,
        vipActive: user.vipActive,
        communityRole: user.communityRole,
        direction: "incoming",
        createdAt: item.createdAt ?? "",
      });
    }
  }
  if (Array.isArray(data?.outgoing)) {
    for (const item of data.outgoing) {
      const user = normalizeUserSummary(item.user ?? {});
      out.push({
        id: item.id,
        userId: user.userId,
        handle: user.handle,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        nameTier: user.nameTier,
        vipActive: user.vipActive,
        communityRole: user.communityRole,
        direction: "outgoing",
        createdAt: item.createdAt ?? "",
      });
    }
  }
  return out;
}

export async function listFriendSuggestions(): Promise<SocialFriend[]> {
  const data = await socialFetch<Array<Record<string, unknown>>>("/api/social/friends/suggestions");
  return Array.isArray(data) ? data.map(normalizeUserSummary) : [];
}

export async function sendFriendRequest(targetUserId: string, handle?: string): Promise<void> {
  await socialFetch<void>("/api/social/friends/requests", {
    method: "POST",
    body: JSON.stringify({ targetUserId, ...(handle ? { handle } : {}) }),
  });
}

export async function respondFriendRequest(
  requestId: string | number,
  action: "accept" | "reject" | "decline" | "cancel",
): Promise<void> {
  const mappedAction = action === "reject" ? "decline" : action;
  await socialFetch<void>(
    `/api/social/friends/requests/${encodeURIComponent(String(requestId))}/${mappedAction}`,
    { method: "POST" },
  );
}

export async function removeFriend(userId: string): Promise<void> {
  await socialFetch<void>(`/api/social/friends/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export async function listBlockedUsers(): Promise<SocialFriend[]> {
  const data = await socialFetch<Array<Record<string, unknown>>>("/api/social/blocks");
  return Array.isArray(data) ? data.map(normalizeUserSummary) : [];
}

export async function blockUser(targetUserId: string): Promise<void> {
  await socialFetch<void>(`/api/social/blocks/${encodeURIComponent(targetUserId)}`, {
    method: "POST",
  });
}

export async function unblockUser(targetUserId: string): Promise<void> {
  await socialFetch<void>(`/api/social/blocks/${encodeURIComponent(targetUserId)}`, {
    method: "DELETE",
  });
}

export async function listDmConversations(): Promise<SocialDmConversation[]> {
  const data = await socialFetch<Array<Record<string, unknown>>>("/api/social/dm/conversations");
  if (!Array.isArray(data)) return [];
  return data.map((row) => {
    const peerRaw =
      row.peer && typeof row.peer === "object" ? (row.peer as Record<string, unknown>) : {};
    const lastRaw =
      row.lastMessage && typeof row.lastMessage === "object"
        ? (row.lastMessage as Record<string, unknown>)
        : null;
    const lastMessage = lastRaw ? normalizeDmMessage(lastRaw) : null;
    const unreadRaw = row.unreadCount;
    return {
      peer: normalizeUserSummary(peerRaw),
      lastMessage,
      unreadCount: typeof unreadRaw === "number" && Number.isFinite(unreadRaw) ? Math.max(0, unreadRaw) : 0,
      lastMessageAt:
        typeof row.lastMessageAt === "string" && row.lastMessageAt.trim()
          ? row.lastMessageAt.trim()
          : (lastMessage?.createdAt ?? null),
    };
  });
}

export async function listDmMessages(
  peerUserId: string,
  opts?: { beforeId?: number | string; limit?: number },
): Promise<SocialDmMessage[]> {
  const params = new URLSearchParams();
  if (opts?.beforeId !== undefined && opts.beforeId !== null && String(opts.beforeId).trim() !== "") {
    params.set("beforeId", String(opts.beforeId));
  }
  if (typeof opts?.limit === "number" && Number.isFinite(opts.limit) && opts.limit > 0) {
    params.set("limit", String(Math.floor(opts.limit)));
  }
  const qs = params.toString();
  const data = await socialFetch<Array<Record<string, unknown>>>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}${qs ? `?${qs}` : ""}`,
  );
  return Array.isArray(data) ? data.map(normalizeDmMessage) : [];
}

export async function sendDmMessage(
  peerUserId: string,
  text: string,
  replyToId?: number | null,
): Promise<SocialDmMessage> {
  const payload: { body: string; replyToId?: number } = { body: text };
  if (typeof replyToId === "number" && Number.isFinite(replyToId) && replyToId > 0) {
    payload.replyToId = Math.floor(replyToId);
  }
  const data = await socialFetch<Record<string, unknown>>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return normalizeDmMessage(data ?? { body: text, receiverUserId: peerUserId });
}

export async function toggleDmReaction(
  peerUserId: string,
  msgId: string | number,
  emoji: string,
): Promise<SocialDmMessage> {
  const data = await socialFetch<Record<string, unknown>>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}/messages/${encodeURIComponent(String(msgId))}/react`,
    {
      method: "POST",
      body: JSON.stringify({ emoji }),
    },
  );
  return normalizeDmMessage(data ?? {});
}

export async function editDmMessage(
  peerUserId: string,
  msgId: string | number,
  text: string,
): Promise<SocialDmMessage> {
  const data = await socialFetch<Record<string, unknown>>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}/messages/${encodeURIComponent(String(msgId))}`,
    {
      method: "PATCH",
      body: JSON.stringify({ body: text }),
    },
  );
  return normalizeDmMessage(data ?? {});
}

export async function deleteDmMessage(
  peerUserId: string,
  msgId: string | number,
): Promise<SocialDmMessage> {
  const data = await socialFetch<Record<string, unknown>>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}/messages/${encodeURIComponent(String(msgId))}`,
    { method: "DELETE" },
  );
  return normalizeDmMessage(data ?? {});
}

export async function sendDmTyping(peerUserId: string): Promise<void> {
  await socialFetch<{ sent?: boolean }>(
    `/api/social/dm/${encodeURIComponent(peerUserId)}/typing`,
    { method: "POST" },
  );
}

export async function listSocialNotifications(): Promise<SocialNotificationItem[]> {
  const data = await socialFetch<
    | SocialNotificationItem[]
    | {
        unreadCount?: number;
        items?: Array<Record<string, unknown>>;
      }
  >("/api/social/notifications");

  const rawItems = Array.isArray(data)
    ? data
    : Array.isArray(data?.items)
      ? data.items
      : [];

  return rawItems.map((raw) => {
    const item = raw as Record<string, unknown>;
    return {
      id: (item.id as string | number) ?? "",
      type: String(item.type ?? item.kind ?? "system"),
      actorUserId: typeof item.actorUserId === "string" ? item.actorUserId : undefined,
      actorName: typeof item.actorName === "string" ? item.actorName : undefined,
      actorHandle: typeof item.actorHandle === "string" ? item.actorHandle : undefined,
      actorAvatarUrl: typeof item.actorAvatarUrl === "string" ? item.actorAvatarUrl : null,
      nameTier: normalizeNameTier(typeof item.nameTier === "string" ? item.nameTier : undefined),
      title: String(item.title ?? "Thông báo"),
      body: typeof item.body === "string" ? item.body : undefined,
      href: typeof item.href === "string" ? item.href : typeof item.linkUrl === "string" ? item.linkUrl : undefined,
      roomCode: typeof item.roomCode === "string" ? item.roomCode : null,
      read: typeof item.read === "boolean" ? item.read : Boolean(item.readAt),
      createdAt: String(item.createdAt ?? ""),
    };
  });
}

export async function markSocialNotificationsRead(ids?: number[]): Promise<void> {
  await socialFetch<void>("/api/social/notifications/read", {
    method: "POST",
    body: ids && ids.length > 0 ? JSON.stringify({ ids }) : undefined,
  });
}
