import { adminFetch } from "./admin-api";
import type {
  AdminCommentItem,
  AdminCommunityAnnouncement,
  AdminCommunityChatMessage,
  AdminCommunityConfig,
  AdminDanmakuEvent,
  AdminForumTopic,
  AdminRoomDetail,
  AdminRoomMessage,
  AdminRoomSummary,
  CommentPatchInput,
  CommunityFilterConfig,
  ErrorReportItem,
  ErrorReportPatchInput,
  MovieRatingSummary,
  PollCreateInput,
  PollItem,
  RoomControlAction,
  RoomGlobalConfig,
} from "./community-types";

// ------------------------------------------------------------------ WatchRoom Admin (v2)

export async function listAdminRooms(): Promise<AdminRoomSummary[]> {
  const data = await adminFetch<AdminRoomSummary[]>("/api/admin/v2/rooms");
  return Array.isArray(data) ? data : [];
}

export async function getRoomGlobalConfig(): Promise<RoomGlobalConfig> {
  return adminFetch<RoomGlobalConfig>("/api/admin/v2/rooms/config");
}

export async function saveRoomGlobalConfig(config: RoomGlobalConfig): Promise<RoomGlobalConfig> {
  return adminFetch<RoomGlobalConfig>("/api/admin/v2/rooms/config", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function getAdminRoomDetail(roomId: string): Promise<AdminRoomDetail> {
  return adminFetch<AdminRoomDetail>(`/api/admin/v2/rooms/${encodeURIComponent(roomId)}`);
}

export async function sendAdminRoomNotice(
  roomId: string,
  message: string,
): Promise<AdminRoomMessage | null> {
  return adminFetch<AdminRoomMessage | null>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/notice`,
    {
      method: "POST",
      body: JSON.stringify({ message }),
    },
  );
}

export async function controlAdminRoom(
  roomId: string,
  payload: { action: RoomControlAction; reason?: string },
): Promise<AdminRoomDetail | AdminRoomSummary | null> {
  return adminFetch<AdminRoomDetail | AdminRoomSummary | null>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/control`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function muteAdminRoomMember(
  roomId: string,
  memberId: string,
  muted: boolean,
): Promise<AdminRoomDetail | null> {
  return adminFetch<AdminRoomDetail | null>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}/mute`,
    {
      method: "POST",
      body: JSON.stringify({ muted }),
    },
  );
}

export async function voiceMuteAdminRoomMember(
  roomId: string,
  memberId: string,
  voiceMuted: boolean,
): Promise<AdminRoomDetail | null> {
  return adminFetch<AdminRoomDetail | null>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}/voice-mute`,
    {
      method: "POST",
      body: JSON.stringify({ voiceMuted }),
    },
  );
}

export async function kickAdminRoomMember(
  roomId: string,
  memberId: string,
  payload: { banIp?: boolean; reason?: string },
): Promise<AdminRoomDetail | null> {
  return adminFetch<AdminRoomDetail | null>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}/kick`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteAdminRoomMessage(roomId: string, messageId: string): Promise<void> {
  await adminFetch<void>(
    `/api/admin/v2/rooms/${encodeURIComponent(roomId)}/chat/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
}

export async function clearAdminRoomChat(roomId: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/rooms/${encodeURIComponent(roomId)}/chat`, {
    method: "DELETE",
  });
}

export async function deleteAdminRoom(roomId: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Community Moderation (v2)

export async function listAdminComments(params?: {
  status?: string;
  q?: string;
}): Promise<AdminCommentItem[]> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  const data = await adminFetch<AdminCommentItem[]>(
    `/api/admin/v2/community/comments${qs ? `?${qs}` : ""}`,
  );
  return Array.isArray(data) ? data : [];
}

export async function patchAdminComment(
  id: string,
  input: CommentPatchInput,
): Promise<AdminCommentItem> {
  return adminFetch<AdminCommentItem>(`/api/admin/v2/community/comments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminComment(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/comments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getCommunityFilters(): Promise<CommunityFilterConfig> {
  return adminFetch<CommunityFilterConfig>("/api/admin/v2/community/filters");
}

export async function saveCommunityFilters(
  config: CommunityFilterConfig,
): Promise<CommunityFilterConfig> {
  return adminFetch<CommunityFilterConfig>("/api/admin/v2/community/filters", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function listErrorReports(status?: string): Promise<ErrorReportItem[]> {
  const sp = new URLSearchParams();
  if (status && status !== "all") sp.set("status", status);
  const qs = sp.toString();
  const data = await adminFetch<ErrorReportItem[]>(
    `/api/admin/v2/community/reports${qs ? `?${qs}` : ""}`,
  );
  return Array.isArray(data) ? data : [];
}

export async function patchErrorReport(
  id: string,
  input: ErrorReportPatchInput,
): Promise<ErrorReportItem> {
  return adminFetch<ErrorReportItem>(`/api/admin/v2/community/reports/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteErrorReport(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function listMovieRatings(): Promise<MovieRatingSummary[]> {
  const data = await adminFetch<MovieRatingSummary[]>("/api/admin/v2/community/ratings");
  return Array.isArray(data) ? data : [];
}

export async function resetMovieRating(key: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/ratings/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}

export async function listCommunityPolls(): Promise<PollItem[]> {
  const data = await adminFetch<PollItem[]>("/api/admin/v2/community/polls");
  return Array.isArray(data) ? data : [];
}

export async function createCommunityPoll(input: PollCreateInput): Promise<PollItem> {
  return adminFetch<PollItem>("/api/admin/v2/community/polls", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function toggleCommunityPoll(id: string): Promise<PollItem> {
  return adminFetch<PollItem>(`/api/admin/v2/community/polls/${encodeURIComponent(id)}/toggle`, {
    method: "PATCH",
  });
}

export async function deleteCommunityPoll(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/polls/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Community Forum, Announcements & Chat (v2)

export async function listAdminAnnouncements(): Promise<AdminCommunityAnnouncement[]> {
  const data = await adminFetch<AdminCommunityAnnouncement[]>("/api/admin/v2/community/announcements");
  return Array.isArray(data) ? data : [];
}

export async function createAdminAnnouncement(input: {
  title?: string;
  message: string;
}): Promise<AdminCommunityAnnouncement> {
  return adminFetch<AdminCommunityAnnouncement>("/api/admin/v2/community/announcements", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminAnnouncement(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/announcements/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

async function getAdminForumOverview(): Promise<{
  announcements: AdminCommunityAnnouncement[];
  topics: AdminForumTopic[];
  lobbyMessages: AdminCommunityChatMessage[];
  retentionDays?: number;
}> {
  return adminFetch<{
    announcements: AdminCommunityAnnouncement[];
    topics: AdminForumTopic[];
    lobbyMessages: AdminCommunityChatMessage[];
    retentionDays?: number;
  }>("/api/admin/v2/community/forum/overview");
}

export async function listAdminForumTopics(): Promise<AdminForumTopic[]> {
  const overview = await getAdminForumOverview();
  return Array.isArray(overview?.topics) ? overview.topics : [];
}

export async function patchAdminForumTopic(
  id: string,
  input: { pinned?: boolean; locked?: boolean; title?: string; content?: string },
): Promise<AdminForumTopic> {
  return adminFetch<AdminForumTopic>(
    `/api/admin/v2/community/forum/topics/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export async function deleteAdminForumTopic(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/forum/topics/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function listAdminCommunityChat(
  topicId?: string | null,
): Promise<AdminCommunityChatMessage[]> {
  const qs = topicId ? `?topicId=${encodeURIComponent(topicId)}` : "";
  const data = await adminFetch<AdminCommunityChatMessage[]>(
    `/api/admin/v2/community/forum/chat${qs}`,
  );
  return Array.isArray(data) ? data : [];
}

export async function patchAdminCommunityChat(
  id: string,
  text: string,
): Promise<AdminCommunityChatMessage> {
  return adminFetch<AdminCommunityChatMessage>(
    `/api/admin/v2/community/forum/chat/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ text }),
    },
  );
}

export async function deleteAdminCommunityChat(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/community/forum/chat/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function clearAdminCommunityChat(topicId?: string | null): Promise<void> {
  const qs = topicId ? `?topicId=${encodeURIComponent(topicId)}` : "";
  await adminFetch<void>(`/api/admin/v2/community/forum/chat${qs}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Community Config & Danmaku Sync (v2)

export async function getAdminCommunityConfig(): Promise<AdminCommunityConfig> {
  return adminFetch<AdminCommunityConfig>("/api/admin/v2/community/config");
}

export async function saveAdminCommunityConfig(
  config: AdminCommunityConfig,
): Promise<AdminCommunityConfig> {
  return adminFetch<AdminCommunityConfig>("/api/admin/v2/community/config", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function sendAdminRoomDanmaku(
  roomId: string,
  payload: { text: string; color?: string },
): Promise<AdminDanmakuEvent> {
  return adminFetch<AdminDanmakuEvent>(
    `/api/admin/v2/community/rooms/${encodeURIComponent(roomId)}/danmaku`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function sendAdminPublicDanmaku(payload: {
  provider?: string;
  slug?: string;
  scope: "movie" | "all_public";
  text: string;
  color?: string;
}): Promise<AdminDanmakuEvent> {
  return adminFetch<AdminDanmakuEvent>("/api/admin/v2/community/danmaku", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
