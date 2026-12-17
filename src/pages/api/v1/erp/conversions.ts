import type { APIRoute } from 'astro';
import { ApiError } from '../../../../lib/article-manager';
import { clientIp, errorJson, json, rateLimit, toErrorResponse } from '../../../../lib/auth';
import { conversionInputSchema, recordConversion, verifyErpSignature } from '../../../../lib/conversions';
import { envInt } from '../../../../lib/env';

export const prerender = false;

const MAX_BYTES = 4 * 1024;

/**
 * POST /api/v1/erp/conversions — ERP toikhoe.vn báo đơn đã thanh toán / đã hoàn tiền.
 * Xác thực bằng chữ ký HMAC (ERP_INBOUND_SECRET), không dùng khóa quản trị. Gửi lại cùng `id` là an toàn.
 */
export const POST: APIRoute = async (ctx) => {
  const rl = rateLimit(`erp:${clientIp(ctx)}`, envInt('API_RATE_LIMIT_PER_MINUTE', 120));
  if (!rl.ok) return errorJson(429, 'rate_limited', 'Quá nhiều yêu cầu, thử lại sau.', undefined, { 'retry-after': String(Math.ceil((rl.resetAt - Date.now()) / 1000)) });
  try {
    if (Number(ctx.request.headers.get('content-length') ?? 0) > MAX_BYTES) throw new ApiError(413, 'payload_too_large', 'Payload vượt quá 4 KB');
    const raw = await ctx.request.text();
    if (Buffer.byteLength(raw) > MAX_BYTES) throw new ApiError(413, 'payload_too_large', 'Payload vượt quá 4 KB');
    verifyErpSignature(ctx.request.headers, raw); // ký trên body thô, trước khi đọc JSON
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new ApiError(400, 'invalid_json', 'Body không phải JSON hợp lệ'); }
    const result = await recordConversion(conversionInputSchema.parse(body));
    return json(result, result.status === 'recorded' ? 201 : 200);
  } catch (e) {
    return toErrorResponse(e);
  }
};
