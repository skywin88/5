"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ImagePlus, MessageSquareOff, Mic, MicOff, Smile, UserX } from "lucide-react";

import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import {
  getMemeStickerById,
  MemeStickerGraphic,
  recordRecentStickerId,
} from "@/lib/meme-stickers";

const MemeStickerPicker = dynamic(
  () => import("@/components/ui/MemeStickerPicker").then((m) => m.MemeStickerPicker),
  { ssr: false },
);
import { resolveRoomGifDisplayUrl, type RoomSnapshot } from "@/lib/room";

interface RoomChatPanelProps {
  roomId: string;
  snapshot: RoomSnapshot | null;
  fallbackMemberCount: number;
  fallbackMaxMembers?: number;
  unlimitedMembers?: boolean;
  vipActive?: boolean;
  isMod?: boolean;
  canModerateMembers?: boolean;
  currentMemberId?: string | null;
  selfMuted: boolean;
  chatInput: string;
  sendingChat: boolean;
  chatEndRef: RefObject<HTMLDivElement | null>;
  onChangeChatInput: (value: string) => void;
  onSendChat: (event: FormEvent) => void;
  onSendSticker: (stickerId: string) => Promise<boolean> | void;
  onUploadGif?: (file: File) => Promise<void>;
  onMuteMember?: (memberId: string, muted: boolean) => Promise<void>;
  onVoiceMuteMember?: (memberId: string, muted: boolean) => Promise<void>;
  speakingMemberIds?: Record<string, boolean>;
  onKickMember?: (memberId: string) => Promise<void>;
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

function formatClock(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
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

/**
 * Khung thanh vien va tro chuyen thoi gian thuc trong phong xem chung,
 * dung AvatarWithFrame + RoleBadgePill, kho 240 nhan dan Meme (VIP/Mod) va tai GIF rieng cho Mod.
 */
export function RoomChatPanel({
  roomId,
  snapshot,
  fallbackMemberCount,
  fallbackMaxMembers,
  unlimitedMembers = false,
  vipActive = false,
  isMod = false,
  canModerateMembers = false,
  currentMemberId = null,
  selfMuted,
  chatInput,
  sendingChat,
  chatEndRef,
  onChangeChatInput,
  onSendChat,
  onSendSticker,
  onUploadGif,
  onMuteMember,
  onVoiceMuteMember,
  speakingMemberIds,
  onKickMember,
}: RoomChatPanelProps) {
  const memberCount = snapshot?.members.length ?? fallbackMemberCount;
  const maxMembers = snapshot?.maxMembers ?? fallbackMaxMembers;
  const isUnlimited = Boolean(snapshot?.unlimitedMembers ?? unlimitedMembers);
  const stickerUnlocked = Boolean(vipActive || isMod);

  const [stickerOpen, setStickerOpen] = useState(false);
  const [uploadingGif, setUploadingGif] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  const pickerWrapRef = useRef<HTMLDivElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);

  const hasAnyVoiceBan = Boolean(snapshot?.members.some((m) => Boolean(m.voiceBanExpiresAt)));
  useEffect(() => {
    if (!hasAnyVoiceBan) return;
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [hasAnyVoiceBan]);

  useEffect(() => {
    if (!stickerOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!pickerWrapRef.current?.contains(event.target as Node)) {
        setStickerOpen(false);
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [stickerOpen]);

  async function handleGifChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !isMod || !onUploadGif || uploadingGif || selfMuted) return;

    setGifError(null);
    setUploadingGif(true);
    try {
      await onUploadGif(file);
    } catch (err) {
      setGifError(err instanceof Error ? err.message : "Không tải được ảnh GIF lên phòng.");
    } finally {
      setUploadingGif(false);
    }
  }

  return (
    <div className="seasonal-frost-panel min-w-0 rounded-2xl border border-border bg-surface/70 backdrop-blur-md">
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">
            Phòng xem chung
            <span className="ml-2 font-normal text-muted">
              {isUnlimited
                ? `${memberCount} (∞)`
                : maxMembers && maxMembers > 0
                  ? `${memberCount}/${maxMembers}`
                  : memberCount}{" "}
              thành viên
            </span>
          </h2>
          <span className="text-[11px] font-semibold text-brand">#{roomId}</span>
        </div>

        {!isUnlimited && typeof maxMembers === "number" && maxMembers > 0 && maxMembers <= 2 && !vipActive && (
          <p className="mt-1 text-[11px] text-muted">
            Phòng tài khoản Thường giới hạn tối đa {maxMembers} người.{" "}
            <Link href="/ho-so" className="font-semibold text-brand underline hover:opacity-85">
              Nâng cấp SuperVIP
            </Link>{" "}
            để mở khoá tới 5 người và Voice chat.
          </p>
        )}

        {snapshot && snapshot.members.length > 0 && (
          <ul className="mt-2.5 flex flex-wrap gap-2">
            {snapshot.members.map((member) => {
              const memberBadge = resolveAvatarBadge({ badge: member.badge });
              const hasMemberProfile = Boolean(member.userId?.trim() || member.handle?.trim());
              const isSelf = Boolean(currentMemberId && member.memberId === currentMemberId);
              const targetProtected = member.host || (!isMod && member.badge === "mod");
              const showModerationControls = canModerateMembers && !isSelf && !targetProtected;
              const isSpeaking = Boolean(speakingMemberIds?.[member.memberId]);
              const isVoiceBannedMember = Boolean(
                member.voiceBanExpiresAt &&
                  Number.isFinite(Date.parse(member.voiceBanExpiresAt)) &&
                  Date.parse(member.voiceBanExpiresAt) > clockNowMs,
              );
              const memberIdentity = (
                <>
                  <AvatarWithFrame
                    src={member.avatarUrl}
                    alt={member.name}
                    fallbackText={member.name}
                    fallbackColor={member.color}
                    badge={memberBadge}
                    size="sm"
                  />
                  <span className="max-w-[110px] truncate font-medium">{member.name}</span>
                </>
              );
              return (
                <li
                  key={member.memberId}
                  className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-2 pr-2.5 text-[11px] text-fg transition ${
                    isSpeaking
                      ? "border-emerald-400/70 bg-emerald-500/15"
                      : "border-border bg-chip"
                  }`}
                >
                  {hasMemberProfile ? (
                    <UserActionPopover
                      userId={member.userId}
                      handle={member.handle}
                      displayName={member.name}
                      avatarUrl={member.avatarUrl}
                      fallbackColor={member.color}
                      badge={memberBadge}
                      roleLabel={member.host ? "Chủ phòng" : null}
                      isSelf={isSelf}
                      triggerClassName="inline-flex items-center gap-1.5 rounded-full hover:opacity-90"
                    >
                      {memberIdentity}
                    </UserActionPopover>
                  ) : (
                    memberIdentity
                  )}
                  {memberBadge && <RoleBadgePill badge={memberBadge} size="xs" />}
                  {member.host && (
                    <span className="rounded bg-brand/20 px-1 py-0.5 text-[9px] font-bold text-brand">
                      Chủ
                    </span>
                  )}
                  {member.voiceActive && (
                    <span
                      title="Đang bật micro"
                      className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold ${
                        isSpeaking
                          ? "bg-emerald-500/25 text-emerald-200"
                          : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      <Mic className="size-2.5" />
                    </span>
                  )}
                  {member.muted && (
                    <span
                      title="Thành viên đang bị tắt quyền chat"
                      className="rounded bg-red-500/20 px-1 py-0.5 text-[9px] font-semibold text-red-400"
                    >
                      Tắt chat
                    </span>
                  )}
                  {(member.voiceMuted || isVoiceBannedMember) && (
                    <span
                      title={
                        isVoiceBannedMember
                          ? "Quản trị viên đã khoá mic tạm thời"
                          : "Thành viên đang bị tắt mic trong phòng"
                      }
                      className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-semibold text-rose-300"
                    >
                      Khoá mic
                    </span>
                  )}
                  <span
                    title={member.online ? "Đang trực tuyến" : "Mất kết nối"}
                    className={`size-1.5 shrink-0 rounded-full ${
                      member.online ? "bg-emerald-400" : "bg-muted/50"
                    }`}
                  />
                  {showModerationControls && (
                    <span className="ml-0.5 inline-flex items-center gap-1 border-l border-border/70 pl-1.5">
                      {onMuteMember && (
                        <button
                          type="button"
                          onClick={() => void onMuteMember(member.memberId, !member.muted)}
                          title={member.muted ? `Mở chat cho ${member.name}` : `Cấm chat ${member.name}`}
                          aria-label={member.muted ? `Mở chat cho ${member.name}` : `Cấm chat ${member.name}`}
                          className={`motion-btn grid min-h-[36px] min-w-[36px] place-items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[24px] sm:min-w-[24px] ${
                            member.muted
                              ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/35"
                              : "text-muted hover:bg-surface-hover hover:text-amber-300"
                          }`}
                        >
                          <MessageSquareOff className="size-3" />
                        </button>
                      )}
                      {snapshot.voiceCapable && onVoiceMuteMember && (
                        <button
                          type="button"
                          onClick={() => void onVoiceMuteMember(member.memberId, !member.voiceMuted)}
                          title={
                            member.voiceMuted ? `Mở mic cho ${member.name}` : `Cấm mic ${member.name}`
                          }
                          aria-label={
                            member.voiceMuted ? `Mở mic cho ${member.name}` : `Cấm mic ${member.name}`
                          }
                          className={`motion-btn grid min-h-[36px] min-w-[36px] place-items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[24px] sm:min-w-[24px] ${
                            member.voiceMuted
                              ? "bg-rose-500/25 text-rose-300 hover:bg-rose-500/40"
                              : "text-muted hover:bg-surface-hover hover:text-rose-300"
                          }`}
                        >
                          {member.voiceMuted ? <Mic className="size-3" /> : <MicOff className="size-3" />}
                        </button>
                      )}
                      {onKickMember && (
                        <button
                          type="button"
                          onClick={() => void onKickMember(member.memberId)}
                          title={`Mời ${member.name} khỏi phòng`}
                          aria-label={`Mời ${member.name} khỏi phòng`}
                          className="motion-btn grid min-h-[36px] min-w-[36px] place-items-center rounded-full text-muted transition hover:bg-red-500/20 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[24px] sm:min-w-[24px]"
                        >
                          <UserX className="size-3" />
                        </button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex h-72 flex-col sm:h-80">
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
          {!snapshot || snapshot.messages.length === 0 ? (
            <p className="py-10 text-center text-muted">
              Chưa có tin nhắn nào. Hãy gửi lời chào cả phòng!
            </p>
          ) : (
            snapshot.messages.map((msg) => {
              const msgBadge = resolveAvatarBadge({ badge: msg.badge });
              const hasMsgProfile = Boolean(msg.userId?.trim() || msg.handle?.trim());
              const isSelfMsg = Boolean(currentMemberId && msg.memberId === currentMemberId);
              const sticker = msg.stickerId ? getMemeStickerById(msg.stickerId) : undefined;
              const displayGifUrl = resolveRoomGifDisplayUrl(msg.gifUrl);
              const msgAvatar = (
                <AvatarWithFrame
                  src={msg.avatarUrl}
                  alt={msg.name}
                  fallbackText={msg.name}
                  fallbackColor={msg.color}
                  badge={msgBadge}
                  size="sm"
                />
              );

              return (
                <div key={msg.id} className="motion-msg-in flex items-start gap-2.5">
                  <div className="mt-0.5 shrink-0">
                    {hasMsgProfile ? (
                      <UserActionPopover
                        userId={msg.userId}
                        handle={msg.handle}
                        displayName={msg.name}
                        avatarUrl={msg.avatarUrl}
                        fallbackColor={msg.color}
                        badge={msgBadge}
                        roleLabel={msg.host ? "Chủ phòng" : null}
                        isSelf={isSelfMsg}
                        triggerClassName="rounded-full"
                      >
                        {msgAvatar}
                      </UserActionPopover>
                    ) : (
                      msgAvatar
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasMsgProfile ? (
                        <UserActionPopover
                          userId={msg.userId}
                          handle={msg.handle}
                          displayName={msg.name}
                          avatarUrl={msg.avatarUrl}
                          fallbackColor={msg.color}
                          badge={msgBadge}
                          roleLabel={msg.host ? "Chủ phòng" : null}
                          isSelf={isSelfMsg}
                          triggerClassName="font-semibold text-fg hover:underline"
                        >
                          <span>{msg.name}</span>
                        </UserActionPopover>
                      ) : (
                        <span className="font-semibold text-fg">{msg.name}</span>
                      )}
                      {msgBadge && <RoleBadgePill badge={msgBadge} size="xs" />}
                      {msg.host && (
                        <span className="text-[10px] font-bold text-brand">Chủ phòng</span>
                      )}
                      <span className="text-[10px] text-muted">{formatClock(msg.createdAtMs)}</span>
                    </div>

                    {msg.text && (
                      <p className="mt-0.5 break-words text-fg/90">
                        {renderSafeTextWithLinks(msg.text)}
                      </p>
                    )}

                    {sticker && (
                      <div className="mt-1.5 inline-block">
                        <MemeStickerGraphic
                          sticker={sticker}
                          size={72}
                          className="rounded-xl drop-shadow-sm"
                        />
                      </div>
                    )}

                    {displayGifUrl && (
                      <div className="mt-1.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={displayGifUrl}
                          alt="Ảnh GIF trong chat"
                          loading="lazy"
                          className="max-h-40 max-w-full rounded-xl border border-border bg-black/20 object-contain"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {selfMuted && (
          <p
            role="status"
            className="border-t border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-medium text-red-400"
          >
            Bạn đang bị quản trị viên tạm khoá quyền chat trong phòng này.
          </p>
        )}

        {gifError && (
          <p
            role="alert"
            className="border-t border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-medium text-red-400"
          >
            {gifError}
          </p>
        )}

        <div ref={pickerWrapRef} className="relative border-t border-border p-2.5 sm:p-3">
          {stickerOpen && (
            <MemeStickerPicker
              unlocked={stickerUnlocked}
              align="left"
              onSelect={(stickerId) => {
                recordRecentStickerId(stickerId);
                setStickerOpen(false);
                void onSendSticker(stickerId);
              }}
              onClose={() => setStickerOpen(false)}
            />
          )}

          <form onSubmit={onSendChat} className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={selfMuted || sendingChat}
              onClick={() => setStickerOpen((open) => !open)}
              title={
                stickerUnlocked
                  ? "Chọn nhãn dán Meme"
                  : "Xem kho nhãn dán Meme (SuperVIP / Mod)"
              }
              aria-label="Mở bảng nhãn dán Meme"
              aria-expanded={stickerOpen}
              className={`motion-btn grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px] sm:min-w-[36px] ${
                stickerOpen
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-300"
                  : "border-border bg-chip text-muted hover:border-brand/40 hover:text-fg"
              }`}
            >
              <Smile className="size-4" />
            </button>

            {isMod && onUploadGif && (
              <>
                <input
                  ref={gifInputRef}
                  type="file"
                  accept="image/gif,image/png,image/jpeg,image/webp,.gif,.png,.jpg,.jpeg,.webp"
                  onChange={handleGifChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={selfMuted || uploadingGif || sendingChat}
                  onClick={() => gifInputRef.current?.click()}
                  title="Tải ảnh (PNG/JPG/WebP/GIF) lên chat phòng (đặc quyền Mod)"
                  aria-label="Tải ảnh lên chat phòng"
                  className="motion-btn grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-xl border border-brand/40 bg-brand/15 text-brand transition hover:bg-brand/25 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  {uploadingGif ? (
                    <span className="size-3.5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
                  ) : (
                    <ImagePlus className="size-4" />
                  )}
                </button>
              </>
            )}

            <input
              type="text"
              maxLength={300}
              value={chatInput}
              disabled={selfMuted}
              onChange={(e) => onChangeChatInput(e.target.value)}
              placeholder={selfMuted ? "Bạn đang bị tạm khoá chat..." : "Nhắn tin với cả phòng..."}
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border bg-canvas/70 px-3 text-xs text-fg outline-none transition focus:border-brand disabled:cursor-not-allowed disabled:opacity-55 sm:min-h-[36px]"
            />
            <button
              type="submit"
              disabled={selfMuted || !chatInput.trim() || sendingChat || uploadingGif}
              className="motion-btn min-h-[44px] shrink-0 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg transition hover:opacity-90 disabled:opacity-50 sm:min-h-[36px] sm:px-3.5"
            >
              Gửi
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
