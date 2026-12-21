"use client";

import { Clock, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { AdultAuditEntry, AdultRunbookData } from "@/lib/adult-types";
import { relativeTime } from "@/lib/format";

import { getAdultRunbook, listAdultAuditLogs } from "../shared/adult-admin-api";

interface AdultRunbookAuditPanelProps {
  round: number;
}

const FALLBACK_RUNBOOK: AdultRunbookData = {
  steps: [
    {
      title: "1. Phát hiện nghi vấn nội dung dưới 18 tuổi (CSAM) hoặc cưỡng ép",
      severity: "critical",
      description:
        "Thực hiện ngay trong vòng < 5 phút kể từ khi tiếp nhận cảnh báo hoặc phát hiện trong hàng đợi.",
      actions: [
        "Bấm nút Gỡ khẩn cấp (1-click Emergency Takedown) trên video.",
        "Thêm mã SHA-256 của tệp vào danh sách BlockedHash để chặn tải lại vĩnh viễn.",
        "Thu hồi quyền Uploader (Revoke 1-click) và ẩn toàn bộ video liên quan.",
        "Lưu giữ nhật ký Audit, thông tin tài khoản/IP và chuyển báo cáo cho cơ quan có thẩm quyền.",
      ],
    },
    {
      title: "2. Xử lý yêu cầu gỡ bỏ NCII / DMCA",
      severity: "high",
      description: "Kiểm tra tính xác thực và gỡ nội dung vi phạm trong vòng 24 giờ.",
      actions: [
        "Đối chiếu targetUrl trong tab An toàn & Gỡ bỏ.",
        "Ẩn/gỡ video vi phạm và phản hồi tới contactEmail của người yêu cầu.",
      ],
    },
  ],
};

export function AdultRunbookAuditPanel({ round }: AdultRunbookAuditPanelProps) {
  const [runbook, setRunbook] = useState<AdultRunbookData>(FALLBACK_RUNBOOK);
  const [logs, setLogs] = useState<AdultAuditEntry[]>([]);
  const [q, setQ] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [loadingLogs, setLoadingLogs] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [rb, audit] = await Promise.all([
          getAdultRunbook().catch(() => null),
          listAdultAuditLogs({ q, action: actionFilter, limit: 100 }).catch(() => []),
        ]);
        if (cancelled) return;
        if (rb && Array.isArray(rb.steps) && rb.steps.length > 0) {
          setRunbook(rb);
        }
        setLogs(audit);
      } finally {
        if (!cancelled) setLoadingLogs(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [actionFilter, q, round]);

  const distinctActions = useMemo(() => {
    const set = new Set<string>();
    for (const item of logs) {
      if (item.action) set.add(item.action);
    }
    return Array.from(set).sort();
  }, [logs]);

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-rose-500/30 bg-surface/80 p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold text-rose-400">
          <ShieldAlert className="size-4" />
          <span>Quy trình ứng phó khẩn cấp An toàn Trẻ em & Tuân thủ (Runbook)</span>
        </h3>
        <div className="grid gap-3 md:grid-cols-2">
          {runbook.steps.map((step) => (
            <div
              key={step.title}
              className="rounded-xl border border-border bg-canvas/70 p-4 text-xs"
            >
              <p className="font-bold text-fg">{step.title}</p>
              <p className="mt-1 text-muted">{step.description}</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-fg/90">
                {step.actions.map((act) => (
                  <li key={act}>{act}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">Nhật ký thao tác Phân hệ 18+</h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Lọc actor, target, chi tiết..."
              className="h-8 w-52 rounded-lg border border-border bg-canvas px-2.5 text-xs text-fg"
            />
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-8 rounded-lg border border-border bg-canvas px-2 text-xs text-fg"
            >
              <option value="all">Mọi hành động</option>
              {distinctActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingLogs ? (
          <div className="skeleton h-32 rounded-xl" />
        ) : logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">Chưa có bản ghi Audit nào.</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/60">
            {logs.map((entry, idx) => (
              <li
                key={`${entry.at}-${idx}`}
                className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <Clock className="mt-0.5 size-3.5 shrink-0 text-muted" />
                  <div className="min-w-0">
                    <p className="font-semibold text-fg">
                      {entry.action}{" "}
                      <span className="ml-1 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                        {entry.target}
                      </span>
                      {!entry.ok && <span className="ml-2 text-rose-400">thất bại</span>}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      bởi {entry.actor}
                      {entry.detail ? ` · ${entry.detail}` : ""}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-muted" suppressHydrationWarning>
                  {relativeTime(entry.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
