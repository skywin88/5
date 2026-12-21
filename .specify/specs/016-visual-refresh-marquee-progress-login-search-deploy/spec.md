# Spec 016 — Visual Refresh, Marquee Banners, Watch Progress Ring, Login Wall, Scramble Search & Phim18+ Deploy

## Trang thai
`Approved` — Nguoi dung duyet trien khai ngay (2026-12-20).

## Lien ket
- Duoc dang ky tai `.specify/specs/INDEX.md:22`.
- Khong thay the dac ta cu nao; mo rong tiep theo `015-reels-swipe-random-preview-telegram-chat`.

## Muc tieu & Rang buoc
- Giu nguyen he mau sac hien tai cua VuaPhim (`--canvas`, `--surface`, `--brand`, `--brand-fg`, `--fg`, `--muted`, `--border`, sky/blue brand accents). Khong sao chep mau hong/do tu anh mau.
- Giu nut **Luu phim (`SaveButton`)** ke ben vong tron phan tram tien do xem.
- Giu nut bat/tat `winterSectionFrost` trong Admin Studio, chi doi mac dinh ve `"off"`.
- Dam bao deploy day du ca phan he `/phim18` (PostgreSQL, Redis, `adult-worker`).

## Pham vi thay doi
1. **Preview cham giu `< 1s`**: mac dinh `previewMobilePopupMode = "longpress"`, `previewLongPressMs = 350` (clamp `200..1200`), dong bo ca `/phim18` (`adultPreviewLongPressMs = 350`).
2. **Bo khung bang gia mac dinh (giu toggle Admin)**: doi mac dinh `winterSectionFrost` -> `"off"` o `studio-types.ts`, `studio-defaults.ts`, `backend/data/studio-state.json` (draft + published).
3. **Banner marquee chay phai -> trai (`PosterMarqueeBackdrop`)**: ap dung CSS-only `translate3d` GPU cho `/phim-ngan`, `/anime` (giu GPU smooth, `prefers-reduced-motion`).
4. **The Spotlight lon (tham chieu anh moi + Anh 4)**: nang cap `FeaturedSpotlightStrip.tsx` thanh card backdrop full-bleed lon + pills metadata + 3 nut tron (Play / Tim / Info) + strip thumbnail ngang chon phim o day card, responsive mobile & desktop.
5. **Vong tron `%` phim xem do + `SaveButton` ke ben (Anh 2)**: mo rong `HistoryEntry` them `positionSec`/`durationSec`, ghi tu `MovieWatchClient.tsx`, ve SVG ring o `MovieCard.tsx` (khi `1 <= % <= 99`) voi `SaveButton` dung ngay ke ben.
6. **Top 10 outline & `CategoryShowcase` 3x2 (Anh 5 & 6)**: doi so Top 10 sang outline nghieng lon; tinh chinh `CategoryShowcase` luoi 3x2 tren mobile, icon tran toi gian.
7. **Trang `/login` poster nghieng chuyen dong (Anh 3)**: fetch poster cong khai SSR (fallback `/images/auth-backdrop.jpg`), 3-4 hang poster nghieng `-12deg` chay nguoc chieu bang CSS GPU.
8. **Hieu ung chu scramble tim kiem (`ScrambleLabel`, Anh 7)**: ap dung cho `SearchBox`, `AnimeSearchBar`, `ShortDramaSearchBar` (them SVG vong cung dong tam cho `ShortDramaSearchBar` + cham mo goc trai).
9. **Scroll reveal chu**: `ScrollRevealHeading` / `IntersectionObserver` chay 1 lan nhe nhang, ton trong `prefers-reduced-motion`.
10. **Deploy ca Phim18+**: `deploy.sh` & `deploy/gcp_deploy.sh` mac dinh bat `docker-compose.adult.yml` (co co `--no-adult` de tat khi can), sinh secret thieu khong ghi de/khong log secret, dong bo `publish-images.yml` va `docker-compose.adult.yml` de xuat ban `adult-worker` len GHCR (sau khi kiem tra `node:22-alpine` multi-arch).

## Nghiem thu
- `npx tsc --noEmit`, `npx eslint` tren cac file sua, `npm run build` exit 0.
- `bash -n deploy.sh deploy/gcp_deploy.sh` exit 0 (va kiem tra `docker compose config` neu co Docker).
- Cap nhat `graphify update .`.
