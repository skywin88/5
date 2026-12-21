// Dinh nghia kieu du lieu cho Phong Xem Chung & Kiem duyet Cong dong (Pha 3A/3C).

export type RoomControlMode = "host_only" | "everyone" | string;
export type RoomControlAction = "play" | "pause" | "close";

export interface AdminRoomSummary {
  roomId: string;
  movieSlug: string;
  provider: string;
  movieName: string;
  episodeName: string;
  playing: boolean;
  positionSec: number;
  controlMode: RoomControlMode;
  hasPassword: boolean;
  memberCount: number;
  messageCount: number;
  createdAtMs: number;
  lastActiveAtMs: number;
  voiceCapable?: boolean;
  voiceEnabled?: boolean;
}

export interface RoomGlobalConfig {
  allowCreateRoom: boolean;
  requireLoginToCreate: boolean;
  maxRooms: number;
  freeMaxMembersPerRoom?: number;
  maxMembersPerRoom: number;
  chatCooldownMs: number;
  autoFilterRoomChat: boolean;
}

export interface AdminRoomMember {
  memberId: string;
  name: string;
  color: string;
  host: boolean;
  shortId: string | null;
  ip: string | null;
  userAgent: string | null;
  joinedAtMs: number;
  muted: boolean;
  voiceMuted?: boolean;
}

export interface AdminRoomMessage {
  id: string;
  senderId?: string;
  memberId?: string;
  senderName?: string;
  name?: string;
  senderColor?: string;
  color?: string;
  host: boolean;
  text: string;
  gifUrl?: string | null;
  stickerId?: string | null;
  sentAtMs?: number;
  createdAtMs?: number;
}

export interface AdminRoomDetail {
  summary: AdminRoomSummary;
  hostMemberId: string;
  bannedIps: string[];
  members: AdminRoomMember[];
  messages: AdminRoomMessage[];
}

export type CommentStatus = "approved" | "pending" | "hidden" | "spam";

export interface AdminCommentItem {
  id: string;
  provider: string;
  slug: string;
  movieName: string;
  authorUserId: string | null;
  authorShortId: string | null;
  authorName: string;
  authorColor: string;
  authorIp: string | null;
  text: string;
  status: CommentStatus;
  pinned: boolean;
  shadowbanned: boolean;
  replyAdminText: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommentPatchInput {
  status?: CommentStatus;
  pinned?: boolean;
  text?: string;
  replyAdminText?: string;
}

export interface CommunityFilterConfig {
  autoModeration: boolean;
  requireApproval: boolean;
  blockLinks: boolean;
  blockedKeywords: string[];
  regexPatterns: string[];
}

export type ErrorReportStatus = "open" | "investigating" | "resolved" | "rejected";

export interface ErrorReportItem {
  id: string;
  provider: string;
  slug: string;
  movieName: string;
  episodeName: string;
  serverIndex: number;
  category: string;
  description: string;
  reporterShortId: string | null;
  reporterName: string;
  reporterIp: string | null;
  status: ErrorReportStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ErrorReportPatchInput {
  status?: ErrorReportStatus;
  adminNote?: string;
}

export interface MovieRatingSummary {
  key: string;
  provider: string;
  slug: string;
  movieName: string;
  totalVotes: number;
  avgRating: number;
}

export type PollPlacement = "home" | "watch" | "all";

export interface PollOption {
  id: string;
  label?: string;
  text?: string;
  votes?: number;
  count?: number;
}

export interface PollItem {
  id: string;
  question: string;
  placement: PollPlacement | string;
  active: boolean;
  options: PollOption[];
  totalVotes?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface PollCreateInput {
  question: string;
  placement: PollPlacement;
  options: string[];
  active?: boolean;
}

export interface AdminCommunityAnnouncement {
  id: string;
  title?: string | null;
  message: string;
  content?: string;
  authorName?: string | null;
  authorBadge?: string | null;
  createdAt: string;
}

export interface AdminForumTopic {
  id: string;
  title: string;
  content?: string | null;
  authorName?: string | null;
  authorShortId?: string | null;
  authorColor?: string | null;
  authorAvatarUrl?: string | null;
  authorBadge?: string | null;
  pinned: boolean;
  locked: boolean;
  messageCount?: number;
  replyCount?: number;
  createdAt: string;
}

export interface AdminCommunityChatMessage {
  id: string;
  topicId?: string | null;
  authorShortId?: string | null;
  authorName?: string | null;
  authorColor?: string | null;
  authorAvatarUrl?: string | null;
  authorBadge?: string | null;
  badge?: string | null;
  text: string;
  content?: string;
  gifUrl?: string | null;
  stickerId?: string | null;
  edited?: boolean;
  createdAt: string;
}

export interface AdminCommunityConfig {
  danmakuEnabled: boolean;
}

export interface AdminDanmakuEvent {
  id: string;
  scope: string;
  roomId?: string | null;
  provider?: string | null;
  slug?: string | null;
  text: string;
  color: string;
  senderName: string;
  senderBadge?: string | null;
  createdAtMs: number;
}
