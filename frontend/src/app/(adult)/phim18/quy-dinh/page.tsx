import { AlertTriangle, FileWarning, Phone, ShieldCheck, UserCheck } from "lucide-react";
import Link from "next/link";

const PROHIBITED_ITEMS = [
  {
    title: "1. Tuyệt đối cấm nội dung liên quan đến người dưới 18 tuổi (CSAM)",
    detail:
      "Không khoan nhượng dưới mọi hình thức đối với bất kỳ nội dung nào có sự tham gia hoặc mô phỏng người dưới 18 tuổi. Mọi vi phạm bị xoá ngay lập tức, chặn vĩnh viễn mã băm SHA-256, khoá tài khoản Uploader và chuyển hồ sơ tới cơ quan chức năng.",
  },
  {
    title: "2. Cấm nội dung không đồng thuận, quay lén & trả thù (NCII)",
    detail:
      "Nghiêm cấm đăng tải video quay lén, clip nhạy cảm rò rỉ trái phép, tống tiền tình dục hoặc phát tán không có sự đồng ý rõ ràng của tất cả người xuất hiện.",
  },
  {
    title: "3. Cấm Deepfake khuôn mặt người thật",
    detail:
      "Không được ghép mặt người thật (nghệ sĩ, người quen, người dùng khác) vào nội dung 18+ bằng AI hoặc kỹ xảo khi chưa có văn bản cho phép hợp pháp.",
  },
  {
    title: "4. Cấm bạo lực cực đoan, cưỡng ép & hành vi phi pháp",
    detail:
      "Cấm nội dung bạo hành, cưỡng bức, tự hại, thú vật, buôn bán chất cấm hoặc cổ xuý hành vi vi phạm pháp luật.",
  },
  {
    title: "5. Bản quyền & Sở hữu trí tuệ",
    detail:
      "Chỉ đăng tải tác phẩm do bạn sở hữu bản quyền hoặc được uỷ quyền hợp pháp. Mọi yêu cầu DMCA hợp lệ sẽ được xử lý gỡ bỏ nhanh chóng.",
  },
] as const;

export default function AdultRulesPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-3xl border border-rose-500/30 bg-gradient-to-br from-zinc-900 via-[#0d0d14] to-rose-950/25 p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-300">
          <ShieldCheck className="size-4" />
          <span>An toàn & Tuân thủ 18+</span>
        </div>
        <h1 className="mt-3 text-2xl font-extrabold text-white">
          Quy định Nội dung & Nghĩa vụ Uploader
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">
          Mọi thành viên truy cập và nhà sáng tạo đăng tải nội dung tại khu vực{" "}
          <strong>/phim18</strong> bắt buộc phải đủ 18 tuổi trở lên và tuân thủ nghiêm ngặt các quy
          tắc dưới đây.
        </p>
      </section>

      <section className="space-y-3">
        {PROHIBITED_ITEMS.map((item) => (
          <article
            key={item.title}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5"
          >
            <h2 className="flex items-start gap-2 text-sm font-bold text-white">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-400" />
              <span>{item.title}</span>
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">{item.detail}</p>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <UserCheck className="size-4 text-emerald-400" />
          <span>Quy trình Hồ sơ Uploader & Kiểm duyệt</span>
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-zinc-300">
          <li>
            Uploader phải đăng ký hồ sơ tài khoản, cung cấp email liên hệ hợp lệ và cam kết tuân thủ
            đầy đủ quy định cộng đồng 18+.
          </li>
          <li>
            Người dùng phổ thông chỉ được đăng <strong>Clip ngắn</strong> hoặc{" "}
            <strong>Phim 18+</strong>. Chuyên mục Hentai do ban quản trị chọn lọc và kiểm duyệt riêng.
          </li>
          <li>
            Thời gian kiểm duyệt tiêu chuẩn là <strong>24–72 giờ</strong>. Video chỉ hiển thị công
            khai sau khi vượt qua kiểm tra SHA-256, bộ lọc từ khoá và phê duyệt thủ công.
          </li>
          <li>
            Tài khoản vi phạm nội dung cấm sẽ bị thu hồi quyền Uploader và ẩn toàn bộ video liên
            quan ngay lập tức.
          </li>
        </ul>
      </section>

      <section className="flex flex-wrap gap-3">
        <Link
          href="/phim18/yeu-cau-go-bo"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white transition hover:bg-rose-500"
        >
          <FileWarning className="size-4" />
          <span>Gửi yêu cầu gỡ bỏ khẩn cấp / DMCA</span>
        </Link>
        <Link
          href="/phim18/lien-he"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
        >
          <Phone className="size-4" />
          <span>Kênh liên hệ khẩn cấp (Signal)</span>
        </Link>
      </section>
    </div>
  );
}
