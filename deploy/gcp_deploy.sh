#!/usr/bin/env bash
# Trien khai VuaPhim (mac dinh gom Backend + Frontend + DNS + /phim18: PostgreSQL + Redis + Worker) bang 1 lenh tren VPS Ubuntu/Debian.
# Cach dung sau khi git clone:
#   sudo bash deploy/gcp_deploy.sh
# Tuy chon:
#   --data-dir /mnt/disks/rapphim-data   Gan duong dan o dia du lieu ben vung (GCP Persistent Disk)
#   --disk /dev/sdb                      Format (neu chua co filesystem) & mount tu dong o dia vao --data-dir
#   --with-adult                         Bat tuong minh ha tang /phim18 (mac dinh da bat; giu de tuong thich nguoc)
#   --no-adult                           Tat ha tang /phim18 (chi trien khai Backend + Frontend + DNS)
#   --prod-images                        Keo anh GHCR san co (docker-compose.prod.yml) thay vi build tai cho
#   --no-swap                            Khong tu tao swapfile 2GB

set -euo pipefail

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Vui long chay voi quyen sudo: sudo bash deploy/gcp_deploy.sh" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="docker-compose.yml"
DATA_DIR=""
DISK_DEVICE=""
AUTO_SWAP=1
USE_PROD_IMAGES=0
WITH_ADULT=1
ADULT_EXPLICIT=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --disk) DISK_DEVICE="${2:-}"; shift 2 ;;
    --with-adult) WITH_ADULT=1; ADULT_EXPLICIT=1; shift ;;
    --no-adult) WITH_ADULT=0; ADULT_EXPLICIT=1; shift ;;
    --prod-images) USE_PROD_IMAGES=1; COMPOSE_FILE="docker-compose.prod.yml"; shift ;;
    --no-swap) AUTO_SWAP=0; shift ;;
    -h|--help)
      sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Tham so khong hop le: $1" >&2; exit 2 ;;
  esac
done

# Tu tat WITH_ADULT neu khong truyen co va .env hien co dat RAPPHIM_ADULT_INFRA_ENABLED=false|0
if [[ "$ADULT_EXPLICIT" == 0 && -f "$ROOT_DIR/.env" ]] \
  && grep -Eq '^RAPPHIM_ADULT_INFRA_ENABLED=(false|0)[[:space:]]*$' "$ROOT_DIR/.env"; then
  WITH_ADULT=0
fi

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33m[CANH BAO] %s\033[0m\n' "$1"; }

# 1. Cai Docker Engine + Docker Compose v2 neu may chua co
install_docker_if_missing() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    systemctl enable --now docker >/dev/null 2>&1 || true
    return 0
  fi

  say "Dang cai dat Docker Engine & Docker Compose v2..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg openssl lsb-release util-linux e2fsprogs >/dev/null

  if ! command -v docker >/dev/null 2>&1; then
    curl -fsSL https://get.docker.com | sh
  fi

  if ! docker compose version >/dev/null 2>&1; then
    apt-get install -y -qq docker-compose-plugin >/dev/null
  fi

  systemctl enable --now docker
}

# 2. Tao swap 2GB neu VPS it RAM (< 3.2GB) de tranh OOM khi build Next.js/Java
ensure_swap_for_build() {
  [[ "$AUTO_SWAP" == 1 ]] || return 0
  local mem_mb swap_mb
  mem_mb="$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo)"
  swap_mb="$(awk '/SwapTotal/ {printf "%d", $2/1024}' /proc/meminfo)"
  if (( mem_mb + swap_mb < 3200 )) && [[ ! -f /swapfile ]]; then
    say "RAM + Swap hien tai (${mem_mb}+${swap_mb} MB) thap, dang tao /swapfile 2G..."
    if ! fallocate -l 2G /swapfile 2>/dev/null; then
      dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    fi
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
}

# 3. Gan o dia GCP Persistent Disk (neu truyen --disk) va chon DATA_DIR mac dinh
setup_data_disk() {
  if [[ -z "$DATA_DIR" ]]; then
    if mountpoint -q /mnt/disks/rapphim-data 2>/dev/null || [[ -n "$DISK_DEVICE" ]]; then
      DATA_DIR="/mnt/disks/rapphim-data"
    else
      DATA_DIR="/var/lib/rapphim-data"
    fi
  fi

  if [[ -n "$DISK_DEVICE" ]]; then
    if [[ ! -b "$DISK_DEVICE" ]]; then
      echo "Khong tim thay block device: $DISK_DEVICE" >&2
      exit 1
    fi
    say "Chuan bi o dia du lieu $DISK_DEVICE -> $DATA_DIR"
    if ! blkid "$DISK_DEVICE" >/dev/null 2>&1; then
      mkfs.ext4 -m 0 -E lazy_itable_init=0,lazy_journal_init=0,discard "$DISK_DEVICE"
    fi
    mkdir -p "$DATA_DIR"
    if ! mountpoint -q "$DATA_DIR"; then
      mount -o discard,defaults "$DISK_DEVICE" "$DATA_DIR"
    fi
    local uuid
    uuid="$(blkid -s UUID -o value "$DISK_DEVICE")"
    if [[ -n "$uuid" ]] && ! grep -q "$uuid" /etc/fstab; then
      echo "UUID=$uuid $DATA_DIR ext4 discard,defaults,nofail 0 2" >> /etc/fstab
    fi
  fi

  mkdir -p "$DATA_DIR/app-data"
  # Neu app-data tren disk dang trong ma repo co san backend/data thi seed 1 lan (bo qua *.tmp)
  if [[ -d "$ROOT_DIR/backend/data" && -z "$(ls -A "$DATA_DIR/app-data" 2>/dev/null)" ]]; then
    say "Seed du lieu ban dau tu backend/data -> $DATA_DIR/app-data"
    tar -cf - --exclude='*.tmp' -C "$ROOT_DIR/backend/data" . | tar -xf - -C "$DATA_DIR/app-data"
  fi
  if [[ "$WITH_ADULT" == 1 ]]; then
    mkdir -p "$DATA_DIR/pgdata" "$DATA_DIR/redisdata"
  fi
  say "Thu muc du lieu ben vung: $DATA_DIR/app-data"
}

# 4. Khoi tao .env an toan (sinh ngau nhien cac secret con trong, giu nguyen gia tri da dat)
set_env_if_empty() {
  local key="$1" val="$2" file="$3"
  if grep -qE "^${key}=" "$file"; then
    local cur
    cur="$(grep -E "^${key}=" "$file" | head -n1 | cut -d= -f2-)"
    if [[ -z "${cur// /}" ]]; then
      sed -i "s|^${key}=.*|${key}=${val}|" "$file"
    fi
  else
    printf '%s=%s\n' "$key" "$val" >> "$file"
  fi
}

detect_public_ip() {
  curl -fsS --max-time 2 -H "Metadata-Flavor: Google" \
    "http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip" 2>/dev/null \
    || curl -fsS --max-time 3 "https://api.ipify.org" 2>/dev/null \
    || hostname -I | awk '{print $1}'
}

bootstrap_env() {
  local env_file="$ROOT_DIR/.env"
  if [[ ! -f "$env_file" ]]; then
    cp "$ROOT_DIR/.env.example" "$env_file"
  fi

  local pub_ip web_port
  web_port="$(grep -E '^WEB_PORT=' "$env_file" | head -n1 | cut -d= -f2- || echo 7100)"
  web_port="${web_port:-7100}"
  pub_ip="$(detect_public_ip || true)"

  set_env_if_empty "ADMIN_TOKEN" "$(openssl rand -hex 24)" "$env_file"
  set_env_if_empty "VIEWER_SESSION_SECRET" "$(openssl rand -hex 32)" "$env_file"
  set_env_if_empty "ADMIN_SESSION_SECRET" "$(openssl rand -hex 32)" "$env_file"
  set_env_if_empty "OPAQUE_URL_SECRET" "$(openssl rand -hex 32)" "$env_file"

  if [[ "$WITH_ADULT" == 1 ]]; then
    if grep -qE '^RAPPHIM_ADULT_INFRA_ENABLED=' "$env_file"; then
      sed -i 's|^RAPPHIM_ADULT_INFRA_ENABLED=.*|RAPPHIM_ADULT_INFRA_ENABLED=true|' "$env_file"
    else
      printf 'RAPPHIM_ADULT_INFRA_ENABLED=true\n' >> "$env_file"
    fi
    set_env_if_empty "POSTGRES_PASSWORD" "$(openssl rand -hex 24)" "$env_file"
    set_env_if_empty "ADULT_GATE_SECRET" "$(openssl rand -hex 32)" "$env_file"
    set_env_if_empty "ADULT_KYC_ENCRYPTION_KEY" "$(openssl rand -hex 32)" "$env_file"
    set_env_if_empty "WORKER_SHARED_SECRET" "$(openssl rand -hex 32)" "$env_file"
  fi

  if [[ -n "$pub_ip" ]]; then
    local cur_url
    cur_url="$(grep -E '^PUBLIC_WEB_URL=' "$env_file" | head -n1 | cut -d= -f2- || true)"
    if [[ -z "${cur_url// /}" || "$cur_url" == *"192.168."* || "$cur_url" == *"localhost"* ]]; then
      sed -i "s|^PUBLIC_WEB_URL=.*|PUBLIC_WEB_URL=http://${pub_ip}:${web_port}|" "$env_file"
    fi
  fi

  chmod 600 "$env_file"
}

# 5. Ghi docker-compose.override.yml tro volumes ve disk host & cap quyen cho container non-root
write_data_override() {
  local host_data="$DATA_DIR/app-data"
  if [[ "$WITH_ADULT" == 1 ]]; then
    local pg_data="$DATA_DIR/pgdata"
    local redis_data="$DATA_DIR/redisdata"
    cat > "$ROOT_DIR/docker-compose.override.yml" <<EOF
services:
  backend:
    volumes:
      - ${host_data}:/app/data
  postgres:
    volumes:
      - ${pg_data}:/var/lib/postgresql/data
  redis:
    volumes:
      - ${redis_data}:/data
EOF
  else
    cat > "$ROOT_DIR/docker-compose.override.yml" <<EOF
services:
  backend:
    volumes:
      - ${host_data}:/app/data
EOF
  fi

  # Giu git pull sach se khi tao tep override cuc bo tren VPS
  if [[ -d "$ROOT_DIR/.git/info" ]]; then
    grep -qxF 'docker-compose.override.yml' "$ROOT_DIR/.git/info/exclude" 2>/dev/null \
      || echo 'docker-compose.override.yml' >> "$ROOT_DIR/.git/info/exclude"
  fi

  # Kiem tra UID/GID thuc te trong image de cap quyen ghi chinh xac (chown truoc khi chay container)
  local backend_img="rapphim-backend:latest"
  if [[ "$USE_PROD_IMAGES" == 1 ]]; then
    backend_img="$(grep -E '^[[:space:]]*image:[[:space:]]*.*rapphim-backend' "$ROOT_DIR/$COMPOSE_FILE" | head -n1 | awk '{print $2}' || echo 'rapphim-backend:latest')"
    local img_tag
    img_tag="$(grep -E '^TAG=' "$ROOT_DIR/.env" 2>/dev/null | head -n1 | cut -d= -f2- || echo 'latest')"
    backend_img="${backend_img//\$\{TAG:-latest\}/${img_tag:-latest}}"
  fi
  if docker image inspect "$backend_img" >/dev/null 2>&1; then
    local ids uid gid
    ids="$(docker run --rm --entrypoint sh "$backend_img" -c 'echo "$(id -u rapphim):$(id -g rapphim)"' 2>/dev/null || echo '100:101')"
    uid="${ids%%:*}"
    gid="${ids##*:}"
    chown -R "${uid}:${gid}" "$host_data"
  else
    chmod 777 "$host_data"
  fi

  if [[ "$WITH_ADULT" == 1 ]]; then
    local pg_ids="70:70"
    if docker image inspect postgres:16-alpine >/dev/null 2>&1; then
      pg_ids="$(docker run --rm --entrypoint sh postgres:16-alpine -c 'echo "$(id -u postgres):$(id -g postgres)"' 2>/dev/null || echo '70:70')"
    fi
    chown -R "$pg_ids" "$DATA_DIR/pgdata"
    chmod 700 "$DATA_DIR/pgdata"

    local redis_ids="999:1000"
    if docker image inspect redis:7-alpine >/dev/null 2>&1; then
      redis_ids="$(docker run --rm --entrypoint sh redis:7-alpine -c 'echo "$(id -u redis):$(id -g redis)"' 2>/dev/null || echo '999:1000')"
    fi
    chown -R "$redis_ids" "$DATA_DIR/redisdata"
  fi
}

# 6. Chay compose & cho healthcheck
main() {
  say "Bat dau trien khai VuaPhim tai $ROOT_DIR (WITH_ADULT=${WITH_ADULT})"
  install_docker_if_missing
  ensure_swap_for_build
  setup_data_disk
  bootstrap_env

  cd "$ROOT_DIR"

  local compose_files=(-f "$COMPOSE_FILE")
  if [[ "$WITH_ADULT" == 1 ]]; then
    compose_files+=(-f docker-compose.adult.yml)
  fi

  write_data_override

  if [[ "$USE_PROD_IMAGES" == 1 ]]; then
    say "Dang keo image san co & kiem tra cau hinh..."
    local worker_uses_ghcr=0
    if [[ "$WITH_ADULT" == 1 ]] \
      && awk '/^  adult-worker:/{f=1; next} f && /^  [^ ]/{f=0} f && /^[[:space:]]+image:[[:space:]]*ghcr\.io\//{found=1} END{exit !found}' "$ROOT_DIR/docker-compose.adult.yml"; then
      worker_uses_ghcr=1
    fi

    if [[ "$WITH_ADULT" == 1 && "$worker_uses_ghcr" == 0 ]]; then
      docker compose "${compose_files[@]}" -f docker-compose.override.yml pull --ignore-pull-failures || true
      docker compose "${compose_files[@]}" -f docker-compose.override.yml build adult-worker
    else
      if ! docker compose "${compose_files[@]}" -f docker-compose.override.yml pull; then
        if [[ "$WITH_ADULT" == 1 && "$worker_uses_ghcr" == 1 ]]; then
          warn "Khong keo duoc anh GHCR (neu rapphim-adult-worker chua duoc publish len GHCR hoac dang private, hay chay workflow publish-images.yml & mo public goi truoc; tranh build tren VPS nho tru khi VPS du RAM)."
        fi
        exit 1
      fi
    fi
    write_data_override
  else
    say "Dang build anh & chuan bi khoi dong..."
    docker compose "${compose_files[@]}" -f docker-compose.override.yml build
    write_data_override
  fi

  docker compose "${compose_files[@]}" -f docker-compose.override.yml config -q
  docker compose "${compose_files[@]}" -f docker-compose.override.yml up -d --remove-orphans

  say "Cho Backend (:8080) & Frontend (:3000) san sang..."
  local web_port backend_port ok=0
  web_port="$(grep -E '^WEB_PORT=' .env | head -n1 | cut -d= -f2- || echo 7100)"
  backend_port="$(grep -E '^BACKEND_PORT=' .env | head -n1 | cut -d= -f2- || echo 7101)"
  web_port="${web_port:-7100}"
  backend_port="${backend_port:-7101}"

  for _ in $(seq 1 40); do
    if curl -fsS --max-time 4 "http://127.0.0.1:${backend_port}/actuator/health" >/dev/null 2>&1 \
      && curl -fsS --max-time 4 "http://127.0.0.1:${web_port}/login" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 3
  done

  if [[ "$ok" == 1 && "$WITH_ADULT" == 1 ]]; then
    say "Kiem tra PostgreSQL & Redis..."
    local pg_user pg_db
    pg_user="$(grep -E '^POSTGRES_USER=' .env | head -n1 | cut -d= -f2- || echo rapphim)"
    pg_db="$(grep -E '^POSTGRES_DB=' .env | head -n1 | cut -d= -f2- || echo rapphim_adult)"
    docker compose "${compose_files[@]}" -f docker-compose.override.yml exec -T postgres \
      pg_isready -U "${pg_user:-rapphim}" -d "${pg_db:-rapphim_adult}" >/dev/null
    docker compose "${compose_files[@]}" -f docker-compose.override.yml exec -T redis \
      sh -c 'if [ -n "$REDIS_PASSWORD" ]; then redis-cli -a "$REDIS_PASSWORD" ping; else redis-cli ping; fi' | grep -q PONG
  fi

  docker compose "${compose_files[@]}" -f docker-compose.override.yml ps
  local pub_url
  pub_url="$(grep -E '^PUBLIC_WEB_URL=' .env | head -n1 | cut -d= -f2- || echo "http://localhost:${web_port}")"

  if [[ "$ok" == 1 ]]; then
    say "TRIEN KHAI THANH CONG!"
    echo " - Web URL       : $pub_url"
    echo " - Backend Health: http://127.0.0.1:${backend_port}/actuator/health (chi mo noi bo localhost)"
    echo " - Thu muc Data  : ${DATA_DIR}/app-data"
    if [[ "$WITH_ADULT" == 1 ]]; then
      echo " - PG Data Disk  : ${DATA_DIR}/pgdata"
      echo " - Redis Disk    : ${DATA_DIR}/redisdata"
      local r2_ep
      r2_ep="$(grep -E '^ADULT_R2_ENDPOINT=' .env | head -n1 | cut -d= -f2- || true)"
      if [[ -z "${r2_ep// /}" ]]; then
        warn "Chua dien ADULT_R2_ENDPOINT / ADULT_R2_* trong .env (upload R2/worker tam dung fallback cuc bo cho toi khi ban dien va chay lai compose)."
      fi
    fi
    echo " - Admin Token   : $(grep -E '^ADMIN_TOKEN=' .env | cut -d= -f2-)"
    echo " - Tep cau hinh  : $ROOT_DIR/.env"
  else
    warn "Container da khoi dong nhung chua phan hoi kip sau 120s. Xem log:"
    echo "  cd $ROOT_DIR && docker compose ${compose_files[*]} -f docker-compose.override.yml logs --tail 80 -f"
    exit 1
  fi
}

main "$@"
