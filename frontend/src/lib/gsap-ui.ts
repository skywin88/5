"use client";

type GsapInstance = typeof import("gsap").gsap;
type FlipPlugin = typeof import("gsap/Flip").Flip;

export type BxhFlipState = ReturnType<FlipPlugin["getState"]> | null;

let gsapPromise: Promise<GsapInstance> | null = null;
let cachedGsap: GsapInstance | null = null;
let flipPromise: Promise<FlipPlugin | null> | null = null;
let cachedFlip: FlipPlugin | null = null;
let flipRegistered = false;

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

async function loadGsapWithFlip(): Promise<{ gsap: GsapInstance; Flip: FlipPlugin | null }> {
  const gsap = await loadGsap();
  if (cachedFlip) return { gsap, Flip: cachedFlip };
  if (!flipPromise) {
    flipPromise = import("gsap/Flip")
      .then((mod) => {
        const plugin = mod.Flip ?? mod.default;
        if (!flipRegistered && plugin) {
          gsap.registerPlugin(plugin);
          flipRegistered = true;
        }
        cachedFlip = plugin;
        return plugin;
      })
      .catch(() => null);
  }
  const Flip = await flipPromise;
  return { gsap, Flip };
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Hieu ung chu Hero Banner truot muot tu trai sang phai bang GPU transform + opacity (khong dung clipPath).
 * An toan voi SSR va prefers-reduced-motion.
 */
export function animateHeroTextLeftToRight(container: HTMLElement | null): () => void {
  if (typeof window === "undefined" || !container) return () => {};

  const rawTargets = container.querySelectorAll<HTMLElement>("[data-hero-gsap-text]");
  const targets =
    rawTargets.length > 0
      ? Array.from(rawTargets)
      : (Array.from(container.children) as HTMLElement[]);

  if (targets.length === 0) return () => {};

  if (prefersReducedMotion()) {
    for (const el of targets) {
      el.style.opacity = "";
      el.style.transform = "";
      el.style.visibility = "";
    }
    return () => {};
  }

  let cancelled = false;
  let ctx: { revert: () => void } | null = null;

  void loadGsap().then((gsap) => {
    if (cancelled) return;
    gsap.killTweensOf(targets);
    ctx = gsap.context(() => {
      gsap.fromTo(
        targets,
        {
          x: -24,
          autoAlpha: 0,
        },
        {
          x: 0,
          autoAlpha: 1,
          stagger: 0.06,
          duration: 0.5,
          ease: "power3.out",
          clearProps: "transform,opacity,visibility",
        },
      );
    }, container);
  });

  return () => {
    cancelled = true;
    ctx?.revert();
  };
}

/**
 * Hieu ung mo hop thoai / panel Tim kiem nhanh muot voi do nay nhe.
 */
export function animateSearchReveal(container: HTMLElement | null): () => void {
  if (typeof window === "undefined" || !container) return () => {};

  if (prefersReducedMotion()) {
    container.style.opacity = "";
    container.style.transform = "";
    container.style.visibility = "";
    return () => {};
  }

  let cancelled = false;
  let ctx: { revert: () => void } | null = null;

  void loadGsap().then((gsap) => {
    if (cancelled) return;
    gsap.killTweensOf(container);
    ctx = gsap.context(() => {
      gsap.fromTo(
        container,
        {
          y: -10,
          scale: 0.97,
          autoAlpha: 0,
        },
        {
          y: 0,
          scale: 1,
          autoAlpha: 1,
          duration: 0.26,
          ease: "back.out(1.45)",
          clearProps: "transform,opacity,visibility",
        },
      );
    }, container);
  });

  return () => {
    cancelled = true;
    ctx?.revert();
  };
}

/**
 * Hieu ung GSAP khi mount hoac focus thanh tim kiem (pill spring + icon kinh lup xoay nay).
 */
export function animateSearchBarFocusOrMount(
  barEl: HTMLElement | null,
  opts?: { focused?: boolean },
): () => void {
  if (typeof window === "undefined" || !barEl) return () => {};

  const iconEl = barEl.querySelector<HTMLElement>("[data-search-icon]");

  if (prefersReducedMotion()) {
    barEl.style.opacity = "";
    barEl.style.transform = "";
    if (iconEl) {
      iconEl.style.opacity = "";
      iconEl.style.transform = "";
    }
    return () => {};
  }

  let cancelled = false;
  let ctx: { revert: () => void } | null = null;

  void loadGsap().then((gsap) => {
    if (cancelled) return;
    const targets = iconEl ? [barEl, iconEl] : [barEl];
    gsap.killTweensOf(targets);

    ctx = gsap.context(() => {
      if (opts?.focused) {
        gsap.fromTo(
          barEl,
          { scale: 0.992 },
          {
            scale: 1.014,
            duration: 0.18,
            yoyo: true,
            repeat: 1,
            ease: "power2.out",
            clearProps: "transform",
          },
        );
        if (iconEl) {
          gsap.fromTo(
            iconEl,
            { rotate: 0, scale: 1 },
            {
              rotate: -16,
              scale: 1.2,
              duration: 0.2,
              yoyo: true,
              repeat: 1,
              ease: "power2.out",
              clearProps: "transform",
            },
          );
        }
      } else {
        gsap.fromTo(
          barEl,
          { y: -8, scale: 0.97, autoAlpha: 0 },
          {
            y: 0,
            scale: 1,
            autoAlpha: 1,
            duration: 0.36,
            ease: "back.out(1.45)",
            clearProps: "transform,opacity,visibility",
          },
        );
        if (iconEl) {
          gsap.fromTo(
            iconEl,
            { rotate: -24, scale: 0.72, autoAlpha: 0 },
            {
              rotate: 0,
              scale: 1,
              autoAlpha: 1,
              duration: 0.42,
              delay: 0.06,
              ease: "back.out(1.85)",
              clearProps: "transform,opacity,visibility",
            },
          );
        }
      }
    }, barEl);
  });

  return () => {
    cancelled = true;
    ctx?.revert();
  };
}

/**
 * Hieu ung mo dropdown tim kiem kem stagger tung muc goi y `.search-stagger-item`.
 */
export function animateSearchDropdown(dropdownEl: HTMLElement | null): () => void {
  if (typeof window === "undefined" || !dropdownEl) return () => {};

  const items = Array.from(dropdownEl.querySelectorAll<HTMLElement>(".search-stagger-item"));

  if (prefersReducedMotion()) {
    dropdownEl.style.opacity = "";
    dropdownEl.style.transform = "";
    for (const item of items) {
      item.style.opacity = "";
      item.style.transform = "";
    }
    return () => {};
  }

  let cancelled = false;
  let ctx: { revert: () => void } | null = null;

  void loadGsap().then((gsap) => {
    if (cancelled) return;
    gsap.killTweensOf(dropdownEl);
    if (items.length > 0) gsap.killTweensOf(items);

    ctx = gsap.context(() => {
      gsap.fromTo(
        dropdownEl,
        { y: -10, scale: 0.975, autoAlpha: 0 },
        {
          y: 0,
          scale: 1,
          autoAlpha: 1,
          duration: 0.28,
          ease: "back.out(1.4)",
          clearProps: "transform,opacity,visibility",
        },
      );

      if (items.length > 0) {
        gsap.fromTo(
          items,
          { y: 8, autoAlpha: 0 },
          {
            y: 0,
            autoAlpha: 1,
            duration: 0.24,
            delay: 0.04,
            stagger: { each: 0.025, from: "start" },
            ease: "power2.out",
            clearProps: "transform,opacity,visibility",
          },
        );
      }
    }, dropdownEl);
  });

  return () => {
    cancelled = true;
    ctx?.revert();
  };
}

/** Chup trang thai vi tri podium truoc khi doi bo loc BXH (KHONG cham vao MovieCard). */
export function captureBxhFlipState(container: HTMLElement | null): BxhFlipState {
  if (typeof window === "undefined" || !container || prefersReducedMotion()) return null;
  if (!cachedFlip) {
    void loadGsapWithFlip();
    return null;
  }
  const podiumNodes = container.querySelectorAll<HTMLElement>("[data-gsap-flip-id]");
  if (podiumNodes.length === 0) return null;
  try {
    return cachedFlip.getState(podiumNodes);
  } catch {
    return null;
  }
}

/**
 * Hieu ung trang BXH Xu huong:
 * - Tieu de truot trai sang phai ([data-gsap-bxh-title])
 * - Dem so tang dan ([data-gsap-count])
 * - Podium Top 3 stagger muot & Flip khi doi bo loc ([data-gsap-bxh-podium])
 * Tuyet doi KHONG animate phan tu MovieCard.
 */
export function animateBxhView(
  container: HTMLElement | null,
  previousFlipState?: BxhFlipState,
): () => void {
  if (typeof window === "undefined" || !container) return () => {};

  const titles = Array.from(container.querySelectorAll<HTMLElement>("[data-gsap-bxh-title]"));
  const counters = Array.from(container.querySelectorAll<HTMLElement>("[data-gsap-count]"));
  const podiums = Array.from(container.querySelectorAll<HTMLElement>("[data-gsap-bxh-podium]"));

  const fmt = new Intl.NumberFormat("vi-VN");

  if (prefersReducedMotion()) {
    for (const el of counters) {
      const target = Number(el.dataset.gsapCount);
      if (Number.isFinite(target)) {
        const prefix = el.dataset.gsapPrefix ?? "";
        const suffix = el.dataset.gsapSuffix ?? "";
        el.textContent = `${prefix}${fmt.format(Math.round(target))}${suffix}`;
      }
    }
    for (const el of [...titles, ...podiums]) {
      el.style.opacity = "";
      el.style.transform = "";
      el.style.visibility = "";
    }
    return () => {};
  }

  let cancelled = false;
  let ctx: { revert: () => void } | null = null;

  void loadGsapWithFlip().then(({ gsap, Flip }) => {
    if (cancelled) return;
    ctx = gsap.context(() => {
      if (titles.length > 0) {
        gsap.fromTo(
          titles,
          { x: -18, autoAlpha: 0 },
          {
            x: 0,
            autoAlpha: 1,
            duration: 0.46,
            stagger: 0.05,
            ease: "power3.out",
            clearProps: "transform,opacity,visibility",
          },
        );
      }

      if (previousFlipState && Flip) {
        const flipNodes = container.querySelectorAll<HTMLElement>("[data-gsap-flip-id]");
        if (flipNodes.length > 0) {
          try {
            Flip.from(previousFlipState, {
              targets: flipNodes,
              duration: 0.42,
              ease: "power2.out",
              stagger: 0.04,
              absolute: false,
              simple: true,
            });
          } catch {
            // Bo qua neu DOM thay doi qua nhieu giua 2 bo loc.
          }
        }
      }

      if (podiums.length > 0) {
        gsap.fromTo(
          podiums,
          { y: 16, autoAlpha: 0 },
          {
            y: 0,
            autoAlpha: 1,
            duration: 0.44,
            stagger: 0.08,
            ease: "power3.out",
            clearProps: "transform,opacity,visibility",
          },
        );
      }

      for (const el of counters) {
        const target = Number(el.dataset.gsapCount);
        if (!Number.isFinite(target) || target <= 0) continue;
        const prefix = el.dataset.gsapPrefix ?? "";
        const suffix = el.dataset.gsapSuffix ?? "";
        const state = { val: 0 };
        gsap.to(state, {
          val: target,
          duration: 0.72,
          ease: "power2.out",
          onUpdate: () => {
            el.textContent = `${prefix}${fmt.format(Math.round(state.val))}${suffix}`;
          },
        });
      }
    }, container);
  });

  return () => {
    cancelled = true;
    ctx?.revert();
  };
}
