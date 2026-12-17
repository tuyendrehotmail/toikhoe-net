import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guarded, json } from '../../../../../lib/auth';
import { conversionMetrics } from '../../../../../lib/conversions';
import { leadMetrics, vnDay } from '../../../../../lib/leads';

export const prerender = false;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'định dạng YYYY-MM-DD');

/**
 * GET /api/v1/admin/leads/metrics?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Chỉ số lead, doanh thu và tỉ lệ chuyển đổi (theo ngày giờ Việt Nam, chuyên mục, bài, chiến dịch, nguồn) — không chứa dữ liệu cá nhân.
 * Dành cho ERP và người phân tích; mặc định 30 ngày gần nhất.
 */
export const GET: APIRoute = guarded(['admin', 'seo_analyst'], async ({ url }) => {
  const today = vnDay();
  const monthAgo = vnDay(Date.now() - 29 * 86_400_000);
  const from = day.parse(url.searchParams.get('from') ?? monthAgo);
  const to = day.parse(url.searchParams.get('to') ?? today);
  return json({ ...(await leadMetrics(from, to)), ...(await conversionMetrics(from, to)) });
});
