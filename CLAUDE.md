# CLAUDE.md — hướng dẫn cho AI agent làm việc trên toikhoe.net

Cổng tri thức sức khỏe cộng đồng tiếng Việt. Người đọc gồm người cao tuổi, người thị lực kém, người dùng điện thoại cấu hình thấp, mạng chập chờn. **An toàn y khoa và khả năng truy cập quan trọng hơn hiệu ứng.**

## Lệnh

```bash
npm run dev        # máy chủ phát triển :4321
npm run build      # astro build → kiểm tra schema mọi bài → lập chỉ mục Pagefind (scripts/reindex.ts)
npm run index      # chỉ kiểm tra schema + lập chỉ mục lại
npm run test:api   # 100 ca kiểm thử end-to-end trên bản build — PHẢI đạt 100% trước khi bàn giao
npx tsc --noEmit   # kiểm tra kiểu cho .ts (astro check đang lỗi công cụ với Astro 5.18)
```

## Quy tắc bất biến

1. **Bài viết đọc lúc chạy, không qua Astro content collections.** `src/content.config.ts` chỉ khai báo collection với loader rỗng. Mọi đọc/ghi bài đi qua `src/lib/article-manager.ts`; không import `astro:content` để lấy bài.
2. **Schema là nguồn sự thật**: `src/content/config.ts` (Zod, `.strict()`). Thêm trường frontmatter → sửa schema, `serializeArticle` (thứ tự khóa), `scripts/gen-decap-config.mjs`, OpenAPI (`src/pages/api/v1/openapi.json.ts`), và test.
3. **Chỉ bài `medically_approved` được công khai** (trang, sitemap, Pagefind, API public, trợ lý). Duyệt chỉ qua `POST /api/v1/admin/articles/{slug}/approve` với `reviewerId` có hồ sơ trong `src/content/reviewers/`.
4. **Không bao giờ ghi file ngoài `CONTENT_DIR`/`DATA_DIR`.** Dùng `assertSlug` + `safeJoin`; ghi nguyên tử; mọi thay đổi đi qua hàng đợi `serialize()` và gọi `afterChange()` (git, reindex, audit).
5. **Trợ lý Hỏi - Đáp** chỉ dùng đoạn trích từ bài đã duyệt, luôn trích `[n]`, từ chối chẩn đoán/kê đơn, nhắc gọi 115 khi có dấu hiệu cấp cứu. Model mặc định `claude-opus-5-5` (biến `ASSISTANT_MODEL`), dùng `@anthropic-ai/sdk`, kiểm tra `stop_reason === 'refusal'`, bật fallback phía máy chủ.
6. **Biến môi trường đọc lúc chạy** qua `src/lib/env.ts` (`process.env`), không dùng `import.meta.env` cho bí mật.
7. Không bịa số điện thoại đường dây nóng, liều thuốc, hay số liệu y khoa. Mọi khẳng định y khoa trong bài cần tài liệu tham khảo (WHO, Bộ Y tế, hiệp hội chuyên ngành).

## Giao diện — bắt buộc đối chiếu skills trong `.claude/skills/`

- `medical-frontend-design` (ưu tiên cao nhất): token màu đã đo tương phản, cỡ chữ gốc 18px, vùng chạm ≥ 48px, thứ tự khối trong trang bài, khối y khoa bắt buộc (tóm tắt dễ hiểu, dấu hiệu nguy hiểm, người thẩm định, miễn trừ trách nhiệm, giấy phép), in A4.
- `seo-schema-architecture`: HTML ngữ nghĩa, một H1, JSON-LD `MedicalWebPage` + `BreadcrumbList` + `FAQPage`, bảng chấm điểm 100 (cài đặt trong `src/lib/seo-analyzer.ts`).
- `web-design-guidelines`, `ui-ux-pro-max`, `frontend-design`: kiểm tra chung về truy cập, tương tác, chất lượng thị giác.

Không dùng lưới thẻ (card grid) trang trí, không màu chỉ để trang trí, không hoạt ảnh khi `prefers-reduced-motion`. Mọi điều khiển dùng được bằng bàn phím, có nhãn tiếng Việt.

## Bản đồ mã

| Tệp | Vai trò |
|---|---|
| `src/lib/article-manager.ts` | CRUD bài, duyệt, lưu trữ, phiên bản (`data/revisions`), audit (`data/audit-logs.jsonl`), git commit |
| `src/lib/auth.ts` | Bearer key → vai trò tối đa, `X-Admin-Role` không vượt mức, rate limit, `guarded()` |
| `src/lib/markdown.ts` | Render Markdown an toàn (rehype-sanitize), phân tích heading/link/ảnh, `validateBody` |
| `src/lib/seo-analyzer.ts` | `auditArticle`, `siteMetrics`, Umami, Google Search Console (JWT RS256) |
| `src/lib/search-indexer.ts` | Pagefind: bản ghi có dấu + không dấu, ghi thư mục tạm rồi đổi tên |
| `src/lib/assistant.ts` | BM25 trên đoạn trích + Claude (tùy chọn) |
| `src/layouts/ArticleLayout.astro` | Trang bài: JSON-LD, mục lục, FAQ, tài liệu tham khảo, miễn trừ |
| `scripts/test-api.mjs` | Kiểm thử end-to-end trên bản sao nội dung tạm |

## Khi thêm bài viết mẫu

Thân bài bắt đầu bằng `##` (không có `#`), không `import`/`export`. Cần ≥ 2 liên kết nội bộ tới bài/chuyên mục **đã tồn tại**, ≥ 1 tài liệu tham khảo uy tín, `plainSummary`, `redFlags` khi phù hợp, `faq`. Chạy `npm run index` để kiểm tra schema.
