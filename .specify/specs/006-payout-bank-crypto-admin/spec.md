# Spec 006: Admin Payouts, VN Bank Toggles, Crypto/Binance & R2 Cron 6h/0h

- **Spec ID:** `006-payout-bank-crypto-admin` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Dynamic Payout Channels in Admin Settings):** `AdultSettings` quan ly danh sach kenh chi tra cau hinh duoc:
  - `enabledEwallets`: (`MoMo`, `ZaloPay`, `VNPay`, `Viettel Money`, `ShopeePay`) - bat/tat tung vi.
  - `banks`: danh sach ngan hang VN (`id`, `name`, `code`, `enabled`) - mac dinh co san `Vietcombank`, `MBBank`, `Techcombank`, `ACB`, `BIDV`, `VietinBank`, `TPBank`, `VPBank`, Admin bat/an hoac them ngan hang moi.
  - `cryptoChannels`: (`id`, `label`, `coin`, `network`, `requiresUid`, `requiresAddress`, `requiresMemo`, `minVnd`, `feePct`, `enabled`) gom `Binance Pay / UID`, `USDT (TRC20)`, `USDT (BEP20)`, `USDT (ERC20)`, `USDT (SOL)`, `TON`.
  - `cryptoVndRate`: ty gia quy doi `VND -> USDT` do Admin cai dat (mac dinh `25500`), cong thuc `estimatedCrypto = amountVnd / cryptoVndRate`.
- **FR-2 (Payout Request Form - VND + Bank + Crypto):**
  - Tai `/phim18/tai-khoan` tab `Thu nhập`: nguoi dung chon nhom (`Ví điện tử` | `Ngân hàng` | `Crypto / Binance`), chon kenh dang bat tu API, nhap so VND (hoac chon moc) & xem ngay so USDT quy doi uoc tinh khi chon Crypto.
  - Voi Crypto: nhap du `Tài sản / Mạng lưới`, `Binance UID / Địa chỉ ví` (validate do dai/ky tu co ban), `Memo/Tag` (tuy chon/bat buoc tuy mang), `Ten chu tai khoan`.
- **FR-3 (Dedicated Admin Payouts Manager):**
  - `AdultLedgerPanel` + backend `AdminAdultController`: Admin co tab/khoi rieng cau hinh bat/an tung vi, ngan hang, kenh Crypto & ty gia; trong danh sach yeu cau rut tien Admin co the **Sửa thông tin/số tiền/ghi chú**, **Duyệt**, **Đánh dấu đã chuyển (nhập TxID / Mã giao dịch)**, **Từ chối**.
- **FR-4 (R2 Scan Cron 6h & 0h):** `AdultR2SyncService.java` doi `@Scheduled(cron = "0 0 0,6 * * *", zone = "Asia/Ho_Chi_Minh")` dong bo voi `ShortDramaService.java`, giam chi phi R2 Class A.

## 2. Acceptance Criteria
- [ ] Backend test xac minh tu choi kenh/ngan hang bi Admin tat, tinh toan USDT theo ty gia Admin, va cho Admin sua/duyet/tu choi don rut.
- [ ] Frontend tab `Thu nhập` & Admin `Sổ cái & Chi trả / Ngân hàng & Crypto` hoat dong dong bo.
