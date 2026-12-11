import type { APIRoute } from 'astro';
import { ALL_ROLES, EDITOR_ROLES, errorJson, guarded, json, readJsonBody } from '../../../../../lib/auth';
import {
  ApiError,
  archiveArticle,
  assertSlug,
  deleteArticlePermanently,
  getArticle,
  listAllArticles,
  updateArticle,
  type Actor,
} from '../../../../../lib/article-manager';
import { auditArticle } from '../../../../../lib/seo-analyzer';
import { siteUrl } from '../../../../../lib/env';

export const prerender = false;

/** GET — chi tiết: frontmatter, nội dung MDX thô, điểm SEO. */
export const GET: APIRoute = guarded(ALL_ROLES, async ({ params }) => {
  const slug = assertSlug(params.slug ?? '');
  const article = await getArticle(slug, { includeArchived: true });
  if (!article) throw new ApiError(404, 'not_found', `Không tìm thấy bài viết "${slug}"`);
  const seo = article.validationErrors ? null : auditArticle(article, await listAllArticles());
  return json({
    slug,
    url: `${siteUrl()}/bai-viet/${slug}`,
    archived: article.archived,
    frontmatter: article.frontmatter,
    body: article.body,
    validationErrors: article.validationErrors ?? null,
    seo: seo && { score: seo.score, grade: seo.grade, suggestions: seo.suggestions },
  });
});

async function update(ctx: Parameters<APIRoute>[0], mode: 'put' | 'patch', actor: Actor) {
  const slug = assertSlug(ctx.params.slug ?? '');
  const body = await readJsonBody(ctx.request);
  const result = await updateArticle(slug, body, actor, mode);
  return json({
    message: result.demotedToEditorialReview
      ? 'Đã cập nhật. Nội dung y khoa thay đổi nên bài chuyển về editorial_reviewed và cần bác sĩ duyệt lại.'
      : 'Đã cập nhật bài viết.',
    article: result.article,
    revision: result.revision,
    url: `${siteUrl()}/bai-viet/${slug}`,
    git: result.git,
    searchIndex: result.searchIndex,
  });
}

/** PUT — thay toàn bộ frontmatter + body. */
export const PUT: APIRoute = guarded(EDITOR_ROLES, (ctx, actor) => update(ctx, 'put', actor));
/** PATCH — cập nhật một phần. */
export const PATCH: APIRoute = guarded(EDITOR_ROLES, (ctx, actor) => update(ctx, 'patch', actor));

/**
 * DELETE — mặc định soft delete (chuyển vào src/content/_archived/).
 * ?permanent=true + header "X-Confirm-Delete: <slug>" → xóa vĩnh viễn (vẫn giữ bản sao trong data/revisions/).
 */
export const DELETE: APIRoute = guarded(['admin'], async ({ params, url, request }, actor) => {
  const slug = assertSlug(params.slug ?? '');
  if (url.searchParams.get('permanent') === 'true') {
    if (request.headers.get('x-confirm-delete') !== slug) {
      return errorJson(428, 'confirmation_required', `Xóa vĩnh viễn cần header "X-Confirm-Delete: ${slug}"`);
    }
    const r = await deleteArticlePermanently(slug, actor);
    return json({ message: 'Đã xóa vĩnh viễn. Bản sao lưu cuối cùng nằm trong data/revisions/.', ...r });
  }
  const r = await archiveArticle(slug, actor);
  return json({ message: 'Đã lưu trữ (soft delete). Bài không còn hiển thị công khai.', ...r });
});
