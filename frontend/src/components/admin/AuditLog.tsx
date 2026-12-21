"use client";

import { useEffect, useState } from "react";

import { adminFetch } from "@/components/admin/shared/admin-api";
import type { AuditEntry } from "@/components/admin/shared/admin-types";
import { ClockIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

const ACTIONS: Record<string, string> = {
  "auth.setup": "Khởi tạo Super Admin",
  "auth.login": "Đăng nhập quản trị",
  "source.save": "Lưu máy chủ phim",
  "source.delete": "Xoá máy chủ phim",
  "setting.set": "Đặt khoá hệ thống",
  "setting.clear": "Xoá khoá hệ thống",
  "site.save": "Cập nhật giao diện & thông báo",
  "ad.save": "Lưu quảng cáo",
  "ads.config": "Cập nhật cấu hình quảng cáo",
  "ad.delete": "Xoá quảng cáo",
  "user.update": "Cập nhật hồ sơ người xem",
  "user.force_logout": "Thu hồi phiên người xem",
  "user.reset_password": "Đặt lại mật khẩu người xem",
  "user.warn": "Gửi cảnh báo trực tiếp",
  "user.support.reply": "Phản hồi hỗ trợ người xem",
  "ipban.add": "Chặn IP / Subnet",
  "ipban.remove": "Gỡ chặn IP / Subnet",
  "rbac.role.save": "Lưu ma trận phân quyền",
  "rbac.staff.save": "Lưu tài khoản nhân sự",
  "rbac.staff.delete": "Xoá tài khoản nhân sự",
  "rbac.security.save": "Cập nhật bảo mật quản trị",
  "movie.override": "Ghim / ẩn / gắn nhãn phim",
  "movie.override.delete": "Bỏ ghi đè phim",
  "crawl.config": "Lưu cấu hình đồng bộ tự động",
  "crawl.run": "Chạy đồng bộ / nạp cache",
  "cache.purge": "Xoá cache Caffeine",
  "monetization.plan.save": "Lưu gói VIP",
  "monetization.plan.delete": "Xoá gói VIP",
  "monetization.giftcode.create": "Phát hành Giftcode VIP",
  "monetization.giftcode.toggle": "Đổi trạng thái Giftcode",
  "monetization.giftcode.delete": "Xoá Giftcode VIP",
  "monetization.tx.create": "Tạo giao dịch VIP",
  "monetization.tx.patch": "Cập nhật trạng thái giao dịch",
  "monetization.contract.save": "Lưu hợp đồng đối tác QC",
  "monetization.contract.delete": "Xoá hợp đồng đối tác QC",
  "ops.seo.save": "Lưu cấu hình SEO & Sitemap",
  "ops.firewall.save": "Cập nhật Tường lửa & Anti-Bot",
  "ops.smtp.save": "Lưu cấu hình SMTP Alert",
  "ops.cron.run": "Chạy tác vụ Cron thủ công",
  "ops.cron.patch": "Cập nhật lịch trình Cron",
  "ops.backup.export": "Xuất bản sao lưu ZIP",
  "ops.backup.restore": "Khôi phục cấu hình từ ZIP",
  "ops.smtp.test": "Gửi thử email SMTP",
  "analytics.reset": "Đặt lại thống kê",
  "anti_devtools.clear_strikes": "Xoá cảnh báo Anti-DevTools",
  "user.ack_ip_alert": "Xác nhận cảnh báo đổi IP",
  "user.delete": "Xoá tài khoản người xem",
  "user.persona_rules": "Cập nhật quy tắc đề xuất gu xem",
  "user.support.clear_all": "Xoá toàn bộ hộp thư hỗ trợ",
  "user.support.close": "Đóng ticket hỗ trợ",
  "user.support.message.delete": "Xoá tin nhắn hỗ trợ",
  "user.support.ticket.delete": "Xoá ticket hỗ trợ",
  "user.vip.revoke": "Thu hồi gói VIP",
  "user.voice_unban": "Mở khoá voice người xem",
  "user.warning.delete": "Xoá cảnh báo người xem",
  "notice.send": "Phát thông báo toàn trang",
  "notice.delete": "Xoá thông báo",
  "tmdb.logo.save": "Lưu logo phim TMDB",
  "tmdb.logo.delete": "Xoá logo phim TMDB",
  "tmdb.logo.crawl": "Quét logo phim TMDB",
  "tmdb.logo.backfill.start": "Chạy backfill logo TMDB",
  "tmdb.logo.backfill.stop": "Dừng backfill logo TMDB",
  "studio.draft.save": "Lưu bản nháp Studio",
  "studio.publish": "Xuất bản giao diện Studio",
  "studio.rollback": "Hoàn tác giao diện Studio",
  "studio.hero.publish": "Xuất bản Hero Banner",
  "studio.top10.publish": "Xuất bản Top 10",
  "studio.anime.publish": "Xuất bản Studio Anime",
  "studio.short_drama.publish": "Xuất bản Studio Phim Ngắn",
  "studio.adult_hero.publish": "Xuất bản Hero 18+",
  "media.upload": "Tải lên tệp media",
  "media.replace": "Thay thế tệp media",
  "media.delete": "Xoá tệp media",
  "media.mirror": "Đồng bộ media sang R2",
  "media.hls.enqueue": "Xếp hàng chuyển mã HLS",
  "cms.movie.save": "Lưu phim CMS",
  "cms.movie.delete": "Xoá phim CMS",
  "streaming.hls_rules.save": "Lưu bộ lọc quảng cáo HLS",
  "streaming.links.scan": "Quét link hỏng",
  "streaming.links.patch": "Cập nhật báo cáo link hỏng",
  "streaming.links.delete": "Xoá báo cáo link hỏng",
  "streaming.nodes.probe": "Kiểm tra kết nối node phát",
  "streaming.nodes.save": "Lưu cấu hình node phát",
  "streaming.player.save": "Lưu cấu hình trình phát",
  "streaming.player.patch": "Cập nhật cấu hình trình phát",
  "tv.probe": "Kiểm tra danh sách kênh TV",
  "tv.visibility": "Ẩn / hiện kênh TV",
  "audio.config.save": "Lưu cấu hình Sách nói / Audio",
  "audio.category.save": "Lưu danh mục Audio",
  "audio.category.delete": "Xoá danh mục Audio",
  "audio.channel.save": "Lưu kênh Audio",
  "audio.channel.patch": "Cập nhật kênh Audio",
  "audio.channel.delete": "Xoá kênh Audio",
  "audio.episode.visibility": "Ẩn / hiện tập Audio",
  "audio.refresh": "Làm mới dữ liệu Audio",
  "audio.sync": "Đồng bộ nguồn Audio",
  "short.schedule.update": "Cập nhật lịch quét Phim Ngắn",
  "short.source.add": "Thêm nguồn Phim Ngắn",
  "short.source.crawl": "Quét nguồn Phim Ngắn",
  "short.source.delete": "Xoá nguồn Phim Ngắn",
  "short.source.enabled": "Bật / tắt nguồn Phim Ngắn",
  "short.visibility": "Ẩn / hiện Phim Ngắn",
  "rooms.config.save": "Lưu cấu hình phòng xem chung",
  "rooms.close": "Đóng phòng xem chung",
  "rooms.control": "Điều khiển phát phòng xem chung",
  "rooms.notice": "Gửi thông báo phòng xem chung",
  "rooms.danmaku": "Gửi / lọc danmaku phòng",
  "rooms.chat.clear": "Xoá lịch sử chat phòng",
  "rooms.chat.delete": "Xoá tin nhắn phòng",
  "rooms.member.kick": "Mời rời khỏi phòng",
  "rooms.member.mute": "Tắt chat thành viên phòng",
  "rooms.member.voice_mute": "Tắt voice thành viên phòng",
  "community.config.save": "Lưu cấu hình cộng đồng",
  "community.filters.save": "Lưu bộ lọc từ khoá cộng đồng",
  "community.announcement.create": "Đăng thông báo cộng đồng",
  "community.announcement.delete": "Xoá thông báo cộng đồng",
  "community.comment.patch": "Cập nhật bình luận",
  "community.comment.delete": "Xoá bình luận",
  "community.danmaku": "Kiểm duyệt danmaku",
  "community.forum.topic.create": "Tạo chủ đề diễn đàn",
  "community.forum.topic.patch": "Cập nhật chủ đề diễn đàn",
  "community.forum.topic.delete": "Xoá chủ đề diễn đàn",
  "community.forum.chat.post": "Đăng tin chat diễn đàn",
  "community.forum.chat.edit": "Sửa tin chat diễn đàn",
  "community.forum.chat.delete": "Xoá tin chat diễn đàn",
  "community.forum.chat.clear": "Xoá chat diễn đàn",
  "community.forum.prune": "Dọn dẹp dữ liệu diễn đàn",
  "community.poll.create": "Tạo bình chọn",
  "community.poll.toggle": "Đóng / mở bình chọn",
  "community.poll.delete": "Xoá bình chọn",
  "community.rating.delete": "Xoá đánh giá phim",
  "community.report.patch": "Xử lý báo cáo cộng đồng",
  "community.report.delete": "Xoá báo cáo cộng đồng",
  "adult.settings.update": "Cập nhật cài đặt 18+",
  "adult.video.admin_create": "Tạo video 18+ quản trị",
  "adult.video.admin_upload": "Tải lên video 18+ quản trị",
  "adult.video.patch": "Cập nhật thông tin video 18+",
  "adult.video.approve": "Duyệt & xuất bản video 18+",
  "adult.video.reject": "Từ chối video 18+",
  "adult.video.request_changes": "Yêu cầu sửa video 18+",
  "adult.video.delete": "Xoá video 18+",
  "adult.video.purge": "Xoá vĩnh viễn video 18+",
  "adult.video.retry_job": "Chạy lại job HLS 18+",
  "adult.video.preview_regenerate": "Tạo lại preview 18+",
  "adult.video.preview_bulk_regenerate": "Tạo preview hàng loạt 18+",
  "adult.video.preview_upload": "Tải lên clip preview 18+",
  "adult.preview.backfill": "Chạy backfill preview 18+",
  "adult.preview.backfill_stop": "Dừng backfill preview 18+",
  "adult.r2.scan": "Quét đồng bộ R2 18+",
  "adult.r2.schedule": "Cập nhật lịch quét R2 18+",
  "adult.uploader.approve": "Duyệt hồ sơ Uploader 18+",
  "adult.uploader.reject": "Từ chối hồ sơ Uploader 18+",
  "adult.uploader.revoke": "Thu hồi quyền Uploader 18+",
  "adult.blocked_hash.add": "Thêm hash SHA-256 bị chặn",
  "adult.blocked_hash.delete": "Xoá hash SHA-256 bị chặn",
  "adult.banned_term.add": "Thêm từ cấm 18+",
  "adult.banned_term.delete": "Xoá từ cấm 18+",
  "adult.ledger.create": "Tạo bút toán thù lao 18+",
  "adult.payout.status": "Cập nhật trạng thái chi trả 18+",
  "adult.payout.edit": "Chỉnh sửa bút toán chi trả 18+",
  "adult.payout_channels.update": "Cập nhật kênh chi trả 18+",
  "adult.social.dm.delete": "Xoá tin nhắn riêng 18+",
  "adult.social.user.patch": "Kiểm duyệt hồ sơ 18+",
};

const ACTION_PREFIX_LABELS: ReadonlyArray<[string, string]> = [
  ["studio.", "Studio: "],
  ["media.", "Media: "],
  ["cms.", "CMS: "],
  ["streaming.", "Streaming: "],
  ["tv.", "TV: "],
  ["audio.", "Audio: "],
  ["short.", "Phim Ngắn: "],
  ["rooms.", "Phòng xem chung: "],
  ["community.", "Cộng đồng: "],
  ["adult.", "Phim 18+: "],
];

function formatAuditAction(action: string): string {
  const exact = ACTIONS[action];
  if (exact) return exact;
  for (const [prefix, label] of ACTION_PREFIX_LABELS) {
    if (action.startsWith(prefix)) return `${label}${action.slice(prefix.length)}`;
  }
  return action;
}

interface AuditLogProps {
  round?: number;
  token?: string;
  limit?: number;
}

/**
 * Nhat ky thao tac quan tri: dung cookie HttpOnly qua /api/admin/audit,
 * khong bao gio gui gia tri gia "cookie-session".
 */
export function AuditLog({ round = 0, token, limit = 50 }: AuditLogProps) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const explicitToken = token && token !== "cookie-session" ? token.trim() : "";

    async function load() {
      try {
        const headers = explicitToken ? { "x-admin-token": explicitToken } : undefined;
        const data = await adminFetch<AuditEntry[]>("/api/admin/audit", { headers });
        if (cancelled) return;
        setEntries(Array.isArray(data) ? data.slice(0, limit) : []);
        setError(null);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Không đọc được nhật ký.");
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [limit, round, token]);

  if (error) {
    return (
      <p className="mt-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
        {error}
      </p>
    );
  }

  if (!entries) {
    return <div className="skeleton mt-2 h-24 rounded-xl" />;
  }

  if (entries.length === 0) {
    return (
      <p className="mt-2 rounded-xl bg-surface px-4 py-4 text-sm text-muted">
        Chưa có thao tác nào được ghi lại.
      </p>
    );
  }

  return (
    <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface/70">
      {entries.map((entry, index) => (
        <li key={`${entry.at}-${index}`} className="flex items-start gap-3 px-4 py-2.5">
          <ClockIcon width={16} height={16} className="mt-0.5 shrink-0 text-muted" />

          <div className="min-w-0 flex-1">
            <p className="text-sm text-fg">
              <span className="font-medium">{formatAuditAction(entry.action)}</span>
              <span className="ml-2 rounded bg-chip px-1.5 py-0.5 text-xs text-fg">
                {entry.target}
              </span>
              {!entry.ok && <span className="ml-2 text-xs text-red-400">— thất bại</span>}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted">
              từ {entry.actor}
              {entry.detail ? ` · ${entry.detail}` : ""}
            </p>
          </div>

          <span className="shrink-0 text-xs text-muted" suppressHydrationWarning>
            {relativeTime(entry.at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
