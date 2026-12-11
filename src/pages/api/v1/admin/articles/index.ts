import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ALL_ROLES, EDITOR_ROLES, guarded, json, readJsonBody } from '../../../../../lib/auth';
import { createArticle, isReviewOverdue, listAllArticles } from '../../../../../lib/article-manager';
import { REVIEW_STATUSES } from '../../../../../content/config';
import { CATEGORY_SLUGS } from '../../../../../lib/categories';
import { siteUrl } from '../../../../../lib/env';

export const prerender = false;

const querySchema = z.object({
  status: z.enum([...REVIEW_STATUSES, 'invalid']).optional(),
  category: z.enum(CATEGORY_SLUGS).optional(),
  reviewer: z.string().max(120).optional(),
  needsReview: z.enum(['true', 'false']).optional(),
  q: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** GET /api/v1/admin/articles — danh sách mọi bài (kể cả draft/archived), lọc + phân trang. */
export const GET: APIRoute = guarded(ALL_ROLES, async ({ url }) => {
  const q = querySchema.parse(Object.fromEntries(url.searchParams));
  let items = await listAllArticles();
  if (q.status === 'invalid') items = items.filter((a) => a.validationErrors);
  else if (q.status) items = items.filter((a) => !a.validationErrors && a.frontmatter.reviewStatus === q.status);
  if (q.category) items = items.filter((a) => a.frontmatter.category === q.category);
  if (q.reviewer) items = items.filter((a) => a.frontmatter.medicalReviewer === q.reviewer);
  if (q.needsReview === 'true') {
    items = items.filter((a) => !a.archived && (isReviewOverdue(a.frontmatter) || ['draft', 'editorial_reviewed'].includes(a.frontmatter.reviewStatus)));
  }
  if (q.q) {
    const needle = q.q.toLowerCase();
    items = items.filter((a) => `${a.frontmatter.title} ${a.slug}`.toLowerCase().includes(needle));
  }
  const total = items.length;
  const start = (q.page - 1) * q.limit;
  const data = items.slice(start, start + q.limit).map((a) => ({
    slug: a.slug,
    title: a.frontmatter.title,
    category: a.frontmatter.category,
    reviewStatus: a.archived ? 'archived' : a.frontmatter.reviewStatus,
    medicalReviewer: a.frontmatter.medicalReviewer ?? null,
    publishedDate: a.frontmatter.publishedDate,
    updatedDate: a.frontmatter.updatedDate,
    lastReviewedDate: a.frontmatter.lastReviewedDate ?? null,
    nextReviewDue: a.frontmatter.nextReviewDue ?? null,
    reviewOverdue: isReviewOverdue(a.frontmatter),
    archived: a.archived,
    validationErrors: a.validationErrors ?? null,
    url: `${siteUrl()}/bai-viet/${a.slug}`,
  }));
  return json({ data, pagination: { page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) } });
});

/** POST /api/v1/admin/articles — đăng bài mới (mặc định draft). */
export const POST: APIRoute = guarded(EDITOR_ROLES, async ({ request }, actor) => {
  const body = await readJsonBody(request);
  const result = await createArticle(body, actor);
  const url = `${siteUrl()}/bai-viet/${result.article.slug}`;
  return json(
    {
      message: result.article.reviewStatus === 'medically_approved' ? 'Đã đăng bài (đã duyệt y khoa).' : 'Đã lưu bài ở trạng thái chờ duyệt — chưa hiển thị công khai.',
      article: result.article,
      url,
      publiclyVisible: result.article.reviewStatus === 'medically_approved',
      git: result.git,
      searchIndex: result.searchIndex,
    },
    201,
    { location: `/api/v1/admin/articles/${result.article.slug}` },
  );
});
