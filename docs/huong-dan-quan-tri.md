# Hướng dẫn quản trị nội dung Tôi Khỏe

Dành cho **biên tập viên**, **bác sĩ thẩm định** và **quản trị viên**. Không cần biết lập trình: mọi thao tác là các lệnh PowerShell có sẵn để chép và chạy.

> Nguyên tắc vàng: **chỉ bài đã được bác sĩ duyệt mới hiện với người đọc**. Bản nháp, bài chờ duyệt, bài đã lưu trữ không xuất hiện trên trang, trong tìm kiếm, sitemap hay trợ lý Hỏi - Đáp.

## 1. Ai làm gì

| Vai trò | Khóa dùng | Được làm |
|---|---|---|
| Biên tập viên / bác sĩ thẩm định (`medical_reviewer`) | `TOIKHOE_REVIEWER_API_KEY` | Xem, tạo, sửa bài; duyệt hoặc trả bài |
| Theo dõi SEO (`seo_analyst`) | `TOIKHOE_SEO_API_KEY` | Chỉ xem bài và số liệu SEO |
| Quản trị viên (`admin`) | `TOIKHOE_ADMIN_API_KEY` | Mọi việc, kể cả lưu trữ và xóa vĩnh viễn |

Khóa nằm trong tệp `.env` trên máy chủ. Quản trị viên trao khóa cho từng người qua kênh riêng (không gửi qua nhóm chat, email chung). **Không bao giờ dán khóa vào bài viết, ảnh chụp màn hình hay tin nhắn công khai.**

## 2. Vòng đời một bài viết

```
 draft ──(biên tập xong)──▶ editorial_reviewed ──(bác sĩ duyệt)──▶ medically_approved ──▶ HIỆN TRÊN TRANG
   ▲                              │                                       │
   └──────(bác sĩ trả bài)────────┘          (sửa nội dung bài đã duyệt) ─┘ → quay về editorial_reviewed
                                                                          │
                                            (quản trị viên lưu trữ) ──────┴──▶ archived
```

- Bài mới bắt đầu ở **draft** (bản nháp), hoặc **editorial_reviewed** (biên tập xong, chờ bác sĩ) nếu khi tạo bạn ghi `"reviewStatus": "editorial_reviewed"`.
- Sau khi tạo, **trạng thái chỉ đổi qua lệnh duyệt/trả bài** (mục 5.7) hoặc bởi quản trị viên. Biên tập viên không tự đổi trạng thái bằng lệnh sửa: đây là chốt an toàn để không ai tự "duyệt" bài.
- Bác sĩ có thể duyệt thẳng từ bản nháp. Trả bài đưa bài về bản nháp kèm ghi chú cần sửa.
- Khi người không phải quản trị viên sửa nội dung một bài đã duyệt, bài **tự quay về chờ duyệt** và tạm ẩn khỏi trang cho tới khi bác sĩ duyệt lại.
- Mỗi lần duyệt đặt hạn thẩm định lại (mặc định 12 tháng). Bài quá hạn hiện trong danh sách "cần xem lại".

## 3. Bài viết đạt chuẩn trước khi gửi duyệt

Hệ thống tự từ chối bài sai cấu trúc, nhưng **nội dung y khoa là trách nhiệm của con người**. Kiểm tra trước khi gửi:

- [ ] Tiêu đề 10–120 ký tự, nói rõ vấn đề người đọc đang lo.
- [ ] Mô tả (`description`) 50–220 ký tự.
- [ ] `plainSummary`: 3–5 ý ngắn, câu đơn giản, ai đọc cũng hiểu.
- [ ] `redFlags`: các dấu hiệu phải **đi viện ngay / gọi 115** (nếu chủ đề có).
- [ ] Thân bài bắt đầu bằng tiêu đề `##` (không dùng `#`), có ít nhất 3 mục `##` để tự sinh mục lục.
- [ ] Ít nhất **2 liên kết nội bộ** tới bài hoặc chuyên mục đã có, ví dụ `/bai-viet/do-huyet-ap-tai-nha-dung-cach`, `/chuyen-muc/nguoi-cao-tuoi`.
- [ ] Ít nhất **1 tài liệu tham khảo uy tín**: WHO, Bộ Y tế, hiệp hội chuyên ngành, tạp chí y khoa.
- [ ] Không tự đặt ra liều thuốc, số điện thoại đường dây nóng hay số liệu. Mọi con số phải có nguồn.
- [ ] Không chẩn đoán, không kê đơn thay bác sĩ. Hướng người đọc tới cơ sở y tế khi cần.
- [ ] Có mục câu hỏi thường gặp (`faq`) nếu phù hợp.

Chuyên mục (`category`) chọn một trong:

| Mã | Tên |
|---|---|
| `so-cuu-cap-cuu` | Sơ cứu & Cấp cứu |
| `benh-khong-lay` | Bệnh mạn tính (không lây) |
| `benh-truyen-nhiem` | Bệnh truyền nhiễm |
| `ba-me-tre-em` | Mẹ & bé |
| `dinh-duong-loi-song` | Dinh dưỡng & lối sống |
| `suc-khoe-tam-than` | Sức khỏe tâm thần |
| `nguoi-cao-tuoi` | Người cao tuổi |

## 4. Hồ sơ bác sĩ thẩm định

Mỗi người thẩm định có một tệp JSON trong `src/content/reviewers/`. **Tên tệp chính là mã người thẩm định** (chỉ chữ thường không dấu, số và dấu gạch ngang), ví dụ `bs-nguyen-van-an.json`:

```json
{
  "name": "Nguyễn Văn An",
  "title": "ThS.BS",
  "specialty": "Nhi khoa",
  "affiliation": "Khoa Nhi, Bệnh viện …",
  "bio": "Giới thiệu ngắn về kinh nghiệm chuyên môn (20–1200 ký tự).",
  "credentials": ["Chứng chỉ hành nghề số …"]
}
```

- Lưu tệp với mã hóa **UTF-8** (Notepad: *Lưu thành → Mã hóa: UTF-8*).
- Hồ sơ có hiệu lực ngay, không cần khởi động lại.
- **Trước khi phát hành:** ba hồ sơ đi kèm mã nguồn (`bs-le-minh-chau`, `bs-nguyen-thi-mai`, `bs-tran-van-hung`) là **hồ sơ mẫu** (`"isSample": true`, hiện nhãn "Hồ sơ mẫu"). Thay bằng hồ sơ người thật, có sự đồng ý của họ. Bài đã duyệt bằng mã mẫu phải được bác sĩ thật duyệt lại.

## 5. Thao tác bằng PowerShell

### 5.1. Thiết lập (một lần mỗi phiên PowerShell)

```powershell
$TK   = 'https://toikhoe.net'          # chạy thử trên máy: 'http://localhost:4321'
$KEY  = Read-Host 'Dán khóa API' -AsSecureString
$H    = @{
  Authorization  = 'Bearer ' + [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($KEY))
  'X-Admin-Actor' = 'bs-nguyen-van-an'   # mã của bạn — ghi vào nhật ký
  'X-Admin-Role'  = 'medical_reviewer'   # admin | medical_reviewer | seo_analyst
}
# Gửi JSON tiếng Việt đúng mã UTF-8
function Send-Toikhoe($Method, $Path, $Data) {
  $json  = $Data | ConvertTo-Json -Depth 10
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  try {
    Invoke-RestMethod -Method $Method -Uri "$TK$Path" -Headers $H -Body $bytes -ContentType 'application/json; charset=utf-8'
  } catch {
    $r = $_.Exception.Response
    if (-not $r) { throw }
    $msg = (New-Object IO.StreamReader($r.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd()
    throw "Lỗi $([int]$r.StatusCode): $msg"   # hiện thông báo tiếng Việt của máy chủ
  }
}
```

`Read-Host -AsSecureString` giúp khóa không hiện trên màn hình và không lưu vào lịch sử lệnh.

### 5.2. Xem danh sách bài

```powershell
# Tất cả bài
(Invoke-RestMethod "$TK/api/v1/admin/articles?limit=50" -Headers $H).data |
  Format-Table slug, reviewStatus, category, updatedDate -AutoSize

# Chỉ bài cần xem lại (nháp, chờ duyệt, quá hạn thẩm định)
(Invoke-RestMethod "$TK/api/v1/admin/articles?needsReview=true" -Headers $H).data |
  Format-Table slug, reviewStatus, nextReviewDue -AutoSize
```

### 5.3. Xem một bài

```powershell
$a = Invoke-RestMethod "$TK/api/v1/admin/articles/do-huyet-ap-tai-nha-dung-cach" -Headers $H
$a.frontmatter      # các trường thông tin
$a.body             # nội dung Markdown
$a.seo.score        # điểm SEO 0–100
```

### 5.4. Tạo bài mới

Soạn bài trong một tệp JSON, ví dụ `bai-moi.json` (lưu UTF-8):

```json
{
  "title": "Rửa tay đúng cách bằng xà phòng để phòng bệnh",
  "description": "Các bước rửa tay bằng xà phòng và nước sạch theo khuyến nghị của Tổ chức Y tế Thế giới, và những thời điểm cần rửa tay.",
  "category": "benh-truyen-nhiem",
  "author": "Ban biên tập Tôi Khỏe",
  "keywords": ["rửa tay", "phòng bệnh"],
  "plainSummary": ["Rửa tay bằng xà phòng và nước sạch giúp giảm lây bệnh."],
  "references": [
    { "title": "Hand hygiene: why, how and when", "publisher": "World Health Organization",
      "url": "https://www.who.int/publications/m/item/hand-hygiene-why-how-and-when", "year": 2009 }
  ],
  "body": "## Vì sao cần rửa tay\n\nNội dung…\n\n## Các bước rửa tay\n\nNội dung…\n\n## Khi nào cần rửa tay\n\nXem thêm [chuyên mục Bệnh truyền nhiễm](/chuyen-muc/benh-truyen-nhiem).\n"
}
```

Rồi gửi:

```powershell
$bai = Get-Content .\bai-moi.json -Raw -Encoding UTF8 | ConvertFrom-Json
$kq  = Send-Toikhoe POST '/api/v1/admin/articles' $bai
$kq.article.slug    # địa chỉ bài: /bai-viet/<slug>
```

Địa chỉ (slug) được tự tạo từ tiêu đề và **không đổi được** sau này.

### 5.5. Sửa bài

Chỉ gửi những trường cần đổi. Bản cũ được tự lưu lại.

```powershell
Send-Toikhoe PATCH '/api/v1/admin/articles/rua-tay-dung-cach-bang-xa-phong-de-phong-benh' @{
  description = 'Mô tả mới, dài từ 50 đến 220 ký tự …'
}
```

### 5.6. Gửi bài cho bác sĩ duyệt

Bài nháp và bài chờ duyệt tự xuất hiện trong danh sách "cần xem lại" của bác sĩ (mục 5.2, `needsReview=true`). Chỉ cần báo bác sĩ địa chỉ (slug) của bài.

Nếu bài đã biên tập xong ngay khi tạo, thêm dòng này vào tệp JSON ở mục 5.4 để đánh dấu "chờ bác sĩ":

```json
  "reviewStatus": "editorial_reviewed",
```

### 5.7. Bác sĩ duyệt hoặc trả bài

```powershell
# Duyệt: bài hiện trên trang ngay
Send-Toikhoe POST '/api/v1/admin/articles/<slug>/approve' @{
  action = 'approve'; reviewerId = 'bs-nguyen-van-an'; reviewerName = 'Nguyễn Văn An'
  reviewNotes = 'Nội dung chính xác, nguồn phù hợp.'; nextReviewMonths = 12
}

# Trả bài: ghi rõ cần sửa gì
Send-Toikhoe POST '/api/v1/admin/articles/<slug>/approve' @{
  action = 'reject'; reviewerId = 'bs-nguyen-van-an'
  reviewNotes = 'Cần bổ sung nguồn cho số liệu ở mục 2.'
}
```

`reviewerId` phải trùng tên một tệp hồ sơ trong `src/content/reviewers/`.

### 5.8. Lưu trữ hoặc xóa bài (chỉ quản trị viên)

```powershell
$H['X-Admin-Role'] = 'admin'
# Lưu trữ: ẩn khỏi trang, vẫn giữ tệp trong src/content/_archived/
Invoke-RestMethod -Method Delete "$TK/api/v1/admin/articles/<slug>" -Headers $H

# Xóa vĩnh viễn: phải xác nhận lại đúng slug, KHÔNG khôi phục được
Invoke-RestMethod -Method Delete "$TK/api/v1/admin/articles/<slug>?permanent=true" `
  -Headers ($H + @{ 'X-Confirm-Delete' = '<slug>' })
```

Nên **lưu trữ** thay vì xóa vĩnh viễn.

## 6. Lịch sử và nhật ký

| Ở đâu | Chứa gì |
|---|---|
| `data/revisions/<slug>/` | Mọi bản cũ của bài, đặt tên theo thời điểm sửa |
| `data/audit-logs.jsonl` | Ai làm gì, lúc nào: tạo, sửa, duyệt, trả, lưu trữ, xóa |
| Lịch sử Git (nếu bật `GIT_AUTO_COMMIT`) | Mỗi thay đổi là một commit |

Muốn khôi phục bản cũ: mở tệp trong `data/revisions/<slug>/`, chép nội dung cần lấy, rồi sửa bài như mục 5.5.

## 7. Lỗi thường gặp

| Mã | Nghĩa | Cách xử lý |
|---|---|---|
| 400 | Thiếu trường bắt buộc hoặc JSON sai | Đọc `message` và `details` trong thông báo |
| 401 | Thiếu hoặc sai khóa | Kiểm tra lại khóa ở mục 5.1 |
| 403 | Vai trò không đủ quyền | Ví dụ khóa biên tập viên không lưu trữ, xóa, hay tự đổi `reviewStatus` được |
| 404 | Không có bài | Kiểm tra slug |
| 409 | Trùng địa chỉ bài | Đã có bài cùng tiêu đề, kể cả trong kho lưu trữ: đổi tiêu đề |
| 422 | Bài chưa hợp lệ | Đọc `details` trong thông báo: thường do mô tả quá ngắn, thiếu nguồn, sai chuyên mục, thân bài có `#` |
| 429 | Gửi quá nhiều yêu cầu | Đợi khoảng 1 phút rồi thử lại |

Hàm `Send-Toikhoe` tự in thông báo lỗi của máy chủ, ví dụ:

```
Lỗi 422: {"error":{"code":"validation_failed","message":"…","details":[{"path":"description","message":"…"}]}}
```

`path` cho biết trường nào sai.

Chữ tiếng Việt bị lỗi (ví dụ `Ã¡`)? Tệp JSON chưa lưu UTF-8, hoặc bạn gửi bằng `Invoke-RestMethod -Body $json` trực tiếp. Hãy dùng hàm `Send-Toikhoe` ở mục 5.1.

## 8. Giao diện quản trị /admin/ (Decap CMS)

Trang `/admin/` cho phép soạn bản nháp bằng giao diện, không cần lệnh. Trang này cần quản trị viên cấu hình đăng nhập GitHub trước. Decap chỉ tạo và sửa **bản nháp**; việc duyệt y khoa luôn qua mục 5.7 để có dấu vết trong nhật ký.
