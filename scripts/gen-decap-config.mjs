// Sinh public/admin/config.yml cho Decap CMS từ danh sách chuyên mục, giữ khớp với Zod schema.
// Chạy: node scripts/gen-decap-config.mjs
import fs from 'node:fs';

const categories = [
  ['so-cuu-cap-cuu', 'Sơ cứu & Cấp cứu'],
  ['benh-khong-lay', 'Bệnh không lây nhiễm'],
  ['benh-truyen-nhiem', 'Bệnh truyền nhiễm'],
  ['ba-me-tre-em', 'Bà mẹ & Trẻ em'],
  ['dinh-duong-loi-song', 'Dinh dưỡng & Lối sống'],
  ['suc-khoe-tam-than', 'Sức khỏe tâm thần'],
  ['nguoi-cao-tuoi', 'Người cao tuổi'],
  ['y-hoc-co-truyen', 'Y học cổ truyền'],
];

const fields = (cat) => `
      - { label: "Tiêu đề", name: "title", widget: "string", pattern: ['^.{10,120}$', "10–120 ký tự"] }
      - { label: "Slug (không dấu)", name: "slug", widget: "string", pattern: ['^[a-z0-9]+(-[a-z0-9]+)*$', "chỉ a-z, 0-9, dấu gạch ngang"] }
      - { label: "Mô tả ngắn", name: "description", widget: "text", pattern: ['^[\\s\\S]{50,220}$', "50–220 ký tự"] }
      - { label: "Chuyên mục", name: "category", widget: "hidden", default: "${cat}" }
      - { label: "Tiêu đề SEO", name: "seoTitle", widget: "string", required: false, pattern: ['^.{0,70}$', "tối đa 70 ký tự"] }
      - { label: "Meta description", name: "metaDescription", widget: "text", required: false, pattern: ['^[\\s\\S]{0,170}$', "tối đa 170 ký tự"] }
      - { label: "Từ khóa", name: "keywords", widget: "list", required: false }
      - { label: "Đối tượng", name: "audience", widget: "select", options: ["public", "patient", "caregiver", "health_worker"], default: "public" }
      - label: "Mã ICD-11"
        name: "icd11"
        widget: "list"
        required: false
        fields:
          - { label: "Mã", name: "code", widget: "string" }
          - { label: "Tên", name: "title", widget: "string" }
      - { label: "Tóm tắt dễ hiểu (tối đa 6 ý)", name: "plainSummary", widget: "list", required: false, max: 6 }
      - { label: "Dấu hiệu cần đi viện ngay", name: "redFlags", widget: "list", required: false }
      - label: "Hỏi - Đáp"
        name: "faq"
        widget: "list"
        required: false
        fields:
          - { label: "Câu hỏi", name: "question", widget: "string" }
          - { label: "Trả lời", name: "answer", widget: "text" }
      - label: "Tài liệu tham khảo"
        name: "references"
        widget: "list"
        required: false
        fields:
          - { label: "Tên tài liệu", name: "title", widget: "string" }
          - { label: "Nhà xuất bản / Tổ chức", name: "publisher", widget: "string" }
          - { label: "URL", name: "url", widget: "string", required: false }
          - { label: "Năm", name: "year", widget: "number", value_type: "int", required: false }
      - { label: "Tác giả", name: "author", widget: "string", default: "Ban biên tập Tôi Khỏe" }
      - { label: "Trạng thái", name: "reviewStatus", widget: "hidden", default: "draft" }
      - { label: "Ngày xuất bản", name: "publishedDate", widget: "datetime", format: "YYYY-MM-DD", date_format: "DD/MM/YYYY", time_format: false }
      - { label: "Ngày cập nhật", name: "updatedDate", widget: "datetime", format: "YYYY-MM-DD", date_format: "DD/MM/YYYY", time_format: false }
      - { label: "Lưu offline (sơ cứu thiết yếu)", name: "offlineEssential", widget: "boolean", default: false }
      - { label: "Giấy phép", name: "license", widget: "hidden", default: "CC-BY-4.0" }
      - { label: "Nội dung (bắt đầu bằng ## — không dùng # H1)", name: "body", widget: "markdown" }`;

let out = `# Sinh tự động bởi scripts/gen-decap-config.mjs — không sửa tay.
# Decap CMS chỉ tạo/sửa bản nháp. Việc duyệt y khoa (medicalReviewer, lastReviewedDate,
# nextReviewDue, reviewStatus=medically_approved) CHỈ thực hiện qua POST /api/v1/admin/articles/{slug}/approve.
backend:
  name: github
  repo: tuyendrehotmail/toikhoe-net
  branch: main
  base_url: https://toikhoe.net # máy chủ OAuth (ví dụ decap-proxy) — cấu hình khi triển khai
# Chạy cục bộ: npx decap-server (cổng 8081) rồi mở http://localhost:4321/admin/
local_backend: true
publish_mode: editorial_workflow
locale: vi
media_folder: public/images/articles
public_folder: /images/articles
site_url: https://toikhoe.net
logo_url: /icons/icon.svg
slug:
  encoding: ascii
  clean_accents: true
  sanitize_replacement: "-"
collections:
  - name: reviewers
    label: "Hội đồng chuyên môn"
    folder: src/content/reviewers
    extension: json
    format: json
    create: true
    identifier_field: name
    slug: "{{id}}"
    fields:
      - { label: "ID", name: "id", widget: "string" }
      - { label: "Họ tên", name: "name", widget: "string" }
      - { label: "Học hàm, học vị", name: "title", widget: "string" }
      - { label: "Chuyên khoa", name: "specialty", widget: "string" }
      - { label: "Đơn vị công tác", name: "affiliation", widget: "string" }
      - { label: "Giới thiệu", name: "bio", widget: "text" }
      - { label: "Chứng chỉ", name: "credentials", widget: "list", required: false }
      - { label: "Hồ sơ mẫu", name: "isSample", widget: "boolean", default: false }
`;
for (const [slug, label] of categories) {
  out += `  - name: ${slug}
    label: "${label}"
    folder: src/content/articles/${slug}
    extension: mdx
    format: frontmatter
    create: true
    identifier_field: title
    slug: "{{fields.slug}}"
    summary: "{{title}} — {{reviewStatus}}"
    fields:${fields(slug)}
`;
}
fs.writeFileSync('public/admin/config.yml', out);
console.log('wrote public/admin/config.yml');
