import type { APIRoute } from 'astro';
import { EDITOR_ROLES, guarded, json, readJsonBody } from '../../../../../../lib/auth';
import { reviewArticle } from '../../../../../../lib/article-manager';
import { siteUrl } from '../../../../../../lib/env';

export const prerender = false;

/**
 * POST /api/v1/admin/articles/{slug}/approve
 * { "action": "approve" | "reject", "reviewerId", "reviewerName"?, "reviewNotes"?, "nextReviewMonths"? }
 */
export const POST: APIRoute = guarded(EDITOR_ROLES, async ({ params, request }, actor) => {
  const body = await readJsonBody(request);
  const r = await reviewArticle(params.slug ?? '', body, actor);
  const approved = r.article.reviewStatus === 'medically_approved';
  return json({
    message: approved ? 'Đã duyệt y khoa. Bài viết hiển thị công khai ngay.' : 'Đã từ chối. Bài chuyển về draft kèm ghi chú cho đội biên tập.',
    article: r.article,
    publiclyVisible: approved,
    url: `${siteUrl()}/bai-viet/${r.article.slug}`,
    revision: r.revision,
    git: r.git,
    searchIndex: r.searchIndex,
  });
});
