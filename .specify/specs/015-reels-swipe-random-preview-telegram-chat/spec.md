# Spec 015 — Reels Swipe, Random Preview, Telegram Chat UI & 30+ GPU Animations

## Scope
Extends specs `001`, `009`, `010`, and `014` to implement **Req 19**, **Req 20**, **Req 21**, integrate the Telegram Web A reference layout using VuaPhim semantic tokens, wire >30 GPU-only animation points across the site, and complete Phase B performance & gap fixes.

## Acceptance Criteria
1. **Req 19 — `/phim18/clip-ngan` mobile swipe parity with `/phim-ngan`:**
   - Applies `html.player-fs-lock` on mount (cleanup on unmount) so document scroll/overscroll is locked and fixed bottom nav is hidden.
   - Uses full-bleed `fixed inset-0` / `h-[100dvh] w-screen` layout on mobile; card framing `md:aspect-[9/16]` on desktop only.
   - Filters multi-touch, `[data-reel-no-swipe]`, drawer-open state, and requires `abs(dy) >= 55 && abs(dy) > abs(dx) * 1.2`.
   - Uses Web Animation `translate3d(±18%)` + opacity crossfade (`220ms cubic-bezier(0.23, 1, 0.32, 1)`), respecting `prefers-reduced-motion`.
   - Mobile comment drawer opens as a bottom sheet overlay without squeezing the video frame.
2. **Req 20 — `/phim18` instant hover/glide preview & random start/middle/end segment:**
   - Aligns `DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewMobileMode` (`adult-gate.ts`) to `"longpress"`, matching backend defaults.
   - Adds `"glide"` (touch-glide over cards with vertical-scroll cancellation) to `use-card-preview.ts` and backend allowed mobile preview modes.
   - Lowers desktop hover delay defaults (`160ms`) and keeps `studio-state.json` `previewHoverDelayMs` responsive.
   - Enables `adultPreviewReelMode` default `true` (`ffmpeg-pipeline.mjs`, `AdultSettingsService`, `AdultWorkerService`, `adult-api.ts`).
   - Adds safe random start/middle/end `startPosition` seeking in `CardPreviewVideo.tsx` for HLS fallback and multi-segment previews (never seeks past clip end on short 4s single-clip MP4).
3. **Req 21 — Telegram Web A Chat UI + Watch Party polish (using `emil-design-eng` & `ui-ux-pro-max`):**
   - Strictly **NO** `innerHTML`, **NO** hardcoded bot tokens, **NO** `#8774e1`/`#e50914` hardcoded colors.
   - Uses VuaPhim semantic tokens (`--canvas`, `--surface`, `--surface-hover`, `--brand`, `--ux-mint`, `--ux-danger`, Light/Dark/Midnight Slate).
   - Adds to `SocialFriendsWorkspace.tsx` & `CommunityHubClient.tsx`: floating glass pill header/composer, 1:1 edge swipe-back gesture (`clientX <= 36`, track phase zero-transition, release threshold/velocity), `visualViewport` keyboard lift, in-chat search toggle, long-press `450ms` / right-click context menu, reply quote jump-highlight, movie quick-share sheet rendered as safe JSX card, and QR/link profile share sheet.
   - Enhances Watch Party (`RoomBannerBar`, `RoomChatPanel`, `RoomVoiceBar`, `CreateRoomModal`, `WatchRoomLobbyClient`, `phim18/xem-chung/[roomCode]/page.tsx`) with live SSE telemetry motion, speaking ring, modal pop-in, and smooth message arrival.
4. **30+ GPU-Only Animation Points:**
   - Custom easing curves (`--ease-out`, `--ease-in-out`, `--ease-drawer`) animating only `transform`, `opacity`, and `clip-path`.
   - Zero animation on high-frequency keyboard toggles; all `.motion-*` classes collapse under `prefers-reduced-motion: reduce`.
5. **Phase B — Performance & Remaining Gaps:**
   - Trims redundant nested `backdrop-blur` layers while preserving floating header/modal/pill blur.
   - Adds `React.memo` to hot list/card/row components.
   - Exposes CMS `featured`/`badge`/`notice`/`defaultServerIndex` in `MovieSummary`/`MovieDetail`.
   - Persists DM `replyToId`/`reactions`/`editedAt`/`deleted` in `AdultWarehouseStore.syncDmToDb` and calls it on react/edit/delete.
   - Adds `handle` to WatchRoom `MemberView`/`ChatMessage`.
   - Adds SSR `initialProfile` prefetch wrapper for `/u/[handle]` and `/phim18/kenh/[handle]`.
   - Deduplicates `getOpsOverview()` in `AdminWorkspaceShell.tsx`, limits `MobileBottomNav.tsx` to 5 primary tabs, passes `movie.provider` in `xem-phim/.../page.tsx`, adds `viewAspect`/`customBackupUrl`/`playerOverlayMode` support in `ShortDramaPlayer.tsx`.
   - Adds `tokenVersion` revocation on staff password change in `AdminAuthService.java`, baseline security headers in `next.config.ts`, removes dead `useDub.ts` and `99phim` login toast keys.
