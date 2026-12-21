"use client";

import { useMemo } from "react";

import { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import { HeroVideoBackdrop } from "@/components/movie/HeroVideoBackdrop";
import { InfoIcon, PlayIcon } from "@/components/ui/icons";
import { resolveBannerVideo, resolveMobileVideoAspect } from "@/lib/banner-video";
import {
  buildFocalScaleStyle,
  buildFrameClipStyle,
  buildHeroBottomFadeBackground,
  computeMobileSplitSpacerMinHeightPct,
  MOBILE_SPLIT_BACKDROP_MASK_IMAGE,
  resolveEffectiveFadeHeightPct,
  resolveHeroImageLayoutMetrics,
  resolveHeroOverlayMetrics,
  resolveHeroViewportHeights,
} from "@/lib/hero-frame";

import type { AdItem, HeroSlideItem, SiteConfig, StudioConfig } from "../shared/admin-types";
import { toCreativeRendererAd } from "../shared/studio-defaults";

const FONT_MAP = {
  be_vietnam: 'var(--font-be-vietnam), "Segoe UI", Arial, sans-serif',
  playfair: 'var(--font-editorial), Georgia, serif',
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
} as const;

const RADIUS_MAP = { sharp: 4, cinematic: 8, pill: 12 } as const;

interface LivePreviewContentProps {
  config: StudioConfig;
  site: SiteConfig | null;
  ads: AdItem[];
  viewportWidth: number;
  isLight: boolean;
  simulateOverlays: boolean;
  showPopupSample: boolean;
  onTogglePopupSample: () => void;
  activeSlide: HeroSlideItem;
  slideList: HeroSlideItem[];
  safeSlideIdx: number;
  onSelectSlideIndex?: (index: number) => void;
}

export function LivePreviewContent({
  config,
  site,
  ads,
  viewportWidth,
  isLight,
  simulateOverlays,
  showPopupSample,
  onTogglePopupSample,
  activeSlide,
  slideList,
  safeSlideIdx,
  onSelectSlideIndex,
}: LivePreviewContentProps) {
  const isMobile = viewportWidth < 768;
  const isTablet = viewportWidth >= 768 && viewportWidth < 1024;
  const isDesktop = viewportWidth >= 1024;

  const activeVideoUrl = isMobile
    ? activeSlide.mobileVideoUrl || activeSlide.videoUrl
    : activeSlide.videoUrl;
  const showVideo =
    config.hero.displayMode !== "static" &&
    Boolean(activeVideoUrl) &&
    !(isMobile && config.hero.disableVideoOnMobile);
  const mobileVideoAspectResolved = useMemo(
    () =>
      showVideo && isMobile
        ? resolveMobileVideoAspect({
            configured: activeSlide.mobileVideoAspect,
            source: resolveBannerVideo(activeVideoUrl),
          })
        : "fill",
    [showVideo, isMobile, activeSlide.mobileVideoAspect, activeVideoUrl],
  );

  const imageLayoutMetrics = useMemo(
    () => resolveHeroImageLayoutMetrics(config.hero),
    [config.hero],
  );
  const hasMobileImageSplit =
    isMobile && !showVideo && imageLayoutMetrics.imageFrameHeightMobilePct < 98;
  const activeImageOffsetPx = showVideo
    ? 0
    : isMobile
      ? imageLayoutMetrics.imageContentOffsetMobilePx
      : imageLayoutMetrics.imageContentOffsetDesktopPx;

  const viewportHeights = useMemo(
    () => resolveHeroViewportHeights(config.hero, { hasMobileImageSplit }),
    [config.hero, hasMobileImageSplit],
  );
  const heroHeight = isMobile
    ? showVideo && mobileVideoAspectResolved === "9:16"
      ? Math.max(490, Math.min(Math.round((viewportWidth * 16) / 9), 720))
      : showVideo && mobileVideoAspectResolved === "4:5"
        ? Math.max(490, Math.round((viewportWidth * 5) / 4))
        : config.hero.lockAspectRatio === "16:9" || config.hero.lockAspectRatio === "21:9"
          ? Math.max(520, Math.round((viewportWidth * 5) / 4))
          : viewportHeights.mobilePx !== null
            ? viewportHeights.mobilePx
            : Math.max(720, Math.min(840, Math.round(viewportWidth * 1.9)))
    : config.hero.lockAspectRatio === "16:9"
      ? Math.round((viewportWidth * 9) / 16)
      : config.hero.lockAspectRatio === "21:9"
        ? Math.round((viewportWidth * 9) / 21)
        : isTablet
          ? viewportHeights.tabletPx
          : viewportHeights.desktopPx;

  const isMidnightSkin = !isLight && config.theme.uiSkinMode === "midnight_slate";
  const rawBrand = isLight ? config.theme.lightBrandColor : config.theme.brandColor;
  const activeBrand =
    isMidnightSkin && rawBrand.toLowerCase() === "#c9a45c" ? "#FFD875" : rawBrand;
  const customPageBg = !isLight ? (config.theme.pageBgColor ?? "").trim() : "";
  const customSurfaceBg = !isLight ? (config.theme.surfaceColor ?? "").trim() : "";
  const customHeroFadeBg = !isLight ? (config.theme.heroFadeColor ?? "").trim() : "";
  const customFooterBg = !isLight ? (config.theme.footerBgColor ?? "").trim() : "";
  const canvasColor = isLight
    ? "#f6f3ec"
    : /^#[0-9a-fA-F]{3,8}$/.test(customPageBg)
      ? customPageBg
      : isMidnightSkin
        ? "#191B24"
        : "#06070b";
  const surfaceColor = isLight
    ? "#ffffff"
    : /^#[0-9a-fA-F]{3,8}$/.test(customSurfaceBg)
      ? customSurfaceBg
      : isMidnightSkin
        ? "#222530"
        : "#12141c";
  const heroFadeBaseColor = isLight
    ? "#f6f3ec"
    : /^#[0-9a-fA-F]{3,8}$/.test(customHeroFadeBg)
      ? customHeroFadeBg
      : canvasColor;
  const footerPreviewBg = isLight
    ? "#efeadf"
    : /^#[0-9a-fA-F]{3,8}$/.test(customFooterBg)
      ? customFooterBg
      : isMidnightSkin
        ? "#0F1117"
        : "#262c3a";
  const inkColor = isLight ? "#1f1c17" : isMidnightSkin ? "#FFFFFF" : "#f4f0e8";
  const mutedColor = isLight ? "#6b6457" : isMidnightSkin ? "#A6ACBE" : "#9a968c";
  const borderColor = isLight ? "rgba(31,28,23,0.14)" : isMidnightSkin ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.1)";
  const radiusPx = RADIUS_MAP[config.theme.borderRadiusPreset] ?? 8;
  const fontFamily = FONT_MAP[config.theme.fontPreset] ?? FONT_MAP.be_vietnam;

  const matchingAds = useMemo(() => {
    const dev = isMobile ? "mobile" : "desktop";
    return ads.filter((a) => a.isActive && (a.deviceTarget === "all" || a.deviceTarget === dev));
  }, [ads, isMobile]);

  const adById = useMemo(() => new Map(ads.map((a) => [a.id, a])), [ads]);

  const catfishAd = matchingAds.find((a) => a.placement === "catfish_bottom");
  const floatingAd = matchingAds.find((a) => a.placement === "floating_corner");
  const skinAd = matchingAds.find((a) => a.placement === "skin_takeover");
  const popupAd =
    matchingAds.find((a) => a.placement === "popup_overlay") ??
    matchingAds.find((a) => a.placement === "interstitial");

  const sortedSections = useMemo(
    () => [...config.sections].filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [config.sections],
  );

  const heroBgUrl =
    (isMobile && activeSlide.mobileMediaUrl ? activeSlide.mobileMediaUrl : activeSlide.desktopMediaUrl) ||
    activeSlide.desktopMediaUrl ||
    activeSlide.mobileMediaUrl;
  const gridCols = isMobile ? config.theme.gridColumnsMobile : config.theme.gridColumnsDesktop;

  const imageFocalX = isMobile ? (activeSlide.mobileFocalX ?? 50) : activeSlide.focalX;
  const imageFocalY = isMobile ? (activeSlide.mobileFocalY ?? 50) : activeSlide.focalY;
  const imageScale = isMobile ? (activeSlide.mobileMediaScale ?? 100) : (activeSlide.mediaScale ?? 100);
  const imageCrop = isMobile ? activeSlide.mobileImageCrop : activeSlide.imageCrop;

  const videoFocalX = isMobile ? (activeSlide.mobileVideoFocalX ?? 50) : (activeSlide.videoFocalX ?? 50);
  const videoFocalY = isMobile ? (activeSlide.mobileVideoFocalY ?? 50) : (activeSlide.videoFocalY ?? 50);
  const videoScale = isMobile ? (activeSlide.mobileVideoScale ?? 100) : (activeSlide.videoScale ?? 100);
  const videoCrop = isMobile ? activeSlide.mobileVideoCrop : activeSlide.videoCrop;

  const activeFocalX = showVideo ? videoFocalX : imageFocalX;
  const activeFocalY = showVideo ? videoFocalY : imageFocalY;

  const overlayMetrics = useMemo(
    () => resolveHeroOverlayMetrics(config.hero, { isVideo: showVideo, isMobile }),
    [config.hero, isMobile, showVideo],
  );
  const imageClipStyle = useMemo(() => buildFrameClipStyle(imageCrop), [imageCrop]);
  const imageFocalStyle = useMemo(
    () => buildFocalScaleStyle(imageFocalX, imageFocalY, imageScale),
    [imageFocalX, imageFocalY, imageScale],
  );
  const fadeAlpha = Math.max(0, Math.min(100, overlayMetrics.overlayOpacityPct)) / 100;
  const scrimAlpha = Math.max(0, Math.min(100, overlayMetrics.scrimOpacityPct)) / 100;
  const veilAlpha = Math.max(0, Math.min(100, overlayMetrics.veilOpacityPct)) / 100;
  const effectiveFadePct = useMemo(
    () =>
      Math.max(
        resolveEffectiveFadeHeightPct(0),
        Math.min(100, overlayMetrics.fadeHeightPct),
      ),
    [overlayMetrics.fadeHeightPct],
  );
  const edgeVeilStyle = useMemo(
    () => ({
      background: `linear-gradient(180deg, color-mix(in srgb, ${heroFadeBaseColor} 70%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 18%, transparent) 5%, transparent 11%), linear-gradient(90deg, color-mix(in srgb, ${heroFadeBaseColor} 72%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 20%, transparent) 5%, transparent 11%), linear-gradient(270deg, color-mix(in srgb, ${heroFadeBaseColor} 72%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 20%, transparent) 5%, transparent 11%)`,
      opacity: veilAlpha,
    }),
    [heroFadeBaseColor, veilAlpha],
  );
  const atmosphereStyle = useMemo(() => {
    let background: string;
    if (showVideo && isMobile) {
      background = `linear-gradient(180deg, transparent 58%, color-mix(in srgb, ${heroFadeBaseColor} 70%, transparent) 84%, ${heroFadeBaseColor} 100%)`;
    } else if (showVideo) {
      background = `radial-gradient(ellipse 60% 56% at 0% 100%, color-mix(in srgb, ${heroFadeBaseColor} 82%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 46%, transparent) 42%, transparent 76%), linear-gradient(90deg, color-mix(in srgb, ${heroFadeBaseColor} 68%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 30%, transparent) 22%, transparent 42%)`;
    } else if (isMobile && hasMobileImageSplit) {
      background = `linear-gradient(180deg, color-mix(in srgb, ${heroFadeBaseColor} 24%, transparent) 0%, transparent 16%, transparent 62%, color-mix(in srgb, ${heroFadeBaseColor} 55%, transparent) 84%, ${heroFadeBaseColor} 100%)`;
    } else if (isMobile) {
      background = `linear-gradient(180deg, color-mix(in srgb, ${heroFadeBaseColor} 30%, transparent) 0%, transparent 14%, transparent 52%, color-mix(in srgb, ${heroFadeBaseColor} 72%, transparent) 68%, color-mix(in srgb, ${heroFadeBaseColor} 95%, transparent) 86%, ${heroFadeBaseColor} 100%)`;
    } else {
      background = `linear-gradient(180deg, color-mix(in srgb, ${heroFadeBaseColor} 55%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 15%, transparent) 18%, transparent 35%), radial-gradient(ellipse at 65% 40%, transparent 40%, color-mix(in srgb, ${heroFadeBaseColor} 55%, transparent) 100%), linear-gradient(90deg, color-mix(in srgb, ${heroFadeBaseColor} 95%, transparent) 0%, color-mix(in srgb, ${heroFadeBaseColor} 72%, transparent) 28%, color-mix(in srgb, ${heroFadeBaseColor} 28%, transparent) 52%, transparent 75%), linear-gradient(color-mix(in srgb, ${heroFadeBaseColor} 18%, transparent), color-mix(in srgb, ${heroFadeBaseColor} 18%, transparent))`;
    }
    return {
      background,
      opacity: scrimAlpha,
    };
  }, [heroFadeBaseColor, isMobile, hasMobileImageSplit, scrimAlpha, showVideo]);
  const bottomFadeStyle = useMemo(() => {
    const seamAlpha = Math.max(0, Math.min(100, overlayMetrics.mobileSeamFadeOpacityPct)) / 100;
    const seamHeightPct = Math.max(4, Math.min(40, overlayMetrics.mobileSeamFadeHeightPct));
    return {
      background: buildHeroBottomFadeBackground({
        baseColor: heroFadeBaseColor,
        scrimAlpha: fadeAlpha,
        fadeHeightPct: effectiveFadePct,
        hasMobileImageSplit,
        isMidnightSkin,
        seamAlpha,
        seamHeightPct,
      }),
    };
  }, [
    effectiveFadePct,
    fadeAlpha,
    hasMobileImageSplit,
    heroFadeBaseColor,
    isMidnightSkin,
    overlayMetrics.mobileSeamFadeHeightPct,
    overlayMetrics.mobileSeamFadeOpacityPct,
  ]);
  const backdropMaskStyle = useMemo(
    () =>
      hasMobileImageSplit
        ? {
            height: `${imageLayoutMetrics.imageFrameHeightMobilePct}%`,
            bottom: "auto",
            WebkitMaskImage: MOBILE_SPLIT_BACKDROP_MASK_IMAGE,
            maskImage: MOBILE_SPLIT_BACKDROP_MASK_IMAGE,
          }
        : undefined,
    [hasMobileImageSplit, imageLayoutMetrics.imageFrameHeightMobilePct],
  );

  return (
    <div style={{ backgroundColor: canvasColor, color: inkColor, fontFamily }} className="relative min-h-[560px] pb-10">
      {simulateOverlays && isDesktop && skinAd && (
        <div className="pointer-events-none fixed inset-y-0 left-0 right-0 z-20 flex justify-between opacity-75">
          <div className="flex w-20 items-center justify-center border-r border-amber-400/40 bg-amber-500/15 text-[11px] font-bold text-amber-300">SKIN TRÁI</div>
          <div className="flex w-20 items-center justify-center border-l border-amber-400/40 bg-amber-500/15 text-[11px] font-bold text-amber-300">SKIN PHẢI</div>
        </div>
      )}

      {site?.headerAnnouncementEnabled && site.headerAnnouncementText && (
        <div style={{ backgroundColor: surfaceColor, borderColor: activeBrand }} className="border-b px-4 py-1.5 text-center text-xs font-semibold">
          {site.headerAnnouncementText}
        </div>
      )}

      <div style={{ borderColor, backgroundColor: surfaceColor }} className="flex items-center justify-between gap-4 border-b px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span style={{ backgroundColor: activeBrand, borderRadius: `${Math.min(10, radiusPx)}px` }} className="grid size-8 place-items-center overflow-hidden text-xs font-black text-black">
            {site?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={site.logoUrl} alt="" className="size-full object-cover" />
            ) : "VP"}
          </span>
          <span className="text-sm font-extrabold uppercase tracking-wider">{site?.siteName || "VuaPhim"}</span>
        </div>
        {viewportWidth >= 640 ? (
          <div style={{ borderColor, backgroundColor: canvasColor, borderRadius: `${radiusPx}px` }} className="flex max-w-md flex-1 items-center border px-3 py-1.5 text-xs">
            <span style={{ color: mutedColor }} className="truncate">{config.navFooter.searchPlaceholder}</span>
          </div>
        ) : (
          <span className="rounded border px-2 py-1 text-[11px]" style={{ borderColor }}>☰ Menu</span>
        )}
        {viewportWidth >= 768 && (
          <div className="flex items-center gap-3 text-xs font-semibold" style={{ color: mutedColor }}>
            <span>Kho phim</span>
            {!config.navFooter.hideTvLink && <span>Truyền hình</span>}
            {!config.navFooter.hideWatchRoomLink && <span>Xem Chung</span>}
          </div>
        )}
      </div>

      <div style={{ height: `${heroHeight}px`, backgroundColor: canvasColor }} className="relative w-full overflow-hidden">
        <div className="pointer-events-none absolute inset-0" style={backdropMaskStyle}>
          <div className="pointer-events-none absolute inset-0">
            {showVideo ? (
              <HeroVideoBackdrop
                videoUrl={activeVideoUrl}
                posterUrl={heroBgUrl}
                alt={activeSlide.title}
                focalX={videoFocalX}
                focalY={videoFocalY}
                mediaScale={videoScale}
                crop={videoCrop}
                posterFocalX={imageFocalX}
                posterFocalY={imageFocalY}
                posterScale={imageScale}
                posterCrop={imageCrop}
                autoplay={config.hero.autoplay}
                muted={config.hero.mutedByDefault}
                loop={config.hero.loop}
                isMobile={isMobile}
                mobileAspect={activeSlide.mobileVideoAspect}
                mediaClassName="size-full object-cover"
              />
            ) : heroBgUrl ? (
              <div className="pointer-events-none absolute inset-0 overflow-hidden" style={imageClipStyle}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={heroBgUrl}
                  alt={activeSlide.title}
                  className="absolute inset-0 size-full object-cover"
                  style={imageFocalStyle}
                />
              </div>
            ) : (
              <div className="absolute inset-0" style={{ background: `radial-gradient(circle at ${activeFocalX}% ${activeFocalY}%, ${activeBrand}40, ${canvasColor} 78%)` }} />
            )}
          </div>
          {isMidnightSkin && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: "radial-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 0)",
                backgroundSize: "4px 4px",
              }}
            />
          )}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={edgeVeilStyle} />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={atmosphereStyle} />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={bottomFadeStyle} />
        </div>

        {simulateOverlays && (
          <>
            <div className={`pointer-events-none absolute border-2 border-dashed border-cyan-400/80 bg-cyan-400/5 ${isMobile ? "inset-x-4 bottom-16 top-10" : "inset-x-10 bottom-10 top-12"}`}>
              <span className="bg-cyan-500 px-1.5 py-0.5 text-[10px] font-bold text-black">Vùng an toàn (Safe-Zone)</span>
            </div>
            <span style={{ left: `${activeFocalX}%`, top: `${activeFocalY}%` }} className="pointer-events-none absolute -ml-2.5 -mt-2.5 size-5 rounded-full border-2 border-amber-400 bg-amber-400/30 shadow" />
          </>
        )}

        <div className={`relative z-10 flex h-full flex-col justify-end p-4 ${hasMobileImageSplit ? "pb-7" : "pb-5"} sm:p-10`}>
          {hasMobileImageSplit && (
            <div
              aria-hidden="true"
              style={{
                minHeight: `${computeMobileSplitSpacerMinHeightPct(imageLayoutMetrics.imageFrameHeightMobilePct)}%`,
              }}
              className="pointer-events-none w-full flex-1 sm:hidden"
            />
          )}
          <div
            style={
              activeImageOffsetPx !== 0
                ? { transform: `translate3d(0, ${activeImageOffsetPx}px, 0)` }
                : undefined
            }
          >
            {activeSlide.titleLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={activeSlide.titleLogoUrl} alt={activeSlide.title} className="mb-3 max-h-24 w-auto max-w-[320px] object-contain object-left" />
            ) : (
              <h2 style={{ fontSize: `${isMobile ? config.hero.titleSizeMobilePx : config.hero.titleSizeDesktopPx}px` }} className="max-w-2xl font-extrabold leading-tight tracking-tight">
                {activeSlide.title || "Tiêu đề phim Hero"}
              </h2>
            )}
            {activeSlide.subtitle && <p style={{ color: activeBrand }} className="mt-1.5 max-w-xl text-sm font-semibold">{activeSlide.subtitle}</p>}
            {activeSlide.description && (
              <p className="mt-1 line-clamp-2 max-w-xl text-xs opacity-80">{activeSlide.description}</p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-gradient-to-br from-sky-400 via-blue-500 to-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_rgba(37,99,235,0.45)]">
                <PlayIcon width={16} height={16} />{config.hero.watchNowLabel || "Xem ngay"}
              </span>
              <span style={{ borderColor, backgroundColor: surfaceColor, borderRadius: `${radiusPx}px` }} className="inline-flex items-center gap-2 border px-4 py-2.5 text-sm font-semibold">
                <InfoIcon width={16} height={16} />{config.hero.detailLabel || "Chi tiết"}
              </span>
            </div>
            {slideList.length > 1 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {slideList.map((s, idx) => (
                  <button key={s.id} type="button" onClick={() => onSelectSlideIndex?.(idx)} style={{ backgroundColor: idx === safeSlideIdx ? activeBrand : surfaceColor, borderColor }} className="h-2 w-7 rounded-full border transition" aria-label={`Xem slide ${idx + 1}`} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-7 px-6 py-6">
        {sortedSections.map((section) => {
          if (section.type === "ad_row") {
            const ad = section.adId ? adById.get(section.adId) : undefined;

            return (
              <div key={section.id} style={{ borderColor, borderRadius: `${radiusPx}px`, backgroundColor: surfaceColor }} className="border p-3">
                <p style={{ color: mutedColor }} className="mb-2 text-[11px] font-bold uppercase">QC xen kẽ: {section.title}</p>
                {ad ? <CreativeRenderer ad={toCreativeRendererAd(ad)} isMobile={isMobile} compact onClick={() => undefined} /> : (
                  <div className="rounded-lg border border-dashed border-amber-400/50 py-5 text-center text-xs text-amber-300">Chưa gắn chiến dịch quảng cáo (`adId`).</div>
                )}
              </div>
            );
          }
          const cardAspect = config.theme.cardStyle === "portrait" || (config.theme.cardStyle === "auto" && section.variant !== "landscape") ? "aspect-[2/3]" : "aspect-video";
          const cardCount = section.type === "spotlight" ? (isMobile ? 1 : 2) : gridCols;

          return (
            <div key={section.id} className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span style={{ backgroundColor: activeBrand }} className="h-4 w-1 rounded-full" />
                  <h3 className="text-base font-bold">{section.title}</h3>
                  {config.theme.enableHoverPreview && <span style={{ color: mutedColor }} className="text-[11px]">(Hover ON)</span>}
                </div>
                <span style={{ color: mutedColor }} className="text-xs">{section.sourceType || section.type} · {section.limit}</span>
              </div>
              <div style={{ gridTemplateColumns: `repeat(${Math.max(1, cardCount)}, minmax(0, 1fr))` }} className="grid gap-3">
                {Array.from({ length: cardCount }).map((_, idx) => (
                  <div key={idx} style={{ borderRadius: `${radiusPx}px`, borderColor, backgroundColor: surfaceColor }} className={`relative overflow-hidden border ${section.type === "categories" ? "h-20 p-3" : section.type === "spotlight" ? "aspect-video p-3" : cardAspect}`}>
                    {section.numbered && <span style={{ color: activeBrand }} className="absolute bottom-1 left-2 text-2xl font-black opacity-85">{idx + 1}</span>}
                    {section.type === "continue_watching" && <span style={{ backgroundColor: activeBrand }} className="absolute inset-x-0 bottom-0 h-1" />}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <footer style={{ borderColor, backgroundColor: footerPreviewBg, color: mutedColor }} className="mt-6 border-t px-6 py-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{config.navFooter.footerText || site?.footerText}</span>
          <span>{config.navFooter.footerDisclaimer}</span>
        </div>
      </footer>

      {simulateOverlays && floatingAd && (
        <div className="absolute bottom-20 right-4 z-30 w-56 shadow-2xl">
          <CreativeRenderer ad={toCreativeRendererAd(floatingAd)} isMobile={isMobile} compact onClick={() => undefined} />
        </div>
      )}
      {simulateOverlays && catfishAd && (
        <div className="sticky bottom-0 z-30 flex justify-center bg-black/40 p-2 backdrop-blur-xs">
          <CreativeRenderer ad={toCreativeRendererAd(catfishAd)} isMobile={isMobile} compact onClick={() => undefined} />
        </div>
      )}
      {simulateOverlays && popupAd && (
        <div className="sticky bottom-2 left-4 z-40 inline-flex">
          <button type="button" onClick={onTogglePopupSample} className="rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold text-black shadow-lg">
            {showPopupSample ? "Ẩn Popup / Interstitial" : "Xem thử Popup / Interstitial"}
          </button>
        </div>
      )}
      {simulateOverlays && showPopupSample && popupAd && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/75 p-6">
          <div className="max-w-md space-y-2">
            <CreativeRenderer ad={toCreativeRendererAd(popupAd)} isMobile={isMobile} onClick={() => undefined} />
            <button type="button" onClick={onTogglePopupSample} className="w-full rounded-full bg-surface py-1.5 text-xs font-bold text-fg">Đóng xem thử</button>
          </div>
        </div>
      )}
      {site?.maintenanceMode && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-black/80 p-6 text-center backdrop-blur-sm">
          <div style={{ backgroundColor: surfaceColor, borderColor: activeBrand }} className="max-w-sm rounded-2xl border p-5 shadow-2xl">
            <p style={{ color: activeBrand }} className="text-xs font-bold uppercase">Chế độ bảo trì đang bật</p>
            <p className="mt-2 text-sm">{site.maintenanceMessage}</p>
          </div>
        </div>
      )}
    </div>
  );
}
