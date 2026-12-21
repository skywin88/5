"use client";

import {
  Globe,
  Lock,
  Mic,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { ThinSearchIcon, ThinWatchTogetherIcon } from "@/components/ui/icons";
import {
  AdultApiError,
  closeAdultWatchRoom,
  createAdultWatchRoom,
  getAdultWatchRoomSnapshot,
  listAdultCatalog,
  listAdultWatchRooms,
} from "@/lib/adult-api";
import type {
  AdultRoomControlMode,
  AdultRoomPrivacy,
  AdultRoomSnapshot,
  AdultVideoItem,
} from "@/lib/adult-types";

const PRIVACY_OPTIONS: Array<{ value: AdultRoomPrivacy; label: string }> = [
  { value: "PUBLIC", label: "Công khai (ai cũng thấy)" },
  { value: "FRIENDS", label: "Bạn bè" },
  { value: "INVITE_ONLY", label: "Riêng tư (chỉ vào qua mã / lời mời)" },
];

function privacyLabel(privacy: AdultRoomPrivacy | string): string {
  if (privacy === "FRIENDS") return "Bạn bè";
  if (privacy === "INVITE_ONLY") return "Chỉ qua link";
  return "Công khai";
}

export default function AdultWatchRoomsLobbyPage() {
  const router = useRouter();
  const { user, vipActive, communityRole } = useViewerSession();
  const isMod = communityRole?.toLowerCase() === "mod";

  const [rooms, setRooms] = useState<AdultRoomSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Cot trai: tham gia bang ma phong
  const [joinCode, setJoinCode] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Cot phai: tim video 18+ va tao phong
  const [keyword, setKeyword] = useState("");
  const [catalog, setCatalog] = useState<AdultVideoItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<AdultVideoItem | null>(null);

  const [title, setTitle] = useState("");
  const [privacy, setPrivacy] = useState<AdultRoomPrivacy>("PUBLIC");
  const [controlMode, setControlMode] = useState<AdultRoomControlMode>("host_only");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [armedCloseCode, setArmedCloseCode] = useState<string | null>(null);
  const [closingCode, setClosingCode] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    await Promise.resolve();
    try {
      const list = await listAdultWatchRooms();
      setRooms(list);
      setError(null);
    } catch (err) {
      setError(err instanceof AdultApiError ? err.message : "Không tải được danh sách phòng.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadRooms());
  }, [loadRooms]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void listAdultCatalog({
        type: "ALL",
        q: keyword.trim() || undefined,
        sort: "latest",
        page: 1,
        size: 12,
      })
        .then((res) => {
          if (!cancelled) setCatalog(res.items);
        })
        .catch(() => {
          if (!cancelled) setCatalog([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [keyword]);

  const handleJoinByCode = async (event: FormEvent) => {
    event.preventDefault();
    const clean = joinCode.trim().toUpperCase();
    if (!clean || checkingCode) return;
    setCheckingCode(true);
    setJoinError(null);
    try {
      await getAdultWatchRoomSnapshot(clean);
      router.push(`/phim18/xem-chung/${encodeURIComponent(clean)}`);
    } catch (err) {
      setJoinError(err instanceof AdultApiError ? err.message : "Không tìm thấy mã phòng này.");
    } finally {
      setCheckingCode(false);
    }
  };

  const handleCreateRoom = async (event?: FormEvent) => {
    event?.preventDefault();
    if (creating) return;
    if (!selectedVideo) {
      setCreateError("Vui lòng chọn video VuaPhimX trước khi mở phòng.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createAdultWatchRoom({
        videoId: selectedVideo.id,
        videoSlug: selectedVideo.slug,
        title: title.trim() || selectedVideo.title,
        privacy,
        maxMembers: 5,
        controlMode,
        voiceEnabled,
      });
      router.push(`/phim18/xem-chung/${encodeURIComponent(created.roomCode)}`);
    } catch (err) {
      setCreateError(err instanceof AdultApiError ? err.message : "Không tạo được phòng.");
    } finally {
      setCreating(false);
    }
  };

  const handleCloseRoom = async (code: string) => {
    if (armedCloseCode !== code) {
      setArmedCloseCode(code);
      return;
    }
    setArmedCloseCode(null);
    setClosingCode(code);
    try {
      await closeAdultWatchRoom(code);
      await loadRooms();
    } catch (err) {
      setError(err instanceof AdultApiError ? err.message : "Không đóng được phòng.");
    } finally {
      setClosingCode(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 overflow-x-hidden pb-12">
      {/* Header dong bo giao dien /xem-chung */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-sky-400/35 bg-sky-500/15 text-sky-400">
            <ThinWatchTogetherIcon width={22} height={22} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-fg">Xem chung VuaPhimX</h1>
            <p className="text-sm text-muted">
              Tạo phòng đồng bộ tuyệt đối tối đa 5 ghế, chọn video và đàm thoại mic WebRTC theo thời gian thực.
            </p>
          </div>
        </div>

        {isMod ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/50 bg-violet-500/15 px-3.5 py-1.5 text-xs font-semibold text-fg">
            <span className="rounded border border-violet-400/60 bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
              MOD
            </span>
            <span>Điều phối viên: quản lý &amp; Voice chat 5 ghế</span>
          </div>
        ) : vipActive ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-red-400/45 bg-red-500/12 px-3.5 py-1.5 text-xs font-semibold text-fg">
            <span className="rounded border border-red-400/50 bg-red-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
              VIP
            </span>
            <span>SuperVIP: mở phòng tối đa 5 người &amp; Voice chat</span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/35 bg-sky-500/10 px-3.5 py-1.5 text-xs text-fg">
            <ShieldCheck className="size-4 text-sky-400" />
            <span>Phòng 18+: tối đa 5 người &amp; chỉ âm thanh</span>
          </div>
        )}
      </div>

      {/* Bo cuc 2 cot giong /xem-chung */}
      <div className="mt-7 grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2">
        {/* Cot 1: Vao phong bang ma ID */}
        <form
          onSubmit={handleJoinByCode}
          className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-surface/80 p-4 backdrop-blur-md sm:p-5"
        >
          <h2 className="text-base font-bold text-fg">Tham gia bằng mã phòng</h2>
          <p className="mt-1 text-xs text-muted">
            Nhập mã ID phòng gồm 6 ký tự do chủ phòng chia sẻ.
          </p>

          <div className="mt-4 flex gap-2">
            <input
              type="text"
              maxLength={12}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Nhập ID phòng vào đây"
              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-canvas/80 px-3.5 text-sm font-semibold uppercase tracking-widest text-fg outline-none transition placeholder:font-normal placeholder:normal-case placeholder:tracking-normal focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!joinCode.trim() || checkingCode}
              className="h-11 shrink-0 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-50"
            >
              {checkingCode ? "Đang tìm..." : "Vào phòng"}
            </button>
          </div>

          {joinError && (
            <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {joinError}
            </p>
          )}
        </form>

        {/* Cot 2: Tao phong xem chung moi */}
        <div className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-surface/80 p-4 backdrop-blur-md sm:p-5">
          <div>
            <h2 className="text-base font-bold text-fg">Tạo phòng xem chung mới</h2>
            <p className="mt-1 text-xs text-muted">
              Tìm và chọn video 18+ để mở phòng đồng bộ tối đa 5 ghế.
            </p>
          </div>

          <div className="relative mt-4">
            <ThinSearchIcon
              width={17}
              height={17}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Nhập tên video muốn xem chung..."
              className="h-11 w-full rounded-xl border border-border bg-canvas/80 pl-10 pr-3 text-sm text-fg outline-none transition focus:border-sky-400"
            />
          </div>

          <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {searching ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-14 animate-pulse rounded-xl bg-canvas/60" />
                ))}
              </div>
            ) : catalog.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                Không tìm thấy video 18+ phù hợp.
              </p>
            ) : (
              catalog.map((item) => {
                const isSelected = String(selectedVideo?.id) === String(item.id);
                return (
                  <button
                    key={String(item.id)}
                    type="button"
                    onClick={() => {
                      setSelectedVideo(item);
                      setCreateError(null);
                      if (!title.trim()) setTitle(item.title);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition ${
                      isSelected
                        ? "border-sky-400 bg-sky-500/15"
                        : "border-border/80 bg-canvas/60 hover:border-sky-400/40"
                    }`}
                  >
                    <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-black/50">
                      {item.thumbUrl || item.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.thumbUrl || item.posterUrl}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-muted">
                          <Play className="size-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-xs font-bold text-fg">{item.title}</p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {item.type === "HENTAI" ? "Hentai" : item.type === "REELS" ? "Reels" : "Video 18+"} ·{" "}
                        {(item.viewCount ?? 0).toLocaleString("vi-VN")} lượt xem
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        isSelected
                          ? "bg-sky-500 text-white"
                          : "border border-border bg-surface text-fg"
                      }`}
                    >
                      {isSelected ? "Đã chọn" : "Chọn"}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {selectedVideo && (
            <form
              onSubmit={handleCreateRoom}
              className="mt-4 space-y-3 rounded-xl border border-sky-400/35 bg-canvas/70 p-3.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-semibold text-sky-300">
                  Phim đã chọn: {selectedVideo.title}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedVideo(null)}
                  className="shrink-0 text-muted hover:text-fg"
                >
                  Đổi phim
                </button>
              </div>

              <input
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tên phòng (tuỳ chọn)"
                className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-xs text-fg outline-none focus:border-sky-400"
              />

              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={privacy}
                  onChange={(e) => setPrivacy(e.target.value as AdultRoomPrivacy)}
                  className="h-10 rounded-xl border border-border bg-surface px-3 text-xs text-fg outline-none focus:border-sky-400"
                >
                  {PRIVACY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  value={controlMode}
                  onChange={(e) => setControlMode(e.target.value as AdultRoomControlMode)}
                  className="h-10 rounded-xl border border-border bg-surface px-3 text-xs text-fg outline-none focus:border-sky-400"
                >
                  <option value="host_only">Chỉ chủ phòng điều khiển tua/dừng</option>
                  <option value="everyone">Mọi người cùng điều khiển phát</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg">
                  <input
                    type="checkbox"
                    checked={voiceEnabled}
                    onChange={(e) => setVoiceEnabled(e.target.checked)}
                    className="size-4 accent-sky-500"
                  />
                  <span>Bật Voice chat mic WebRTC</span>
                </label>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-50"
                >
                  <Plus className="size-4" />
                  <span>{creating ? "Đang mở phòng..." : "Mở phòng"}</span>
                </button>
              </div>
            </form>
          )}

          {createError && (
            <p className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {createError}
            </p>
          )}
        </div>
      </div>

      {/* Danh sach phong dang mo */}
      <section className="mt-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-sky-400" />
            <h2 className="text-base font-bold text-fg">Phòng đang hoạt động ({rooms.length})</h2>
          </div>
          <button
            type="button"
            onClick={() => void loadRooms()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-xs font-semibold text-fg transition hover:border-sky-400/50"
          >
            <RefreshCw className="size-3.5" />
            <span>Làm mới</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-36 animate-pulse rounded-2xl bg-surface" />
            ))}
          </div>
        ) : rooms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/60 p-8 text-center text-xs text-muted">
            Hiện chưa có phòng công khai nào. Hãy chọn video ở cột bên phải để mở phòng 5 ghế mới!
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => {
              const canClose = isMod || (user?.id && user.id === room.hostUserId);
              const isArmed = armedCloseCode === room.roomCode;
              return (
                <article
                  key={room.roomCode}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4 transition hover:border-sky-400/45"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 font-mono text-xs font-extrabold tracking-widest text-sky-300">
                        {room.roomCode}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                        {room.privacy === "PUBLIC" ? (
                          <Globe className="size-3 text-emerald-400" />
                        ) : (
                          <Lock className="size-3 text-amber-400" />
                        )}
                        {privacyLabel(room.privacy)}
                      </span>
                    </div>

                    <h3 className="line-clamp-2 text-sm font-bold text-fg">{room.title}</h3>
                    <p className="truncate text-[11px] text-muted">Video: {room.videoSlug}</p>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <span className="inline-flex items-center gap-1 text-fg">
                        <Users className="size-3.5 text-sky-400" />
                        {room.memberCount}/{room.maxMembers} ghế
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        {room.voiceEnabled ? (
                          <Mic className="size-3 text-emerald-400" />
                        ) : (
                          <MicOff className="size-3 text-muted" />
                        )}
                        {room.voiceEnabled ? "Mic bật" : "Mic tắt"}
                      </span>
                      <span>·</span>
                      <span>{room.controlMode === "everyone" ? "Chung điều khiển" : "Chủ phòng"}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Link
                      href={`/phim18/xem-chung/${encodeURIComponent(room.roomCode)}`}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-3 text-xs font-bold text-white transition hover:brightness-110"
                    >
                      <Play className="size-3.5 fill-current" />
                      <span>Vào phòng</span>
                    </Link>

                    {canClose && (
                      <button
                        type="button"
                        disabled={closingCode === room.roomCode}
                        onClick={() => void handleCloseRoom(room.roomCode)}
                        className={`inline-flex h-10 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${
                          isArmed
                            ? "border-rose-500 bg-rose-600 text-white"
                            : "border-border bg-canvas text-rose-300 hover:border-rose-500/50"
                        }`}
                      >
                        <Trash2 className="size-3.5" />
                        <span>{isArmed ? "Xác nhận" : "Đóng"}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
