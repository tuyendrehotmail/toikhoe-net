# Triển khai toikhoe.net lên VPS (HTTPS tự động)

Kiến trúc: **Caddy** (cổng 80/443, tự xin chứng chỉ Let's Encrypt) → **toikhoe** (Astro SSR, cổng 4321 nội bộ).
Bài viết (`src/content`) và nhật ký (`data`) nằm trên ổ đĩa VPS, không mất khi dựng lại ảnh.

## 1. Chuẩn bị

| Cần có | Ghi chú |
|---|---|
| VPS Linux (Ubuntu 22.04/24.04) | ≥ 1 vCPU, 1–2 GB RAM, 20 GB ổ đĩa |
| Tên miền | Ví dụ `toikhoe.net` |
| Bản ghi DNS | `A  @  → IP VPS` và `A  www → IP VPS` (thêm `AAAA` nếu có IPv6) |
| Tường lửa | Mở cổng 22, 80, 443 (TCP) và 443 (UDP) |

Kiểm tra DNS đã trỏ đúng trước khi chạy (Caddy cần điều này để xin chứng chỉ):

```bash
dig +short toikhoe.net
```

## 2. Cài Docker trên VPS

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # đăng xuất rồi đăng nhập lại
```

## 3. Lấy mã nguồn và cấu hình

```bash
git clone https://github.com/tuyendrehotmail/toikhoe-net.git
cd toikhoe-net
cp .env.example .env
nano .env
```

Trong `.env`, tối thiểu đặt:

```ini
SITE_URL=https://toikhoe.net
DOMAIN=toikhoe.net
TRUST_PROXY=true
TOIKHOE_ADMIN_API_KEY=<chuỗi ngẫu nhiên ≥ 32 ký tự>
```

Tạo khóa ngẫu nhiên: `openssl rand -hex 32`

Container chạy bằng người dùng `node` (uid 1000), cần quyền ghi thư mục nội dung:

```bash
mkdir -p data/revisions
sudo chown -R 1000:1000 src/content data
```

## 4. Chạy

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f caddy
```

Thấy dòng `certificate obtained successfully` là xong. Mở `https://toikhoe.net`.

Gõ ngắn hơn: `export COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml` rồi dùng `docker compose up -d`.

## 5. Cập nhật phiên bản mới

```bash
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## 6. Sao lưu

Chỉ cần sao lưu hai thư mục: `src/content` và `data`.

```bash
tar czf toikhoe-backup-$(date +%F).tgz src/content data
```

## Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| Caddy báo lỗi xin chứng chỉ | DNS chưa trỏ về VPS, hoặc cổng 80/443 bị chặn |
| Trang báo 502 | Container `toikhoe` chưa khỏe: `docker compose ps`, xem log `toikhoe` |
| Lỗi ghi bài (EACCES) | Chưa `chown 1000:1000` cho `src/content` và `data` |
| Sitemap hiện sai tên miền | `SITE_URL` trong `.env` sai — sửa rồi chạy lại với `--build` |
