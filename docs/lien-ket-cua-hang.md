# Liên kết từ toikhoe.net sang cửa hàng toikhoe.vn

Cuối bài viết và trang chuyên mục có khối "Thông tin từ toikhoe.vn" dẫn sang trang chọn theo nhu cầu của cửa hàng.

## Bật, tắt

Đặt `SHOP_URL=https://toikhoe.vn` trong `.env` rồi khởi động lại máy chủ. Để trống thì khối này ẩn hoàn toàn.

**Chỉ bật khi** cửa hàng Shopify đã mở (bỏ mật khẩu), tên miền toikhoe.vn đã trỏ về Shopify và `https://toikhoe.vn/pages/nhu-cau-suc-khoe` mở được. Bật sớm hơn sẽ dẫn người đọc tới trang lỗi.

## Quy tắc

- Đặt sau toàn bộ nội dung y khoa, không nhắc tên sản phẩm, có `rel="sponsored"`.
- Không hiện ở `so-cuu-cap-cuu`, `suc-khoe-tam-than`, `benh-truyen-nhiem` (danh sách `SHOP_EXCLUDED` trong `src/lib/shop.ts`).

## Tham số

| Tham số | Giá trị |
|---|---|
| `utm_source` | `toikhoe.net` |
| `utm_medium` | `bai-viet` hoặc `chuyen-muc` |
| `utm_campaign` | Mã chuyên mục. Cửa hàng dùng mã này để đưa chủ đề lên đầu |
| `utm_content` | Slug bài viết |

Cửa hàng ghi các giá trị này vào đơn hàng (`tk_source`, `tk_medium`, `tk_campaign`, `tk_article`) khi khách cho phép phân tích dữ liệu. Đổi tên tham số hoặc mã chuyên mục thì phải sửa cả theme cửa hàng.
