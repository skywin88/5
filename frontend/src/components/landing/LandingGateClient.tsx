"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type MouseEvent } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { WebIntroOverlay } from "@/components/ads/WebIntroOverlay";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { PlayIcon } from "@/components/ui/icons";
import { cleanSiteText, DEFAULT_SITE } from "@/lib/ad-runtime";

const EXPERIENCE_PILLARS = [
  {
    code: "01",
    title: "Hình ảnh sắc nét chuẩn rạp",
    desc: "Khung hình tối ưu từng chi tiết từ chuẩn HD đến 4K giúp từng thước phim giữ trọn độ tương phản sâu, màu sắc trung thực và độ mượt ấn tượng.",
  },
  {
    code: "02",
    title: "Tải nhanh và chuyển tập tức thì",
    desc: "Hạ tầng truyền phát phản hồi nhanh giúp thao tác mở phim, chuyển tập hay tua nhanh diễn ra liền mạch, hạn chế tối đa độ trễ chờ đợi.",
  },
  {
    code: "03",
    title: "Trình phát thông minh ghi nhớ tiến độ",
    desc: "Tự động lưu mốc thời gian đang xem dở, hỗ trợ tinh chỉnh tốc độ phát, âm lượng tăng cường và giao diện rạp tối tập trung tuyệt đối.",
  },
  {
    code: "04",
    title: "Phòng xem chung đồng bộ cảm xúc",
    desc: "Mời bạn bè cùng xem một bộ phim theo thời gian thực, trò chuyện trực tiếp trong phòng và chia sẻ khoảnh khắc điện ảnh dù ở xa nhau.",
  },
  {
    code: "05",
    title: "Thế giới Anime cập nhật từng mùa",
    desc: "Chuyên mục Anime riêng với lịch phát sóng rõ ràng theo từng ngày trong tuần, bảng xếp hạng xu hướng và bộ sưu tập tác phẩm tuyển chọn.",
  },
  {
    code: "06",
    title: "Mượt mà trên mọi kích thước màn hình",
    desc: "Thiết kế thích ứng tinh tế cho cả màn hình rộng máy tính lẫn thao tác một tay trên điện thoại, giữ trải nghiệm thống nhất ở mọi nơi.",
  },
];

/**
 * Trang chao / Landing Gate tai "/":
 * Dong bo bang mau obsidian-gold cua website, khong chua thong tin lien he / DMCA.
 */
export function LandingGateClient() {
  const router = useRouter();
  const { site, playerConfig, isMobile } = useSiteRuntime();
  const rawSiteName = site.siteName?.trim() || "";
  const brandName =
    !rawSiteName || /^(99\s*phim|rap\s*phim)$/i.test(rawSiteName) ? "VuaPhim" : rawSiteName;
  const slogan = cleanSiteText(site.siteSlogan, DEFAULT_SITE.siteSlogan);
  const year = new Date().getFullYear();

  const introSourceUrl =
    isMobile && playerConfig.webIntroMobileUrl?.trim()
      ? playerConfig.webIntroMobileUrl.trim()
      : (playerConfig.webIntroUrl?.trim() || "");
  const introEnabled = Boolean(playerConfig.webIntroEnabled) && Boolean(introSourceUrl);

  const [introOpen, setIntroOpen] = useState(false);
  const prefetchedRef = useRef(false);
  const navigatedRef = useRef(false);

  const warmDestination = useCallback(() => {
    if (prefetchedRef.current) return;
    prefetchedRef.current = true;
    router.prefetch("/phimhay");
  }, [router]);

  const handleEnterClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (!introEnabled) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      warmDestination();
      navigatedRef.current = false;
      setIntroOpen(true);
    },
    [introEnabled, warmDestination],
  );

  const handleIntroComplete = useCallback(() => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    router.push("/phimhay");
  }, [router]);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-canvas text-fg">
      <style>{`
        @keyframes landing-glow-drift-a {
          0% { transform: translate3d(-6%, -4%, 0) scale(1); }
          100% { transform: translate3d(6%, 5%, 0) scale(1.08); }
        }
        @keyframes landing-glow-drift-b {
          0% { transform: translate3d(5%, 3%, 0) scale(1); }
          100% { transform: translate3d(-5%, -4%, 0) scale(1.06); }
        }
        .landing-glow-a {
          animation: landing-glow-drift-a 22s ease-in-out infinite alternate;
        }
        .landing-glow-b {
          animation: landing-glow-drift-b 26s ease-in-out infinite alternate;
        }
        @media (prefers-reduced-motion: reduce) {
          .landing-glow-a,
          .landing-glow-b {
            animation: none;
          }
        }
      `}</style>
      {/* Anh sang nen vang am obsidian-gold di chuyen cham bang GPU transform */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="landing-glow-a absolute -top-40 left-1/2 h-[34rem] w-[52rem] -translate-x-1/2 rounded-full opacity-90 will-change-transform"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(201,164,92,0.16) 0%, rgba(201,164,92,0.05) 45%, transparent 72%)",
          }}
        />
        <div
          className="landing-glow-b absolute bottom-[-10rem] right-[-8rem] h-[28rem] w-[38rem] rounded-full opacity-75 will-change-transform"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(201,164,92,0.11) 0%, rgba(18,20,28,0) 70%)",
          }}
        />
      </div>
      {introOpen && introEnabled && (
        <div className="fixed inset-0 z-[100] bg-black">
          <WebIntroOverlay
            videoUrl={playerConfig.webIntroUrl || introSourceUrl}
            mobileVideoUrl={playerConfig.webIntroMobileUrl || undefined}
            skipAfterSec={playerConfig.webIntroSkipAfterSec ?? 5}
            isMobile={isMobile}
            defaultMuted={false}
            title={brandName}
            onDone={handleIntroComplete}
          />
        </div>
      )}
      {/* Tang Hero Landing voi nen toi sach se */}
      <section className="relative flex min-h-[82vh] flex-col items-center justify-center px-4 py-16 sm:px-8">
        {/* The cong chao trung tam */}
        <div className="motion-fade-up relative z-10 w-full max-w-2xl rounded-lg border border-border bg-surface/82 px-6 py-10 text-center shadow-[0_30px_90px_-24px_rgba(0,0,0,0.85)] backdrop-blur-2xl sm:px-12 sm:py-14">
          <div className="mx-auto mb-5 inline-flex items-center gap-3 rounded-md border border-brand/25 bg-brand/10 px-4 py-2">
            <BrandMark logoUrl={site.logoUrl} alt={brandName} className="size-9" />
            <div className="text-left">
              <p className="text-lg font-black tracking-[0.14em] text-fg">
                <BrandWordmark />
              </p>
              <p className="text-[11px] font-medium text-brand/90">{slogan}</p>
            </div>
          </div>

          <h1 className="mx-auto max-w-xl text-2xl font-extrabold leading-tight tracking-tight text-fg sm:text-4xl">
            Xem Phim Cực Nhanh, Chất Lượng Cao &amp; Cập Nhật Liên Tục
          </h1>

          <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-muted sm:text-[15px]">
            Bước vào không gian điện ảnh riêng tư tại {brandName} — nơi hội tụ hàng ngàn tác phẩm
            điện ảnh, phim bộ đặc sắc và anime tuyển chọn với tốc độ mượt mà trên mọi thiết bị.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3">
            <Link
              href="/phimhay"
              onClick={handleEnterClick}
              onMouseEnter={warmDestination}
              onFocus={warmDestination}
              className="motion-btn motion-sweep relative inline-flex items-center justify-center gap-2.5 overflow-hidden rounded-lg bg-brand px-8 py-3.5 text-sm font-extrabold tracking-wide text-brand-fg shadow-xl shadow-brand/25 transition hover:brightness-110 active:scale-[0.98] sm:px-10 sm:text-base"
            >
              <PlayIcon width={17} height={17} />
              <span>Xem Ngay</span>
              <span aria-hidden="true">→</span>
            </Link>
            <p className="text-xs text-muted/80">
              Nhấn Xem Ngay để mở khóa kho phim cá nhân hóa của riêng bạn tại {brandName}
            </p>
          </div>
        </div>

        {/* Thanh thong tin chinh thuc ngan gon, khong so lieu gia */}
        <div className="motion-fade-up relative z-10 mt-5 inline-flex max-w-2xl items-center gap-2.5 rounded-full border border-border bg-surface/70 px-4 py-2 text-center text-[11px] font-medium text-muted backdrop-blur-md sm:text-xs">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand" />
          <span>
            Trang chủ chính thức · Xem trực tuyến mượt mà trên Mobile, PC &amp; Smart TV · Không
            chèn popup độc hại
          </span>
        </div>
      </section>

      {/* Phan gioi thieu dai va chi tiet ve website */}
      <section className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-4 sm:px-8">
        <div className="rounded-lg border border-border bg-surface/60 p-6 backdrop-blur-md sm:p-10">
          <div className="mb-8 border-b border-border pb-6 text-center sm:text-left">
            <span className="inline-block rounded-md border border-brand/30 bg-brand/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-brand">
              Không gian điện ảnh {brandName}
            </span>
            <h2 className="mt-3 text-xl font-bold text-fg sm:text-2xl">
              {brandName} — Nền tảng giải trí điện ảnh trực tuyến được kiến tạo cho người yêu phim
            </h2>
          </div>

          <div className="space-y-4 text-sm leading-7 text-muted sm:text-[15px]">
            <p>
              <strong className="font-semibold text-fg">{brandName}</strong> được xây dựng với mong
              muốn mang không khí thưởng thức phim ảnh trọn vẹn ngay tại nhà lên từng khung hình số.
              Thay vì một giao diện rối mắt đầy chi tiết thừa thãi, mọi bố cục của {brandName} đều
              được tiết chế tinh gọn với sắc tối điện ảnh dịu mắt, đường nét ánh kim thanh lịch và
              không gian hiển thị rộng thoáng nhằm tôn vinh trọn vẹn cảm xúc của từng tác phẩm.
            </p>
            <p>
              Tại <strong className="font-semibold text-fg">{brandName}</strong>, kho nội dung được
              sắp xếp khoa học theo từng dòng phim chiếu rạp, phim bộ dài tập, tác phẩm hành động
              kịch tính, tâm lý sâu lắng cho đến những bộ Anime thịnh hành theo mùa. Hệ thống gợi ý
              thông minh dựa trên gu thưởng thức riêng của mỗi thành viên giúp bạn nhanh chóng bắt
              gặp bộ phim phù hợp tâm trạng mỗi tối mà không mất thời gian tìm kiếm lạc hướng.
            </p>
            <p>
              Điểm nhấn tạo nên sự khác biệt của{" "}
              <strong className="font-semibold text-fg">{brandName}</strong> nằm ở trình phát video
              tùy biến hiện đại: tốc độ khởi tạo luồng phát nhanh, chuyển đổi độ phân giải linh hoạt
              theo băng thông thực tế, ghi nhớ chính xác từng giây xem dở trên nhiều thiết bị và hỗ
              trợ phòng xem chung để bạn cùng người thân tận hưởng những buổi công chiếu gắn kết.
            </p>
            <p>
              Dù bạn mở {brandName} trên màn hình lớn tại phòng khách, chiếc laptop khi nghỉ trưa hay
              điện thoại cá nhân trước giờ đi ngủ, toàn bộ trải nghiệm tìm kiếm, lưu danh sách yêu
              thích, theo dõi lịch chiếu và thưởng thức trọn tập phim luôn sẵn sàng chỉ sau một cú
              chạm. Hãy nhấn nút <strong className="font-semibold text-brand">Xem Ngay</strong> phía
              trên để bắt đầu hành trình điện ảnh dành riêng cho bạn.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {EXPERIENCE_PILLARS.map((item, i) => (
              <article
                key={item.code}
                style={{ animationDelay: `${i * 55}ms` }}
                className="motion-fade-up rounded-md border border-border bg-canvas/55 p-5 transition duration-200 ease-out hover:-translate-y-0.5 hover:border-brand/45 hover:bg-surface-hover/55"
              >
                <span className="text-xs font-black tracking-[0.2em] text-brand">{item.code}</span>
                <h3 className="mt-2 text-sm font-bold text-fg">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">{item.desc}</p>
              </article>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-muted">
            <span>
              © {year} {brandName}. Không gian điện ảnh trực tuyến chất lượng cao.
            </span>
            <Link
              href="/phimhay"
              onClick={handleEnterClick}
              onMouseEnter={warmDestination}
              onFocus={warmDestination}
              className="font-semibold text-brand transition hover:underline"
            >
              Truy cập kho phim {brandName} →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
