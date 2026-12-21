"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { Send, X } from "lucide-react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { CreateRoomModal } from "@/components/room/CreateRoomModal";
import { RoomTvChannelList, tvChannelToSearchMovie } from "@/components/room/RoomMovieSearchModal";
import { RoomSearchResultList } from "@/components/room/RoomSearchResultList";
import { Thumb } from "@/components/movie/Thumb";
import { useRoomMovieSearch, type RoomSearchMovie } from "@/components/room/useRoomMovieSearch";
import { ThinSearchIcon, ThinWatchTogetherIcon, TrashIcon } from "@/components/ui/icons";
import {
  deleteWatchRoom,
  fetchWatchRoomInfo,
  listLobbyRooms,
  type RoomPublicInfo,
} from "@/lib/room";

/**
 * Sanh chinh cua tinh nang Xem chung (/xem-chung):
 * 1) Nhap ma ID phong de tham gia nhanh
 * 2) Tim phim va tao phong moi kem mat khau tuy chon
 */
export function WatchRoomLobbyClient() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-4xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] pt-8 sm:px-8 md:pb-16">
          <div className="skeleton h-32 rounded-2xl" />
        </div>
      }
    >
      <WatchRoomLobbyContent />
    </Suspense>
  );
}

function WatchRoomLobbyContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { vipActive, communityRole } = useViewerSession();
  const isMod = communityRole?.toLowerCase() === "mod";
  const rawInviteId = searchParams.get("invite")?.trim() ?? "";

  const [inviteDismissed, setInviteDismissed] = useState(false);
  const [invitingRoomId, setInvitingRoomId] = useState<string | null>(null);
  const [inviteFeedback, setInviteFeedback] = useState<{
    roomId: string;
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const inviteTargetId = inviteDismissed ? "" : rawInviteId;

  const [roomCode, setRoomCode] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [lobbyRooms, setLobbyRooms] = useState<RoomPublicInfo[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [deletingRoomId, setDeletingRoomId] = useState<string | null>(null);

  const [createTab, setCreateTab] = useState<"movies" | "tv">("movies");
  const [keyword, setKeyword] = useState("");
  const [selectedMovie, setSelectedMovie] = useState<RoomSearchMovie | null>(null);

  const loadLobbyRooms = useCallback(async () => {
    setLoadingRooms(true);
    setRoomsError(null);
    try {
      const list = await listLobbyRooms();
      setLobbyRooms(list);
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : "Không tải được danh sách phòng.");
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listLobbyRooms()
      .then((list) => {
        if (!cancelled) {
          setLobbyRooms(list);
          setRoomsError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRoomsError(err instanceof Error ? err.message : "Không tải được danh sách phòng.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingRooms(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sendRoomInvite = useCallback(
    async (roomId: string): Promise<boolean> => {
      if (!inviteTargetId) return false;
      setInvitingRoomId(roomId);
      setInviteFeedback(null);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/invite`, {
          method: "POST",
          headers: { "content-type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ targetUserId: inviteTargetId }),
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
        } | null;
        if (!res.ok || json?.success === false) {
          setInviteFeedback({
            roomId,
            kind: "err",
            text: json?.message ?? "Không gửi được lời mời vào phòng này.",
          });
          return false;
        }
        setInviteFeedback({
          roomId,
          kind: "ok",
          text: `Đã gửi lời mời xem chung vào phòng #${roomId}.`,
        });
        return true;
      } catch {
        setInviteFeedback({
          roomId,
          kind: "err",
          text: "Không kết nối được máy chủ khi gửi lời mời xem chung.",
        });
        return false;
      } finally {
        setInvitingRoomId(null);
      }
    },
    [inviteTargetId],
  );

  async function handleDeleteLobbyRoom(roomId: string) {
    if (deletingRoomId) return;
    setDeletingRoomId(roomId);
    setRoomsError(null);
    try {
      await deleteWatchRoom(roomId);
      setLobbyRooms((prev) => prev.filter((item) => item.roomId !== roomId));
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : "Không xoá được phòng xem chung.");
    } finally {
      setDeletingRoomId(null);
    }
  }
  const {
    trimmed,
    movies,
    totalMovies,
    hasMore,
    searching,
    loadingMore,
    error,
    loadMore,
    retry,
  } = useRoomMovieSearch({ keyword });

  async function handleJoinByCode(event: FormEvent) {
    event.preventDefault();
    const clean = roomCode.trim().toUpperCase();
    if (!clean || checkingCode) return;
    setCheckingCode(true);
    setJoinError(null);

    try {
      await fetchWatchRoomInfo(clean);
      router.push(`/xem-chung/${encodeURIComponent(clean)}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Không tìm thấy mã phòng này.");
    } finally {
      setCheckingCode(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 overflow-x-hidden px-4 pb-[calc(6rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] pt-6 sm:px-8 md:pb-16 md:pt-8">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand/15 text-brand">
            <ThinWatchTogetherIcon width={22} height={22} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-fg">Xem chung</h1>
            <p className="text-sm text-muted">
              Tạo phòng riêng có mật khẩu, chọn tập phim và xem đồng bộ cùng bạn bè.
            </p>
          </div>
        </div>

        {isMod ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/50 bg-violet-500/15 px-3.5 py-1.5 text-xs font-semibold text-fg">
            <span className="rounded border border-violet-400/60 bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
              MOD
            </span>
            <span>Điều phối viên: tạo phòng không giới hạn &amp; quản lý mọi phòng</span>
          </div>
        ) : vipActive ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-red-400/45 bg-red-500/12 px-3.5 py-1.5 text-xs font-semibold text-fg">
            <span className="rounded border border-red-400/50 bg-red-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
              VIP
            </span>
            <span>SuperVIP: mở khoá phòng tối đa 5 người &amp; Voice chat</span>
          </div>
        ) : (
          <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-amber-500/35 bg-amber-500/10 px-3.5 py-1.5 text-xs text-fg">
            <span>Tài khoản Thường: tối đa 2 người/phòng</span>
            <Link href="/ho-so" className="font-bold text-brand underline hover:opacity-85">
              Nâng cấp SuperVIP (5 người + Voice)
            </Link>
          </div>
        )}
      </div>

      {inviteTargetId && (
        <div
          role="status"
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/45 bg-brand/10 px-4 py-3 text-xs text-fg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Send className="size-4 shrink-0 text-brand" />
            <span className="font-medium">
              Đang mời thành viên vào xem chung — tạo phòng hoặc chọn phòng hiện có
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setInviteDismissed(true);
              setInviteFeedback(null);
            }}
            aria-label="Đóng thông báo mời xem chung"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border bg-surface/80 px-2.5 text-[11px] font-semibold text-muted transition hover:text-fg"
          >
            <X className="size-3.5" />
            <span>Đóng</span>
          </button>
        </div>
      )}

      {inviteFeedback && (
        <p
          role={inviteFeedback.kind === "err" ? "alert" : "status"}
          className={`mt-3 rounded-xl border px-3.5 py-2 text-xs ${
            inviteFeedback.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-400"
          }`}
        >
          {inviteFeedback.text}
        </p>
      )}

      <div className="mt-7 grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2">
        {/* Vao phong bang ma ID */}
        <form
          onSubmit={handleJoinByCode}
          className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-surface/75 p-4 backdrop-blur-md sm:p-5"
        >
          <h2 className="text-base font-bold text-fg">Tham gia bằng mã phòng</h2>
          <p className="mt-1 text-xs text-muted">
            Nhập mã ID phòng gồm 6 ký tự do chủ phòng chia sẻ.
          </p>

          <div className="mt-4 flex gap-2">
            <input
              type="text"
              maxLength={12}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Nhập ID phòng vào đây"
              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-bg/70 px-3.5 text-sm font-semibold uppercase tracking-widest text-fg outline-none transition placeholder:font-normal placeholder:normal-case placeholder:tracking-normal focus:border-brand"
            />
            <button
              type="submit"
              disabled={!roomCode.trim() || checkingCode}
              className="motion-btn h-11 shrink-0 rounded-xl bg-brand px-5 text-sm font-bold text-brand-fg transition hover:opacity-90 disabled:opacity-50"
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

        {/* Tao phong moi bang cach tim phim hoac chon kenh truyen hinh */}
        <div className="seasonal-section-bar min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-surface/75 p-4 backdrop-blur-md sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-fg">Tạo phòng xem chung mới</h2>
              <p className="mt-1 text-xs text-muted">
                Chọn phim hoặc kênh truyền hình trực tiếp để mở phòng xem chung.
              </p>
            </div>
            <div className="inline-flex rounded-full border border-border bg-bg/70 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCreateTab("movies")}
                className={`rounded-full px-3 py-1 transition ${
                  createTab === "movies" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                }`}
              >
                Phim
              </button>
              <button
                type="button"
                onClick={() => setCreateTab("tv")}
                className={`rounded-full px-3 py-1 transition ${
                  createTab === "tv" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                }`}
              >
                Truyền hình
              </button>
            </div>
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
              placeholder={
                createTab === "tv"
                  ? "Lọc tên kênh truyền hình (VTV, HTV...)..."
                  : "Nhập tên phim muốn xem chung..."
              }
              className="h-11 w-full rounded-xl border border-border bg-bg/70 pl-10 pr-3 text-sm text-fg outline-none transition focus:border-brand"
            />
          </div>

          {createTab === "movies" ? (
            <RoomSearchResultList
              trimmed={trimmed}
              movies={movies}
              totalMovies={totalMovies}
              hasMore={hasMore}
              searching={searching}
              loadingMore={loadingMore}
              error={error}
              maxHeightClass="max-h-80"
              actionLabel={() => "Mở phòng"}
              onSelect={setSelectedMovie}
              onLoadMore={() => void loadMore()}
              onRetry={retry}
            />
          ) : (
            <RoomTvChannelList
              enabled={createTab === "tv"}
              keyword={keyword}
              actionLabel="Mở phòng"
              onSelect={(ch) => setSelectedMovie(tvChannelToSearchMovie(ch))}
            />
          )}
        </div>
      </div>

      {/* Danh sach phong dang mo: phong cua ban + phong VIP cong khai (+ tat ca phong voi Mod) */}
      <section className="seasonal-section-bar mt-7 rounded-2xl border border-border bg-surface/75 p-4 backdrop-blur-md sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-fg">
              Phòng đang mở{" "}
              {lobbyRooms.length > 0 && (
                <span className="ml-1 text-xs font-semibold text-brand">({lobbyRooms.length})</span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Gồm phòng bạn đã tạo và các phòng công khai do SuperVIP / Điều phối viên mở.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingRooms}
            onClick={() => void loadLobbyRooms()}
            className="motion-btn min-h-[38px] rounded-full border border-border bg-chip px-3.5 text-xs font-semibold text-fg transition hover:border-brand/45 hover:bg-chip-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 sm:h-9 sm:min-h-0"
          >
            {loadingRooms ? "Đang tải..." : "Làm mới"}
          </button>
        </div>

        {roomsError && (
          <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {roomsError}
          </p>
        )}

        {loadingRooms && lobbyRooms.length === 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="skeleton h-24 rounded-xl" />
            <div className="skeleton h-24 rounded-xl" />
          </div>
        ) : lobbyRooms.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted">
            Hiện chưa có phòng công khai hoặc phòng nào bạn vừa tạo.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {lobbyRooms.map((item, idx) => {
              const canDelete = Boolean(item.owner || isMod);
              const staggerDelays = [0, 45, 80, 110, 135, 155];
              const staggerDelay = idx < 6 ? staggerDelays[idx] : undefined;
              const capacityLabel =
                item.unlimitedMembers || !item.maxMembers || item.maxMembers <= 0
                  ? `${item.memberCount} (∞)`
                  : `${item.memberCount}/${item.maxMembers}`;

              return (
                <article
                  key={item.roomId}
                  style={staggerDelay !== undefined ? { animationDelay: `${staggerDelay}ms` } : undefined}
                  className={`motion-card ${idx < 6 ? "motion-fade-up " : ""}seasonal-movie-card relative flex flex-wrap items-center gap-3 overflow-hidden rounded-xl border border-border bg-canvas/60 p-3 transition hover:border-brand/45 sm:flex-nowrap`}
                >
                  <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-strong">
                    <Thumb
                      src={item.posterUrl}
                      alt={item.movieName}
                      sizes="56px"
                      expectedAspect="portrait"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                        #{item.roomId}
                      </span>
                      {item.owner && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Phòng của bạn
                        </span>
                      )}
                      {item.isPublic ? (
                        <span className="rounded border border-sky-400/35 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                          Công khai
                        </span>
                      ) : (
                        <span className="rounded border border-border bg-chip px-1.5 py-0.5 text-[10px] text-muted">
                          Riêng tư
                        </span>
                      )}
                      {item.hasPassword && (
                        <span className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          Có mật khẩu
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 truncate text-sm font-bold text-fg">{item.movieName}</h3>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {item.episodeName ? `${item.episodeName} · ` : ""}
                      {item.ownerName ? `Chủ phòng: ${item.ownerName} · ` : ""}
                      {capacityLabel} thành viên
                    </p>
                  </div>
                  <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:flex-col sm:items-end">
                    <Link
                      href={`/xem-chung/${encodeURIComponent(item.roomId)}`}
                      className="motion-btn inline-flex min-h-[38px] items-center rounded-full bg-brand px-4 text-xs font-bold text-brand-fg transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:h-8 sm:min-h-0 sm:px-3.5"
                    >
                      Vào xem
                    </Link>
                    {inviteTargetId && (
                      <button
                        type="button"
                        disabled={invitingRoomId === item.roomId}
                        onClick={() => void sendRoomInvite(item.roomId)}
                        className="motion-btn inline-flex h-7 items-center gap-1 rounded-full border border-brand/50 bg-brand/15 px-2.5 text-[11px] font-semibold text-brand transition hover:bg-brand/25 disabled:opacity-50"
                      >
                        <Send className="size-3" />
                        {invitingRoomId === item.roomId ? "Đang mời..." : "Mời vào phòng này"}
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingRoomId === item.roomId}
                        onClick={() => void handleDeleteLobbyRoom(item.roomId)}
                        title="Xoá phòng này"
                        className="motion-btn inline-flex h-7 items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 text-[11px] font-medium text-red-400 transition hover:bg-red-500/20 disabled:opacity-45"
                      >
                        <TrashIcon width={12} height={12} />
                        {deletingRoomId === item.roomId ? "Đang xoá..." : "Xoá"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {selectedMovie && (
        <CreateRoomModal
          open={Boolean(selectedMovie)}
          movieSlug={selectedMovie.slug}
          provider={selectedMovie.provider}
          movieName={selectedMovie.name}
          posterUrl={selectedMovie.posterUrl ?? selectedMovie.thumbUrl}
          serverIndex={0}
          episodeIndex={0}
          episodeName={null}
          onClose={() => setSelectedMovie(null)}
          onCreated={(roomId) => {
            setSelectedMovie(null);
            if (inviteTargetId) {
              void sendRoomInvite(roomId).finally(() => {
                router.push(`/xem-chung/${roomId}`);
              });
              return;
            }
            router.push(`/xem-chung/${roomId}`);
          }}
        />
      )}
    </div>
  );
}
