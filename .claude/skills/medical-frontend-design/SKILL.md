---
name: medical-frontend-design
description: Quy tắc thiết kế giao diện cho cổng tri thức sức khỏe cộng đồng toikhoe.net — bảng màu trấn an, tương phản WCAG 2.2 (AA tối thiểu, AAA cho văn bản bài viết), phân cấp thị giác cho người cao tuổi, mobile-first, không hiệu ứng rối mắt. Dùng khi tạo hoặc sửa bất kỳ trang/component nào trong src/.
---

# Medical Frontend Design — toikhoe.net

Skill này cụ thể hóa `frontend-design` (anthropics/skills), `web-design-guidelines` (vercel-labs) và `ui-ux-pro-max` cho bối cảnh **y tế cộng đồng Việt Nam**. Khi có xung đột, skill này thắng.

## 1. Người dùng & nhiệm vụ chính

- **Ai đọc:** người nhà chăm sóc bệnh nhân, người cao tuổi, cộng tác viên y tế thôn bản, phụ huynh có con nhỏ. Nhiều người đọc trên điện thoại Android tầm trung, mạng 3G/4G chập chờn, đôi khi đang hoảng.
- **Việc chính:** tìm hướng dẫn đáng tin cậy, dễ hiểu, *nhanh*. Trường hợp cấp cứu phải đến được nút **Gọi 115** trong ≤ 1 lần chạm từ mọi trang.
- **Giọng văn:** câu ngắn, chủ động, ngôi thứ hai ("bạn"), không thuật ngữ khi chưa giải thích, không gây hoảng sợ, không quảng cáo.

## 2. Token thiết kế (bắt buộc dùng qua biến CSS, không hard-code hex trong component)

| Token | Hex | Vai trò | Tương phản trên nền `--paper` |
|---|---|---|---|
| `--ink` | `#14211C` | Chữ chính | 16.0:1 (AAA) |
| `--ink-soft` | `#3D4B45` | Chữ phụ, metadata | 8.8:1 (AAA) |
| `--paper` | `#FAFBF8` | Nền trang (trắng hơi lạnh, không phải kem) | — |
| `--leaf` | `#0E5A43` | Màu nhận diện "lá dong": tiêu đề khối, nút chính | 7.9:1 (AAA); chữ trắng trên nền này 8.2:1 |
| `--leaf-tint` | `#E3EFE8` | Nền khối tóm tắt, thẻ chuyên mục | — |
| `--indigo` | `#22377A` | Liên kết (vải chàm) — luôn gạch chân | 10.7:1 (AAA) |
| `--alarm` | `#A4161A` | **Chỉ** dùng cho cấp cứu / dấu hiệu nguy hiểm | 7.5:1 (AAA); chữ trắng trên nền này 7.8:1 |
| `--alarm-tint` | `#FBE9E7` | Nền khối "Khi nào cần đi viện ngay" | — |
| `--rule` | `#C9D3CD` | Đường kẻ, viền | (trang trí) |

Chế độ **Tương phản cao** đổi sang nền `#FFFFFF`, chữ `#000000`, liên kết `#0000B3`, viền 2px đen; bỏ toàn bộ nền tint.

Quy tắc màu:
- Đỏ `--alarm` là tín hiệu, không phải trang trí. Không dùng đỏ cho nút thường, badge, hover.
- Không truyền đạt thông tin chỉ bằng màu: trạng thái luôn kèm chữ ("Đã thẩm định", "Quá hạn tái thẩm định").
- Không gradient trang trí, không bóng đổ mềm hàng loạt, không glassmorphism.

## 3. Chữ

- Họ chữ: **Be Vietnam Pro** (thiết kế cho dấu tiếng Việt, tự host qua `@fontsource`, `font-display: swap`) cho toàn bộ giao diện. Không dùng font CDN (PWA phải đọc được offline).
- Cỡ gốc **18px** (Tiêu chuẩn) / 20px (Lớn) / 23px (Rất lớn) — điều khiển bằng `html[data-fontsize]`, mọi kích thước khác dùng `rem`.
- `line-height` thân bài 1.7 (dấu tiếng Việt chồng tầng cần nhiều khoảng dòng hơn tiếng Anh); tiêu đề 1.25.
- Độ dài dòng bài viết ≤ 68ch.
- Thang chữ: 1.000 / 1.125 / 1.333 / 1.777 / 2.369 rem. H1 bài viết dùng 2.369rem trên desktop, 1.777rem trên mobile.
- Không chữ IN HOA cho nhãn; không nhấn một từ trong tiêu đề bằng màu khác; không dùng font monospace cho nhãn dữ liệu.
- Dùng `…` thay `...`, ngoặc kép cong “ ”, `text-wrap: balance` cho tiêu đề.

## 4. Bố cục & phân cấp

- Mobile-first; breakpoint chính 640px và 1024px. Không cuộn ngang ở 320px.
- Vùng chạm ≥ 48×48px (cao hơn mức 44px vì người cao tuổi), khoảng cách giữa vùng chạm ≥ 8px.
- Trang bài viết theo thứ tự cố định — người đọc học được cấu trúc:
  1. Breadcrumbs → H1 → dòng thẩm định (ReviewerBadge)
  2. **Tóm tắt dễ hiểu** (PlainSummary) — 3–5 gạch đầu dòng
  3. **Khi nào cần đi viện ngay** (EmergencyRedFlags) — nếu bài có `redFlags`
  4. Mục lục (chỉ khi ≥ 3 mục H2) → nội dung
  5. Câu hỏi thường gặp → Tài liệu tham khảo → Miễn trừ trách nhiệm y tế → Giấy phép CC BY 4.0
- Không chia nội dung thành lưới thẻ giống hệt nhau chỉ để trang trí. Danh sách bài viết là danh sách có đường kẻ, không phải "card grid".
- Mỗi trang chỉ có **một** H1; H2/H3 không nhảy cấp.

## 5. Tương tác & chuyển động

- Không animation tự chạy, không carousel, không parallax, không popup chặn nội dung.
- Chuyển động duy nhất được phép: phản hồi hành động (mở hộp tìm kiếm, mở rộng FAQ), ≤ 150ms, chỉ `opacity`/`transform`, tắt hoàn toàn khi `prefers-reduced-motion: reduce`.
- Không bao giờ `transition: all`; không `outline: none` nếu không có `:focus-visible` thay thế. Vòng focus: 3px `--indigo` + offset 2px.
- Có "Bỏ qua đến nội dung chính" (skip link) là phần tử focus đầu tiên.
- Thanh trợ năng cố định: Cỡ chữ (Tiêu chuẩn / Lớn / Rất lớn), Tương phản cao, In tờ rơi A4. Lưu lựa chọn vào `localStorage`, áp dụng bằng script inline trong `<head>` để không nhấp nháy.

## 6. Khối y tế bắt buộc

- **MedicalDisclaimer** trên *mọi* bài viết, không thể ẩn.
- **ReviewerBadge**: tên người thẩm định, ngày thẩm định, hạn tái thẩm định; nếu quá hạn hiển thị "Đang chờ tái thẩm định" bằng chữ, không chỉ màu. Hồ sơ mẫu (`isSample: true`) phải ghi rõ "Hồ sơ mẫu".
- **EmergencyRedFlags**: nền `--alarm-tint`, viền trái 6px `--alarm`, luôn kèm liên kết `tel:115`.
- Không hiển thị bài viết chưa `medically_approved` ở giao diện công khai.

## 7. In A4

`@media print`: khổ A4 lề 15mm, ẩn header/nav/thanh trợ năng/trợ lý, chữ đen trên trắng, in URL sau liên kết ngoài, giữ khối Tóm tắt + Dấu hiệu nguy hiểm + Miễn trừ, chèn chân trang "Nguồn: toikhoe.net/bai-viet/… — CC BY 4.0".

## 8. Checklist trước khi hoàn tất một component

- [ ] Chỉ dùng token màu ở mục 2; tương phản chữ ≥ 4.5:1 (thân bài ≥ 7:1)
- [ ] Hoạt động bằng bàn phím, focus nhìn thấy được, có `aria-label` cho nút chỉ có biểu tượng
- [ ] Biểu tượng trang trí có `aria-hidden="true"`; ảnh có `alt` mô tả, có `width`/`height`
- [ ] Hiển thị đúng ở 320px và ở cỡ chữ "Rất lớn"
- [ ] Đúng ở chế độ Tương phản cao và khi in
- [ ] Không hiệu ứng tự chạy; tôn trọng `prefers-reduced-motion`
- [ ] Văn bản tiếng Việt dễ hiểu, câu chủ động, thông báo lỗi nói rõ cách khắc phục
