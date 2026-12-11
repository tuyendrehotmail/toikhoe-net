# Đóng góp cho Tôi Khỏe

Cảm ơn bạn quan tâm! Dự án nhận đóng góp ở hai mảng: **nội dung y khoa** và **mã nguồn**.

## Giấy phép

- Mã nguồn đóng góp được phát hành theo [Apache License 2.0](LICENSE).
- Nội dung bài viết đóng góp được phát hành theo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.vi). Khi gửi bài, bạn xác nhận mình có quyền phát hành nội dung đó theo giấy phép này và không sao chép văn bản có bản quyền.

## Đóng góp nội dung y khoa

1. **Viết bản nháp** qua Decap CMS (`/admin/`), Admin API (`POST /api/v1/admin/articles`), hoặc tạo tệp `.mdx` trong `src/content/articles/<chuyên-mục>/` với `reviewStatus: draft`.
2. **Yêu cầu tối thiểu**
   - Ngôn ngữ phổ thông, câu ngắn, giải thích thuật ngữ. Viết cho người lớn tuổi và người không có chuyên môn.
   - Thân bài bắt đầu bằng `##`; không dùng `#` (H1 là tiêu đề bài), không chèn `import`/`export`.
   - Mỗi khẳng định y khoa có nguồn: WHO, Bộ Y tế Việt Nam, CDC, hiệp hội chuyên ngành, hoặc tạp chí bình duyệt. Ghi vào `references`.
   - Có `plainSummary` (tóm tắt dễ hiểu), `redFlags` (khi nào cần đi viện ngay) nếu phù hợp, và ít nhất 2 liên kết nội bộ.
   - Không đưa liều thuốc cho cá nhân, không khuyên ngừng/đổi thuốc, không bịa số đường dây nóng.
3. **Thẩm định y khoa**: thành viên Hội đồng chuyên môn (có hồ sơ trong `src/content/reviewers/`) đọc và gọi `POST /api/v1/admin/articles/{slug}/approve`. Chỉ sau bước này bài mới hiển thị công khai. Mỗi bài có hạn thẩm định lại (mặc định 12 tháng).
4. **Tham gia Hội đồng chuyên môn**: gửi hồ sơ (học hàm, chuyên khoa, đơn vị công tác, chứng chỉ hành nghề) qua issue. Hồ sơ được xác minh trước khi thêm vào `src/content/reviewers/`. Ba hồ sơ hiện có là **hồ sơ mẫu** (`isSample: true`) để minh họa và cần thay bằng chuyên gia thật trước khi vận hành chính thức.

## Đóng góp mã nguồn

```bash
npm ci
cp .env.example .env   # điền TOIKHOE_ADMIN_API_KEY (≥ 32 ký tự)
npm run dev
```

Trước khi mở pull request:

```bash
npx tsc --noEmit       # không lỗi kiểu
npm run build          # build + kiểm tra schema mọi bài + lập chỉ mục
npm run test:api       # 100% ca kiểm thử đạt
```

Quy ước:

- Giao diện phải đối chiếu các skill trong `.claude/skills/` (đặc biệt `medical-frontend-design` và `seo-schema-architecture`): tương phản ≥ 4,5:1 (mục tiêu 7:1 cho chữ thân), vùng chạm ≥ 48px, dùng được bằng bàn phím và trình đọc màn hình, tôn trọng `prefers-reduced-motion`, in A4 gọn.
- Thay đổi frontmatter: cập nhật đồng thời Zod schema, OpenAPI, cấu hình Decap (`node scripts/gen-decap-config.mjs`) và kiểm thử.
- API mới: bọc bằng `guarded()`, kiểm tra đầu vào bằng Zod, ghi nhật ký kiểm toán, cập nhật `openapi.json.ts`, thêm ca kiểm thử.
- Không commit `.env`, khóa API, dữ liệu cá nhân, hay nhật ký `data/audit-logs.jsonl`.

## Báo lỗi nội dung

Thấy thông tin y khoa sai hoặc lỗi thời? Mở issue kèm URL bài, đoạn cần sửa và nguồn tham khảo. Lỗi an toàn (thông tin có thể gây hại) được ưu tiên xử lý trước.

## Báo lỗi bảo mật

Không mở issue công khai. Gửi mô tả qua kênh liên hệ bảo mật của nhóm duy trì dự án (cấu hình khi triển khai) và chờ phản hồi trước khi công bố.
