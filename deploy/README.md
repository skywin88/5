# Hướng dẫn Deploy 1 lệnh lên VPS / Google Cloud & Lưu trữ Data lên Disk

## 1. Chuẩn bị Ổ đĩa dữ liệu bền vững trên Google Cloud (GCP Persistent Disk)
Dữ liệu khách hàng (22 tệp JSON, ảnh đại diện, hình nền VIP, GIF cộng đồng, video Hero) nằm toàn bộ trong `/app/data`.
> **Lưu ý:** Không dùng Google Drive Sync cho thư mục này vì backend ghi dữ liệu bằng thao tác đổi tên nguyên tử `ATOMIC_MOVE` trên hệ thống tệp Linux. Hãy dùng **Google Cloud Persistent Disk (SSD)** gắn thẳng vào VM.

### Bước gắn ổ đĩa trên Google Cloud Console / CLI:
1. Tạo ổ đĩa SSD bền vững (ví dụ `50 GB`) cùng zone với máy ảo VM:
   ```bash
   gcloud compute disks create rapphim-data-disk --size=50GB --type=pd-ssd --zone=asia-southeast1-a
   gcloud compute instances attach-disk YOUR_VM_NAME --disk=rapphim-data-disk --device-name=rapphim-data --zone=asia-southeast1-a
   ```
2. SSH vào VPS, kiểm tra tên thiết bị ổ đĩa mới vừa gắn:
   ```bash
   ls -l /dev/disk/by-id/google-rapphim-data
   ```

---

## 2. Chạy toàn bộ Frontend + Backend + PostgreSQL + Redis + Worker chỉ với 1 lệnh

- **Chạy đầy đủ cả Web chính + `/phim18` (PostgreSQL 16 + Redis 7 + Worker FFmpeg) trên cùng 1 ổ Disk:**
```bash
git clone <URL_REPO_CUA_BAN> vuaphim
cd vuaphim
sudo bash deploy/gcp_deploy.sh --disk /dev/disk/by-id/google-rapphim-data --data-dir /mnt/disks/rapphim-data --with-adult
```
- **Hoặc chỉ chạy Web chính (JSON + Caffeine, chưa cần Postgres/Redis):**
```bash
sudo bash deploy/gcp_deploy.sh --disk /dev/disk/by-id/google-rapphim-data --data-dir /mnt/disks/rapphim-data
```
*(Nếu dùng VPS thường không gắn thêm ổ thứ 2, bỏ `--disk ... --data-dir ...` — script tự lưu vào `/var/lib/rapphim-data/{app-data,pgdata,redisdata}`)*

### Script tự động thực hiện:
1. Tự cài Docker Engine & Docker Compose v2 nếu VPS mới tinh chưa có.
2. Tự tạo `/swapfile` `2 GB` nếu VPS dưới `3.2 GB` RAM để bước `next build` / `mvn` không bị OOM.
3. Tự format `ext4` (chỉ khi ổ đĩa mới chưa có filesystem), mount vào `/mnt/disks/rapphim-data`, thêm vào `/etc/fstab` theo `UUID`, và tự **seed** dữ liệu từ `backend/data` vào `app-data` nếu `app-data` đang trống.
4. Khi bật `--with-adult` (hoặc `RAPPHIM_ADULT_INFRA_ENABLED=true` trong `.env`): tự ghép `docker-compose.adult.yml`, map cả `app-data`, `pgdata` (PostgreSQL `chmod 700` + `chown`), `redisdata` (Redis) lên chung ổ Disk, đồng thời tự sinh `POSTGRES_PASSWORD`, `ADULT_GATE_SECRET`, `ADULT_KYC_ENCRYPTION_KEY`, `WORKER_SHARED_SECRET` nếu còn trống.
5. Tự tạo tệp `.env` từ `.env.example`, sinh `ADMIN_TOKEN`, các khóa session, nhận diện IP Public, kiểm tra `docker compose config -q`, khởi động và chờ healthcheck của `backend`, `web`, `postgres`, `redis`.
6. Ở lần khởi động đầu tiên có `adult-warehouse.json` sẵn dữ liệu, Backend tự chạy Flyway (`V1..V4`) và tự đồng bộ lô dữ liệu ban đầu sang PostgreSQL (`bootstrapDbFromJsonIfEmpty`).

---

## 3. Gắn tên miền HTTPS (Nginx + Cloudflare) chạy ổn định

1. Trỏ tên miền về IP Public của VPS (có thể bật đám mây cam Cloudflare SSL `Full (Strict)`).
2. Cài Nginx trên host trỏ về `http://127.0.0.1:7100` kèm header truyền IP thật:
   ```nginx
   client_max_body_size 250M;
   location / {
       proxy_pass http://127.0.0.1:7100;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header Connection "";
       proxy_buffering off; # Quan trong cho SSE Danmaku / Xem chung & Video Range
   }
   ```
3. Mở `.env`, cập nhật `PUBLIC_WEB_URL=https://ten-mien-cua-ban.com`, rồi chạy lại:
   ```bash
   sudo bash deploy/gcp_deploy.sh
   ```
4. Bật **Snapshot tự động hằng ngày** trên Google Cloud cho ổ `rapphim-data-disk` để sao lưu dữ liệu khách hàng an toàn tuyệt đối.
