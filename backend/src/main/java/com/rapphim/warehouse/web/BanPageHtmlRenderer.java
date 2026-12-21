package com.rapphim.warehouse.web;

/**
 * Render trang HTML doc lap hien thi thong bao khoa IP va dong ho dem nguoc
 * khi trinh duyet yeu cau {@code Accept: text/html} tu mot IP dang bi chan.
 */
public final class BanPageHtmlRenderer {

    private BanPageHtmlRenderer() {}

    public static String render(String clientIp, String reason, String expiresAt, long remainingSeconds) {
        String safeIp = escapeHtml(clientIp != null && !clientIp.isBlank() ? clientIp : "Không rõ");
        String safeReason = escapeHtml(reason != null && !reason.isBlank()
                ? reason
                : "Địa chỉ IP của bạn đang bị tạm khoá truy cập.");
        String safeExpiresAt = escapeHtml(expiresAt != null ? expiresAt : "");
        long safeRem = Math.max(0L, remainingSeconds);
        boolean permanent = expiresAt == null || expiresAt.isBlank();

        String countdownLabel = permanent ? "Vĩnh viễn" : formatDuration(safeRem);

        return """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                  <meta charset="UTF-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                  <title>Truy cập bị hạn chế — VuaPhim</title>
                  <style>
                    :root { color-scheme: dark; }
                    * { box-sizing: border-box; }
                    body {
                      margin: 0;
                      min-height: 100vh;
                      display: flex;
                      align-items: center;
                      justify-content: center;
                      padding: 24px;
                      background: radial-gradient(circle at top, #1e1b2e 0%%, #0a0a0f 70%%);
                      color: #f4f4f5;
                      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                    }
                    .card {
                      width: 100%%;
                      max-width: 480px;
                      background: rgba(24, 24, 32, 0.92);
                      border: 1px solid rgba(244, 63, 94, 0.35);
                      border-radius: 16px;
                      padding: 28px;
                      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
                      text-align: center;
                    }
                    .badge {
                      display: inline-flex;
                      align-items: center;
                      justify-content: center;
                      width: 56px;
                      height: 56px;
                      border-radius: 999px;
                      background: rgba(244, 63, 94, 0.14);
                      color: #fb7185;
                      margin-bottom: 16px;
                    }
                    h1 {
                      margin: 0 0 10px;
                      font-size: 20px;
                      font-weight: 700;
                    }
                    .reason {
                      margin: 0 0 20px;
                      color: #d4d4d8;
                      font-size: 14px;
                      line-height: 1.55;
                    }
                    .timer-box {
                      background: rgba(9, 9, 14, 0.8);
                      border: 1px solid rgba(255, 255, 255, 0.08);
                      border-radius: 12px;
                      padding: 16px;
                      margin-bottom: 18px;
                    }
                    .timer-label {
                      font-size: 12px;
                      color: #a1a1aa;
                      text-transform: uppercase;
                      letter-spacing: 0.06em;
                      margin-bottom: 6px;
                    }
                    .timer-value {
                      font-size: 28px;
                      font-weight: 700;
                      font-variant-numeric: tabular-nums;
                      color: #fda4af;
                    }
                    .meta {
                      font-size: 12px;
                      color: #a1a1aa;
                      line-height: 1.6;
                      word-break: break-word;
                    }
                    code {
                      color: #e4e4e7;
                      background: rgba(255, 255, 255, 0.07);
                      padding: 2px 6px;
                      border-radius: 6px;
                    }
                  </style>
                </head>
                <body>
                  <main class="card">
                    <div class="badge" aria-hidden="true">
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                      </svg>
                    </div>
                    <h1>Địa chỉ IP đang bị hạn chế</h1>
                    <p class="reason">%s</p>
                    <div class="timer-box">
                      <div class="timer-label">Thời gian mở khoá còn lại</div>
                      <div id="countdown" class="timer-value">%s</div>
                    </div>
                    <div class="meta">
                      <div>IP của bạn: <code>%s</code></div>
                      %s
                    </div>
                  </main>
                  <script>
                    (function () {
                      var permanent = %s;
                      var remaining = %d;
                      var el = document.getElementById('countdown');
                      if (permanent || !el) return;
                      function fmt(s) {
                        if (s <= 0) return '00:00:00';
                        var d = Math.floor(s / 86400);
                        var h = Math.floor((s %% 86400) / 3600);
                        var m = Math.floor((s %% 3600) / 60);
                        var sec = s %% 60;
                        var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
                        var clock = pad(h) + ':' + pad(m) + ':' + pad(sec);
                        return d > 0 ? (d + ' ngày ' + clock) : clock;
                      }
                      el.textContent = fmt(remaining);
                      var timer = setInterval(function () {
                        remaining = Math.max(0, remaining - 1);
                        el.textContent = fmt(remaining);
                        if (remaining <= 0) {
                          clearInterval(timer);
                          setTimeout(function () { window.location.reload(); }, 1500);
                        }
                      }, 1000);
                    })();
                  </script>
                </body>
                </html>
                """.formatted(
                safeReason,
                countdownLabel,
                safeIp,
                permanent ? "" : "<div>Hết hạn lúc: <code>" + safeExpiresAt + "</code></div>",
                Boolean.toString(permanent),
                safeRem
        );
    }

    private static String formatDuration(long totalSeconds) {
        long days = totalSeconds / 86_400L;
        long hours = (totalSeconds % 86_400L) / 3_600L;
        long mins = (totalSeconds % 3_600L) / 60L;
        long secs = totalSeconds % 60L;
        String clock = String.format("%02d:%02d:%02d", hours, mins, secs);
        return days > 0 ? (days + " ngày " + clock) : clock;
    }

    private static String escapeHtml(String raw) {
        if (raw == null) return "";
        return raw.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }
}
