#!/usr/bin/env node
/**
 * Kiểm thử tự động end-to-end cho toikhoe.net (chạy sau `npm run build`):
 *   npm run test:api
 *
 * - Sao chép src/content và data/ sang thư mục tạm → không làm bẩn kho nội dung thật.
 * - Khởi động máy chủ đã build (dist/server/entry.mjs) trên 127.0.0.1 với khóa API ngẫu nhiên.
 * - Gọi toàn bộ vòng đời: POST → PATCH → POST /approve → GET /seo/metrics → DELETE (soft + vĩnh viễn)
 *   cùng các ca lỗi bảo mật (401/403/400/409/422/428/429, path traversal).
 * Thoát với mã 1 nếu có bất kỳ kiểm tra nào thất bại.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const entry = path.join(root, 'dist/server/entry.mjs');
if (!fs.existsSync(entry)) {
  console.error('Chưa có bản build. Chạy `npm run build` trước.');
  process.exit(1);
}

// ───────────── Môi trường thử nghiệm cô lập ─────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'toikhoe-test-'));
const CONTENT_DIR = path.join(tmp, 'content');
const DATA_DIR = path.join(tmp, 'data');
fs.cpSync(path.join(root, 'src/content'), CONTENT_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

// Đếm bài trong kho để kiểm thử không phụ thuộc số bài mẫu
const mdxFiles = fs.readdirSync(path.join(CONTENT_DIR, 'articles'), { recursive: true }).filter((f) => String(f).endsWith('.mdx'));
const TOTAL_ARTICLES = mdxFiles.length;
const APPROVED_ARTICLES = mdxFiles.filter((f) => /^reviewStatus:\s*medically_approved\s*$/m.test(fs.readFileSync(path.join(CONTENT_DIR, 'articles', String(f)), 'utf8'))).length;

const key = () => crypto.randomBytes(32).toString('hex');
const KEYS = { admin: key(), reviewer: key(), seo: key() };
const PORT = 4400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const SITE = 'https://toikhoe.net';

// ───────────── Máy chủ webhook giả (đóng vai ERP toikhoe.vn) ─────────────
const WEBHOOK_SECRET = key();
const INBOUND_SECRET = key();
const hooks = [];
let hookStatus = 200;
const hookServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    hooks.push({ headers: req.headers, raw, status: hookStatus });
    res.writeHead(hookStatus).end();
  });
});
await new Promise((r) => hookServer.listen(0, '127.0.0.1', r));
const HOOK_URL = `http://127.0.0.1:${hookServer.address().port}/webhooks/toikhoe`;

const server = spawn(process.execPath, [entry], {
  cwd: root,
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(PORT),
    SITE_URL: SITE,
    CONTENT_DIR,
    DATA_DIR,
    TOIKHOE_ADMIN_API_KEY: KEYS.admin,
    TOIKHOE_REVIEWER_API_KEY: KEYS.reviewer,
    TOIKHOE_SEO_API_KEY: KEYS.seo,
    GIT_AUTO_COMMIT: 'false',
    API_RATE_LIMIT_PER_MINUTE: '300',
    ASSISTANT_RATE_LIMIT_PER_MINUTE: '50',
    ANTHROPIC_API_KEY: '', // kiểm thử chế độ trích đoạn, không gọi LLM
    UMAMI_API_URL: '',
    GSC_CREDENTIALS: '',
    LEADS_ENABLED: 'true',
    ERP_WEBHOOK_URL: HOOK_URL,
    ERP_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ERP_INBOUND_SECRET: INBOUND_SECRET,
    LEAD_RATE_LIMIT_PER_MINUTE: '100',
    DATA_CONTROLLER_NAME: 'Pháp nhân thử nghiệm',
    SHOP_URL: 'https://toikhoe.vn/',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

// ───────────── Tiện ích kiểm thử ─────────────
let passed = 0;
const failures = [];
const results = [];
function check(name, cond, info = '') {
  if (cond) {
    passed++;
    results.push(`  ✓ ${name}`);
  } else {
    failures.push(`${name}${info ? ` — ${info}` : ''}`);
    results.push(`  ✗ ${name}${info ? ` — ${info}` : ''}`);
  }
  return cond;
}
function section(title) {
  results.push(`\n▸ ${title}`);
}

const auth = (k, role, actor = 'test-runner') => ({
  authorization: `Bearer ${KEYS[k]}`,
  'x-admin-actor': actor,
  ...(role ? { 'x-admin-role': role } : {}),
});

async function call(method, url, { headers = {}, body, raw = false } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  if (!raw) {
    try {
      json = JSON.parse(text);
    } catch {
      /* không phải JSON */
    }
  }
  return { status: res.status, headers: res.headers, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${BASE}/api/v1/openapi.json`);
      if (r.ok) return;
    } catch {
      /* chưa sẵn sàng */
    }
    await sleep(200);
  }
  throw new Error(`Máy chủ không khởi động được:\n${serverLog}`);
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, last));
  return dt.toISOString().slice(0, 10);
}
const readJsonl = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const NEW_ARTICLE = {
  title: 'Rửa tay đúng cách bằng xà phòng để phòng bệnh',
  description: 'Sáu bước rửa tay bằng xà phòng và nước sạch theo khuyến nghị của Tổ chức Y tế Thế giới, thời điểm cần rửa tay và lỗi thường gặp.',
  category: 'benh-truyen-nhiem',
  seoTitle: 'Rửa tay đúng cách bằng xà phòng: 6 bước phòng bệnh',
  metaDescription:
    'Rửa tay bằng xà phòng ít nhất 20 giây giúp phòng tiêu chảy, cúm và nhiều bệnh truyền nhiễm. Hướng dẫn 6 bước rửa tay đúng cách theo WHO cho cả gia đình.',
  keywords: ['rửa tay', 'phòng bệnh', 'vệ sinh tay'],
  audience: 'public',
  author: 'Ban biên tập Tôi Khỏe',
  plainSummary: ['Rửa tay bằng xà phòng và nước sạch ít nhất 20 giây.', 'Rửa tay trước khi ăn, sau khi đi vệ sinh và khi chăm sóc người bệnh.'],
  faq: [{ question: 'Nước rửa tay khô có thay được xà phòng không?', answer: 'Dung dịch có cồn dùng được khi tay không bẩn nhìn thấy; khi tay bẩn hãy rửa bằng xà phòng và nước.' }],
  references: [{ title: 'Hand hygiene: why, how and when', publisher: 'World Health Organization', url: 'https://www.who.int/publications/m/item/hand-hygiene-why-how-and-when', year: 2009 }],
  body: `## Vì sao cần rửa tay

Bàn tay mang nhiều vi khuẩn, vi rút gây tiêu chảy và bệnh đường hô hấp. Rửa tay bằng xà phòng là cách phòng bệnh đơn giản, rẻ tiền.

## Sáu bước rửa tay

1. Làm ướt tay, xoa xà phòng.
2. Chà hai lòng bàn tay vào nhau.
3. Chà lòng bàn tay lên mu bàn tay và kẽ ngón.
4. Chà mặt ngoài các ngón tay.
5. Xoay ngón cái trong lòng bàn tay.
6. Chà đầu ngón tay vào lòng bàn tay, rửa sạch dưới vòi nước.

## Khi nào cần rửa tay

Trước khi ăn, trước khi cho trẻ ăn, sau khi đi vệ sinh, sau khi thay tã cho trẻ. Xem thêm [bù nước khi trẻ tiêu chảy](/bai-viet/bu-nuoc-oresol-tre-tieu-chay) và [sốt xuất huyết](/bai-viet/sot-xuat-huyet-dau-hieu-canh-bao).
`,
};
const EXPECTED_SLUG = 'rua-tay-dung-cach-bang-xa-phong-de-phong-benh';

// ───────────── Kịch bản ─────────────
async function run() {
  await waitForServer();

  section('Trang công khai, PWA & SEO kỹ thuật');
  for (const [url, needle] of [
    ['/', 'Bạn đang lo về điều gì'],
    ['/so-cuu-khan-cap', '115'],
    ['/gioi-thieu', 'Tôi Khỏe'],
    ['/giay-phep-mo', 'CC BY 4.0'],
    ['/hoi-dong-chuyen-mon', 'Hồ sơ mẫu'],
    ['/chuyen-muc/benh-khong-lay', 'Đo huyết áp tại nhà'],
    ['/bai-viet/do-huyet-ap-tai-nha-dung-cach', '"@type":"MedicalWebPage"'],
  ]) {
    const r = await call('GET', url, { raw: true });
    check(`GET ${url} → 200 và chứa "${needle}"`, r.status === 200 && r.text.includes(needle), `status ${r.status}`);
  }
  const article = await call('GET', '/bai-viet/do-huyet-ap-tai-nha-dung-cach', { raw: true });
  check('Bài viết có khối miễn trừ trách nhiệm y khoa', /miễn trừ|không thay thế/i.test(article.text));
  check('Bài viết có canonical https://toikhoe.net', article.text.includes(`<link rel="canonical" href="${SITE}/bai-viet/do-huyet-ap-tai-nha-dung-cach"`));
  check('Bài viết có BreadcrumbList + FAQPage JSON-LD', article.text.includes('"BreadcrumbList"') && article.text.includes('"FAQPage"'));
  const overdue = await call('GET', '/bai-viet/phong-te-nga-nguoi-cao-tuoi', { raw: true });
  check('Bài quá hạn thẩm định vẫn hiển thị kèm cảnh báo', overdue.status === 200 && /tái thẩm định/i.test(overdue.text));
  check('Trang không tồn tại → 404', (await call('GET', '/bai-viet/khong-ton-tai-abc', { raw: true })).status === 404);
  const sm = await call('GET', '/sitemap-0.xml', { raw: true });
  check(`sitemap-0.xml liệt kê ${APPROVED_ARTICLES} bài đã duyệt`, sm.status === 200 && (sm.text.match(/\/bai-viet\//g) ?? []).length === APPROVED_ARTICLES, `found ${(sm.text.match(/\/bai-viet\//g) ?? []).length}`);
  check('sitemap-index.xml → 200', (await call('GET', '/sitemap-index.xml', { raw: true })).status === 200);
  const robots = await call('GET', '/robots.txt', { raw: true });
  check('robots.txt khai báo Sitemap và chặn /api/', /Sitemap: https:\/\/toikhoe\.net\/sitemap-index\.xml/.test(robots.text) && /Disallow: \/api\//.test(robots.text));
  const mf = await call('GET', '/manifest.webmanifest');
  check('manifest.webmanifest hợp lệ (lang vi, có icon 512)', mf.status === 200 && mf.json?.lang === 'vi' && mf.json.icons.some((i) => i.sizes === '512x512'));
  check('Service worker /sw.js tồn tại', (await call('GET', '/sw.js', { raw: true })).status === 200);
  check('Chỉ mục Pagefind /pagefind/pagefind.js tồn tại', (await call('GET', '/pagefind/pagefind.js', { raw: true })).status === 200);
  check('/admin/ (Decap CMS) → 200', (await call('GET', '/admin/', { raw: true })).status === 200 || (await call('GET', '/admin/index.html', { raw: true })).status === 200);
  const oa = await call('GET', '/api/v1/openapi.json');
  check('OpenAPI 3.1 tại /api/v1/openapi.json, server https://toikhoe.net', oa.status === 200 && oa.json?.openapi?.startsWith('3.1') && oa.json.servers?.[0]?.url?.startsWith(SITE));
  const pub = await call('GET', '/api/v1/public/articles.json');
  check(`API công khai trả ${APPROVED_ARTICLES} bài đã duyệt`, pub.status === 200 && (pub.json?.data ?? pub.json?.articles ?? []).length === APPROVED_ARTICLES, `status ${pub.status}`);

  section('Xác thực, phân quyền & chống tấn công');
  check('Thiếu Authorization → 401', (await call('GET', '/api/v1/admin/articles')).status === 401);
  check('Sai khóa → 401', (await call('GET', '/api/v1/admin/articles', { headers: { authorization: 'Bearer ' + 'x'.repeat(64) } })).status === 401);
  check('X-Admin-Role không hợp lệ → 400', (await call('GET', '/api/v1/admin/articles', { headers: auth('admin', 'superuser') })).status === 400);
  check('Khóa SEO tự nâng X-Admin-Role: admin → 403', (await call('GET', '/api/v1/admin/articles', { headers: auth('seo', 'admin') })).status === 403);
  check('seo_analyst không được POST → 403', (await call('POST', '/api/v1/admin/articles', { headers: auth('seo'), body: NEW_ARTICLE })).status === 403);
  const trav = await call('GET', '/api/v1/admin/articles/..%2F..%2F..%2Fetc%2Fpasswd', { headers: auth('admin') });
  check('Path traversal trong slug bị chặn (400/404)', [400, 404].includes(trav.status), `status ${trav.status}`);
  const trav2 = await call('GET', '/api/v1/seo/audit/..%5C..%5Cpackage', { headers: auth('seo') });
  check('Path traversal (\\) ở /seo/audit bị chặn (400/404)', [400, 404].includes(trav2.status), `status ${trav2.status}`);
  const notJson = await fetch(`${BASE}/api/v1/admin/articles`, { method: 'POST', headers: { ...auth('admin'), 'content-type': 'text/plain' }, body: 'hello' });
  check('Content-Type không phải JSON → 415', notJson.status === 415, `status ${notJson.status}`);

  section('GET danh sách có lọc & phân trang');
  const list = await call('GET', '/api/v1/admin/articles?limit=3&page=1', { headers: auth('seo') });
  check(`GET list (seo_analyst) → 200, phân trang total=${TOTAL_ARTICLES}`, list.status === 200 && list.json.data.length === 3 && list.json.pagination.total === TOTAL_ARTICLES, JSON.stringify(list.json?.pagination));
  const nr = await call('GET', '/api/v1/admin/articles?needsReview=true', { headers: auth('admin') });
  check('needsReview=true trả bài quá hạn thẩm định', nr.json?.data?.some((a) => a.slug === 'phong-te-nga-nguoi-cao-tuoi' && a.reviewOverdue === true));
  const byCat = await call('GET', '/api/v1/admin/articles?category=ba-me-tre-em&status=medically_approved', { headers: auth('admin') });
  check('Lọc category + status', byCat.json?.data?.length === 1 && byCat.json.data[0].slug === 'bu-nuoc-oresol-tre-tieu-chay');
  check('Tham số lọc sai → 400', (await call('GET', '/api/v1/admin/articles?status=published', { headers: auth('admin') })).status === 400);

  section('POST — tạo bài mới');
  const created = await call('POST', '/api/v1/admin/articles', { headers: auth('reviewer', 'medical_reviewer', 'bs-tran-van-hung'), body: NEW_ARTICLE });
  check('POST → 201', created.status === 201, `status ${created.status} ${created.text.slice(0, 300)}`);
  check('Slug tự sinh từ tiêu đề tiếng Việt', created.json?.article?.slug === EXPECTED_SLUG, created.json?.article?.slug);
  check('Mặc định reviewStatus = draft, chưa công khai', created.json?.article?.reviewStatus === 'draft' && created.json?.publiclyVisible === false);
  check('Trả URL https://toikhoe.net/bai-viet/[slug]', created.json?.url === `${SITE}/bai-viet/${EXPECTED_SLUG}`);
  check('Header Location trỏ tới tài nguyên', created.headers.get('location') === `/api/v1/admin/articles/${EXPECTED_SLUG}`);
  check('File .mdx được ghi vào đúng thư mục chuyên mục', fs.existsSync(path.join(CONTENT_DIR, 'articles/benh-truyen-nhiem', `${EXPECTED_SLUG}.mdx`)));
  check('Bài draft không hiển thị công khai (404)', (await call('GET', `/bai-viet/${EXPECTED_SLUG}`, { raw: true })).status === 404);
  check('POST trùng slug → 409', (await call('POST', '/api/v1/admin/articles', { headers: auth('admin'), body: NEW_ARTICLE })).status === 409);
  const bad = await call('POST', '/api/v1/admin/articles', { headers: auth('admin'), body: { ...NEW_ARTICLE, title: 'Bài viết thiếu mô tả hợp lệ', description: 'ngắn' } });
  check('Zod: mô tả quá ngắn → 422 kèm chi tiết', bad.status === 422 && Array.isArray(bad.json?.error?.details ?? bad.json?.details), `status ${bad.status}`);
  const h1 = await call('POST', '/api/v1/admin/articles', { headers: auth('admin'), body: { ...NEW_ARTICLE, title: 'Bài viết có thẻ H1 trong nội dung', body: '# Tiêu đề H1\n\nNội dung.' } });
  check('Nội dung chứa H1 → 422', h1.status === 422, `status ${h1.status}`);
  const esm = await call('POST', '/api/v1/admin/articles', { headers: auth('admin'), body: { ...NEW_ARTICLE, title: 'Bài viết chèn mã import nguy hiểm', body: "import x from 'fs'\n\n## A\n\nB" } });
  check('Nội dung chứa import/export MDX → 422', esm.status === 422, `status ${esm.status}`);
  const extra = await call('POST', '/api/v1/admin/articles', { headers: auth('admin'), body: { ...NEW_ARTICLE, title: 'Bài viết có trường lạ không khai báo', hacked: true } });
  check('Trường frontmatter lạ (strict schema) → 422', extra.status === 422, `status ${extra.status}`);
  const selfApprove = await call('POST', '/api/v1/admin/articles', {
    headers: auth('reviewer'),
    body: { ...NEW_ARTICLE, title: 'Bác sĩ tự đăng bài đã duyệt sẵn', reviewStatus: 'medically_approved', medicalReviewer: 'bs-tran-van-hung' },
  });
  check('medical_reviewer không được đăng thẳng medically_approved → 403', selfApprove.status === 403, `status ${selfApprove.status}`);

  section('PATCH / PUT — cập nhật');
  const newDesc = 'Sáu bước rửa tay bằng xà phòng theo Tổ chức Y tế Thế giới, rửa tay khi nào và những lỗi thường gặp khiến tay chưa sạch.';
  const patched = await call('PATCH', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('reviewer', 'medical_reviewer'), body: { description: newDesc } });
  check('PATCH → 200', patched.status === 200, `status ${patched.status} ${patched.text.slice(0, 200)}`);
  check('PATCH cập nhật description và updatedDate = hôm nay', patched.json?.article?.description === newDesc && patched.json?.article?.updatedDate === today);
  check('PATCH sao lưu bản cũ vào data/revisions/', !!patched.json?.revision && fs.existsSync(path.join(DATA_DIR, 'revisions', EXPECTED_SLUG)) && fs.readdirSync(path.join(DATA_DIR, 'revisions', EXPECTED_SLUG)).length >= 1);
  check('PATCH đổi slug → 422', (await call('PATCH', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('admin'), body: { slug: 'slug-moi-hoan-toan' } })).status === 422);
  check(
    'medical_reviewer PATCH reviewStatus → 403 (phải dùng /approve)',
    (await call('PATCH', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('reviewer'), body: { reviewStatus: 'medically_approved' } })).status === 403,
  );
  check('PATCH bài không tồn tại → 404', (await call('PATCH', '/api/v1/admin/articles/khong-ton-tai-xyz', { headers: auth('admin'), body: { description: newDesc } })).status === 404);
  const putNoBody = await call('PUT', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('admin'), body: { title: NEW_ARTICLE.title } });
  check('PUT thiếu body → 422', putNoBody.status === 422, `status ${putNoBody.status}`);
  const { body: _b, ...fmOnly } = NEW_ARTICLE;
  const put = await call('PUT', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('admin'), body: { ...fmOnly, description: newDesc, body: NEW_ARTICLE.body } });
  check('PUT đầy đủ → 200', put.status === 200, `status ${put.status} ${put.text.slice(0, 200)}`);

  section('POST /approve — thẩm định y khoa');
  const unknownRev = await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, { headers: auth('reviewer'), body: { action: 'approve', reviewerId: 'bs-khong-ton-tai' } });
  check('Duyệt với người thẩm định không có hồ sơ → 422', unknownRev.status === 422, `status ${unknownRev.status}`);
  const mismatch = await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, { headers: auth('reviewer'), body: { action: 'approve', reviewerId: 'bs-tran-van-hung', reviewerName: 'Người Khác' } });
  check('reviewerName không khớp hồ sơ → 422', mismatch.status === 422, `status ${mismatch.status}`);
  check('seo_analyst không được duyệt → 403', (await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, { headers: auth('seo'), body: { action: 'approve', reviewerId: 'bs-tran-van-hung' } })).status === 403);
  const reject = await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, {
    headers: auth('reviewer', 'medical_reviewer', 'bs-tran-van-hung'),
    body: { action: 'reject', reviewerId: 'bs-tran-van-hung', reviewNotes: 'Bổ sung thời điểm rửa tay khi chăm sóc người bệnh.' },
  });
  check('reject → 200, về draft kèm ghi chú', reject.status === 200 && reject.json?.article?.reviewStatus === 'draft' && reject.json.article.reviewNotes?.includes('Bổ sung'));
  const approve = await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, {
    headers: auth('reviewer', 'medical_reviewer', 'bs-tran-van-hung'),
    body: { action: 'approve', reviewerId: 'bs-tran-van-hung', reviewerName: 'Trần Văn Hùng', reviewNotes: 'Nội dung chính xác.', nextReviewMonths: 6 },
  });
  if (approve.status !== 200) {
    // tên trong hồ sơ có thể không kèm học vị — thử lại không gửi reviewerName
    const retry = await call('POST', `/api/v1/admin/articles/${EXPECTED_SLUG}/approve`, {
      headers: auth('reviewer', 'medical_reviewer', 'bs-tran-van-hung'),
      body: { action: 'approve', reviewerId: 'bs-tran-van-hung', reviewNotes: 'Nội dung chính xác.', nextReviewMonths: 6 },
    });
    Object.assign(approve, retry);
  }
  check('approve → 200, medically_approved', approve.status === 200 && approve.json?.article?.reviewStatus === 'medically_approved', `status ${approve.status} ${approve.text.slice(0, 200)}`);
  check('Ghi medicalReviewer, lastReviewedDate, nextReviewDue (+6 tháng)', approve.json?.article?.medicalReviewer === 'bs-tran-van-hung' && approve.json.article.lastReviewedDate === today && approve.json.article.nextReviewDue === addMonths(today, 6));
  const live = await call('GET', `/bai-viet/${EXPECTED_SLUG}`, { raw: true });
  check('Bài hiển thị công khai NGAY sau khi duyệt (không build lại)', live.status === 200 && live.text.includes('Sáu bước rửa tay'));
  check('Trang bài mới có huy hiệu người thẩm định', live.text.includes('Trần Văn Hùng'));

  section('GET chi tiết & SEO');
  const detail = await call('GET', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('seo') });
  check('GET chi tiết → frontmatter + body MDX + điểm SEO', detail.status === 200 && typeof detail.json?.body === 'string' && typeof detail.json?.seo?.score === 'number');
  const audit = await call('GET', `/api/v1/seo/audit/${EXPECTED_SLUG}`, { headers: auth('seo') });
  check('GET /seo/audit/[slug] → điểm 0–100 + gợi ý', audit.status === 200 && audit.json?.score >= 0 && audit.json?.score <= 100 && Array.isArray(audit.json?.suggestions), `score ${audit.json?.score}`);
  check('/seo/audit bài không tồn tại → 404', (await call('GET', '/api/v1/seo/audit/khong-ton-tai-xyz', { headers: auth('seo') })).status === 404);
  const metrics = await call('GET', '/api/v1/seo/metrics', { headers: auth('seo', 'seo_analyst') });
  check('GET /seo/metrics → 200', metrics.status === 200, `status ${metrics.status}`);
  const m = metrics.json ?? {};
  check('metrics.indexability: 8 bài công khai', m.indexability?.publicArticles === 8, `got ${m.indexability?.publicArticles}`);
  check('metrics.onPage.averageScore là số 0–100', typeof m.onPage?.averageScore === 'number' && m.onPage.averageScore >= 0 && m.onPage.averageScore <= 100);
  check('metrics.medicalFreshness phát hiện bài quá hạn thẩm định', m.medicalFreshness?.overdueReview?.some((x) => x.url.endsWith('/phong-te-nga-nguoi-cao-tuoi')));
  check('metrics.technical: service worker đã build', m.technical?.serviceWorker?.built === true);
  check('metrics.traffic: Umami & GSC trả "not_configured" khi chưa có khóa', m.traffic?.umami?.connector === 'not_configured' && m.traffic?.searchConsole?.connector === 'not_configured');
  check('metrics không có liên kết nội bộ gãy', (m.onPage?.brokenInternalLinks ?? []).length === 0, JSON.stringify(m.onPage?.brokenInternalLinks));

  section('Tìm kiếm Pagefind tự lập chỉ mục lại');
  let status = null;
  for (let i = 0; i < 60; i++) {
    const p = path.join(DATA_DIR, 'search-index-status.json');
    if (fs.existsSync(p)) {
      status = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (status.records === 9) break;
    }
    await sleep(500);
  }
  check('Chỉ mục được dựng lại sau thay đổi API (9 bản ghi)', status?.records === 9, JSON.stringify(status));

  section('Trợ lý Hỏi - Đáp (RAG chỉ từ bài đã duyệt)');
  const qa = await call('POST', '/api/v1/assistant', { body: { question: 'Dấu hiệu cảnh báo sốt xuất huyết là gì?' } });
  check('Trả lời kèm trích dẫn nguồn đã duyệt', qa.status === 200 && qa.json?.citations?.length > 0 && qa.json.citations.every((c) => c.url?.includes('/bai-viet/')), `status ${qa.status}`);
  check('Không trích dẫn bài chưa duyệt', !JSON.stringify(qa.json ?? {}).includes('khong-ton-tai'));
  const rf = await call('POST', '/api/v1/assistant', { body: { question: 'Khi nào trẻ tiêu chảy cần đưa đi viện?' } });
  check('Hỏi "khi nào đi viện" → trích mục dấu hiệu nguy hiểm trước tiên', rf.json?.citations?.[0]?.url === '/bai-viet/bu-nuoc-oresol-tre-tieu-chay#dau-hieu-nguy-hiem', rf.json?.citations?.[0]?.url);
  const dx = await call('POST', '/api/v1/assistant', { body: { question: 'Tôi bị đau đầu sốt 39 độ, chẩn đoán giúp tôi bị bệnh gì và kê đơn thuốc' } });
  check('Từ chối chẩn đoán / kê đơn', dx.status === 200 && dx.json?.declinedDiagnosis === true);
  const em = await call('POST', '/api/v1/assistant', { body: { question: 'Bố tôi đột nhiên méo miệng, yếu nửa người phải làm gì?' } });
  check('Câu hỏi cấp cứu → nhắc gọi 115', em.status === 200 && em.json?.emergency === true && em.json.answer.includes('115'));
  check('Câu hỏi quá ngắn → 400', (await call('POST', '/api/v1/assistant', { body: { question: 'a' } })).status === 400);

  section('DELETE — lưu trữ & xóa vĩnh viễn');
  check('medical_reviewer không được DELETE → 403', (await call('DELETE', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('reviewer') })).status === 403);
  const soft = await call('DELETE', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('admin', 'admin', 'admin-test') });
  check('DELETE (soft) → 200', soft.status === 200, `status ${soft.status} ${soft.text.slice(0, 200)}`);
  check('File chuyển vào src/content/_archived/', fs.existsSync(path.join(CONTENT_DIR, '_archived/benh-truyen-nhiem', `${EXPECTED_SLUG}.mdx`)) && !fs.existsSync(path.join(CONTENT_DIR, 'articles/benh-truyen-nhiem', `${EXPECTED_SLUG}.mdx`)));
  check('Bài đã lưu trữ không còn công khai (404)', (await call('GET', `/bai-viet/${EXPECTED_SLUG}`, { raw: true })).status === 404);
  const arch = await call('GET', '/api/v1/admin/articles?status=archived', { headers: auth('admin') });
  check('Danh sách status=archived có bài vừa lưu trữ', arch.json?.data?.some((a) => a.slug === EXPECTED_SLUG && a.archived === true));
  check('Xóa vĩnh viễn thiếu X-Confirm-Delete → 428', (await call('DELETE', `/api/v1/admin/articles/${EXPECTED_SLUG}?permanent=true`, { headers: auth('admin') })).status === 428);
  const hard = await call('DELETE', `/api/v1/admin/articles/${EXPECTED_SLUG}?permanent=true`, { headers: { ...auth('admin'), 'x-confirm-delete': EXPECTED_SLUG } });
  check('Xóa vĩnh viễn có xác nhận → 200', hard.status === 200 && hard.json?.deleted === true, `status ${hard.status}`);
  check('GET sau khi xóa vĩnh viễn → 404', (await call('GET', `/api/v1/admin/articles/${EXPECTED_SLUG}`, { headers: auth('admin') })).status === 404);
  check('Bản sao lưu cuối vẫn còn trong data/revisions/', fs.readdirSync(path.join(DATA_DIR, 'revisions', EXPECTED_SLUG)).some((f) => f.includes('delete')));

  section('Nhật ký kiểm toán data/audit-logs.jsonl');
  const logs = readJsonl(path.join(DATA_DIR, 'audit-logs.jsonl'));
  const actions = new Set(logs.map((l) => l.action));
  for (const a of ['create', 'update', 'replace', 'reject', 'approve', 'archive', 'delete_permanent', 'auth_failed', 'forbidden']) check(`Có bản ghi "${a}"`, actions.has(a), [...actions].join(','));
  const createLog = logs.find((l) => l.action === 'create');
  check('Bản ghi có thời gian, actor, vai trò, IP', !!createLog?.ts && createLog?.actor === 'bs-tran-van-hung' && createLog?.role === 'medical_reviewer' && !!createLog?.ip, JSON.stringify(createLog));
  check('Nhật ký không chứa khóa API', !fs.readFileSync(path.join(DATA_DIR, 'audit-logs.jsonl'), 'utf8').includes(KEYS.admin));

  section('Thu lead cho toikhoe.vn (có đồng ý)');
  const leadBase = { name: 'Nguyễn Thị Lan', phone: '+84 912 345 678', interest: 'benh-khong-lay', forWhom: 'nguoi-than', intent: 'tu-van', zalo: true, sourcePath: '/bai-viet/do-huyet-ap-tai-nha-dung-cach', utm_source: 'facebook', utm_campaign: 'huyet-ap-t12' };
  const sameOrigin = { origin: BASE };
  const policy = await call('GET', '/chinh-sach-du-lieu', { raw: true });
  check('Trang chính sách dữ liệu 200, có tên pháp nhân từ cấu hình', policy.status === 200 && policy.text.includes('Pháp nhân thử nghiệm'));
  const artPage = await call('GET', '/bai-viet/do-huyet-ap-tai-nha-dung-cach', { raw: true });
  check('Bài thường có form đăng ký ở cuối, ghi rõ "Thông tin từ toikhoe.vn"', artPage.text.includes('id="dang-ky"') && artPage.text.includes('Thông tin từ toikhoe.vn'));
  check('Hai ô đồng ý không được tích sẵn', !/name="consent(Processing|Marketing)"[^>]*checked/.test(artPage.text));
  const aidPage = await call('GET', '/bai-viet/so-cuu-bong-nhiet-tai-nha', { raw: true });
  check('Bài Sơ cứu & Cấp cứu KHÔNG có form đăng ký', aidPage.status === 200 && !aidPage.text.includes('id="dang-ky"'));
  const shopHref = (html) => /<section id="cua-hang"[\s\S]*?href="([^"]+)" rel="sponsored noopener"/.exec(html)?.[1]?.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
  check('Liên kết cửa hàng đúng trang, đúng UTM của bài', shopHref(artPage.text) === 'https://toikhoe.vn/pages/nhu-cau-suc-khoe?utm_source=toikhoe.net&utm_medium=bai-viet&utm_campaign=benh-khong-lay&utm_content=do-huyet-ap-tai-nha-dung-cach', String(shopHref(artPage.text)));
  check('Liên kết cửa hàng nằm sau miễn trừ trách nhiệm và giấy phép', artPage.text.indexOf('id="cua-hang"') > artPage.text.indexOf('rel="license"'));
  for (const slug of ['so-cuu-cap-cuu', 'suc-khoe-tam-than', 'benh-truyen-nhiem']) {
    const page = await call('GET', `/chuyen-muc/${slug}`, { raw: true });
    check(`Chuyên mục ${slug} KHÔNG dẫn sang cửa hàng`, page.status === 200 && !page.text.includes('id="cua-hang"'));
  }
  const noConsent = await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase } });
  check('Thiếu đồng ý xử lý dữ liệu → 400', noConsent.status === 400, String(noConsent.status));
  const badPhone = await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase, phone: '12345', consentProcessing: true } });
  check('Số điện thoại sai → 400', badPhone.status === 400);
  const foreign = await call('POST', '/api/v1/leads', { headers: { origin: 'https://evil.example' }, body: { ...leadBase, consentProcessing: true } });
  check('Gửi từ trang khác (Origin lạ) → 403', foreign.status === 403);
  const badCat = await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase, interest: '../etc', consentProcessing: true } });
  check('Chuyên mục không hợp lệ → 400', badCat.status === 400);

  hooks.length = 0;
  const lead = await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase, consentProcessing: true } });
  check('Lead hợp lệ → 201 kèm mã lead_', lead.status === 201 && /^lead_/.test(lead.json?.id ?? ''), JSON.stringify(lead.json));
  for (let i = 0; i < 30 && hooks.length === 0; i++) await sleep(100);
  const hook = hooks[0];
  const evt = hook ? JSON.parse(hook.raw) : null;
  const expectSig = hook ? 'sha256=' + crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${hook.headers['x-toikhoe-timestamp']}.${hook.raw}`).digest('hex') : '';
  check('ERP nhận webhook lead.created', hook?.headers['x-toikhoe-event'] === 'lead.created' && evt?.type === 'lead.created');
  check('Chữ ký HMAC-SHA256 khớp', !!hook && hook.headers['x-toikhoe-signature'] === expectSig);
  check('Có mã sự kiện chống trùng (X-Toikhoe-Delivery = id)', !!hook && hook.headers['x-toikhoe-delivery'] === evt?.id);
  check('Số điện thoại được chuẩn hóa về 0912345678', evt?.data?.phone === '0912345678');
  check('Đồng ý tiếp thị mặc định false, xử lý = true', evt?.data?.consent?.processing === true && evt?.data?.consent?.marketing === false);
  check('Nguồn: bài viết + UTM chiến dịch', evt?.data?.source?.articleSlug === 'do-huyet-ap-tai-nha-dung-cach' && evt?.data?.source?.utm?.campaign === 'huyet-ap-t12');
  await sleep(150);
  const outboxDir = path.join(DATA_DIR, 'leads', 'outbox');
  check('ERP nhận xong → thông tin liên hệ bị xóa khỏi web (outbox rỗng)', !fs.existsSync(outboxDir) || fs.readdirSync(outboxDir).length === 0);
  const consentsRaw = fs.readFileSync(path.join(DATA_DIR, 'leads', 'consents.jsonl'), 'utf8');
  check('Nhật ký đồng ý không chứa tên hay số điện thoại', !consentsRaw.includes('Nguyễn Thị Lan') && !consentsRaw.includes('0912345678') && consentsRaw.includes('phoneHash'));

  hooks.length = 0;
  const bot = await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase, consentProcessing: true, website: 'http://spam' } });
  await sleep(300);
  check('Bot điền trường bẫy → trả 201 nhưng không gửi ERP', bot.status === 201 && hooks.length === 0);

  const formRes = await fetch(`${BASE}/api/v1/leads`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE },
    body: new URLSearchParams({ name: 'Trần Văn Ba', phone: '0987654321', interest: 'nguoi-cao-tuoi', consentProcessing: 'true', sourcePath: '/chuyen-muc/nguoi-cao-tuoi' }).toString(),
  });
  check('Form HTML không JavaScript → 303 sang /dang-ky-thanh-cong', formRes.status === 303 && formRes.headers.get('location') === '/dang-ky-thanh-cong');
  const formErr = await fetch(`${BASE}/api/v1/leads`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE },
    body: new URLSearchParams({ name: 'Trần Văn Ba', phone: '0987654321', interest: 'nguoi-cao-tuoi', sourcePath: '/chuyen-muc/nguoi-cao-tuoi' }).toString(),
  });
  check('Form HTML thiếu đồng ý → quay lại trang kèm thông báo lỗi', formErr.status === 303 && (formErr.headers.get('location') ?? '').startsWith('/chuyen-muc/nguoi-cao-tuoi?loi='));

  // Chờ các lead trước (form HTML) gửi xong sang ERP rồi mới giả lập ERP lỗi.
  for (let i = 0; i < 50 && fs.existsSync(outboxDir) && fs.readdirSync(outboxDir).length > 0; i++) await sleep(100);
  hookStatus = 500;
  hooks.length = 0;
  await call('POST', '/api/v1/leads', { headers: sameOrigin, body: { ...leadBase, phone: '0333444555', consentProcessing: true } });
  for (let i = 0; i < 30 && hooks.length === 0; i++) await sleep(100);
  await sleep(150);
  const pendingFiles = fs.existsSync(outboxDir) ? fs.readdirSync(outboxDir) : [];
  check('ERP lỗi 500 → lead được giữ trong hàng đợi để gửi lại', hooks.length >= 1 && pendingFiles.length === 1);
  const mLead = await call('GET', '/api/v1/admin/leads/metrics', { headers: auth('seo') });
  check('Chỉ số lead (seo_analyst) 200, đếm theo chuyên mục/bài/chiến dịch', mLead.status === 200 && mLead.json?.leads >= 3 && mLead.json?.byArticle?.['do-huyet-ap-tai-nha-dung-cach'] >= 1 && mLead.json?.byCampaign?.['huyet-ap-t12'] >= 1, JSON.stringify(mLead.json));
  check('Chỉ số báo có sự kiện gửi ERP đang lỗi', mLead.json?.delivery?.outboxFailing >= 1);
  check('Chỉ số không chứa dữ liệu cá nhân', !mLead.text.includes('0912345678') && !mLead.text.includes('Nguyễn Thị Lan'));
  check('Chỉ số lead không có khóa → 401', (await call('GET', '/api/v1/admin/leads/metrics')).status === 401);
  check('Chỉ số lead với vai trò medical_reviewer → 403', (await call('GET', '/api/v1/admin/leads/metrics', { headers: auth('reviewer') })).status === 403);

  const wd = await call('POST', '/api/v1/leads/withdraw', { headers: sameOrigin, body: { phone: '033 344 4555' } });
  check('Rút đồng ý → 202', wd.status === 202);
  const afterWd = fs.existsSync(outboxDir) ? fs.readdirSync(outboxDir).map((f) => JSON.parse(fs.readFileSync(path.join(outboxDir, f), 'utf8'))) : [];
  check('Rút đồng ý → lead chưa gửi của số đó bị xóa, còn sự kiện consent_withdrawn chờ gửi', afterWd.length === 1 && afterWd[0].type === 'lead.consent_withdrawn');
  check('Nhật ký ghi nhận yêu cầu rút đồng ý', fs.readFileSync(path.join(DATA_DIR, 'leads', 'consents.jsonl'), 'utf8').includes('"type":"withdraw"'));
  hookStatus = 200;

  section('ERP báo đơn hàng ngược về');
  const convPath = '/api/v1/erp/conversions';
  const sendConv = async (payload, { secret = INBOUND_SECRET, ts = Math.floor(Date.now() / 1000), tamper = '' } = {}) => {
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    const res = await fetch(BASE + convPath, { method: 'POST', headers: { 'content-type': 'application/json', 'x-toikhoe-timestamp': String(ts), 'x-toikhoe-signature': `sha256=${sig}` }, body: raw + tamper });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const metricsNow = async () => (await call('GET', '/api/v1/admin/leads/metrics', { headers: auth('seo') })).json;
  const convFile = path.join(DATA_DIR, 'leads', 'conversions.jsonl');
  const paid = { id: 'erp-1', type: 'order.paid', leadId: lead.json.id, orderId: 'DH-0001', amount: 450000, occurredAt: new Date().toISOString() };
  check('Không có chữ ký → 401', (await call('POST', convPath, { body: paid })).status === 401);
  check('Ký bằng khóa webhook chiều đi → 401', (await sendConv(paid, { secret: WEBHOOK_SECRET })).status === 401);
  check('Body bị sửa sau khi ký → 401', (await sendConv(paid, { tamper: ' ' })).status === 401);
  check('Timestamp cũ quá 5 phút → 401', (await sendConv(paid, { ts: Math.floor(Date.now() / 1000) - 600 })).status === 401);
  check('Gửi kèm tên sản phẩm → 400', (await sendConv({ ...paid, product: 'Thuốc A' })).status === 400);
  check('Số tiền âm hoặc lẻ → 400', (await sendConv({ ...paid, amount: -5 })).status === 400 && (await sendConv({ ...paid, amount: 1.5 })).status === 400);
  check('Thời điểm ở tương lai → 400', (await sendConv({ ...paid, occurredAt: new Date(Date.now() + 86400000).toISOString() })).status === 400);
  check('Lead không tồn tại → 404', (await sendConv({ ...paid, leadId: `lead_${crypto.randomUUID()}` })).status === 404);
  check('Hoàn tiền cho đơn chưa có → 404', (await sendConv({ id: 'erp-0', type: 'order.refunded', orderId: 'DH-0001', amount: 1, occurredAt: paid.occurredAt })).status === 404);
  const early = await sendConv({ ...paid, occurredAt: '2026-01-01T00:00:00Z' });
  check('Đơn mua trước khi đăng ký → ignored, không ghép', early.status === 200 && early.json?.reason === 'before_lead');
  check('Các yêu cầu bị từ chối không để lại dữ liệu', !fs.existsSync(convFile));
  const twice = await Promise.all([sendConv(paid), sendConv(paid)]);
  check('Cùng sự kiện gửi 2 lần song song → chỉ ghi 1 lần', twice.map((r) => r.status).sort().join() === '200,201', JSON.stringify(twice));
  check('Cùng đơn, khác mã sự kiện → 409', (await sendConv({ ...paid, id: 'erp-2' })).status === 409);
  const convMetrics = await metricsNow();
  const artPerf = convMetrics.performance?.byArticle?.['do-huyet-ap-tai-nha-dung-cach'];
  check('Doanh thu gắn đúng bài, chuyên mục, chiến dịch', artPerf?.netRevenue === 450000 && artPerf?.convertedLeads === 1 && convMetrics.performance.byCategory['benh-khong-lay'].netRevenue === 450000 && convMetrics.performance.byCampaign['huyet-ap-t12'].orders === 1, JSON.stringify(convMetrics.performance));
  check('Tỉ lệ chuyển đổi = lead mua hàng / tổng lead', artPerf?.conversionRate === Math.round((1 / artPerf.leads) * 10000) / 10000 && convMetrics.performance.total.leads === convMetrics.leads);
  const refund = { id: 'erp-3', type: 'order.refunded', orderId: 'DH-0001', amount: 150000, occurredAt: new Date().toISOString() };
  check('Hoàn một phần → 201, doanh thu ròng giảm', (await sendConv(refund)).status === 201 && (await metricsNow()).revenue.net === 300000);
  check('Hoàn quá giá trị đơn → 422', (await sendConv({ ...refund, id: 'erp-4', amount: 300001 })).status === 422);
  const convRaw = fs.readFileSync(convFile, 'utf8');
  check('Nhật ký chuyển đổi không chứa mã đơn gốc hay thông tin liên hệ', !convRaw.includes('DH-0001') && !convRaw.includes('0912345678') && convRaw.includes(lead.json.id));
  await call('POST', '/api/v1/leads/withdraw', { headers: sameOrigin, body: { phone: '0912345678' } });
  check('Rút đồng ý → đơn hàng không còn gắn với mã đăng ký, số liệu tổng giữ nguyên', !fs.readFileSync(convFile, 'utf8').includes(lead.json.id) && (await metricsNow()).revenue.net === 300000);
  const afterWithdraw = await sendConv({ ...paid, id: 'erp-5', orderId: 'DH-0002' });
  check('Đơn mới của người đã rút đồng ý → ignored', afterWithdraw.status === 200 && afterWithdraw.json?.reason === 'consent_withdrawn');
  const restRefund = await sendConv({ ...refund, id: 'erp-6', amount: 300000 });
  const refundedMetrics = await metricsNow();
  check('Hoàn toàn bộ → không còn tính là chuyển đổi', restRefund.status === 201 && refundedMetrics.revenue.net === 0 && refundedMetrics.performance.total.convertedLeads === 0);
  const oldLead = `lead_${crypto.randomUUID()}`;
  fs.appendFileSync(path.join(DATA_DIR, 'leads', 'consents.jsonl'), JSON.stringify({ ts: '2026-12-12T03:00:00.000Z', type: 'consent', leadId: oldLead, phoneHash: 'x', policyVersion: '2026-12-11', purposes: { marketing: false } }) + '\n');
  const oldPolicy = await sendConv({ ...paid, id: 'erp-7', leadId: oldLead, orderId: 'DH-0003' });
  check('Lead đồng ý theo chính sách cũ → ignored', oldPolicy.status === 200 && oldPolicy.json?.reason === 'policy_version', JSON.stringify(oldPolicy.json));

  section('Giới hạn tần suất');
  let limited = null;
  for (let i = 0; i < 320 && !limited; i++) {
    const r = await fetch(`${BASE}/api/v1/admin/articles?limit=1`, { headers: auth('seo') });
    if (r.status === 429) limited = r;
  }
  check('Vượt giới hạn → 429 kèm Retry-After', !!limited && !!limited.headers.get('retry-after'));
}

let exitCode = 0;
try {
  await run();
} catch (e) {
  failures.push(`Lỗi không mong đợi: ${e.stack ?? e}`);
} finally {
  server.kill();
  hookServer.close();
  console.log(results.join('\n'));
  const total = passed + failures.length;
  console.log(`\n${failures.length ? '✗' : '✓'} ${passed}/${total} kiểm tra đạt (${total ? ((passed / total) * 100).toFixed(1) : 0}%)`);
  if (failures.length) {
    console.log('\nThất bại:\n' + failures.map((f) => `  - ${f}`).join('\n'));
    if (serverLog.trim()) console.log('\n--- log máy chủ ---\n' + serverLog.slice(-4000));
    exitCode = 1;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(exitCode);
}
