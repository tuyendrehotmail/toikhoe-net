import type { APIRoute } from 'astro';
import { ALL_ROLES, guarded, json } from '../../../../../lib/auth';
import { ApiError, assertSlug, getArticle, listAllArticles } from '../../../../../lib/article-manager';
import { auditArticle } from '../../../../../lib/seo-analyzer';

export const prerender = false;

/** GET /api/v1/seo/audit/{slug} — chấm điểm SEO 0–100 + đề xuất tối ưu cho một bài viết. */
export const GET: APIRoute = guarded(ALL_ROLES, async ({ params }) => {
  const slug = assertSlug(params.slug ?? '');
  const article = await getArticle(slug, { includeArchived: true });
  if (!article) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${slug}"`);
  if (article.validationErrors) throw new ApiError(422, 'invalid_article', 'Bài viết đang lỗi schema, sửa trước khi chấm điểm', article.validationErrors);
  return json(auditArticle(article, await listAllArticles()));
});
