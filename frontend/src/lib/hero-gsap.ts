"use client";

type GsapInstance = typeof import("gsap").gsap;

let gsapPromise: Promise<GsapInstance> | null = null;
let cachedGsap: GsapInstance | null = null;

async function loadGsap(): Promise<GsapInstance> {
  if (cachedGsap) return cachedGsap;
  if (!gsapPromise) {
    gsapPromise = import("gsap").then((mod) => {
      cachedGsap = mod.gsap ?? mod.default;
      return cachedGsap;
    });
  }
  return gsapPromise;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface HeroImageVideoShiftOptions {
  sectionEl?: HTMLElement | null;
  contentEl: HTMLElement | null;
  inactiveContentEl?: HTMLElement | null;
  backdropEl: HTMLElement | null;
  isVideoPlaying: boolean;
  isMobile: boolean;
  mobileImageHeightPct: number;
  contentOffsetPx: number;
  animate: boolean;
  fromOffsetPx?: number;
  fromBackdropHeightPct?: number;
  fromSectionHeightPx?: number;
  fromContentRelTopPx?: number;
}

/**
 * Chuyen muot vi tri khoi chu/nut, chieu cao khung Hero & khung anh Mobile giua che do Anh va che do Video.
 * Ho tro FLIP deltaY thuc te, cleanup tween va prefers-reduced-motion cho ca 4 Hero (Chinh, Anime, Phim Ngan, VuaPhimX).
 */
export function animateHeroImageVideoShift(opts: HeroImageVideoShiftOptions): () => void {
  const {
    sectionEl,
    contentEl,
    inactiveContentEl,
    backdropEl,
    isVideoPlaying,
    isMobile,
    mobileImageHeightPct,
    contentOffsetPx,
    animate,
    fromOffsetPx,
    fromBackdropHeightPct,
    fromSectionHeightPx,
    fromContentRelTopPx,
  } = opts;

  if (inactiveContentEl) {
    if (cachedGsap) cachedGsap.killTweensOf(inactiveContentEl);
    inactiveContentEl.style.transform = "";
  }

  if (typeof window === "undefined") return () => {};

  const targetY = isVideoPlaying ? 0 : contentOffsetPx;

  if (!animate || prefersReducedMotion()) {
    if (cachedGsap) {
      if (sectionEl) cachedGsap.killTweensOf(sectionEl);
      if (contentEl) cachedGsap.killTweensOf(contentEl);
      if (backdropEl) cachedGsap.killTweensOf(backdropEl);
    }
    if (sectionEl) {
      sectionEl.style.height = "";
    }
    if (contentEl) {
      contentEl.style.transform = targetY !== 0 ? `translate3d(0, ${targetY}px, 0)` : "";
    }
    if (backdropEl) {
      backdropEl.style.clipPath = "";
      backdropEl.style.height = "";
    }
    if (!prefersReducedMotion()) {
      void loadGsap();
    }
    return () => {};
  }

  if (cachedGsap) {
    if (sectionEl) cachedGsap.killTweensOf(sectionEl);
    if (contentEl) cachedGsap.killTweensOf(contentEl);
    if (backdropEl) cachedGsap.killTweensOf(backdropEl);
  }

  // Tam tra inline style ve trang thai dich de do chieu cao tu nhien moi truoc khi khoa Frame 0.
  if (sectionEl) {
    sectionEl.style.height = "";
  }
  if (contentEl) {
    contentEl.style.transform = targetY !== 0 ? `translate3d(0, ${targetY}px, 0)` : "";
  }

  const targetSectionHeightPx = sectionEl ? sectionEl.getBoundingClientRect().height : 0;
  const shouldAnimateSectionHeight =
    Boolean(sectionEl) &&
    typeof fromSectionHeightPx === "number" &&
    Number.isFinite(fromSectionHeightPx) &&
    fromSectionHeightPx > 0 &&
    targetSectionHeightPx > 0 &&
    Math.abs(fromSectionHeightPx - targetSectionHeightPx) > 1;

  if (shouldAnimateSectionHeight && sectionEl) {
    sectionEl.style.height = `${fromSectionHeightPx}px`;
  }

  let startY = fromOffsetPx ?? (isVideoPlaying ? contentOffsetPx : 0);
  if (
    sectionEl &&
    contentEl &&
    typeof fromContentRelTopPx === "number" &&
    Number.isFinite(fromContentRelTopPx)
  ) {
    const startSectionRect = sectionEl.getBoundingClientRect();
    const startContentRect = contentEl.getBoundingClientRect();
    const startLayoutRelTopPx = startContentRect.top - startSectionRect.top;
    // Bu chenh lech FLIP giua vi tri cu va vi tri bo cuc Frame-0 de chu/nut/dock khong bi nhay dot ngot.
    startY = targetY + (fromContentRelTopPx - startLayoutRelTopPx);
  }

  const shouldShiftContent = Boolean(contentEl && Math.abs(startY - targetY) > 0.5);
  const shouldAnimateBackdrop = isMobile && mobileImageHeightPct < 98 && Boolean(backdropEl);
  const fromPct = fromBackdropHeightPct ?? (isVideoPlaying ? mobileImageHeightPct : 100);
  const toPct = isVideoPlaying ? 100 : mobileImageHeightPct;
  const startBottomPct = Math.max(0, Math.min(100, 100 - fromPct));
  const endBottomPct = Math.max(0, Math.min(100, 100 - toPct));
  const startClip = `inset(0px 0px ${startBottomPct}% 0px)`;
  const endClip = `inset(0px 0px ${endBottomPct}% 0px)`;

  // Khoa trang thai dau truoc frame render ke tiep de khong bi chop giat (dung clipPath tranh layout thrashing).
  if (contentEl) {
    contentEl.style.transform =
      startY !== 0 ? `translate3d(0, ${startY}px, 0)` : "";
  }
  if (shouldAnimateBackdrop && backdropEl) {
    backdropEl.style.height = isVideoPlaying ? "" : "100%";
    backdropEl.style.clipPath = startClip;
  } else if (backdropEl) {
    backdropEl.style.clipPath = "";
    backdropEl.style.height = "";
  }

  let cancelled = false;
  const activeTweens: Array<{ kill: () => void }> = [];

  const runTweens = (gsap: GsapInstance) => {
    if (cancelled) return;
    if (shouldAnimateSectionHeight && sectionEl) {
      gsap.killTweensOf(sectionEl);
      activeTweens.push(
        gsap.fromTo(
          sectionEl,
          { height: fromSectionHeightPx },
          {
            height: targetSectionHeightPx,
            duration: 0.56,
            ease: "power3.out",
            clearProps: "height",
          },
        ),
      );
    }

    if (contentEl) {
      gsap.killTweensOf(contentEl);
      if (shouldShiftContent) {
        activeTweens.push(
          gsap.fromTo(
            contentEl,
            { y: startY },
            {
              y: targetY,
              duration: 0.56,
              ease: "power3.out",
              onComplete: () => {
                if (targetY === 0) contentEl.style.transform = "";
              },
            },
          ),
        );
      } else {
        contentEl.style.transform = targetY !== 0 ? `translate3d(0, ${targetY}px, 0)` : "";
      }
    }

    if (shouldAnimateBackdrop && backdropEl) {
      gsap.killTweensOf(backdropEl);
      activeTweens.push(
        gsap.fromTo(
          backdropEl,
          { clipPath: startClip },
          {
            clipPath: endClip,
            duration: 0.56,
            ease: "power3.out",
            clearProps: isVideoPlaying ? "clipPath" : "clipPath,height",
          },
        ),
      );
    }
  };

  if (cachedGsap) {
    runTweens(cachedGsap);
  } else {
    void loadGsap().then(runTweens);
  }

  return () => {
    cancelled = true;
    for (const tween of activeTweens) {
      tween.kill();
    }
    // Phuc hoi inline style neu cleanup chay truoc khi loadGsap() hoan tat hoac bi huy giua chung.
    if (sectionEl) {
      sectionEl.style.height = "";
    }
    if (contentEl) {
      contentEl.style.transform = targetY !== 0 ? `translate3d(0, ${targetY}px, 0)` : "";
    }
    if (backdropEl) {
      backdropEl.style.clipPath = "";
      backdropEl.style.height = "";
    }
  };
}
