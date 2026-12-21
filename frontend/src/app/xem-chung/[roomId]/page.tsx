import { cookies } from "next/headers";
import Link from "next/link";

import { MemberOnlyGate } from "@/components/auth/MemberOnlyGate";
import { WatchRoomClient } from "@/components/room/WatchRoomClient";
import { ErrorState } from "@/components/ui/States";
import { MovieDescription } from "@/components/watch/MovieDescription";
import { api, ApiRequestError, errorMessage, isUnreachable, safe } from "@/lib/api";
import { maskPublicPayload } from "@/lib/opaque-url";
import { fetchRoomPublicInfoServer, RoomApiError, tvChannelToMovieDetail } from "@/lib/room";
import { fetchMaskedTvChannels } from "@/lib/tv-channels";
import type { MovieDetail, MovieSummary } from "@/lib/types";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

type RoomRouteProps = { params: Promise<{ roomId: string }> };

export async function generateMetadata({ params }: RoomRouteProps) {
  const roomId = (await params).roomId.trim().toUpperCase();
  return {
    title: `Phòng xem chung ${roomId}`,
  };
}

export default async function WatchRoomPage({ params }: RoomRouteProps) {
  const rawRoomId = (await params).roomId;
  const roomId = rawRoomId.trim().toUpperCase();
  const cookieStore = await cookies();
  const session = await verifyViewerCookie(cookieStore.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return (
      <MemberOnlyGate
        title="Tài khoản Khách không sử dụng được dịch vụ Xem chung"
        description="Bạn phải đăng ký hoặc đăng nhập tài khoản thành viên mới tham gia phòng Xem chung được. Bấm Đăng xuất để chuyển sang trang đăng ký / đăng nhập."
        nextPath={`/xem-chung/${encodeURIComponent(roomId)}`}
      />
    );
  }

  let roomInfo = null;
  let roomFailure: string | null = null;
  let roomUnreachable = false;

  try {
    roomInfo = await fetchRoomPublicInfoServer(roomId, session.backendToken);
  } catch (error) {
    roomFailure = error instanceof RoomApiError ? error.message : errorMessage(error);
    roomUnreachable = error instanceof RoomApiError ? error.status === 503 : isUnreachable(error);
  }

  if (roomFailure) {
    return (
      <div className="px-4 py-16 sm:px-6">
        <ErrorState message={roomFailure} unreachable={roomUnreachable} />
      </div>
    );
  }

  if (!roomInfo) {
    return (
      <div className="px-5 py-20 text-center sm:px-8">
        <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface/80 p-6">
          <h1 className="text-lg font-bold text-fg">Không tìm thấy phòng {roomId}</h1>
          <p className="mt-2 text-sm text-muted">
            Mã phòng không đúng hoặc phòng đã tự đóng sau thời gian không hoạt động.
          </p>
          <Link
            href="/xem-chung"
            className="mt-5 inline-flex h-10 items-center rounded-full bg-brand px-5 text-sm font-bold text-brand-fg"
          >
            Quay lại Xem chung
          </Link>
        </div>
      </div>
    );
  }

  let movie: MovieDetail | null = null;
  let failure: string | null = null;
  let unreachable = false;

  try {
    if (roomInfo.provider === "tv" || roomInfo.provider === "meophim.com-tv") {
      const channels = await fetchMaskedTvChannels();
      const ch = channels.find((item) => item.id === roomInfo.movieSlug);
      if (ch) {
        movie = tvChannelToMovieDetail(ch);
      } else {
        failure = "Kênh truyền hình này hiện không còn khả dụng.";
      }
    } else {
      movie = await api.detail(roomInfo.movieSlug, roomInfo.provider);
    }
  } catch (error) {
    failure = error instanceof ApiRequestError ? error.message : errorMessage(error);
    unreachable = isUnreachable(error);
  }

  if (!movie) {
    return (
      <div className="px-4 py-16 sm:px-6">
        <ErrorState
          message={failure ?? "Không tải được thông tin phim cho phòng này."}
          unreachable={unreachable}
        />
      </div>
    );
  }

  let relatedMovies: MovieSummary[] = [];
  if (roomInfo.provider !== "tv" && roomInfo.provider !== "meophim.com-tv") {
    const relatedParams = { limit: 12, provider: roomInfo.provider } as const;
    const primaryCategory = movie.categories[0];
    const relatedPage = primaryCategory
      ? await safe(api.listByCategory(primaryCategory.slug, relatedParams), null)
      : null;
    relatedMovies = (relatedPage?.items ?? [])
      .filter((item) => item.slug !== movie.slug)
      .slice(0, 8);
    if (relatedMovies.length === 0) {
      const latestPage = await safe(api.latest(relatedParams), null);
      relatedMovies = (latestPage?.items ?? [])
        .filter((item) => item.slug !== movie.slug)
        .slice(0, 8);
    }
  }

  const maskedPayload = maskPublicPayload({
    publicInfo: roomInfo,
    movie,
    related: relatedMovies,
  });

  return (
    <WatchRoomClient
      roomId={roomInfo.roomId}
      initialPublicInfo={maskedPayload.publicInfo}
      movie={maskedPayload.movie}
      initialRelated={maskedPayload.related}
    >
      <MovieDescription movie={maskedPayload.movie} />
    </WatchRoomClient>
  );
}
