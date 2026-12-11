/**
 * Engine đọc/ghi/validate bài viết MDX + soft-delete + revision + audit log + git commit.
 * Mọi thao tác ghi được tuần tự hóa qua một hàng đợi để tránh ghi đè chồng chéo.
 */
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import matter from 'gray-matter';
import { z } from 'zod';
import {
  articleFrontmatterSchema,
  reviewerSchema,
  slugSchema,
  type ArticleFrontmatter,
  type Reviewer,
  type ReviewStatus,
} from '../content/config';
import { contentDir, dataDir, env } from './env';
import { addMonths, slugify, todayVN } from './text';
import { validateBody } from './markdown';
import { scheduleReindex } from './search-indexer';

const execFileAsync = promisify(execFile);

// ───────────────────────── Kiểu dữ liệu & lỗi ─────────────────────────

export interface Article {
  slug: string;
  frontmatter: ArticleFrontmatter;
  body: string;
  filePath: string;
  archived: boolean;
  /** Có lỗi schema: bài vẫn được liệt kê cho admin nhưng không bao giờ hiển thị công khai. */
  validationErrors?: string[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export interface Actor {
  id: string;
  role: 'admin' | 'medical_reviewer' | 'seo_analyst';
  ip?: string;
}

// ───────────────────────── Đường dẫn an toàn ─────────────────────────

export const paths = {
  articles: () => path.join(contentDir(), 'articles'),
  archived: () => path.join(contentDir(), '_archived'),
  reviewers: () => path.join(contentDir(), 'reviewers'),
  auditLog: () => path.join(dataDir(), 'audit-logs.jsonl'),
  revisions: () => path.join(dataDir(), 'revisions'),
};

/** Ghép đường dẫn và đảm bảo kết quả nằm trong thư mục gốc (chống path traversal). */
export function safeJoin(root: string, ...parts: string[]): string {
  const resolvedRoot = path.resolve(root);
  const p = path.resolve(resolvedRoot, ...parts);
  if (p !== resolvedRoot && !p.startsWith(resolvedRoot + path.sep)) {
    throw new ApiError(400, 'invalid_path', 'Đường dẫn không hợp lệ');
  }
  return p;
}

export function assertSlug(slug: string): string {
  const r = slugSchema.safeParse(slug);
  if (!r.success) throw new ApiError(400, 'invalid_slug', 'Slug không hợp lệ: chỉ gồm a-z, 0-9 và dấu gạch ngang (3–120 ký tự)');
  return r.data;
}

// ───────────────────────── Đọc ─────────────────────────

function formatZodIssues(err: z.ZodError): string[] {
  return err.issues.map((i) => `${i.path.join('.') || '(gốc)'}: ${i.message}`);
}

/** Bỏ chuỗi rỗng / null do trình soạn thảo (Decap CMS) ghi cho trường tùy chọn để trống. */
function dropEmpty(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropEmpty).filter((v) => v !== undefined);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = dropEmpty(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  if (value === null || value === '') return undefined;
  return value;
}

async function parseArticleFile(filePath: string, archived: boolean): Promise<Article> {
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = matter(raw, {}); // truyền options để tắt cache nội bộ của gray-matter
  const data = dropEmpty(structuredClone(parsed.data)) as Record<string, unknown>;
  const slugFromFile = path.basename(filePath, '.mdx');
  const result = articleFrontmatterSchema.safeParse({ slug: slugFromFile, ...data });
  const body = parsed.content.replace(/^\s*\n/, '');
  if (result.success) {
    return { slug: result.data.slug, frontmatter: result.data, body, filePath, archived };
  }
  return {
    slug: slugFromFile,
    frontmatter: data as unknown as ArticleFrontmatter,
    body,
    filePath,
    archived,
    validationErrors: formatZodIssues(result.error),
  };
}

async function listMdxFiles(root: string): Promise<string[]> {
  if (!fssync.existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await listMdxFiles(full)));
    else if (entry.isFile() && entry.name.endsWith('.mdx')) out.push(full);
  }
  return out;
}

let cache: { at: number; articles: Article[] } | null = null;
const CACHE_TTL_MS = 3000; // file sửa tay trên đĩa vẫn được nhận sau tối đa 3 giây

export function invalidateCache() {
  cache = null;
}

export async function listAllArticles(): Promise<Article[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.articles;
  const [active, archived] = await Promise.all([listMdxFiles(paths.articles()), listMdxFiles(paths.archived())]);
  const articles = await Promise.all([
    ...active.map((f) => parseArticleFile(f, false)),
    ...archived.map((f) => parseArticleFile(f, true)),
  ]);
  articles.sort((a, b) => String(b.frontmatter.updatedDate).localeCompare(String(a.frontmatter.updatedDate)));
  cache = { at: Date.now(), articles };
  return articles;
}

/** Bài viết hiển thị công khai: hợp lệ, không lưu trữ, đã duyệt y khoa. */
export async function listPublishedArticles(): Promise<Article[]> {
  return (await listAllArticles()).filter(
    (a) => !a.archived && !a.validationErrors && a.frontmatter.reviewStatus === 'medically_approved',
  );
}

export async function getArticle(slug: string, opts: { includeArchived?: boolean } = {}): Promise<Article | undefined> {
  const s = assertSlug(slug);
  const all = await listAllArticles();
  return all.find((a) => a.slug === s && (opts.includeArchived || !a.archived));
}

export async function getPublishedArticle(slug: string): Promise<Article | undefined> {
  if (!slugSchema.safeParse(slug).success) return undefined;
  return (await listPublishedArticles()).find((a) => a.slug === slug);
}

export function isReviewOverdue(fm: ArticleFrontmatter, today = todayVN()): boolean {
  return !!fm.nextReviewDue && fm.nextReviewDue <= today;
}

// ───────────────────────── Hội đồng chuyên môn ─────────────────────────

export async function listReviewers(): Promise<Reviewer[]> {
  const dir = paths.reviewers();
  if (!fssync.existsSync(dir)) return [];
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'));
  const out: Reviewer[] = [];
  for (const f of files) {
    try {
      const data = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
      const r = reviewerSchema.safeParse({ id: path.basename(f, '.json'), ...data });
      if (r.success) out.push(r.data);
    } catch {
      /* bỏ qua hồ sơ lỗi */
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export async function getReviewer(id: string | undefined): Promise<Reviewer | undefined> {
  if (!id) return undefined;
  return (await listReviewers()).find((r) => r.id === id);
}

// ───────────────────────── Ghi (tuần tự hóa) ─────────────────────────

let writeQueue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => undefined);
  return run;
}

/** Bỏ các khóa undefined (js-yaml không dump được undefined). */
function clean<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

const FRONTMATTER_ORDER: (keyof ArticleFrontmatter)[] = [
  'title', 'slug', 'description', 'category', 'seoTitle', 'metaDescription', 'keywords', 'audience', 'icd11',
  'author', 'medicalReviewer', 'reviewStatus', 'reviewNotes', 'publishedDate', 'updatedDate', 'lastReviewedDate',
  'nextReviewDue', 'offlineEssential', 'heroImage', 'license', 'plainSummary', 'redFlags', 'faq', 'references',
];

export function serializeArticle(fm: ArticleFrontmatter, body: string): string {
  const ordered: Record<string, unknown> = {};
  for (const k of FRONTMATTER_ORDER) if (fm[k] !== undefined) ordered[k] = fm[k];
  return matter.stringify(`\n${body.trim()}\n`, clean(ordered));
}

export async function atomicWrite(filePath: string, content: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, content, 'utf8');
  await fs.rename(tmp, filePath);
}

function activePath(category: string, slug: string) {
  return safeJoin(paths.articles(), category, `${slug}.mdx`);
}
function archivedPath(category: string, slug: string) {
  return safeJoin(paths.archived(), category, `${slug}.mdx`);
}

async function saveRevision(article: Article, action: string): Promise<string> {
  const dir = safeJoin(paths.revisions(), article.slug);
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `${stamp}-${action}.mdx`);
  await fs.copyFile(article.filePath, file);
  return path.relative(dataDir(), file).split(path.sep).join('/');
}

export async function appendAudit(entry: {
  actor: Actor;
  action: string;
  slug?: string;
  status?: number;
  details?: Record<string, unknown>;
}) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    actor: entry.actor.id,
    role: entry.actor.role,
    ip: entry.actor.ip,
    action: entry.action,
    slug: entry.slug,
    status: entry.status,
    ...entry.details,
  });
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.appendFile(paths.auditLog(), line + '\n', 'utf8');
}

function findGitRoot(start: string): string | undefined {
  let dir = path.resolve(start);
  for (;;) {
    if (fssync.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Commit thay đổi nội dung nếu CONTENT_DIR nằm trong Git repo. Không bao giờ làm hỏng request. */
async function gitCommit(message: string, actor: Actor): Promise<string> {
  if (env('GIT_AUTO_COMMIT', 'true') !== 'true') return 'disabled';
  const root = findGitRoot(contentDir());
  if (!root) return 'not_a_repo';
  try {
    const rel = path.relative(root, contentDir()) || '.';
    await execFileAsync('git', ['add', '-A', '--', rel], { cwd: root, timeout: 15000 });
    const { stdout } = await execFileAsync('git', ['status', '--porcelain', '--', rel], { cwd: root, timeout: 15000 });
    if (!stdout.trim()) return 'nothing_to_commit';
    await execFileAsync(
      'git',
      ['-c', 'user.name=toikhoe-api', '-c', 'user.email=api@toikhoe.net', 'commit', '-m', message, `--author=${actor.id} <${actor.id}@api.toikhoe.net>`, '--', rel],
      { cwd: root, timeout: 15000 },
    );
    return 'committed';
  } catch (e) {
    return `failed: ${(e as Error).message.split('\n')[0]}`;
  }
}

async function afterChange(actor: Actor, action: string, slug: string, details: Record<string, unknown> = {}) {
  invalidateCache();
  const git = await gitCommit(`${action}: ${slug} (bởi ${actor.id})`, actor);
  scheduleReindex();
  await appendAudit({ actor, action, slug, status: 200, details: { ...details, git } });
  return { git, searchIndex: 'scheduled' as const };
}

// ───────────────────────── Đầu vào API ─────────────────────────

/** Trường frontmatter cho phép gửi qua API (+ body). Hệ thống tự quản: slug (tùy chọn), ngày tháng. */
export const articleInputSchema = z
  .object({
    body: z.string().min(1, 'body (nội dung Markdown/MDX) là bắt buộc'),
  })
  .passthrough();

function issuesToError(err: z.ZodError): ApiError {
  return new ApiError(422, 'validation_failed', 'Dữ liệu bài viết không hợp lệ', formatZodIssues(err));
}

function assertBody(body: string) {
  const errs = validateBody(body);
  if (errs.length) throw new ApiError(422, 'invalid_body', 'Nội dung bài viết không hợp lệ', errs);
}

async function slugExists(slug: string): Promise<boolean> {
  return (await listAllArticles()).some((a) => a.slug === slug);
}

export async function createArticle(input: Record<string, unknown>, actor: Actor) {
  return serialize(async () => {
    invalidateCache();
    const { body, ...fmInput } = articleInputSchema.parse(input) as { body: string } & Record<string, unknown>;
    assertBody(body);

    const title = typeof fmInput.title === 'string' ? fmInput.title : '';
    const slug = typeof fmInput.slug === 'string' && fmInput.slug ? slugify(fmInput.slug) : slugify(title);
    if (!slug || slug.length < 3) throw new ApiError(422, 'validation_failed', 'Không tạo được slug: cần title (≥ 10 ký tự) hoặc slug hợp lệ');
    if (await slugExists(slug)) throw new ApiError(409, 'slug_conflict', `Slug "${slug}" đã tồn tại (kể cả trong kho lưu trữ)`);

    const today = todayVN();
    let reviewStatus: ReviewStatus = 'draft';
    const requested = fmInput.reviewStatus as ReviewStatus | undefined;
    if (requested === 'editorial_reviewed') reviewStatus = 'editorial_reviewed';
    if (requested === 'medically_approved') {
      if (actor.role !== 'admin') throw new ApiError(403, 'forbidden', 'Chỉ vai trò admin được đăng bài ở trạng thái medically_approved');
      const reviewer = await getReviewer(fmInput.medicalReviewer as string | undefined);
      if (!reviewer) throw new ApiError(422, 'reviewer_required', 'Đăng bài đã duyệt cần medicalReviewer trỏ tới hồ sơ có trong src/content/reviewers/');
      reviewStatus = 'medically_approved';
    }

    const candidate = {
      ...fmInput,
      slug,
      reviewStatus,
      publishedDate: fmInput.publishedDate ?? today,
      updatedDate: today,
      ...(reviewStatus === 'medically_approved'
        ? { lastReviewedDate: fmInput.lastReviewedDate ?? today, nextReviewDue: fmInput.nextReviewDue ?? addMonths(today, 12) }
        : {}),
    };
    const parsed = articleFrontmatterSchema.safeParse(candidate);
    if (!parsed.success) throw issuesToError(parsed.error);

    const filePath = activePath(parsed.data.category, slug);
    await atomicWrite(filePath, serializeArticle(parsed.data, body));
    const meta = await afterChange(actor, 'create', slug, { reviewStatus });
    return { article: { ...parsed.data }, filePath, ...meta };
  });
}

/** Trường không được sửa trực tiếp qua PUT/PATCH (dùng endpoint /approve). */
const PROTECTED_FIELDS = ['reviewStatus', 'lastReviewedDate', 'nextReviewDue', 'medicalReviewer', 'reviewNotes'] as const;

export async function updateArticle(slug: string, input: Record<string, unknown>, actor: Actor, mode: 'put' | 'patch') {
  return serialize(async () => {
    invalidateCache();
    const s = assertSlug(slug);
    const current = await getArticle(s);
    if (!current) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${s}"`);

    const { body: newBody, ...fmInput } = input as { body?: unknown } & Record<string, unknown>;
    if (mode === 'put' && typeof newBody !== 'string') throw new ApiError(422, 'validation_failed', 'PUT yêu cầu đầy đủ frontmatter và body');
    if (newBody !== undefined && typeof newBody !== 'string') throw new ApiError(422, 'validation_failed', 'body phải là chuỗi');
    if ('slug' in fmInput && fmInput.slug !== s) throw new ApiError(422, 'slug_immutable', 'Không đổi được slug của bài đã đăng (URL sẽ gãy). Hãy tạo bài mới và lưu trữ bài cũ.');

    const blocked = PROTECTED_FIELDS.filter((f) => f in fmInput && JSON.stringify(fmInput[f]) !== JSON.stringify(current.frontmatter[f]));
    if (blocked.length && actor.role !== 'admin') {
      throw new ApiError(403, 'forbidden', `Trường ${blocked.join(', ')} chỉ thay đổi qua POST /approve hoặc bởi admin`);
    }

    const body = typeof newBody === 'string' ? newBody : current.body;
    assertBody(body);

    const base: Record<string, unknown> =
      mode === 'put'
        ? { slug: s, publishedDate: current.frontmatter.publishedDate, ...pick(current.frontmatter, PROTECTED_FIELDS) }
        : { ...current.frontmatter };
    const candidate: Record<string, unknown> = { ...base, ...fmInput, slug: s, updatedDate: todayVN() };

    // Nội dung y khoa thay đổi sau khi duyệt → hạ về editorial_reviewed để bác sĩ duyệt lại.
    const contentChanged = typeof newBody === 'string' && newBody.trim() !== current.body.trim();
    let demoted = false;
    if (contentChanged && current.frontmatter.reviewStatus === 'medically_approved' && actor.role !== 'admin') {
      candidate.reviewStatus = 'editorial_reviewed';
      demoted = true;
    }

    const parsed = articleFrontmatterSchema.safeParse(candidate);
    if (!parsed.success) throw issuesToError(parsed.error);

    const revision = await saveRevision(current, 'update');
    const target = activePath(parsed.data.category, s);
    await atomicWrite(target, serializeArticle(parsed.data, body));
    if (path.resolve(target) !== path.resolve(current.filePath)) await fs.rm(current.filePath, { force: true });

    const meta = await afterChange(actor, mode === 'put' ? 'replace' : 'update', s, { revision, demoted });
    return { article: parsed.data, revision, demotedToEditorialReview: demoted, ...meta };
  });
}

function pick<T extends object, K extends readonly (keyof T)[]>(obj: T, keys: K): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export const reviewInputSchema = z.object({
  action: z.enum(['approve', 'reject']),
  reviewerId: slugSchema,
  reviewerName: z.string().min(2).max(120).optional(),
  reviewNotes: z.string().max(2000).optional(),
  nextReviewMonths: z.number().int().min(1).max(36).default(12),
});

export async function reviewArticle(slug: string, input: unknown, actor: Actor) {
  return serialize(async () => {
    invalidateCache();
    const s = assertSlug(slug);
    const req = reviewInputSchema.safeParse(input);
    if (!req.success) throw issuesToError(req.error);
    const current = await getArticle(s);
    if (!current) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${s}"`);

    const reviewer = await getReviewer(req.data.reviewerId);
    if (req.data.action === 'approve' && !reviewer) {
      throw new ApiError(422, 'reviewer_not_found', `Không có hồ sơ người thẩm định "${req.data.reviewerId}" trong src/content/reviewers/ — cần hồ sơ công khai để đảm bảo E-E-A-T`);
    }
    if (reviewer && req.data.reviewerName && reviewer.name !== req.data.reviewerName) {
      throw new ApiError(422, 'reviewer_mismatch', `reviewerName "${req.data.reviewerName}" không khớp hồ sơ "${reviewer.name}"`);
    }

    const today = todayVN();
    const fm: Record<string, unknown> = { ...current.frontmatter, updatedDate: today };
    if (req.data.action === 'approve') {
      Object.assign(fm, {
        reviewStatus: 'medically_approved',
        medicalReviewer: reviewer!.id,
        lastReviewedDate: today,
        nextReviewDue: addMonths(today, req.data.nextReviewMonths),
        reviewNotes: req.data.reviewNotes,
      });
    } else {
      Object.assign(fm, {
        reviewStatus: 'draft',
        reviewNotes: req.data.reviewNotes ?? 'Bị từ chối, cần chỉnh sửa theo góp ý của người thẩm định.',
      });
    }
    const parsed = articleFrontmatterSchema.safeParse(fm);
    if (!parsed.success) throw issuesToError(parsed.error);

    const revision = await saveRevision(current, req.data.action);
    await atomicWrite(current.filePath, serializeArticle(parsed.data, current.body));
    const meta = await afterChange(actor, req.data.action, s, { reviewer: req.data.reviewerId, revision });
    return { article: parsed.data, revision, ...meta };
  });
}

export async function archiveArticle(slug: string, actor: Actor) {
  return serialize(async () => {
    invalidateCache();
    const s = assertSlug(slug);
    const current = await getArticle(s);
    if (!current) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${s}" (hoặc đã được lưu trữ)`);
    const revision = await saveRevision(current, 'archive');
    const fm = articleFrontmatterSchema.parse({ ...current.frontmatter, reviewStatus: 'archived', updatedDate: todayVN() });
    const target = archivedPath(fm.category, s);
    await atomicWrite(target, serializeArticle(fm, current.body));
    await fs.rm(current.filePath, { force: true });
    const meta = await afterChange(actor, 'archive', s, { revision });
    return { slug: s, archivedTo: path.relative(contentDir(), target).split(path.sep).join('/'), revision, ...meta };
  });
}

export async function deleteArticlePermanently(slug: string, actor: Actor) {
  return serialize(async () => {
    invalidateCache();
    const s = assertSlug(slug);
    const matches = (await listAllArticles()).filter((a) => a.slug === s);
    if (!matches.length) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${s}"`);
    const revisions: string[] = [];
    for (const a of matches) {
      revisions.push(await saveRevision(a, 'delete'));
      await fs.rm(a.filePath, { force: true });
    }
    const meta = await afterChange(actor, 'delete_permanent', s, { revisions });
    return { slug: s, deleted: true, backup: revisions, ...meta };
  });
}
