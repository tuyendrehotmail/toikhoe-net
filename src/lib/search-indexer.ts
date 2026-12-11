/**
 * Lập chỉ mục Pagefind từ kho bài viết đã duyệt (không cần crawl HTML),
 * hỗ trợ tìm có dấu lẫn không dấu bằng cách ghép thêm bản không dấu vào nội dung chỉ mục.
 */
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { dataDir } from './env';
import { removeDiacritics } from './text';
import { analyzeMarkdown } from './markdown';
import { listPublishedArticles } from './article-manager';
import { getCategory } from './categories';

export interface IndexStatus {
  lastIndexedAt: string | null;
  records: number;
  outputDir: string | null;
  bytes: number;
  lastError?: string;
}

const statusFile = () => path.join(dataDir(), 'search-index-status.json');

export function resolveOutputDir(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
  const distClient = path.resolve(process.cwd(), 'dist/client');
  if (!isDev && fssync.existsSync(distClient)) return path.join(distClient, 'pagefind');
  return path.resolve(process.cwd(), 'public/pagefind');
}

/** Bài sơ cứu khẩn cấp (trang tĩnh) cũng phải tìm được. */
const STATIC_RECORDS = [
  {
    url: '/so-cuu-khan-cap',
    title: 'Cẩm nang sơ cứu khẩn cấp',
    content:
      'Gọi 115 cấp cứu. Ngừng tim ép tim CPR. Chảy máu nhiều ép chặt vết thương. Bỏng dội nước mát 20 phút. Đột quỵ méo miệng yếu tay nói khó. Hóc dị vật vỗ lưng ấn bụng. Ngộ độc gọi 115. Co giật đặt nằm nghiêng.',
    category: 'Sơ cứu & Cấp cứu',
  },
];

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await dirSize(p) : (await fs.stat(p)).size;
  }
  return total;
}

export async function readIndexStatus(): Promise<IndexStatus> {
  try {
    return JSON.parse(await fs.readFile(statusFile(), 'utf8')) as IndexStatus;
  } catch {
    return { lastIndexedAt: null, records: 0, outputDir: null, bytes: 0 };
  }
}

export async function rebuildSearchIndex(outputDir?: string): Promise<IndexStatus> {
  const out = resolveOutputDir(outputDir);
  const pagefind = await import('pagefind');
  const { index, errors } = await pagefind.createIndex({ forceLanguage: 'vi' });
  if (!index) throw new Error(`Pagefind không khởi tạo được: ${errors.join('; ')}`);

  const articles = await listPublishedArticles();
  let records = 0;
  const add = async (url: string, title: string, text: string, category: string, extra: Record<string, string> = {}) => {
    const content = `${title}\n${text}\n${removeDiacritics(`${title} ${text}`)}`;
    const r = await index.addCustomRecord({ url, content, language: 'vi', meta: { title, category, ...extra }, filters: { category: [category] } });
    if (r.errors.length) throw new Error(r.errors.join('; '));
    records++;
  };

  for (const a of articles) {
    const fm = a.frontmatter;
    const { plainText } = analyzeMarkdown(a.body);
    const text = [fm.description, ...fm.plainSummary, ...fm.keywords, plainText, ...fm.faq.map((f) => `${f.question} ${f.answer}`)].join('\n');
    await add(`/bai-viet/${a.slug}`, fm.title, text, getCategory(fm.category)?.name ?? fm.category, { description: fm.description });
  }
  for (const s of STATIC_RECORDS) await add(s.url, s.title, s.content, s.category, { description: s.content.slice(0, 150) });

  // Ghi ra thư mục tạm rồi đổi tên để người dùng không bao giờ tải phải chỉ mục ghi dở.
  const tmp = `${out}.tmp-${Date.now()}`;
  const w = await index.writeFiles({ outputPath: tmp });
  if (w.errors.length) throw new Error(w.errors.join('; '));
  await pagefind.close();
  await fs.rm(out, { recursive: true, force: true });
  await fs.rename(tmp, out);

  const status: IndexStatus = {
    lastIndexedAt: new Date().toISOString(),
    records,
    outputDir: path.relative(process.cwd(), out).split(path.sep).join('/'),
    bytes: await dirSize(out),
  };
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(statusFile(), JSON.stringify(status, null, 2));
  return status;
}

let timer: NodeJS.Timeout | null = null;
let running = false;
let pending = false;

/** Gộp nhiều thay đổi liên tiếp thành một lần lập chỉ mục (debounce 800ms). */
export function scheduleReindex(delayMs = 800) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      await rebuildSearchIndex();
    } catch (e) {
      const prev = await readIndexStatus();
      await fs.mkdir(dataDir(), { recursive: true });
      await fs.writeFile(statusFile(), JSON.stringify({ ...prev, lastError: (e as Error).message }, null, 2)).catch(() => {});
      console.error('[search-indexer]', e);
    } finally {
      running = false;
      if (pending) {
        pending = false;
        scheduleReindex(0);
      }
    }
  }, delayMs);
  timer.unref?.();
}
