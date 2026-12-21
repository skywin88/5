#!/usr/bin/env bash
#
# Dua RapPhim len homelab va dung lai bang Docker.
#
#   ./deploy.sh                 # gui ma nguon, build lai, khoi dong (kem /phim18)
#   ./deploy.sh --with-adult    # bat tuong minh ha tang /phim18 (postgres, redis, adult-worker)
#   ./deploy.sh --no-adult      # chi trien khai site chinh (bo qua /phim18)
#   ./deploy.sh --no-build      # chi gui ma nguon roi khoi dong lai
#   ./deploy.sh --logs          # xem log dang chay
#
# May dich chua cai rsync nen dung tar qua SSH - chi can co san tar hai dau.

set -euo pipefail

# --------------------------------------------------------------- cau hinh
SSH_HOST="${SSH_HOST:-nqatech@192.168.100.169}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/acer-nitro}"
REMOTE_DIR="${REMOTE_DIR:-rapphim}"

# Dia chi de kiem tra sau khi dung lai. Doc tu .env neu co de khoi khai bao hai lan.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_URL="http://$(echo "$SSH_HOST" | cut -d@ -f2):7100"
API_URL="http://$(echo "$SSH_HOST" | cut -d@ -f2):7101"
if [[ -f "$HERE/.env" ]]; then
  host="$(echo "$SSH_HOST" | cut -d@ -f2)"
  web_port="$(grep -E '^WEB_PORT=' "$HERE/.env" | cut -d= -f2- || echo 7100)"
  api_port="$(grep -E '^BACKEND_PORT=' "$HERE/.env" | cut -d= -f2- || echo 7101)"
  WEB_URL="http://$host:${web_port:-7100}"
  API_URL="http://$host:${api_port:-7101}"
fi

BUILD=1
LOGS_ONLY=0
ADULT_FLAG=""
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    --with-adult) ADULT_FLAG="on" ;;
    --no-adult) ADULT_FLAG="off" ;;
    --logs) LOGS_ONLY=1 ;;
    -h|--help) sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Tham so la: $arg" >&2; exit 2 ;;
  esac
done

ssh_run() { ssh -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST" "$@"; }

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

WITH_ADULT=1
COMPOSE_ARGS=""
resolve_compose_args() {
  WITH_ADULT=1
  if [[ "$ADULT_FLAG" == "off" ]]; then
    WITH_ADULT=0
  elif [[ "$ADULT_FLAG" == "on" ]]; then
    WITH_ADULT=1
  elif ssh_run "grep -Eq '^RAPPHIM_ADULT_INFRA_ENABLED=(false|0)[[:space:]]*$' ~/$REMOTE_DIR/.env 2>/dev/null" \
    || { [[ -f "$HERE/.env" ]] && grep -Eq '^RAPPHIM_ADULT_INFRA_ENABLED=(false|0)[[:space:]]*$' "$HERE/.env"; }; then
    WITH_ADULT=0
  fi

  if [[ "$WITH_ADULT" == 1 ]]; then
    COMPOSE_ARGS="-f docker-compose.yml -f docker-compose.adult.yml"
  else
    COMPOSE_ARGS=""
  fi
}

# Sinh secret /phim18 tren may dich neu con trong, giu nguyen gia tri da dat va khong in ra log.
ensure_remote_adult_env() {
  ssh_run "bash -s -- '$REMOTE_DIR'" <<'EOF'
set -euo pipefail
remote_dir="$1"
env_file="$HOME/$remote_dir/.env"
touch "$env_file"

command -v openssl >/dev/null 2>&1 || {
  echo "Thieu openssl tren may dich de sinh khoa bao mat cho /phim18." >&2
  exit 1
}

set_env_if_empty() {
  local key="$1" bytes="$2"
  if grep -qE "^${key}=" "$env_file"; then
    local cur
    cur="$(grep -E "^${key}=" "$env_file" | head -n1 | cut -d= -f2-)"
    if [[ -z "${cur//[[:space:]]/}" ]]; then
      local val
      val="$(openssl rand -hex "$bytes")"
      sed -i "s|^${key}=.*|${key}=${val}|" "$env_file"
    fi
  else
    printf '%s=%s\n' "$key" "$(openssl rand -hex "$bytes")" >> "$env_file"
  fi
}

if grep -qE '^RAPPHIM_ADULT_INFRA_ENABLED=' "$env_file"; then
  sed -i 's|^RAPPHIM_ADULT_INFRA_ENABLED=.*|RAPPHIM_ADULT_INFRA_ENABLED=true|' "$env_file"
else
  printf 'RAPPHIM_ADULT_INFRA_ENABLED=true\n' >> "$env_file"
fi

set_env_if_empty POSTGRES_PASSWORD 24
set_env_if_empty ADULT_GATE_SECRET 32
set_env_if_empty ADULT_KYC_ENCRYPTION_KEY 32
set_env_if_empty WORKER_SHARED_SECRET 32
chmod 600 "$env_file"
EOF
}

# --------------------------------------------------------------- xem log roi thoi
if [[ "$LOGS_ONLY" == 1 ]]; then
  resolve_compose_args
  ssh_run "cd ~/$REMOTE_DIR && docker compose ${COMPOSE_ARGS:+$COMPOSE_ARGS }logs --tail 60 -f"
  exit 0
fi

# --------------------------------------------------------------- kiem tra dau vao
say "Kiểm tra kết nối tới $SSH_HOST"
if ! ssh_run 'docker compose version >/dev/null 2>&1'; then
  echo "Không vào được máy đích, hoặc máy đó chưa có Docker Compose." >&2
  echo "Khoá đang dùng: $SSH_KEY" >&2
  exit 1
fi

# --------------------------------------------------------------- gui ma nguon
say "Gửi mã nguồn"
# Bo cac thu muc sinh ra khi build va tep cau hinh rieng: .env tren may dich do nguoi
# dung tu giu, ghi de len la mat khoa.

# Xoa ma nguon cu truoc khi gui ban moi.
#
# Giai nen tar chi ghi de len tep dang co, no khong xoa tep da bi xoa o ban moi. Da
# gap that: doi ten mot trang roi deploy, trang cu van con tren may dich va van build
# vao anh. Chi xoa dung cac thu muc chua ma nguon - .env cua nguoi dung nam o goc va
# duoc giu nguyen.
ssh_run "cd ~/$REMOTE_DIR 2>/dev/null && rm -rf backend frontend docs dub worker || true"

tar czf - -C "$HERE" \
  --exclude=node_modules \
  --exclude=target \
  --exclude=.next \
  --exclude=.git \
  --exclude='*.log' \
  --exclude=.env \
  --exclude=__pycache__ \
  --exclude=ttsenv \
  --exclude=_media \
  backend frontend docs dub worker docker-compose.yml docker-compose.prod.yml docker-compose.adult.yml Corefile .env.example \
  | ssh_run "mkdir -p ~/$REMOTE_DIR && tar xzf - -C ~/$REMOTE_DIR"

# Lan dau chay thi chua co .env, tao san mot ban tu mau de compose khong hong.
ssh_run "test -f ~/$REMOTE_DIR/.env || { cp ~/$REMOTE_DIR/.env.example ~/$REMOTE_DIR/.env; echo 'Đã tạo .env từ mẫu - nhớ điền khoá ZCloud.'; }"

# --------------------------------------------------------------- dung lai
resolve_compose_args
if [[ "$WITH_ADULT" == 1 ]]; then
  say "Đảm bảo cấu hình & secret /phim18 trong .env trên máy đích"
  ensure_remote_adult_env
fi

if [[ "$BUILD" == 1 ]]; then
  say "Build ảnh và khởi động (mất vài phút lần đầu)"
  ssh_run "cd ~/$REMOTE_DIR && docker compose ${COMPOSE_ARGS:+$COMPOSE_ARGS }up -d --build"
else
  say "Khởi động lại (không build)"
  ssh_run "cd ~/$REMOTE_DIR && docker compose ${COMPOSE_ARGS:+$COMPOSE_ARGS }up -d"
fi

# --------------------------------------------------------------- kiem tra
say "Chờ dịch vụ sẵn sàng"
ok=0
for _ in $(seq 1 30); do
  sleep 3
  if curl -fsS --max-time 5 "$API_URL/actuator/health" >/dev/null 2>&1 \
    && curl -fsS --max-time 5 "$WEB_URL/" >/dev/null 2>&1; then
    ok=1
    break
  fi
done

ssh_run "cd ~/$REMOTE_DIR && docker compose ${COMPOSE_ARGS:+$COMPOSE_ARGS }ps --format 'table {{.Name}}\t{{.Status}}\t{{.Ports}}'"

if [[ "$ok" == 1 ]]; then
  say "Xong: $WEB_URL"
else
  echo
  echo "Container đã chạy nhưng chưa trả lời trong 90 giây." >&2
  echo "Xem log bằng: ./deploy.sh --logs" >&2
  exit 1
fi
