/**
 * Khai báo collection cho Astro nhưng KHÔNG nạp dữ liệu lúc build.
 * Bài viết và hồ sơ chuyên gia được đọc lúc chạy (runtime) bởi src/lib/article-manager.ts,
 * nên Admin API có thể thêm/sửa bài mà không cần build lại. Schema thật: src/content/config.ts.
 */
import { defineCollection } from 'astro:content';

const runtimeOnly = (name: string) => defineCollection({ loader: { name: `runtime-${name}`, load: async () => {} } });

export const collections = {
  articles: runtimeOnly('articles'),
  reviewers: runtimeOnly('reviewers'),
  _archived: runtimeOnly('archived'),
};
