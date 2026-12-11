import type { APIRoute } from 'astro';
import { ALL_ROLES, guarded, json } from '../../../../lib/auth';
import { siteMetrics } from '../../../../lib/seo-analyzer';

export const prerender = false;

/** GET /api/v1/seo/metrics[?traffic=false] — báo cáo đo lường SEO toàn trang. */
export const GET: APIRoute = guarded(ALL_ROLES, async ({ url }) => {
  return json(await siteMetrics({ includeTraffic: url.searchParams.get('traffic') !== 'false' }));
});
