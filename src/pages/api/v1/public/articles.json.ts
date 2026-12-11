import type { APIRoute } from 'astro';
import { listPublishedArticles, getReviewer, isReviewOverdue } from '../../../../lib/article-manager';
import { getCategory } from '../../../../lib/categories';
import { siteUrl } from '../../../../lib/env';

export const prerender = false;

/** Dữ liệu mở (CC BY 4.0): metadata mọi bài đã duyệt y khoa. ?offlineEssential=1 → chỉ bài cần cache offline. */
export const GET: APIRoute = async ({ url }) => {
  let articles = await listPublishedArticles();
  if (url.searchParams.get('offlineEssential') === '1') articles = articles.filter((a) => a.frontmatter.offlineEssential);
  const data = await Promise.all(
    articles.map(async (a) => {
      const fm = a.frontmatter;
      const reviewer = await getReviewer(fm.medicalReviewer);
      return {
        slug: a.slug,
        url: `${siteUrl()}/bai-viet/${a.slug}`,
        title: fm.title,
        description: fm.description,
        category: { slug: fm.category, name: getCategory(fm.category)?.name },
        keywords: fm.keywords,
        icd11: fm.icd11,
        plainSummary: fm.plainSummary,
        redFlags: fm.redFlags,
        references: fm.references,
        medicalReview: { reviewer: reviewer ? { id: reviewer.id, name: reviewer.name, title: reviewer.title } : null, lastReviewedDate: fm.lastReviewedDate, nextReviewDue: fm.nextReviewDue, overdue: isReviewOverdue(fm) },
        publishedDate: fm.publishedDate,
        updatedDate: fm.updatedDate,
        offlineEssential: fm.offlineEssential,
      };
    }),
  );
  return new Response(
    JSON.stringify({ license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', attribution: 'toikhoe.net', generatedAt: new Date().toISOString(), count: data.length, data }, null, 2),
    { headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' } },
  );
};
