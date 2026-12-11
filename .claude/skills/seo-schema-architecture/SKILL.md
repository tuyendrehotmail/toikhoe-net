---
name: seo-schema-architecture
description: Quy tắc Semantic HTML5, Core Web Vitals và JSON-LD (MedicalWebPage, FAQPage, BreadcrumbList, MedicalOrganization) cho toikhoe.net. Dùng khi tạo trang, layout, endpoint sitemap/robots, hoặc sửa seo-analyzer.
---

# SEO & Schema Architecture — toikhoe.net

## 1. Semantic HTML5

- Khung trang: `<header>` → `<nav aria-label="Chính">` → `<main id="noi-dung">` → `<footer>`. Bài viết bọc trong `<article>`, phần phụ trong `<aside>`.
- **Một H1 duy nhất mỗi trang.** Nội dung MDX của bài viết *không được* chứa `# ` (H1) — layout đã render H1 từ `title`. Bắt đầu nội dung từ `##`.
- Ngày tháng dùng `<time datetime="YYYY-MM-DD">`.
- Breadcrumbs là `<nav aria-label="Đường dẫn">` chứa `<ol>`, mục cuối có `aria-current="page"`.
- `<html lang="vi">`, `<meta name="viewport" content="width=device-width, initial-scale=1">` (không chặn zoom).

## 2. Thẻ meta mỗi trang

| Thẻ | Quy tắc |
|---|---|
| `<title>` | 50–60 ký tự, dạng `{seoTitle hoặc title} | Tôi Khỏe` |
| `meta description` | 140–160 ký tự, có từ khóa chính, câu hoàn chỉnh |
| `link rel=canonical` | URL tuyệt đối `https://toikhoe.net/...`, không query string |
| Open Graph | `og:title`, `og:description`, `og:url`, `og:type` (`article` cho bài viết), `og:locale=vi_VN` |
| `article:modified_time` | = `updatedDate` |
| `meta robots` | `noindex` cho trang 404 và trang tìm kiếm |

## 3. JSON-LD bắt buộc

**Mọi bài viết** (`/bai-viet/[slug]`):
1. `MedicalWebPage` — `name`, `headline`, `description`, `url`, `inLanguage: "vi"`, `datePublished`, `dateModified`, `lastReviewed`, `reviewedBy` (`Person` với `jobTitle`, `affiliation`), `audience` (`MedicalAudience` / `Patient`), `about` (`MedicalCondition` kèm `code` → `MedicalCode { codeValue, codingSystem: "ICD-11" }` nếu có), `citation` (danh sách tài liệu tham khảo), `license: "https://creativecommons.org/licenses/by/4.0/"`, `publisher` → `MedicalOrganization`.
2. `BreadcrumbList` — Trang chủ → Chuyên mục → Bài viết.
3. `FAQPage` — chỉ khi bài có ≥ 1 mục `faq`; câu trả lời phải trùng khớp với nội dung hiển thị trên trang.

**Trang chủ:** `MedicalOrganization` + `WebSite` (kèm `potentialAction` `SearchAction` nếu có tìm kiếm).
**Chuyên mục:** `CollectionPage` + `BreadcrumbList`.

Quy tắc: JSON-LD sinh từ cùng dữ liệu hiển thị (không nhồi nội dung ẩn); escape `<` thành `<` khi chèn vào `<script type="application/ld+json">`.

## 4. Sitemap & robots

- `robots.txt` khai báo `Sitemap: https://toikhoe.net/sitemap-index.xml`; chặn `/api/` và `/admin/`.
- Sitemap sinh động lúc request (bài mới duyệt xuất hiện ngay), chỉ chứa bài `medically_approved`, `lastmod = updatedDate`.

## 5. Core Web Vitals

- **LCP < 2.5s:** trang tĩnh prerender; không ảnh hero nặng; font tự host, preload một file weight chính.
- **CLS < 0.1:** mọi `<img>` có `width`/`height`; script trợ năng áp dụng cỡ chữ trước first paint.
- **INP < 200ms:** JS tối thiểu, không framework phía client; Pagefind chỉ tải khi mở hộp tìm kiếm.
- Không chặn render bằng CSS/JS bên thứ ba.

## 6. E-E-A-T y khoa

- Mỗi bài: tác giả, người thẩm định y khoa (hồ sơ tại `/hoi-dong-chuyen-mon#id`), ngày thẩm định, hạn tái thẩm định (mặc định 12 tháng).
- ≥ 2 tài liệu tham khảo, ưu tiên nguồn uy tín: `who.int`, `moh.gov.vn`, `pubmed.ncbi.nlm.nih.gov`, `ncbi.nlm.nih.gov`, `cdc.gov`, `unicef.org`.
- ≥ 2 liên kết nội bộ tới bài/chuyên mục liên quan.

## 7. Thang điểm On-Page (dùng trong `src/lib/seo-analyzer.ts`)

| Hạng mục | Điểm |
|---|---|
| Độ dài title 50–60 | 10 |
| Meta description 140–160 | 10 |
| Không có H1 trong thân bài + ≥ 2 H2 | 10 |
| Ảnh có alt mô tả (hoặc không có ảnh) | 5 |
| ≥ 2 liên kết nội bộ, không liên kết gãy | 10 |
| Từ khóa chính xuất hiện ở title, description, thân bài | 10 |
| Có FAQ (→ FAQPage) | 10 |
| ≥ 2 tài liệu tham khảo, ≥ 1 nguồn uy tín | 15 |
| Còn hạn thẩm định y khoa | 10 |
| Độ dài thân bài ≥ 500 từ | 5 |
| Có tóm tắt dễ hiểu + mã ICD-11 / dấu hiệu nguy hiểm | 5 |
| **Tổng** | **100** |
