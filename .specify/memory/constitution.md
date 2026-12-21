# Project Constitution — VuaPhim & VuaPhimX (Spec-Kit + AGENTS.md)

Bo sung cho `AGENTS.md` (khong thay the `AGENTS.md`), duoc lien ket tu `.agents/rules/spec-kit.md` va `.specify/specs/INDEX.md` theo yeu cau Spec-Kit cua nguoi dung.

## Dieu khoan bat bien (Non-negotiable Engineering Principles)

1. **Same-Origin Proxy Only:** Moi loi goi API, stream media, avatar/background va luong HLS/R2 tu frontend phai di qua proxy cung goc (`/api/*`), khong de lo URL goc R2 `adult-private`, khoa bi mat, hoac API key ra client/HTML.
2. **Server Authoritative Security & Gates:** Moi khoa truy cap (cong 18+, khoa VIP Phim Ngan tu tap 2, video rieng tu `>18`, quyen dieu khien phong `host_only`, quyen upload avatar/nen/GIF) phai duoc kiem tra va chan o ca Backend lan Frontend.
3. **Immutability & Atomic Persistence:** State trong Java su dung immutable records va `AtomicFiles` kem dong bo DB khi bat Postgres/Redis.
4. **React Manual Memoization & Clean Code:** React Compiler dang TAT (`frontend`); moi callback/object truyen qua effect hoac component con phai `useCallback`/`useMemo` on dinh tham chieu. Comment code va commit message viet tieng Viet khong dau; text hien thi cho nguoi dung viet tieng Viet du dau.
5. **Spec-First Workflow (Spec-Kit):** Truoc khi sua hoac them tinh nang, agent bat buoc doc `.specify/specs/INDEX.md` va `spec.md` tuong ung; cap nhat trang thai trong `tasks.md` va chung minh bang test + typecheck + lint + build xanh.
6. **Ponytail Minimalism:** Giai phap ngan gon nhat giai quyet tron ven van de, tan dung component/service san co, khong them dependency thua.
