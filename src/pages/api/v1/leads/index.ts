import type { APIRoute } from 'astro';
import { clientIp, errorJson, rateLimit } from '../../../../lib/auth';
import { envInt } from '../../../../lib/env';
import { assertSameOrigin, readLeadBody, respondError, respondOk } from '../../../../lib/lead-http';
import { createLead, leadInputSchema, leadsEnabled } from '../../../../lib/leads';

export const prerender = false;

/**
 * POST /api/v1/leads — người đọc đăng ký nhận tư vấn / bản tin từ toikhoe.vn.
 * Công khai, giới hạn tần suất theo IP, chỉ nhận từ chính trang web, bắt buộc đồng ý xử lý dữ liệu.
 * Nhận JSON (form có JavaScript) hoặc form HTML thường (chuyển trang 303).
 */
export const POST: APIRoute = async (ctx) => {
  if (!leadsEnabled()) return errorJson(503, 'leads_disabled', 'Tính năng đăng ký tư vấn chưa được bật.');
  let back = '/';
  const rl = rateLimit(`leads:${clientIp(ctx)}`, envInt('LEAD_RATE_LIMIT_PER_MINUTE', 5));
  if (!rl.ok) return errorJson(429, 'rate_limited', 'Bạn gửi quá nhanh, vui lòng thử lại sau 1 phút.', undefined, { 'retry-after': String(Math.ceil((rl.resetAt - Date.now()) / 1000)) });
  try {
    assertSameOrigin(ctx);
    const body = await readLeadBody(ctx.request);
    if (typeof body.sourcePath === 'string') back = body.sourcePath;
    const input = leadInputSchema.parse(body);
    const { id } = await createLead(input);
    return respondOk(ctx, { id, status: 'received' }, 201, '/dang-ky-thanh-cong');
  } catch (e) {
    return respondError(ctx, e, back);
  }
};
