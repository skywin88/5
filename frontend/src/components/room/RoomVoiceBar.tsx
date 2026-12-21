"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Mic, MicOff, ShieldAlert, Volume2, VolumeX } from "lucide-react";

import type { RoomVoiceController } from "@/components/room/useRoomVoice";
import type { RoomMember } from "@/lib/room";
import { isMemberVoiceBlocked } from "@/lib/room-voice-mesh";

interface RoomVoiceBarProps {
  voiceCapable: boolean;
  voiceEnabled: boolean;
  unlimitedMembers: boolean;
  maxVoiceSpeakers?: number;
  isHost: boolean;
  vipActive: boolean;
  isMod: boolean;
  selfVoiceMuted: boolean;
  voiceBanExpiresAt: string | null;
  voiceBanReason: string | null;
  selfMemberId?: string | null;
  members: RoomMember[];
  voice: RoomVoiceController;
  onToggleRoomVoiceEnabled?: (nextEnabled: boolean) => Promise<void>;
}

function RemoteAudioTrack({
  memberId,
  stream,
  muted,
  unlockNonce,
  onBlocked,
  onRegister,
}: {
  memberId: string;
  stream: MediaStream;
  muted: boolean;
  unlockNonce: number;
  onBlocked: (blocked: boolean, memberId?: string) => void;
  onRegister?: (memberId: string, el: HTMLAudioElement | null) => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const el = audioRef.current;
    onRegister?.(memberId, el);
    return () => {
      onRegister?.(memberId, null);
      if (el) {
        el.pause();
        el.srcObject = null;
      }
    };
  }, [memberId, onRegister]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.volume = 1;
    el.muted = muted;

    const tryPlay = () => {
      el.volume = 1;
      el.muted = muted;
      void el
        .play()
        .then(() => {
          onBlocked(false, memberId);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "NotAllowedError" && !muted) {
            onBlocked(true, memberId);
          }
        });
    };

    tryPlay();

    const tracks = stream.getAudioTracks();
    let retryTimer: number | null = null;
    const handleTrackUnmute = () => {
      tryPlay();
    };
    const handleAudioPaused = () => {
      if (muted) return;
      const hasLiveTrack = stream
        .getAudioTracks()
        .some((t) => t.readyState === "live" && t.enabled);
      if (!hasLiveTrack || retryTimer !== null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!muted) tryPlay();
      }, 250);
    };
    for (const track of tracks) {
      track.addEventListener("unmute", handleTrackUnmute);
    }
    el.addEventListener("pause", handleAudioPaused);

    return () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      el.removeEventListener("pause", handleAudioPaused);
      for (const track of tracks) {
        track.removeEventListener("unmute", handleTrackUnmute);
      }
    };
  }, [memberId, stream, muted, unlockNonce, onBlocked]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      onPlaying={() => onBlocked(false, memberId)}
      onError={() => {
        if (!muted) onBlocked(true, memberId);
      }}
      className="sr-only pointer-events-none fixed -left-[9999px] size-px opacity-0"
    />
  );
}

function formatBanRemaining(iso: string | null, nowMs: number): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMinutes = Math.ceil(ms / 60_000);
  if (totalMinutes < 60) return `còn ${totalMinutes} phút`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins > 0 ? `còn ${hours}g ${mins}p` : `còn ${hours} giờ`;
  const days = Math.floor(hours / 24);
  return `còn ${days} ngày`;
}

/**
 * Thanh dieu khien tro chuyen giong noi (Voice chat) thich ung Mobile, PC va TV
 * trong phong xem chung, kem danh sach am thanh WebRTC va canh bao khoa mic tu Admin.
 */
export function RoomVoiceBar({
  voiceCapable,
  voiceEnabled,
  unlimitedMembers,
  maxVoiceSpeakers = 0,
  isHost,
  vipActive,
  isMod,
  selfVoiceMuted,
  voiceBanExpiresAt,
  voiceBanReason,
  selfMemberId = null,
  members,
  voice,
  onToggleRoomVoiceEnabled,
}: RoomVoiceBarProps) {
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const hasAnyVoiceBan = Boolean(voiceBanExpiresAt) || members.some((m) => Boolean(m.voiceBanExpiresAt));
  useEffect(() => {
    if (!hasAnyVoiceBan) return;
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [hasAnyVoiceBan]);

  const banRemaining = voice.isVoiceBanned
    ? formatBanRemaining(voiceBanExpiresAt, clockNowMs)
    : null;
  const activeSpeakers = members.filter((m) => m.voiceActive);
  const isSelfSpeaking = Boolean(selfMemberId && voice.speakingMemberIds[selfMemberId]);
  const diag = voice.voiceDiagnostics;
  const totalPeers = diag?.totalPeers ?? 0;
  const connectedPeers = diag?.connectedPeers ?? 0;
  const connectingPeers = diag?.connectingPeers ?? 0;
  const failedPeers = diag?.failedPeers ?? 0;
  const natWarning = Boolean(diag?.natWarning || failedPeers > 0);

  if (!voiceCapable) {
    return (
      <div className="mb-3 rounded-2xl border border-border bg-surface/65 px-3.5 py-2.5 text-xs text-muted backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MicOff className="size-4 shrink-0 text-muted/80" />
            <span>
              Voice chat khả dụng trong phòng do <strong>SuperVIP</strong> hoặc{" "}
              <strong>Mod</strong> tạo.
            </span>
          </div>
          {!vipActive && !isMod && (
            <Link
              href="/ho-so"
              className="shrink-0 rounded-full border border-brand/40 bg-brand/15 px-3 py-1 text-[11px] font-semibold text-brand transition hover:bg-brand/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Nâng cấp SuperVIP
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-3 rounded-2xl border border-border bg-surface/75 px-3.5 py-3 text-xs backdrop-blur-md">
      {Object.entries(voice.remoteStreams).map(([memberId, stream]) => {
        const peerMember = members.find((m) => m.memberId === memberId);
        const memberVoiceMuted = isMemberVoiceBlocked(peerMember, clockNowMs);
        return (
          <RemoteAudioTrack
            key={memberId}
            memberId={memberId}
            stream={stream}
            muted={voice.deafened || memberVoiceMuted}
            unlockNonce={voice.audioUnlockNonce}
            onBlocked={voice.reportAudioBlocked}
            onRegister={voice.registerAudioElement}
          />
        );
      })}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              voiceEnabled
                ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border border-border bg-chip text-muted"
            }`}
          >
            {voiceEnabled ? <Mic className="size-3.5 shrink-0" /> : <MicOff className="size-3.5 shrink-0" />}
            {voiceEnabled ? "Voice đang bật" : "Voice đang tắt"}
          </span>

          {voiceEnabled && (
            <span className="whitespace-nowrap text-[11px] text-muted">
              Đang bật mic:{" "}
              <strong className="text-fg">
                {voice.activeSpeakerCount}
                {unlimitedMembers && maxVoiceSpeakers > 0 ? `/${maxVoiceSpeakers}` : ""}
              </strong>
            </span>
          )}

          {voiceEnabled && totalPeers > 0 && (
            <span
              className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                natWarning
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                  : connectedPeers === totalPeers
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    : "border-border bg-chip text-muted"
              }`}
            >
              {natWarning
                ? `Lỗi NAT (${connectedPeers}/${totalPeers} peer)`
                : connectingPeers > 0
                  ? `Đang nối thoại ${connectedPeers}/${totalPeers}`
                  : `Đã nối thoại ${connectedPeers}/${totalPeers}`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {voiceEnabled && (
            <>
              <button
                type="button"
                disabled={voice.togglingMic}
                onClick={() => void voice.toggleMic()}
                className={`motion-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[34px] sm:flex-none ${
                  voice.isMicOn
                    ? "border-[var(--ux-mint)]/60 bg-[var(--ux-mint)]/20 text-[var(--ux-mint)] hover:bg-[var(--ux-mint)]/30"
                    : selfVoiceMuted || voice.isVoiceBanned
                      ? "border-[var(--ux-danger)]/45 bg-[var(--ux-danger)]/15 text-[var(--ux-danger)]"
                      : "border-border bg-chip text-fg hover:bg-chip-hover"
                }`}
              >
                {voice.isMicOn ? <Mic className="size-3.5 shrink-0" /> : <MicOff className="size-3.5 shrink-0" />}
                <span>
                  {voice.togglingMic
                    ? "Đang xử lý..."
                    : voice.isMicOn
                      ? "Đang bật mic"
                      : selfVoiceMuted || voice.isVoiceBanned
                        ? "Mic bị khoá"
                        : "Bật mic"}
                </span>
              </button>

              <button
                type="button"
                onClick={voice.toggleDeafen}
                aria-label={voice.deafened ? "Mở lại âm thanh phòng" : "Tắt tiếng mọi người"}
                title={voice.deafened ? "Mở lại âm thanh phòng" : "Tắt tiếng mọi người"}
                className={`motion-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[34px] ${
                  voice.deafened
                    ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                    : "border-border bg-chip text-muted hover:bg-chip-hover hover:text-fg"
                }`}
              >
                {voice.deafened ? (
                  <VolumeX className="size-3.5 shrink-0" />
                ) : (
                  <Volume2 className="size-3.5 shrink-0" />
                )}
                <span>{voice.deafened ? "Đang tắt loa" : "Loa"}</span>
              </button>

              {voice.audioBlocked && !voice.deafened && (
                <button
                  type="button"
                  onClick={voice.unlockAudio}
                  className="motion-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-brand/60 bg-brand/20 px-3.5 py-1.5 text-xs font-semibold text-brand transition hover:bg-brand/30 sm:min-h-[34px]"
                >
                  <Volume2 className="size-3.5 shrink-0" />
                  <span>Bật tiếng phòng</span>
                </button>
              )}
            </>
          )}

          {isHost && onToggleRoomVoiceEnabled && (
            <button
              type="button"
              onClick={() => void onToggleRoomVoiceEnabled(!voiceEnabled)}
              className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-border bg-chip px-3.5 py-1.5 text-[11px] font-semibold text-fg transition hover:bg-chip-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-[34px]"
            >
              {voiceEnabled ? "Tắt voice phòng" : "Mở voice phòng"}
            </button>
          )}
        </div>
      </div>

      {voice.isMicOn && voiceEnabled && (
        <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-border/80 bg-black/25 px-3 py-2">
          <span
            className={`size-2 shrink-0 rounded-full transition ${
              isSelfSpeaking
                ? "animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                : "bg-zinc-500"
            }`}
          />
          <div className="h-1.5 min-w-[48px] flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full transition-[width,background-color] duration-75 ${
                isSelfSpeaking ? "bg-emerald-400" : "bg-zinc-400/70"
              }`}
              style={{ width: `${Math.max(2, voice.micLevel)}%` }}
            />
          </div>
          <span
            className={`shrink-0 whitespace-nowrap text-[11px] font-medium ${
              isSelfSpeaking ? "text-emerald-300" : "text-muted"
            }`}
          >
            {isSelfSpeaking ? "Đang phát giọng nói" : "Sẵn sàng (im lặng chờ nói)"}
          </span>
        </div>
      )}

      {activeSpeakers.length > 0 && voiceEnabled && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {activeSpeakers.map((speaker) => {
            const isSpeaking = Boolean(voice.speakingMemberIds[speaker.memberId]);
            return (
              <span
                key={speaker.memberId}
                className={`relative inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                  isSpeaking
                    ? "border-brand bg-brand/20 text-fg"
                    : "border-border bg-chip text-fg"
                }`}
              >
                {isSpeaking && (
                  <span
                    aria-hidden="true"
                    className="motion-speaking-ring pointer-events-none absolute -inset-0.5 rounded-full border border-brand"
                  />
                )}
                <span
                  className={`size-1.5 rounded-full ${
                    isSpeaking ? "motion-pulse-live bg-brand" : "bg-[var(--ux-mint)]/70"
                  }`}
                />
                <span className="max-w-[110px] truncate">{speaker.name}</span>
              </span>
            );
          })}
        </div>
      )}

      {(selfVoiceMuted || voice.isVoiceBanned) && (
        <div className="motion-fade-up mt-2 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/12 px-2.5 py-2 text-[11px] text-red-200">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-red-400" />
          <p className="min-w-0 leading-relaxed">
            {voice.isVoiceBanned ? (
              <>
                Tài khoản đang bị quản trị viên khóa mic
                {banRemaining ? ` (${banRemaining})` : ""}
                {voiceBanReason ? `: ${voiceBanReason}` : "."}
              </>
            ) : (
              "Chủ phòng hoặc Mod đã tắt micro của bạn trong phòng này (bạn vẫn có thể chat bình thường)."
            )}
          </p>
        </div>
      )}

      {natWarning && voiceEnabled && (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
          <p className="min-w-0 leading-relaxed">
            Kết nối WebRTC bị chặn bởi NAT hoặc thiếu máy chủ TURN với {failedPeers} thành viên — âm
            thanh có thể chưa truyền được qua mạng hiện tại.
          </p>
        </div>
      )}

      {voice.micError && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] text-amber-200">
          <span>{voice.micError}</span>
          <button
            type="button"
            onClick={voice.clearMicError}
            className="shrink-0 font-semibold text-amber-100 underline"
          >
            Đóng
          </button>
        </div>
      )}
    </div>
  );
}
