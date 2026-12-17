import type { APIRoute } from 'astro';
import { CATEGORY_SLUGS } from '../../../lib/categories';
import { REVIEW_STATUSES } from '../../../content/config';
import { siteUrl } from '../../../lib/env';

export const prerender = false;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const jsonContent = (schema: object) => ({ 'application/json': { schema } });
const errors = {
  '400': { description: 'Yêu cầu sai (slug/JSON không hợp lệ)', content: jsonContent(ref('Error')) },
  '401': { description: 'Thiếu/sai Bearer token', content: jsonContent(ref('Error')) },
  '403': { description: 'Vai trò không đủ quyền', content: jsonContent(ref('Error')) },
  '404': { description: 'Không tìm thấy bài viết', content: jsonContent(ref('Error')) },
  '422': { description: 'Dữ liệu không qua được Zod Schema y khoa', content: jsonContent(ref('Error')) },
  '429': { description: 'Vượt giới hạn tần suất', content: jsonContent(ref('Error')) },
};
const slugParam = { name: 'slug', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' } };
const headers = [
  { name: 'X-Admin-Actor', in: 'header', required: false, schema: { type: 'string', pattern: '^[a-zA-Z0-9._-]{1,64}$', example: 'n8n-workflow' }, description: 'Danh tính người/hệ thống thao tác (ghi vào audit log và git commit)' },
  { name: 'X-Admin-Role', in: 'header', required: false, schema: { type: 'string', enum: ['admin', 'medical_reviewer', 'seo_analyst'] }, description: 'Vai trò yêu cầu; không vượt quá vai trò tối đa của khóa API' },
];

export const GET: APIRoute = () => {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'toikhoe.net API',
      version: '1.0.0',
      description:
        'API quản trị nội dung, duyệt bài y khoa và đo lường SEO cho cổng tri thức sức khỏe cộng đồng toikhoe.net. Mọi thao tác ghi được lưu audit log (data/audit-logs.jsonl), sao lưu revision (data/revisions/) và git commit nếu thư mục nội dung là Git repo.',
      license: { name: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    },
    servers: [{ url: 'https://toikhoe.net', description: 'Production' }, ...(siteUrl() !== 'https://toikhoe.net' ? [{ url: siteUrl(), description: 'Máy chủ hiện tại' }] : [])],
    security: [{ bearerAuth: [] }],
    tags: [
      { name: 'Admin Articles', description: 'CRUD bài viết' },
      { name: 'Review', description: 'Duyệt bài y khoa' },
      { name: 'SEO', description: 'Đo lường & kiểm toán SEO' },
      { name: 'Public', description: 'Dữ liệu mở & trợ lý (không cần xác thực)' },
      { name: 'Leads', description: 'Thu lead có đồng ý cho toikhoe.vn — xem docs/tich-hop-erp.md' },
    ],
    paths: {
      '/api/v1/admin/articles': {
        get: {
          tags: ['Admin Articles'], operationId: 'listArticles', summary: 'Danh sách mọi bài viết (kể cả draft/archived)',
          parameters: [
            ...headers,
            { name: 'status', in: 'query', schema: { type: 'string', enum: [...REVIEW_STATUSES, 'invalid'] } },
            { name: 'category', in: 'query', schema: { type: 'string', enum: CATEGORY_SLUGS } },
            { name: 'reviewer', in: 'query', schema: { type: 'string' } },
            { name: 'needsReview', in: 'query', schema: { type: 'boolean' }, description: 'Bài chờ duyệt hoặc quá hạn tái thẩm định' },
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: { '200': { description: 'OK', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: ref('ArticleSummary') }, pagination: ref('Pagination') } }) }, ...errors },
        },
        post: {
          tags: ['Admin Articles'], operationId: 'createArticle', summary: 'Đăng bài mới (mặc định draft)',
          description: 'Slug tự sinh từ title (tiếng Việt không dấu) nếu không truyền. Chỉ vai trò admin + medicalReviewer hợp lệ mới đăng thẳng ở trạng thái medically_approved.',
          parameters: headers,
          requestBody: { required: true, content: jsonContent(ref('ArticleInput')) },
          responses: { '201': { description: 'Đã tạo', content: jsonContent(ref('ArticleMutationResult')) }, '409': { description: 'Slug đã tồn tại', content: jsonContent(ref('Error')) }, ...errors },
        },
      },
      '/api/v1/admin/articles/{slug}': {
        get: { tags: ['Admin Articles'], operationId: 'getArticle', summary: 'Chi tiết bài: frontmatter, MDX thô, điểm SEO', parameters: [slugParam, ...headers], responses: { '200': { description: 'OK', content: jsonContent(ref('ArticleDetail')) }, ...errors } },
        put: { tags: ['Admin Articles'], operationId: 'replaceArticle', summary: 'Thay toàn bộ bài viết', parameters: [slugParam, ...headers], requestBody: { required: true, content: jsonContent(ref('ArticleInput')) }, responses: { '200': { description: 'OK', content: jsonContent(ref('ArticleMutationResult')) }, ...errors } },
        patch: {
          tags: ['Admin Articles'], operationId: 'updateArticle', summary: 'Cập nhật một phần (nội dung, SEO, ICD-11, tài liệu tham khảo…)',
          description: 'Tự cập nhật updatedDate và lưu bản sao trước khi sửa vào data/revisions/. Sửa body của bài đã duyệt bởi vai trò khác admin sẽ đưa bài về editorial_reviewed.',
          parameters: [slugParam, ...headers], requestBody: { required: true, content: jsonContent({ ...ref('ArticleInput'), description: 'Mọi trường đều tùy chọn' }) },
          responses: { '200': { description: 'OK', content: jsonContent(ref('ArticleMutationResult')) }, ...errors },
        },
        delete: {
          tags: ['Admin Articles'], operationId: 'deleteArticle', summary: 'Lưu trữ (soft delete) hoặc xóa vĩnh viễn — chỉ admin',
          parameters: [slugParam, ...headers, { name: 'permanent', in: 'query', schema: { type: 'boolean', default: false } }, { name: 'X-Confirm-Delete', in: 'header', schema: { type: 'string' }, description: 'Bắt buộc khi permanent=true, giá trị = slug' }],
          responses: { '200': { description: 'OK', content: jsonContent({ type: 'object' }) }, '428': { description: 'Thiếu header xác nhận xóa vĩnh viễn', content: jsonContent(ref('Error')) }, ...errors },
        },
      },
      '/api/v1/admin/articles/{slug}/approve': {
        post: {
          tags: ['Review'], operationId: 'reviewArticle', summary: 'Duyệt / từ chối bài viết (bác sĩ kiểm duyệt hoặc admin)',
          parameters: [slugParam, ...headers], requestBody: { required: true, content: jsonContent(ref('ReviewInput')) },
          responses: { '200': { description: 'OK', content: jsonContent(ref('ArticleMutationResult')) }, ...errors },
        },
      },
      '/api/v1/seo/metrics': {
        get: {
          tags: ['SEO'], operationId: 'seoMetrics', summary: 'Báo cáo đo lường SEO toàn trang',
          description: 'Indexability, điểm On-Page trung bình, độ tươi mới y khoa, PWA/chỉ mục tìm kiếm, và cầu nối Umami / Google Search Console (connector: ok | not_configured | error).',
          parameters: [...headers, { name: 'traffic', in: 'query', schema: { type: 'boolean', default: true }, description: 'false để bỏ qua gọi Umami/GSC' }],
          responses: { '200': { description: 'OK', content: jsonContent({ type: 'object' }) }, ...errors },
        },
      },
      '/api/v1/seo/audit/{slug}': {
        get: { tags: ['SEO'], operationId: 'seoAudit', summary: 'Chấm điểm SEO chi tiết 0–100 một bài viết', parameters: [slugParam, ...headers], responses: { '200': { description: 'OK', content: jsonContent(ref('SeoAudit')) }, ...errors } },
      },
      '/api/v1/public/articles.json': {
        get: { tags: ['Public'], operationId: 'openData', summary: 'Dữ liệu mở (CC BY 4.0) các bài đã duyệt', security: [], parameters: [{ name: 'offlineEssential', in: 'query', schema: { type: 'string', enum: ['1'] } }], responses: { '200': { description: 'OK', content: jsonContent({ type: 'object' }) } } },
      },
      '/api/v1/assistant': {
        post: {
          tags: ['Public'], operationId: 'askAssistant', summary: 'Hỏi đáp dựa trên bài viết đã duyệt (Grounded RAG)', security: [],
          requestBody: { required: true, content: jsonContent({ type: 'object', required: ['question'], properties: { question: { type: 'string', minLength: 3, maxLength: 500 } } }) },
          responses: { '200': { description: 'OK', content: jsonContent({ type: 'object' }) }, '429': errors['429'] },
        },
      },
      '/api/v1/leads': {
        post: {
          tags: ['Leads'], operationId: 'createLead', security: [],
          summary: 'Người đọc đăng ký nhận tư vấn / bản tin từ toikhoe.vn (bắt buộc consentProcessing=true). Bật bằng LEADS_ENABLED=true.',
          requestBody: { required: true, content: jsonContent({
            type: 'object', required: ['name', 'phone', 'interest', 'consentProcessing'],
            properties: {
              name: { type: 'string', minLength: 2, maxLength: 60 },
              phone: { type: 'string', description: 'Số di động Việt Nam, chấp nhận +84 / dấu cách' },
              zalo: { type: 'boolean', description: 'Liên hệ qua Zalo số này' },
              intent: { type: 'string', enum: ['tu-van', 'ban-tin'] },
              interest: { type: 'string', enum: CATEGORY_SLUGS },
              forWhom: { type: 'string', enum: ['ban-than', 'nguoi-than'] },
              consentProcessing: { type: 'boolean', const: true },
              consentMarketing: { type: 'boolean' },
              sourcePath: { type: 'string' }, landingPath: { type: 'string' },
              utm_source: { type: 'string' }, utm_medium: { type: 'string' }, utm_campaign: { type: 'string' }, utm_content: { type: 'string' }, utm_term: { type: 'string' },
            },
          }) },
          responses: { '201': { description: 'Đã nhận', content: jsonContent({ type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } }) }, '400': errors['400'], '403': errors['403'], '429': errors['429'], '503': { description: 'Chưa bật LEADS_ENABLED' } },
        },
      },
      '/api/v1/leads/withdraw': {
        post: {
          tags: ['Leads'], operationId: 'withdrawConsent', security: [], summary: 'Rút đồng ý và yêu cầu xóa dữ liệu theo số điện thoại (luôn 202)',
          requestBody: { required: true, content: jsonContent({ type: 'object', required: ['phone'], properties: { phone: { type: 'string' } } }) },
          responses: { '202': { description: 'Đã ghi nhận' }, '400': errors['400'], '429': errors['429'] },
        },
      },
      '/api/v1/erp/conversions': {
        post: {
          tags: ['Leads'], operationId: 'recordConversion', security: [],
          summary: 'ERP báo đơn đã thanh toán / hoàn tiền. Xác thực bằng chữ ký HMAC-SHA256 với ERP_INBOUND_SECRET; chống trùng theo id.',
          parameters: [
            { name: 'X-Toikhoe-Timestamp', in: 'header', required: true, schema: { type: 'string' }, description: 'Giây Unix, lệch tối đa 5 phút' },
            { name: 'X-Toikhoe-Signature', in: 'header', required: true, schema: { type: 'string' }, description: 'sha256=hex(HMAC(secret, "<timestamp>.<body thô>"))' },
          ],
          requestBody: { required: true, content: jsonContent({
            type: 'object', additionalProperties: false, required: ['id', 'type', 'orderId', 'amount', 'occurredAt'],
            properties: {
              id: { type: 'string', maxLength: 100, description: 'Mã sự kiện, giữ nguyên khi gửi lại' },
              type: { type: 'string', enum: ['order.paid', 'order.refunded'] },
              leadId: { type: 'string', description: 'Bắt buộc với order.paid, không gửi với order.refunded' },
              orderId: { type: 'string', maxLength: 64 },
              amount: { type: 'integer', minimum: 1, description: 'VND' },
              occurredAt: { type: 'string', format: 'date-time' },
            },
          }) },
          responses: {
            '201': { description: 'Đã ghi nhận' }, '200': { description: 'Trùng sự kiện (duplicate) hoặc không được ghép (ignored kèm reason)' },
            '400': errors['400'], '401': { description: 'Chữ ký sai hoặc quá hạn' }, '404': { description: 'Không có lead hoặc đơn' },
            '409': { description: 'Đơn đã ghi nhận bằng sự kiện khác' }, '422': { description: 'Hoàn tiền vượt giá trị đơn' }, '429': errors['429'], '503': { description: 'Chưa đặt ERP_INBOUND_SECRET' },
          },
        },
      },
      '/api/v1/admin/leads/metrics': {
        get: {
          tags: ['Leads'], operationId: 'leadMetrics', summary: 'Chỉ số lead, doanh thu và tỉ lệ chuyển đổi theo ngày/chuyên mục/bài/chiến dịch — không có dữ liệu cá nhân (admin, seo_analyst)',
          parameters: [{ name: 'from', in: 'query', schema: { type: 'string', format: 'date' } }, { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } }, ...headers],
          responses: { '200': { description: 'OK', content: jsonContent({ type: 'object' }) }, ...errors },
        },
      },
    },
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: 'TOIKHOE_ADMIN_API_KEY (hoặc khóa reviewer/SEO)' } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } } } },
        Pagination: { type: 'object', properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } } },
        Reference: { type: 'object', required: ['title', 'publisher'], properties: { title: { type: 'string' }, publisher: { type: 'string' }, url: { type: 'string', format: 'uri' }, year: { type: 'integer' } } },
        ArticleInput: {
          type: 'object',
          required: ['title', 'description', 'category', 'author', 'body'],
          properties: {
            title: { type: 'string', minLength: 10, maxLength: 120 },
            slug: { type: 'string', description: 'Tùy chọn; tự sinh từ title' },
            description: { type: 'string', minLength: 50, maxLength: 220 },
            category: { type: 'string', enum: CATEGORY_SLUGS },
            seoTitle: { type: 'string', maxLength: 70 },
            metaDescription: { type: 'string', maxLength: 170 },
            keywords: { type: 'array', items: { type: 'string' }, maxItems: 12 },
            audience: { type: 'string', enum: ['patient', 'caregiver', 'public', 'health_worker'] },
            icd11: { type: 'array', items: { type: 'object', required: ['code', 'title'], properties: { code: { type: 'string', example: 'BA00' }, title: { type: 'string' } } } },
            plainSummary: { type: 'array', items: { type: 'string' }, maxItems: 6 },
            redFlags: { type: 'array', items: { type: 'string' }, maxItems: 12 },
            faq: { type: 'array', items: { type: 'object', required: ['question', 'answer'], properties: { question: { type: 'string' }, answer: { type: 'string' } } } },
            references: { type: 'array', items: ref('Reference') },
            author: { type: 'string' },
            medicalReviewer: { type: 'string', description: 'id hồ sơ trong src/content/reviewers/' },
            reviewStatus: { type: 'string', enum: REVIEW_STATUSES },
            offlineEssential: { type: 'boolean' },
            body: { type: 'string', description: 'Markdown/GFM. Không dùng "# " (H1) và không import/export MDX.' },
          },
        },
        ReviewInput: {
          type: 'object', required: ['action', 'reviewerId'],
          properties: { action: { type: 'string', enum: ['approve', 'reject'] }, reviewerId: { type: 'string' }, reviewerName: { type: 'string' }, reviewNotes: { type: 'string' }, nextReviewMonths: { type: 'integer', minimum: 1, maximum: 36, default: 12 } },
        },
        ArticleSummary: { type: 'object', properties: { slug: { type: 'string' }, title: { type: 'string' }, category: { type: 'string' }, reviewStatus: { type: 'string' }, nextReviewDue: { type: ['string', 'null'] }, reviewOverdue: { type: 'boolean' }, url: { type: 'string' } } },
        ArticleDetail: { type: 'object', properties: { slug: { type: 'string' }, frontmatter: { type: 'object' }, body: { type: 'string' }, seo: { type: 'object' } } },
        ArticleMutationResult: { type: 'object', properties: { message: { type: 'string' }, article: { type: 'object' }, url: { type: 'string' }, revision: { type: 'string' }, git: { type: 'string' }, searchIndex: { type: 'string' } } },
        SeoAudit: { type: 'object', properties: { slug: { type: 'string' }, score: { type: 'integer', minimum: 0, maximum: 100 }, grade: { type: 'string' }, checks: { type: 'array', items: { type: 'object' } }, suggestions: { type: 'array', items: { type: 'string' } } } },
      },
    },
  };
  return new Response(JSON.stringify(spec, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' } });
};
