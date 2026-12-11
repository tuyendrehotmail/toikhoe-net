# Tôi Khỏe — toikhoe.net

**Cổng tri thức Chăm sóc Sức khỏe Cộng đồng mã nguồn mở**, xây theo định hướng Hàng hóa công kỹ thuật số (Digital Public Goods) và WHO SMART Guidelines.

- Mã nguồn: [Apache 2.0](LICENSE) · Nội dung bài viết: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.vi)
- Mọi bài viết công khai đều đã được **bác sĩ có hồ sơ công khai thẩm định** (`medically_approved`), có ngày thẩm định và hạn thẩm định lại.
- Đọc được khi mất mạng (PWA), tìm kiếm tiếng Việt có dấu/không dấu (Pagefind), chuẩn truy cập WCAG 2.2 AA.

> ⚠️ Nội dung trên trang không thay thế việc khám và điều trị. Khẩn cấp gọi **115**.

## Kiến trúc

| Thành phần | Công nghệ | Ghi chú |
|---|---|---|
| Khung | Astro 5 `output: 'server'` + `@astrojs/node` standalone | Trang chủ, Giới thiệu, Giấy phép, Sơ cứu khẩn cấp được prerender; bài viết, chuyên mục, API render động |
| Nội dung | MDX trong `src/content/articles/<chuyên-mục>/<slug>.mdx` | Đọc **lúc chạy**, kiểm tra bằng Zod schema (`src/content/config.ts`) → API sửa bài là hiển thị ngay, không cần build lại |
| Thẩm định | `src/content/reviewers/*.json` | Hồ sơ Hội đồng chuyên môn (bản mẫu có cờ `isSample`) |
| Tìm kiếm | Pagefind (Node API) | Lập chỉ mục lại tự động sau mỗi thay đổi qua API (debounce 0,8 s) |
| Offline | `@vite-pwa/astro` (Workbox) | Bài `offlineEssential: true` và trang Sơ cứu khẩn cấp được lưu sẵn |
| Quản trị | REST API `/api/v1/` + Decap CMS tại `/admin/` | Nhật ký kiểm toán `data/audit-logs.jsonl`, bản sao lưu `data/revisions/` |
| Hỏi - Đáp | `/api/v1/assistant` | RAG chỉ từ bài đã duyệt, luôn trích nguồn, từ chối chẩn đoán/kê đơn; dùng Claude nếu có `ANTHROPIC_API_KEY`, nếu không trả lời dạng trích đoạn |

## Chạy thử

Yêu cầu Node.js ≥ 20.3 (khuyên dùng 22).

```bash
npm ci
cp .env.example .env
# Tạo khóa admin ≥ 32 ký tự rồi dán vào TOIKHOE_ADMIN_API_KEY trong .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm run dev          # http://localhost:4321  (tìm kiếm: chạy `npm run index` một lần)
npm run build        # astro build + kiểm tra schema mọi bài + lập chỉ mục Pagefind
npm start            # chạy bản build
npm run test:api     # kiểm thử end-to-end 100 ca trên bản build (dùng bản sao nội dung tạm)
```

### Docker

```bash
cp .env.example .env   # điền TOIKHOE_ADMIN_API_KEY
docker compose up -d --build
```

`./src/content` và `./data` được mount làm volume, nên bài viết tạo qua API không mất khi build lại ảnh. Container chạy bằng người dùng `node` (uid 1000): thư mục mount phải ghi được bởi uid này (`sudo chown -R 1000:1000 src/content data`). Đặt container sau reverse proxy có HTTPS (Caddy/Nginx) và giữ `TRUST_PROXY=true` để giới hạn tần suất theo IP thật.

Tự động `git commit` sau mỗi thay đổi hoạt động khi `CONTENT_DIR` nằm trong một Git repo (chạy ngoài Docker từ bản clone, hoặc mount một thư mục nội dung là Git repo riêng). Nếu không, API trả `"git": "not_a_repo"` và vẫn hoạt động bình thường.

## Admin API

> Biên tập viên và bác sĩ thẩm định: xem **[Hướng dẫn quản trị nội dung](docs/huong-dan-quan-tri.md)** (quy trình duyệt, hồ sơ người thẩm định, lệnh PowerShell có sẵn).

Tài liệu OpenAPI 3.1: **`https://toikhoe.net/api/v1/openapi.json`** (dán vào Swagger UI / Postman / Insomnia).

### Xác thực & vai trò

| Header | Giá trị |
|---|---|
| `Authorization` | `Bearer <TOIKHOE_ADMIN_API_KEY>` (hoặc khóa reviewer / SEO) |
| `X-Admin-Actor` | Mã người thao tác, ghi vào nhật ký, ví dụ `bs-tran-van-hung` |
| `X-Admin-Role` | `admin` \| `medical_reviewer` \| `seo_analyst` |

Vai trò không thể vượt mức tối đa của khóa: `TOIKHOE_REVIEWER_API_KEY` tối đa `medical_reviewer`, `TOIKHOE_SEO_API_KEY` chỉ `seo_analyst`. Gửi `X-Admin-Role: admin` bằng khóa SEO sẽ bị từ chối 403.

| Thao tác | admin | medical_reviewer | seo_analyst |
|---|:-:|:-:|:-:|
| GET danh sách / chi tiết / SEO | ✓ | ✓ | ✓ |
| POST tạo, PUT/PATCH sửa | ✓ | ✓ | |
| POST `/approve` duyệt / từ chối | ✓ | ✓ | |
| Đăng thẳng `medically_approved`, sửa trường thẩm định | ✓ | | |
| DELETE lưu trữ / xóa vĩnh viễn | ✓ | | |

Bảo vệ: so sánh khóa thời gian hằng, giới hạn tần suất theo IP (`API_RATE_LIMIT_PER_MINUTE`), chặn path traversal (slug chỉ `a-z0-9-`, đường dẫn được kiểm tra nằm trong `CONTENT_DIR`), Zod strict schema (trường lạ bị từ chối), nội dung không được chứa `import`/`export` MDX hay thẻ H1, giới hạn kích thước body, ghi tệp nguyên tử, hàng đợi ghi tuần tự.

### Ví dụ curl

```bash
export TK=https://toikhoe.net
export KEY=<TOIKHOE_ADMIN_API_KEY>
AUTH=(-H "Authorization: Bearer $KEY" -H "X-Admin-Actor: bs-tran-van-hung" -H "X-Admin-Role: medical_reviewer")
```

**Danh sách bài (lọc + phân trang)**

```bash
curl -s "$TK/api/v1/admin/articles?status=medically_approved&category=benh-truyen-nhiem&page=1&limit=20" "${AUTH[@]}"
curl -s "$TK/api/v1/admin/articles?needsReview=true" "${AUTH[@]}"   # bản nháp + bài quá hạn thẩm định
```

**Chi tiết một bài** (frontmatter, MDX thô, điểm SEO)

```bash
curl -s "$TK/api/v1/admin/articles/sot-xuat-huyet-dau-hieu-canh-bao" "${AUTH[@]}"
```

**Tạo bài mới** — slug tự sinh từ tiêu đề tiếng Việt, mặc định `draft` (chưa công khai). Trả `201` kèm URL `https://toikhoe.net/bai-viet/<slug>`.

```bash
curl -s -X POST "$TK/api/v1/admin/articles" "${AUTH[@]}" -H "Content-Type: application/json" -d '{
  "title": "Rửa tay đúng cách bằng xà phòng để phòng bệnh",
  "description": "Sáu bước rửa tay bằng xà phòng và nước sạch theo khuyến nghị của Tổ chức Y tế Thế giới và thời điểm cần rửa tay.",
  "category": "benh-truyen-nhiem",
  "keywords": ["rửa tay", "phòng bệnh"],
  "author": "Ban biên tập Tôi Khỏe",
  "references": [{"title": "Hand hygiene: why, how and when", "publisher": "World Health Organization", "url": "https://www.who.int/publications/m/item/hand-hygiene-why-how-and-when", "year": 2009}],
  "body": "## Vì sao cần rửa tay\n\nBàn tay mang nhiều vi khuẩn...\n"
}'
```

**Sửa một phần** (bản cũ được lưu vào `data/revisions/<slug>/`; `updatedDate` tự cập nhật)

```bash
curl -s -X PATCH "$TK/api/v1/admin/articles/rua-tay-dung-cach-bang-xa-phong-de-phong-benh" "${AUTH[@]}" \
  -H "Content-Type: application/json" -d '{"description": "Mô tả mới dài từ 50 đến 220 ký tự ..."}'
```

`PUT` thay toàn bộ frontmatter + `body`. Không đổi được `slug` (URL sẽ gãy). Khi người không phải admin sửa nội dung bài đã duyệt, bài tự chuyển về `editorial_reviewed` và cần duyệt lại.

**Duyệt / từ chối y khoa** — `reviewerId` phải có hồ sơ trong `src/content/reviewers/`. Duyệt xong bài hiển thị ngay.

```bash
curl -s -X POST "$TK/api/v1/admin/articles/rua-tay-dung-cach-bang-xa-phong-de-phong-benh/approve" "${AUTH[@]}" \
  -H "Content-Type: application/json" \
  -d '{"action": "approve", "reviewerId": "bs-tran-van-hung", "reviewerName": "Trần Văn Hùng", "reviewNotes": "Nội dung chính xác.", "nextReviewMonths": 12}'

curl -s -X POST "$TK/api/v1/admin/articles/<slug>/approve" "${AUTH[@]}" \
  -H "Content-Type: application/json" \
  -d '{"action": "reject", "reviewerId": "bs-tran-van-hung", "reviewNotes": "Bổ sung liều ORS theo cân nặng."}'
```

**Lưu trữ (soft delete)** → chuyển sang `src/content/_archived/`. **Xóa vĩnh viễn** cần thêm header xác nhận.

```bash
ADMIN=(-H "Authorization: Bearer $KEY" -H "X-Admin-Actor: admin-01" -H "X-Admin-Role: admin")
curl -s -X DELETE "$TK/api/v1/admin/articles/<slug>" "${ADMIN[@]}"
curl -s -X DELETE "$TK/api/v1/admin/articles/<slug>?permanent=true" "${ADMIN[@]}" -H "X-Confirm-Delete: <slug>"
```

**Đo lường SEO**

```bash
SEO=(-H "Authorization: Bearer $SEO_KEY" -H "X-Admin-Actor: seo-team" -H "X-Admin-Role: seo_analyst")
curl -s "$TK/api/v1/seo/metrics" "${SEO[@]}"                  # toàn trang; ?traffic=false bỏ qua Umami/GSC
curl -s "$TK/api/v1/seo/audit/do-huyet-ap-tai-nha-dung-cach" "${SEO[@]}"   # điểm 0–100 + gợi ý
```

`/seo/metrics` gồm: `indexability` (số bài công khai, theo trạng thái/chuyên mục, độ phủ JSON-LD, sitemap, robots), `onPage` (điểm trung bình, phân bố hạng, tỉ lệ đạt title/meta/heading/alt/liên kết nội bộ, liên kết gãy), `medicalFreshness` (bài quá hạn thẩm định, sắp đến hạn, nguồn uy tín), `technical` (service worker, chỉ mục Pagefind), `traffic` (Umami và Google Search Console; trả `"connector": "not_configured"` khi chưa khai báo khóa).

**Công khai (không cần khóa)**

```bash
curl -s "$TK/api/v1/public/articles.json"                       # dữ liệu mở CC BY 4.0
curl -s -X POST "$TK/api/v1/assistant" -H "Content-Type: application/json" \
  -d '{"question": "Dấu hiệu cảnh báo sốt xuất huyết là gì?"}'
```

### Mã lỗi

`400` tham số/JSON sai · `401` thiếu/sai khóa · `403` vai trò không đủ quyền · `404` không có bài · `409` trùng slug · `413` body quá lớn · `415` không phải JSON · `422` bài viết không hợp lệ (kèm `details`) · `428` thiếu xác nhận xóa vĩnh viễn · `429` vượt giới hạn tần suất · `503` chưa cấu hình khóa API. Mọi lỗi có dạng `{"error": {"code", "message", "details?"}}`.

## Quản trị qua giao diện (Decap CMS)

`/admin/` dùng Decap CMS cho biên tập viên không quen API. Chạy cục bộ: `npx decap-server` rồi mở `http://localhost:4321/admin/`. Khi triển khai, sửa `backend.repo` trong `scripts/gen-decap-config.mjs`, chạy lại `node scripts/gen-decap-config.mjs`, và cấu hình máy chủ OAuth GitHub. Decap chỉ tạo/sửa **bản nháp**; việc duyệt y khoa luôn đi qua `POST /approve` để có dấu vết kiểm toán.

## Cấu trúc thư mục

```
src/content/config.ts          Zod schema bài viết & hồ sơ chuyên gia (nguồn sự thật)
src/content/articles/<cm>/     Bài viết .mdx theo 7 chuyên mục
src/content/_archived/         Bài đã lưu trữ
src/content/reviewers/         Hồ sơ Hội đồng chuyên môn
src/lib/article-manager.ts     Đọc/ghi bài, phiên bản, kiểm toán, git
src/lib/auth.ts                Xác thực, vai trò, rate limit
src/lib/seo-analyzer.ts        Chấm điểm SEO + Umami + Search Console
src/lib/search-indexer.ts      Pagefind
src/lib/assistant.ts           Trợ lý Hỏi - Đáp RAG
src/pages/api/v1/              REST API + openapi.json
data/audit-logs.jsonl          Nhật ký kiểm toán (JSON Lines)
data/revisions/<slug>/         Bản sao lưu trước mỗi lần sửa/xóa
scripts/test-api.mjs           Kiểm thử end-to-end
.claude/skills/                Bộ kỹ năng thiết kế & SEO y khoa dùng khi phát triển giao diện
```

## Đóng góp

Xem [CONTRIBUTING.md](CONTRIBUTING.md). Nội dung y khoa cần nguồn tham khảo uy tín (WHO, Bộ Y tế, hiệp hội chuyên ngành) và phải được thành viên Hội đồng chuyên môn duyệt trước khi công khai.
