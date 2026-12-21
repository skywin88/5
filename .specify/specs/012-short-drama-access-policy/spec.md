# Feature Specification: Chinh sach mo khoa tap Phim Ngan (VIP vs Thuong)

- **Spec ID:** `012-short-drama-access-policy`
- **Status:** `Approved`
- **Related Paths:** `ShortDramaService.java`, `MovieController.java`, `AdminShortDramaController.java`, `ShortDramasPanel.tsx`, `ShortDramaPlayer.tsx`, `MovieWatchClient.tsx`

## 1. Problem & Goal
- Hien tai quy tac khoa tap phim ngan (`tap 1 mien phi, tap 2+ khoa VIP, VIP mo full`) bi hardcode o 5 vi tri tren ca backend va frontend (`ShortDramaService.java:884-942`, `MovieController.java:507-516`, `ShortDramaPlayer.tsx`, `MovieWatchClient.tsx`).
- Muc tieu: Admin chinh duoc chinh sach xem phim ngan rieng cho tai khoan **Thuong** (`normal`) va **VIP** (`vip`) — mo full, khoa toan bo, hoac chi mo `N` tap dau — o ca muc **toan cuc** lan **ghi de tung bo phim**.

## 2. Functional Requirements
- `FR-1`: Model `ShortDramaAccessPolicy` gom `normalMode` (`UNLOCK_ALL | FREE_FIRST_N | LOCK_ALL`), `normalFreeEpisodes` (mac dinh `1`), `vipMode` (mac dinh `UNLOCK_ALL`), `vipFreeEpisodes` (mac dinh `0`), va `seriesOverrides: Map<String, AccessRule>` khoa theo `provider:slug` (luu trong `short-dramas.json`).
- `FR-2`: Backend (`ShortDramaService.applyEpisodeGate` + `MovieController`) la nguon chan ly duy nhat: tu tinh `vipLocked` va xoa sach `linkEmbed`/`linkM3u8`/`linkDirect` cho tap bi khoa.
- `FR-3`: Endpoint Admin `GET/PUT /api/v1/admin/v2/short-dramas/access-policy` (`movies.view` / `movies.edit`) va `PUT /api/v1/admin/v2/short-dramas/{provider}/{slug}/access-policy` (truyen rule rong/null de tro ve mac dinh toan cuc), kem AuditLog va `bumpConfigVersion()`.
- `FR-4`: Go bo toan bo logic hardcode `!vipActive && episodeIndex >= 1` tai `ShortDramaPlayer.tsx` va `MovieWatchClient.tsx`; chi tin `ep.vipLocked === true` tu backend va hien nhan dong (vi du `"Mien phi N tap dau"`).
- `FR-5`: Bo sung khoi cau hinh chinh sach toan cuc + dropdown override tung phim trong `ShortDramasPanel.tsx`.

## 3. Security & Admin Control
- Kiem tra `vipLocked` va xoa URL phat o phia server; tra `Cache-Control: no-store` cho detail phim ngan; chi staff co `movies.edit` moi duoc thay doi.

## 4. Acceptance Criteria
- [ ] Admin co the dat Thuong = khoa sau N tap / mo full / khoa het va VIP = mo full / khoa sau M tap / khoa het.
- [ ] Co the ghi de rieng tung bo phim ngan va khoi phuc ve mac dinh toan cuc.
- [ ] Tap bi khoa khong tra link phat trong API response; khong con chop o khoa tren VIP.
- [ ] Backend tests + Frontend `tsc` / `eslint` / `build` pass.
