/** Tiện ích HTTP chung cho các endpoint lead công khai (nhận cả JSON và form HTML không cần JavaScript). */
import type { APIContext } from 'astro';
import { ZodError } from 'zod';
import { ApiError } from './article-manager';
import { errorJson, json, readJsonBody, toErrorResponse } from './auth';
import { env, siteUrl } from './env';

/** Form HTML gửi lên (application/x-www-form-urlencoded) → trả lời bằng chuyển trang thay vì JSON. */
export function isHtmlForm(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded');
}

export async function readLeadBody(request: Request): Promise<Record<string, unknown>> {
  if (!isHtmlForm(request)) return readJsonBody(request, 8 * 1024);
  const text = await request.text();
  if (Buffer.byteLength(text) > 8 * 1024) throw new ApiError(413, 'payload_too_large', 'Dữ liệu gửi lên quá lớn');
  return Object.fromEntries(new URLSearchParams(text));
}

/** Chỉ nhận yêu cầu từ chính trang web (chống trang khác gửi hộ). Không có header Origin = máy chủ gọi máy chủ. */
export function assertSameOrigin(ctx: APIContext) {
  const origin = ctx.request.headers.get('origin');
  if (!origin) return;
  let originHost = '';
  try { originHost = new URL(origin).host; } catch { /* Origin hỏng */ }
  const fwd = env('TRUST_PROXY') === 'true' ? ctx.request.headers.get('x-forwarded-host') ?? '' : '';
  const allowed = new Set([new URL(siteUrl()).host, fwd, ctx.request.headers.get('host') ?? ''].filter(Boolean));
  if (!originHost || !allowed.has(originHost)) throw new ApiError(403, 'forbidden_origin', 'Yêu cầu không đến từ toikhoe.net');
}

/** Lỗi → JSON, hoặc chuyển về trang trước kèm ?loi= cho form không JavaScript. */
export function respondError(ctx: APIContext, e: unknown, backPath: string): Response {
  if (!isHtmlForm(ctx.request)) return toErrorResponse(e);
  const msg = e instanceof ZodError ? e.issues[0]?.message : e instanceof ApiError ? e.message : 'Có lỗi xảy ra, vui lòng thử lại.';
  const safeBack = /^\/[a-z0-9/\-]*$/.test(backPath) ? backPath : '/';
  return new Response(null, { status: 303, headers: { location: `${safeBack}?loi=${encodeURIComponent(msg ?? '')}#dang-ky`, 'cache-control': 'no-store' } });
}

export function respondOk(ctx: APIContext, data: Record<string, unknown>, status: number, redirectTo: string): Response {
  if (isHtmlForm(ctx.request)) return new Response(null, { status: 303, headers: { location: redirectTo, 'cache-control': 'no-store' } });
  return json(data, status);
}

export { errorJson };
