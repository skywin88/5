# Spec 007: `/phim18` Minimalist Card Preview Aligned With Homepage

- **Spec ID:** `007-phim18-card-preview` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Respect Studio Preview Settings):** `AdultVideoCard.tsx` doc `previewHoverDelayMs`, `previewLongPressMs`, `previewAutoplayTrailer`, `previewDesktopEnabled`, `previewMobileEnabled` tu `SiteRuntimeProvider` (`resolveThemePreviewSettings`) thay vi hardcode `480/450`.
- **FR-2 (Reliable Playback & Mute Toggle):** `AdultCardPreview.tsx` truyen prop `muted={muted}` truc tiep xuong `CardPreviewVideo`, chi hien nut Loa khi `videoPlayable === true` (tu callback `onPlayableChange`), va co `width` toi da `340px` chuan trang chu.
- **FR-3 (Homepage Visual & Layout Parity, Minimalist):**
  - Vung media 16:9 dat ten video trong lop gradient day goc duoi trai (`from-black/95 via-black/30 to-transparent`), nut Loa & Dong o goc tren phai, badge chat luong/thoi luong gon goc tren trai.
  - Ngay duoi media la **hang nut hanh dong toi gian** theo dung thu tu `MovieHoverPreview`: nut `Xem ngay` tron noi bat (`bg-white text-[#14161b] hover:bg-brand`), nut `Thích` hinh tim tron ben canh, nut `Chi tiết` o ben phai.
  - Duoi hang nut la dong metadata gon (Quality · Thoi luong · Luot xem · Nguoi dang) + toi da 3 tag + mo ta toi da 2 dong (bo phan thua roi mat).
  - Mobile: mo dang bottom sheet co backdrop mo, **khoa cuon trang nen** khi dang mo, va ho tro keo thanh truot xuong theo ngon tay (`translate3d`). Ho tro mo/Esc bang ban phim (a11y).

## 2. Acceptance Criteria
- [ ] Hover nhanh khong nhay preview; dung dung thoi gian Admin cau hinh thi mo; loa chi hien khi co video phat duoc; mobile khoa cuon nen & vuot dong muot.
- [ ] Khop phong cach toi gian voi `MovieHoverPreview.tsx`.
