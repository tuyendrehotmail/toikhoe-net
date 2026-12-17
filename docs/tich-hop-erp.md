# Tích hợp toikhoe.net ↔ ERP toikhoe.vn

Tài liệu cho đội phát triển ERP tự xây của toikhoe.vn. Tôi Khỏe (toikhoe.net) là trang kiến thức sức khỏe được bác sĩ thẩm định. Trang này thu lead **có đồng ý** và gửi sang ERP. Nó không giữ danh sách khách hàng.

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| 1 | Form lead, nhật ký đồng ý, webhook `lead.created` và `lead.consent_withdrawn`, API chỉ số lead | **Đã làm** |
| 2 | ERP báo đơn hàng ngược về (mục 4.4), doanh thu và tỉ lệ chuyển đổi theo bài, chuyên mục, chiến dịch | **Đã làm** |
| 3 | Vai trò `marketing`, trường chiến dịch cho bài, khối CTA, lên lịch đăng | Chưa làm |

## 1. Nguyên tắc bắt buộc

- **Dữ liệu nhạy cảm.** Chủ đề sức khỏe người dùng chọn có thể cho biết tình trạng sức khỏe của họ. Đây là dữ liệu cá nhân nhạy cảm theo Nghị định 13/2023/NĐ-CP và Luật Bảo vệ dữ liệu cá nhân. ERP phải:
  - mã hóa dữ liệu khi lưu,
  - phân quyền người xem,
  - ghi nhật ký truy cập,
  - không dùng dữ liệu cho mục đích ngoài các mục đích người dùng đã đồng ý.
- **Hai mục đích đồng ý tách riêng.**
  - `consent.processing` luôn là `true`: được liên hệ để tư vấn hoặc gửi bài theo chủ đề đã chọn.
  - `consent.marketing` có thể là `true` hoặc `false`: **chỉ khi `true`** mới được gửi ưu đãi sản phẩm.
- **Rút đồng ý.** Khi nhận `lead.consent_withdrawn`, ERP phải:
  - ngừng mọi liên hệ với số điện thoại đó,
  - xóa hoặc ẩn danh hóa dữ liệu theo chính sách lưu trữ,
  - giữ lại bằng chứng đã xử lý yêu cầu.
- **Nội dung độc lập.** ERP và chiến dịch marketing không được sửa nội dung bài đã thẩm định. Mọi bài đăng qua API đều phải được bác sĩ duyệt (`POST /api/v1/admin/articles/{slug}/approve`).
- Các nguyên tắc trên đã được đưa vào mã nguồn. Đây không phải tư vấn pháp lý: pháp chế toikhoe.vn cần rà soát `/chinh-sach-du-lieu` và hợp đồng xử lý dữ liệu giữa hai bên.

## 2. Cấu hình (biến môi trường của toikhoe.net)

| Biến | Ý nghĩa |
|---|---|
| `LEADS_ENABLED` | `true` để hiện form và nhận lead. Mặc định `false`: form bị ẩn, API trả 503. |
| `ERP_WEBHOOK_URL` | Địa chỉ HTTPS của ERP nhận sự kiện. |
| `ERP_WEBHOOK_SECRET` | Khóa ký HMAC dùng chung, tối thiểu 32 ký tự. Tạo bằng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `ERP_INBOUND_SECRET` | Khóa ERP dùng để ký khi báo đơn hàng về web, tối thiểu 32 ký tự. **Phải khác** `ERP_WEBHOOK_SECRET`. Để trống thì API chuyển đổi trả 503. |
| `LEAD_HASH_SECRET` | Khóa băm số điện thoại. Để trống thì dùng `ERP_WEBHOOK_SECRET`. **Không đổi** sau khi chạy thật, vì ERP dùng `phoneHash` để đối chiếu. |
| `LEAD_OUTBOX_MAX_DAYS` | Số ngày tối đa giữ lead chưa gửi được (mặc định 7). Quá hạn thì lead bị xóa. |
| `DATA_CONTROLLER_NAME`, `DATA_CONTROLLER_CONTACT` | Tên pháp nhân và đầu mối liên hệ về dữ liệu, hiển thị trên trang chính sách. |

## 3. Webhook: toikhoe.net → ERP

Mỗi sự kiện là một request `POST` gửi tới `ERP_WEBHOOK_URL`, body là JSON:

```http
POST /webhooks/toikhoe HTTP/1.1
Content-Type: application/json
User-Agent: toikhoe-webhook/1
X-Toikhoe-Event: lead.created
X-Toikhoe-Delivery: evt_4b0c…        ← mã sự kiện, dùng để chống trùng
X-Toikhoe-Timestamp: 1765450000      ← giây Unix
X-Toikhoe-Signature: sha256=9f2a…
```

### 3.1 Xác minh chữ ký (bắt buộc)

Cách tính chữ ký:

```
chữ ký = hex( HMAC_SHA256( ERP_WEBHOOK_SECRET, "<X-Toikhoe-Timestamp>.<body thô>" ) )
```

ERP phải làm đủ ba việc:

1. Tính chữ ký trên **body thô** (chưa parse JSON) rồi so sánh với header bằng hàm so sánh hằng thời gian.
2. Từ chối request có timestamp lệch quá 5 phút so với giờ máy chủ (chống phát lại).
3. Lưu `X-Toikhoe-Delivery`. Nếu đã xử lý mã này rồi thì trả 200 và bỏ qua (chống trùng, vì cùng một sự kiện có thể được gửi lại).

Ví dụ Node.js:

```js
import crypto from 'node:crypto';

export function verifyToikhoe(rawBody, headers, secret) {
  const ts = headers['x-toikhoe-timestamp'];
  const sig = (headers['x-toikhoe-signature'] || '').replace(/^sha256=/, '');
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

### 3.2 Phản hồi và gửi lại

- Trả về **2xx** trong vòng 10 giây nghĩa là đã nhận. Khi đó toikhoe.net xóa ngay thông tin liên hệ khỏi máy chủ của mình.
- Nếu ERP trả mã khác 2xx, hết thời gian chờ hoặc lỗi mạng, toikhoe.net gửi lại sau 1 phút, 5 phút, 30 phút, 2 giờ, rồi cứ 6 giờ một lần, trong tối đa `LEAD_OUTBOX_MAX_DAYS` ngày. Quá hạn thì sự kiện bị xóa và ghi `expired` vào nhật ký gửi.
- ERP nên xử lý nặng (gán nhân viên, gửi tin Zalo…) **sau khi** đã trả 2xx.

### 3.3 Sự kiện `lead.created`

```json
{
  "id": "evt_4b0c2f1e-…",
  "type": "lead.created",
  "createdAt": "2026-12-18T08:15:02.120Z",
  "policyVersion": "2026-12-17",
  "data": {
    "leadId": "lead_9a7e…",
    "name": "Nguyễn Thị Lan",
    "phone": "0912345678",
    "phoneHash": "c41f…",
    "zalo": true,
    "intent": "tu-van",
    "interest": "benh-khong-lay",
    "forWhom": "nguoi-than",
    "consent": { "processing": true, "marketing": false, "policyVersion": "2026-12-17", "at": "2026-12-18T08:15:02.118Z" },
    "source": {
      "path": "/bai-viet/theo-doi-huyet-ap-tai-nha",
      "landingPath": "/bai-viet/theo-doi-huyet-ap-tai-nha",
      "articleSlug": "theo-doi-huyet-ap-tai-nha",
      "utm": { "source": "facebook", "medium": "cpc", "campaign": "huyet-ap-t12" }
    }
  }
}
```

| Trường | Giá trị |
|---|---|
| `phone` | Đã chuẩn hóa thành `0xxxxxxxxx` (đầu số di động Việt Nam 03, 05, 07, 08, 09). |
| `intent` | `tu-van`: muốn được gọi lại. `ban-tin`: muốn nhận bài hướng dẫn qua tin nhắn. |
| `interest` | Slug chuyên mục: `so-cuu-cap-cuu`, `benh-khong-lay`, `benh-truyen-nhiem`, `ba-me-tre-em`, `dinh-duong-loi-song`, `suc-khoe-tam-than`, `nguoi-cao-tuoi`, `y-hoc-co-truyen`. |
| `forWhom` | `ban-than`: đăng ký cho bản thân. `nguoi-than`: đăng ký cho người thân. |
| `source` | Bài người dùng đang đọc khi đăng ký, trang vào đầu tiên và UTM của lượt truy cập đầu tiên (trong 30 ngày). Không có trường nào chứa chẩn đoán. |

### 3.4 Sự kiện `lead.consent_withdrawn`

```json
{
  "id": "evt_…",
  "type": "lead.consent_withdrawn",
  "createdAt": "2026-12-19T02:00:00.000Z",
  "policyVersion": "2026-12-17",
  "data": { "phone": "0912345678", "phoneHash": "c41f…", "at": "2026-12-19T02:00:00.000Z", "request": "erase" }
}
```

- ERP đối chiếu theo `phoneHash` (hoặc `phone`) và áp dụng cho **mọi** lead của số đó.
- Lead của số này chưa kịp gửi sang ERP thì đã bị xóa ngay trên toikhoe.net, nên ERP sẽ không nhận được nữa.
- Trang `/rut-dong-y` không yêu cầu đăng nhập. Nếu muốn chắc người yêu cầu là chủ số, ERP có thể gọi lại hoặc gửi OTP để xác nhận, nhưng **không được tiếp tục tiếp thị** trong lúc chờ xác nhận.

## 4. API: ERP → toikhoe.net

Mọi API quản trị dùng header `Authorization: Bearer <khóa>`. Vai trò tối đa của mỗi khóa được cấu hình phía toikhoe.net. Nên cấp cho ERP một khóa riêng, ví dụ `TOIKHOE_SEO_API_KEY` (vai trò `seo_analyst`, chỉ đọc). Tài liệu máy đọc được: `GET /api/v1/openapi.json`.

### 4.1 Chỉ số lead (không có dữ liệu cá nhân)

`GET /api/v1/admin/leads/metrics?from=2026-12-01&to=2026-12-31`

```json
{
  "period": { "from": "2026-12-01", "to": "2026-12-31" },
  "leads": 128,
  "marketingOptIn": 41,
  "withdrawals": 3,
  "byDay": { "2026-12-01": 4 },
  "byCategory": { "benh-khong-lay": 63 },
  "byArticle": { "theo-doi-huyet-ap-tai-nha": 22 },
  "byCampaign": { "huyet-ap-t12": 30, "(không có)": 98 },
  "bySource": { "facebook": 30 },
  "byIntent": { "tu-van": 90, "ban-tin": 38 },
  "delivery": { "webhookConfigured": true, "outboxPending": 0, "outboxFailing": 0 },
  "revenue": { "currency": "VND", "orders": 12, "refunds": 1, "gross": 6200000, "refunded": 450000, "net": 5750000, "netByDay": { "2026-12-18": 900000 } },
  "performance": {
    "total": { "leads": 128, "convertedLeads": 10, "conversionRate": 0.0781, "orders": 11, "netRevenue": 5750000 },
    "byCategory": { "benh-khong-lay": { "leads": 63, "convertedLeads": 6, "conversionRate": 0.0952, "orders": 7, "netRevenue": 3900000 } },
    "byArticle": {}, "byCampaign": {}, "bySource": {}
  }
}
```

- Ngày tính theo giờ Việt Nam.
- `revenue` là dòng tiền: các đơn và khoản hoàn **phát sinh trong kỳ**, kể cả của lead đăng ký từ trước.
- `performance` là hiệu quả của các lead **đăng ký trong kỳ**, tính mọi đơn của họ tới nay. Vì vậy hai phần có thể khác nhau, và số của một kỳ cũ còn tăng khi khách mua thêm.
- Đơn bị hoàn toàn bộ không được tính là chuyển đổi.

- `outboxFailing > 0` nghĩa là có sự kiện gửi sang ERP đang lỗi. ERP nên đặt cảnh báo cho chỉ số này.

### 4.2 Chỉ số trang (SEO, lượt xem)

`GET /api/v1/seo/metrics`

- Trả về số bài, độ mới thẩm định, điểm SEO và lượt xem (nếu đã cấu hình Umami và Google Search Console).
- Lấy lượt xem theo bài từ đây, ghép với `byArticle` ở mục 4.1, sẽ ra tỉ lệ người đọc để lại thông tin của từng bài.

### 4.3 Đăng bài từ chiến dịch

API sẵn có, dùng khóa có vai trò `admin`:

- `POST /api/v1/admin/articles`: tạo bài, luôn ở trạng thái nháp.
- `PATCH /api/v1/admin/articles/{slug}`: sửa bài.

Bài **chỉ hiển thị công khai** sau khi bác sĩ duyệt. Giai đoạn 3 sẽ thêm vai trò `marketing` (tạo nháp, quản lý khối CTA, xem chỉ số, **không** duyệt được bài) và các trường chiến dịch.

### 4.4 Báo đơn hàng về web

`POST /api/v1/erp/conversions`. API này **không** dùng khóa quản trị. ERP ký như mục 3.1 (`HMAC_SHA256(khóa, "<timestamp>.<body thô>")`) nhưng bằng khóa `ERP_INBOUND_SECRET`, và gửi hai header `X-Toikhoe-Timestamp`, `X-Toikhoe-Signature`.

Khi đơn đã thanh toán:

```json
{ "id": "erp-evt-1001", "type": "order.paid", "leadId": "lead_9a7e…", "orderId": "DH-2026-0001", "amount": 450000, "occurredAt": "2026-12-18T09:30:00+07:00" }
```

Khi hoàn tiền, một phần hoặc toàn bộ (không gửi `leadId`, web tìm theo `orderId`):

```json
{ "id": "erp-evt-1002", "type": "order.refunded", "orderId": "DH-2026-0001", "amount": 150000, "occurredAt": "2026-12-20T10:00:00+07:00" }
```

- `amount` là số nguyên, đơn vị đồng. `id` là mã sự kiện của ERP, **giữ nguyên khi gửi lại**.
- **Không gửi trường nào khác.** Tên sản phẩm, tên hay số điện thoại khách sẽ bị từ chối với mã 400, vì sản phẩm đã mua có thể tiết lộ bệnh.
- `orderId` không được chứa số điện thoại hay tên khách. Web chỉ lưu mã này ở dạng băm.

| Mã trả về | Ý nghĩa | ERP cần làm |
|---|---|---|
| 201 `recorded` | Đã ghi nhận | Xong |
| 200 `duplicate` | Sự kiện này đã nhận rồi | Xong |
| 200 `ignored` | Không ghép, xem `reason`: `consent_withdrawn` (đã rút đồng ý), `policy_version` (đồng ý trước khi chính sách nêu việc đo đơn hàng), `before_lead` (mua trước khi đăng ký) | Không gửi lại |
| 400, 409, 422 | Sai dữ liệu, đơn đã ghi bằng sự kiện khác, hoàn quá giá trị đơn | Sửa, không tự động gửi lại |
| 401 | Chữ ký sai hoặc timestamp lệch quá 5 phút | Kiểm tra khóa và giờ máy chủ. Mỗi lần gửi phải ký lại với giờ hiện tại |
| 404 | Chưa có lead hoặc đơn với mã này | Với hoàn tiền: gửi sự kiện thanh toán trước rồi gửi lại |
| 429, 5xx, lỗi mạng | Tạm thời | Gửi lại sau, giãn dần |

ERP quyết định đơn nào thuộc về lead nào, và mỗi đơn chỉ gắn với một lead. Doanh thu ở đây **chỉ gồm khách đã để lại thông tin**. Khách bấm liên kết sang cửa hàng rồi tự mua được theo dõi riêng trên cửa hàng, xem [lien-ket-cua-hang.md](lien-ket-cua-hang.md).

## 5. Kiểm thử tích hợp

1. Trên máy chạy thử toikhoe.net, đặt `LEADS_ENABLED=true`, `ERP_WEBHOOK_URL` trỏ tới máy chủ thử của ERP và `ERP_WEBHOOK_SECRET`.
2. Mở một bài bất kỳ (trừ mục Sơ cứu), điền form ở cuối bài, rồi kiểm tra ERP đã nhận `lead.created` với chữ ký hợp lệ.
3. Cho ERP trả 500 một lần và kiểm tra sự kiện được gửi lại sau khoảng 1 phút, cùng `X-Toikhoe-Delivery`.
4. Rút đồng ý tại `/rut-dong-y` và kiểm tra ERP nhận `lead.consent_withdrawn`.
5. Đặt `ERP_INBOUND_SECRET`, đăng ký một lead mới, cho ERP gửi `order.paid` rồi `order.refunded` cho lead đó.
6. Gọi `GET /api/v1/admin/leads/metrics` và kiểm tra số lead, đơn hàng, doanh thu khớp.

Bộ kiểm thử tự động `npm run test:api` đã có máy chủ webhook giả để kiểm tra chữ ký, việc gửi lại và việc xóa dữ liệu.
