import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guarded, json } from '../../../../../lib/auth';
import { leadMetrics } from '../../../../../lib/leads';

export const prerender = false;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'định dạng YYYY-MM-DD');

/**
 * GET /api/v1/admin/leads/metrics?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Chỉ số lead tổng hợp (theo ngày, chuyên mục, bài, chiến dịch, nguồn) — không chứa dữ liệu cá nhân.
 * Dành cho ERP và người phân tích; mặc định 30 ngày gần nhất.
 */
export const GET: APIRoute = guarded(['admin', 'seo_analyst'], async ({ url }) => {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const from = day.parse(url.searchParams.get('from') ?? monthAgo);
  const to = day.parse(url.searchParams.get('to') ?? today);
  return json(await leadMetrics(from, to));
});
