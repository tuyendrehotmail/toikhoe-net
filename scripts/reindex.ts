/**
 * Kiểm tra toàn bộ bài viết theo Zod schema rồi lập chỉ mục Pagefind.
 * Chạy tự động sau `astro build` (npm run build) hoặc thủ công: npm run index
 * Ghi vào dist/client/pagefind nếu đã build, ngược lại public/pagefind (cho `astro dev`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { listAllArticles } from '../src/lib/article-manager';
import { rebuildSearchIndex } from '../src/lib/search-indexer';

try {
  process.loadEnvFile?.('.env');
} catch {
  /* không có .env */
}

const articles = await listAllArticles();
const invalid = articles.filter((a) => a.validationErrors?.length);
for (const a of invalid) {
  console.error(`✗ ${path.relative(process.cwd(), a.filePath)}`);
  for (const e of a.validationErrors ?? []) console.error(`    ${typeof e === 'string' ? e : JSON.stringify(e)}`);
}
if (invalid.length) {
  console.error(`\n${invalid.length} bài viết không hợp lệ theo schema. Dừng lập chỉ mục.`);
  process.exit(1);
}
console.log(`✓ ${articles.length} bài viết hợp lệ theo schema.`);

const distClient = path.resolve('dist/client');
const out = fs.existsSync(distClient) ? path.join(distClient, 'pagefind') : path.resolve('public/pagefind');
const status = await rebuildSearchIndex(out);
console.log(`✓ Pagefind: ${status.records} bản ghi → ${status.outputDir} (${(status.bytes / 1024).toFixed(0)} KB)`);
