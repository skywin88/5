# Spec 002: HeroBanner Video Fix & Media Filename Normalization

- **Spec ID:** `002-hero-banner-video` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Filename & Folder Indexing):** `AdminMediaService` chuan hoa ten file co dau cach/tieng Viet trong `videos/pc` va `videos/mobile` (khong dau, thay khoang trang bang `-`) khi quet/upload de cac file nhu `hellparadíe.mp4`, `solo leveling.mp4`, `whale fall.mp4` phuc vu qua `/api/media/**` khong bi `SAFE_FILE_NAME` chan.
- **FR-2 (Hero State Integrity):** Lam sach cac URL `.mp4` da xoa khoi `studio-state.json` (`published.animeHero` + `draft`), map dung cac clip `.mp4` hien co tren o dia neu khop slug, giu fallback HTTPS/HLS neu hop le qua proxy/CORS.
- **FR-3 (Playback Diagnostics & Recovery):** `HeroVideoBackdrop.tsx` & `HeroBanner.tsx` cho phep retry 1 lan hoac phan biet ro loi codec/CORS vs dang tai; `HeroStudioEditor.tsx` hien trang thai kiem tra video slide truc tiep (hop le / 404 / sai dinh dang).

## 2. Acceptance Criteria
- [ ] Tat ca file `.mp4` trong `backend/data/media/videos/pc/` phuc vu 200/206 HTTP Range qua `/api/media/videos/pc/...`.
- [ ] Khong con link `/api/media/videos/...` chet 404 trong `studio-state.json`.
- [ ] Backend media tests + frontend build pass.
