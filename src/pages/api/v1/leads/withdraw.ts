import type { APIRoute } from 'astro';
import { clientIp, errorJson, rateLimit } from '../../../../lib/auth';
import { envInt } from '../../../../lib/env';
import { assertSameOrigin, readLeadBody, respondError, respondOk } from '../../../../lib/lead-http';
import { unlinkConversions } from '../../../../lib/conversions';
import { phoneHash, withdrawConsent, withdrawInputSchema } from '../../../../lib/leads';

export const prerender = false;

/**
 * POST /api/v1/leads/withdraw { phone } — rút đồng ý và yêu cầu xóa dữ liệu.
 * Luôn trả 202 (không tiết lộ số điện thoại có trong hệ thống hay không).
 */
export const POST: APIRoute = async (ctx) => {
  const rl = rateLimit(`leads-withdraw:${clientIp(ctx)}`, envInt('LEAD_RATE_LIMIT_PER_MINUTE', 5));
  if (!rl.ok) return errorJson(429, 'rate_limited', 'Bạn gửi quá nhanh, vui lòng thử lại sau 1 phút.', undefined, { 'retry-after': String(Math.ceil((rl.resetAt - Date.now()) / 1000)) });
  try {
    assertSameOrigin(ctx);
    const input = withdrawInputSchema.parse(await readLeadBody(ctx.request));
    if (!input.website) {
      await withdrawConsent(input.phone);
      await unlinkConversions(phoneHash(input.phone));
    }
    return respondOk(ctx, { status: 'accepted' }, 202, '/rut-dong-y?da-gui=1');
  } catch (e) {
    return respondError(ctx, e, '/rut-dong-y');
  }
};
