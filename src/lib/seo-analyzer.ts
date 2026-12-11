/**
 * Engine chấm điểm SEO On-Page + E-E-A-T y khoa + cầu nối Umami / Google Search Console.
 * Thang điểm: .claude/skills/seo-schema-architecture/SKILL.md mục 7.
 */
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { analyzeMarkdown } from './markdown';
import { isReviewOverdue, listAllArticles, type Article } from './article-manager';
import { CATEGORIES } from './categories';
import { env, siteUrl } from './env';
import { addMonths, normalizeForSearch, todayVN } from './text';
import { readIndexStatus } from './search-indexer';

export const AUTHORITATIVE_DOMAINS = ['who.int', 'moh.gov.vn', 'pubmed.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov', 'cdc.gov', 'unicef.org', 'nih.gov', 'cochrane.org', 'kcb.vn', 'vncdc.gov.vn'];

export function effectiveTitle(a: Article) {
  return a.frontmatter.seoTitle || a.frontmatter.title;
}
export function effectiveDescription(a: Article) {
  return a.frontmatter.metaDescription || a.frontmatter.description;
}

function isAuthoritative(url?: string) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return AUTHORITATIVE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export interface Check {
  id: string;
  label: string;
  points: number;
  max: number;
  passed: boolean;
  detail: string;
}

export interface SeoAudit {
  slug: string;
  url: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  checks: Check[];
  suggestions: string[];
  brokenInternalLinks: string[];
  schema: { medicalWebPage: boolean; breadcrumbList: boolean; faqPage: boolean };
  stats: { titleLength: number; descriptionLength: number; wordCount: number; h2Count: number; internalLinks: number; images: number; imagesWithAlt: number; references: number; authoritativeReferences: number };
  medical: { reviewStatus: string; lastReviewedDate?: string; nextReviewDue?: string; overdue: boolean; dueSoon: boolean };
}

function resolveInternal(url: string): string | null {
  const u = url.replace(/^https?:\/\/(www\.)?toikhoe\.net/i, '').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return u;
}

export function auditArticle(a: Article, all: Article[], today = todayVN()): SeoAudit {
  const fm = a.frontmatter;
  const md = analyzeMarkdown(a.body);
  const checks: Check[] = [];
  const suggestions: string[] = [];
  const add = (id: string, label: string, max: number, points: number, detail: string, suggestion?: string) => {
    checks.push({ id, label, max, points, passed: points === max, detail });
    if (points < max && suggestion) suggestions.push(suggestion);
  };

  // 1. Title
  const title = effectiveTitle(a);
  const tl = [...title].length;
  add('title_length', 'Độ dài title 50–60 ký tự', 10, tl >= 50 && tl <= 60 ? 10 : tl >= 40 && tl <= 70 ? 5 : 0, `${tl} ký tự`,
    `Điều chỉnh ${fm.seoTitle ? 'seoTitle' : 'title (hoặc thêm seoTitle)'} về 50–60 ký tự (hiện ${tl}).`);

  // 2. Meta description
  const desc = effectiveDescription(a);
  const dl = [...desc].length;
  add('meta_description', 'Meta description 140–160 ký tự', 10, dl >= 140 && dl <= 160 ? 10 : dl >= 120 && dl <= 170 ? 5 : 0, `${dl} ký tự`,
    `Viết lại metaDescription dài 140–160 ký tự, chứa từ khóa chính (hiện ${dl}).`);

  // 3. Heading
  const h1 = md.headings.filter((h) => h.depth === 1).length;
  const h2 = md.headings.filter((h) => h.depth === 2).length;
  let skip = false;
  for (let i = 1; i < md.headings.length; i++) if (md.headings[i].depth - md.headings[i - 1].depth > 1) skip = true;
  const hPts = (h1 === 0 ? 5 : 0) + (h2 >= 2 && !skip ? 5 : h2 >= 1 ? 2 : 0);
  add('headings', 'H1 duy nhất (từ layout), ≥ 2 H2, không nhảy cấp', 10, hPts, `H1 trong thân bài: ${h1}, H2: ${h2}${skip ? ', có nhảy cấp' : ''}`,
    h1 > 0 ? 'Xóa tiêu đề "# " trong thân bài (trang đã có H1 từ title).' : `Chia nội dung thành ≥ 2 mục "## " và không nhảy cấp tiêu đề.`);

  // 4. Images alt
  const withAlt = md.images.filter((i) => i.alt.length >= 5).length + (fm.heroImage ? 1 : 0);
  const imgTotal = md.images.length + (fm.heroImage ? 1 : 0);
  add('image_alt', 'Ảnh có alt mô tả', 5, imgTotal === 0 || withAlt === imgTotal ? 5 : 0, imgTotal ? `${withAlt}/${imgTotal} ảnh có alt` : 'Không có ảnh',
    'Thêm alt mô tả (≥ 5 ký tự) cho mọi ảnh.');

  // 5. Internal links
  const known = new Set(['/', '/so-cuu-khan-cap', '/hoi-dong-chuyen-mon', '/giay-phep-mo', '/gioi-thieu', ...CATEGORIES.map((c) => `/chuyen-muc/${c.slug}`)]);
  const published = new Set(all.filter((x) => !x.archived && x.frontmatter.reviewStatus === 'medically_approved').map((x) => `/bai-viet/${x.slug}`));
  const internal = md.links.filter((l) => l.internal);
  const broken = internal.map((l) => resolveInternal(l.url)!).filter((u) => !known.has(u) && !published.has(u));
  const ilPts = broken.length ? 0 : internal.length >= 2 ? 10 : internal.length === 1 ? 5 : 0;
  add('internal_links', '≥ 2 liên kết nội bộ, không liên kết gãy', 10, ilPts, `${internal.length} liên kết nội bộ, ${broken.length} gãy`,
    broken.length ? `Sửa liên kết nội bộ gãy: ${broken.join(', ')}.` : 'Thêm ít nhất 2 liên kết tới bài viết/chuyên mục liên quan trên toikhoe.net.');

  // 6. Keyword
  const kw = fm.keywords[0];
  if (kw) {
    const k = normalizeForSearch(kw);
    const inTitle = normalizeForSearch(title).includes(k);
    const inDesc = normalizeForSearch(desc).includes(k);
    const inBody = normalizeForSearch(md.plainText).includes(k);
    const n = [inTitle, inDesc, inBody].filter(Boolean).length;
    add('keyword', 'Từ khóa chính có trong title, description, thân bài', 10, n === 3 ? 10 : n === 2 ? 6 : n === 1 ? 3 : 0,
      `"${kw}": title ${inTitle ? '✓' : '✗'}, description ${inDesc ? '✓' : '✗'}, thân bài ${inBody ? '✓' : '✗'}`,
      `Đưa từ khóa chính "${kw}" vào ${[!inTitle && 'title', !inDesc && 'meta description', !inBody && 'thân bài'].filter(Boolean).join(', ')}.`);
  } else {
    add('keyword', 'Từ khóa chính có trong title, description, thân bài', 10, 0, 'Chưa khai báo keywords', 'Khai báo keywords (phần tử đầu tiên là từ khóa chính).');
  }

  // 7. FAQ
  add('faq', 'Có câu hỏi thường gặp (FAQPage)', 10, fm.faq.length >= 2 ? 10 : fm.faq.length === 1 ? 5 : 0, `${fm.faq.length} câu hỏi`,
    'Thêm ≥ 2 câu hỏi thường gặp (faq) để sinh FAQPage schema.');

  // 8. References
  const authRefs = fm.references.filter((r) => isAuthoritative(r.url)).length;
  const refPts = (fm.references.length >= 2 ? 8 : fm.references.length === 1 ? 4 : 0) + (authRefs >= 1 ? 7 : 0);
  add('references', '≥ 2 tài liệu tham khảo, ≥ 1 nguồn uy tín', 15, refPts, `${fm.references.length} tài liệu, ${authRefs} nguồn uy tín`,
    'Bổ sung tài liệu tham khảo từ WHO, Bộ Y tế, PubMed hoặc nguồn uy tín tương đương (kèm URL).');

  // 9. Medical freshness
  const overdue = isReviewOverdue(fm, today);
  const dueSoon = !overdue && !!fm.nextReviewDue && fm.nextReviewDue <= addMonths(today, 1);
  const approved = fm.reviewStatus === 'medically_approved';
  add('medical_review', 'Đã duyệt y khoa và còn hạn thẩm định', 10, approved && !overdue ? 10 : approved ? 3 : 0,
    `${fm.reviewStatus}${fm.nextReviewDue ? `, hạn tái thẩm định ${fm.nextReviewDue}` : ''}`,
    !approved ? 'Gửi bài cho bác sĩ thẩm định qua POST /api/v1/admin/articles/{slug}/approve.' : 'Bài đã quá hạn tái thẩm định y khoa — cần bác sĩ duyệt lại.');

  // 10. Length
  add('word_count', 'Thân bài ≥ 500 từ', 5, md.wordCount >= 500 ? 5 : md.wordCount >= 300 ? 3 : 0, `${md.wordCount} từ`,
    `Bổ sung nội dung (hiện ${md.wordCount} từ, nên ≥ 500).`);

  // 11. Medical structure
  const ms = (fm.plainSummary.length >= 3 ? 3 : 0) + (fm.icd11.length || fm.redFlags.length ? 2 : 0);
  add('medical_structure', 'Tóm tắt dễ hiểu + mã ICD-11 / dấu hiệu nguy hiểm', 5, ms, `${fm.plainSummary.length} ý tóm tắt, ${fm.icd11.length} mã ICD-11, ${fm.redFlags.length} dấu hiệu nguy hiểm`,
    'Thêm 3–5 ý tóm tắt dễ hiểu (plainSummary) và dấu hiệu cần đi viện (redFlags) hoặc mã ICD-11.');

  const score = checks.reduce((s, c) => s + c.points, 0);
  return {
    slug: a.slug,
    url: `${siteUrl()}/bai-viet/${a.slug}`,
    score,
    grade: score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D',
    checks,
    suggestions,
    brokenInternalLinks: broken,
    schema: { medicalWebPage: true, breadcrumbList: true, faqPage: fm.faq.length > 0 },
    stats: { titleLength: tl, descriptionLength: dl, wordCount: md.wordCount, h2Count: h2, internalLinks: internal.length, images: imgTotal, imagesWithAlt: withAlt, references: fm.references.length, authoritativeReferences: authRefs },
    medical: { reviewStatus: fm.reviewStatus, lastReviewedDate: fm.lastReviewedDate, nextReviewDue: fm.nextReviewDue, overdue, dueSoon },
  };
}

// ───────────────────────── Connectors lưu lượng ─────────────────────────

type Connector<T> = { connector: 'ok'; data: T } | { connector: 'not_configured'; required: string[] } | { connector: 'error'; message: string };

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 8000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} từ ${new URL(url).host}`);
  return res.json();
}

export async function umamiStats(days = 30): Promise<Connector<unknown>> {
  const base = env('UMAMI_API_URL').replace(/\/+$/, '');
  const id = env('UMAMI_WEBSITE_ID');
  const token = env('UMAMI_TOKEN');
  if (!base || !id || !token) return { connector: 'not_configured', required: ['UMAMI_API_URL', 'UMAMI_WEBSITE_ID', 'UMAMI_TOKEN'] };
  const endAt = Date.now();
  const startAt = endAt - days * 86_400_000;
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json' };
  const q = `startAt=${startAt}&endAt=${endAt}`;
  try {
    const [stats, topPages, referrers] = await Promise.all([
      fetchJson(`${base}/websites/${id}/stats?${q}`, { headers }),
      fetchJson(`${base}/websites/${id}/metrics?${q}&type=url&limit=10`, { headers }),
      fetchJson(`${base}/websites/${id}/metrics?${q}&type=referrer&limit=10`, { headers }),
    ]);
    return { connector: 'ok', data: { periodDays: days, stats, topPages, referrers } };
  } catch (e) {
    return { connector: 'error', message: (e as Error).message };
  }
}

async function googleAccessToken(credPath: string): Promise<string> {
  const cred = JSON.parse(await fs.readFile(path.resolve(credPath), 'utf8')) as { client_email: string; private_key: string; token_uri?: string };
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tokenUri = cred.token_uri ?? 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: cred.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: tokenUri, iat: now, exp: now + 3600 })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(cred.private_key).toString('base64url');
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` });
  const tok = (await fetchJson(tokenUri, { method: 'POST', body })) as { access_token: string };
  return tok.access_token;
}

export async function searchConsoleStats(days = 28): Promise<Connector<unknown>> {
  const credPath = env('GSC_CREDENTIALS');
  const site = env('GSC_SITE_URL');
  if (!credPath || !site) return { connector: 'not_configured', required: ['GSC_CREDENTIALS', 'GSC_SITE_URL'] };
  try {
    const token = await googleAccessToken(credPath);
    const endDate = todayVN();
    const startDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`;
    const call = (body: object) => fetchJson(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ startDate, endDate, ...body }) });
    const [totals, pages, queries] = await Promise.all([call({}), call({ dimensions: ['page'], rowLimit: 10 }), call({ dimensions: ['query'], rowLimit: 10 })]);
    const t = (totals as { rows?: { clicks: number; impressions: number; ctr: number; position: number }[] }).rows?.[0];
    return {
      connector: 'ok',
      data: { periodDays: days, clicks: t?.clicks ?? 0, impressions: t?.impressions ?? 0, ctr: t?.ctr ?? 0, averagePosition: t?.position ?? null, topPages: (pages as { rows?: unknown[] }).rows ?? [], topQueries: (queries as { rows?: unknown[] }).rows ?? [] },
    };
  } catch (e) {
    return { connector: 'error', message: (e as Error).message };
  }
}

// ───────────────────────── Báo cáo tổng hợp ─────────────────────────

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

export async function siteMetrics(opts: { includeTraffic?: boolean } = {}) {
  const today = todayVN();
  const all = await listAllArticles();
  const published = all.filter((a) => !a.archived && !a.validationErrors && a.frontmatter.reviewStatus === 'medically_approved');
  const audits = published.map((a) => auditArticle(a, all, today));
  const avg = (f: (x: SeoAudit) => number) => (audits.length ? Math.round((audits.reduce((s, x) => s + f(x), 0) / audits.length) * 10) / 10 : 0);
  const passRate = (id: string) => pct(audits.filter((x) => x.checks.find((c) => c.id === id)?.passed).length, audits.length);

  const byStatus: Record<string, number> = {};
  for (const a of all) {
    const s = a.validationErrors ? 'invalid' : a.archived ? 'archived' : a.frontmatter.reviewStatus;
    byStatus[s] = (byStatus[s] ?? 0) + 1;
  }

  const cwd = process.cwd();
  const robotsPath = [path.join(cwd, 'dist/client/robots.txt'), path.join(cwd, 'public/robots.txt')].find((p) => fssync.existsSync(p));
  const robots = robotsPath ? await fs.readFile(robotsPath, 'utf8') : '';
  const swPath = path.join(cwd, 'dist/client/sw.js');
  const swExists = fssync.existsSync(swPath);
  const index = await readIndexStatus();

  const result = {
    generatedAt: new Date().toISOString(),
    site: siteUrl(),
    indexability: {
      totalArticles: all.length,
      publicArticles: published.length,
      byStatus,
      byCategory: CATEGORIES.map((c) => ({ category: c.slug, name: c.name, publicArticles: published.filter((a) => a.frontmatter.category === c.slug).length })),
      schemaCoverage: {
        medicalWebPage: pct(audits.filter((x) => x.schema.medicalWebPage).length, audits.length),
        breadcrumbList: pct(audits.filter((x) => x.schema.breadcrumbList).length, audits.length),
        faqPage: pct(audits.filter((x) => x.schema.faqPage).length, audits.length),
        unit: 'percent_of_public_articles',
      },
      sitemap: { url: `${siteUrl()}/sitemap-index.xml`, dynamic: true, urls: published.length + 6 + CATEGORIES.length },
      robotsTxt: { present: !!robotsPath, declaresSitemap: /sitemap:\s*https?:\/\//i.test(robots), blocksApi: /disallow:\s*\/api\//i.test(robots) },
    },
    onPage: {
      averageScore: avg((x) => x.score),
      gradeDistribution: { A: audits.filter((x) => x.grade === 'A').length, B: audits.filter((x) => x.grade === 'B').length, C: audits.filter((x) => x.grade === 'C').length, D: audits.filter((x) => x.grade === 'D').length },
      passRates: {
        titleLength50to60: passRate('title_length'),
        metaDescription140to160: passRate('meta_description'),
        headingStructure: passRate('headings'),
        imageAlt: passRate('image_alt'),
        internalLinks: passRate('internal_links'),
        keywordPlacement: passRate('keyword'),
        unit: 'percent_of_public_articles',
      },
      averageInternalLinksPerArticle: avg((x) => x.stats.internalLinks),
      urlsMissingSeoTags: audits
        .filter((x) => !x.checks.find((c) => c.id === 'title_length')?.passed || !x.checks.find((c) => c.id === 'meta_description')?.passed)
        .map((x) => ({ url: x.url, titleLength: x.stats.titleLength, descriptionLength: x.stats.descriptionLength })),
      brokenInternalLinks: audits.filter((x) => x.brokenInternalLinks.length).map((x) => ({ url: x.url, links: x.brokenInternalLinks })),
      lowestScoring: [...audits].sort((a, b) => a.score - b.score).slice(0, 5).map((x) => ({ url: x.url, score: x.score, topSuggestion: x.suggestions[0] ?? null })),
    },
    medicalFreshness: {
      overdueReview: audits.filter((x) => x.medical.overdue).map((x) => ({ url: x.url, nextReviewDue: x.medical.nextReviewDue })),
      dueWithin30Days: audits.filter((x) => x.medical.dueSoon).map((x) => ({ url: x.url, nextReviewDue: x.medical.nextReviewDue })),
      awaitingMedicalReview: all.filter((a) => !a.archived && ['draft', 'editorial_reviewed'].includes(a.frontmatter.reviewStatus)).length,
      withAuthoritativeReference: pct(audits.filter((x) => x.stats.authoritativeReferences > 0).length, audits.length),
      averageReferencesPerArticle: avg((x) => x.stats.references),
      authoritativeDomains: AUTHORITATIVE_DOMAINS,
    },
    technical: {
      serviceWorker: { built: swExists, path: '/sw.js', offlineEssentialArticles: published.filter((a) => a.frontmatter.offlineEssential).length },
      searchIndex: { engine: 'pagefind', ...index },
      runtime: { node: process.version, uptimeSeconds: Math.round(process.uptime()) },
    },
    traffic: opts.includeTraffic === false ? { skipped: true } : await Promise.all([umamiStats(), searchConsoleStats()]).then(([umami, gsc]) => ({ umami, searchConsole: gsc })),
  };
  return result;
}
