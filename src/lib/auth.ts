/**
 * Xác thực Bearer token, phân quyền theo vai trò, giới hạn tần suất và tiện ích phản hồi JSON cho API.
 *
 * Vai trò hiệu lực = X-Admin-Role (nếu có) nhưng KHÔNG BAO GIỜ vượt quá vai trò tối đa gắn với khóa:
 *   TOIKHOE_ADMIN_API_KEY    → tối đa admin
 *   TOIKHOE_REVIEWER_API_KEY → tối đa medical_reviewer
 *   TOIKHOE_SEO_API_KEY      → tối đa seo_analyst
 * Nhờ vậy một header không thể tự nâng quyền.
 */
import crypto from 'node:crypto';
import type { APIContext } from 'astro';
import { ZodError } from 'zod';
import { ApiError, appendAudit, type Actor } from './article-manager';
import { env, envInt } from './env';

export type Role = Actor['role'];
const RANK: Record<Role, number> = { seo_analyst: 1, medical_reviewer: 2, admin: 3 };
const ROLES = Object.keys(RANK) as Role[];

const sha = (s: string) => crypto.createHash('sha256').update(s).digest();
function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha(a), sha(b)); // so sánh độ dài cố định, chống timing attack
}

function keyTable(): { key: string; maxRole: Role }[] {
  return (
    [
      [env('TOIKHOE_ADMIN_API_KEY'), 'admin'],
      [env('TOIKHOE_REVIEWER_API_KEY'), 'medical_reviewer'],
      [env('TOIKHOE_SEO_API_KEY'), 'seo_analyst'],
    ] as [string, Role][]
  )
    .filter(([k]) => k.length >= 32)
    .map(([key, maxRole]) => ({ key, maxRole }));
}

// ───────────────────────── Rate limiting (cửa sổ cố định 60s, trong bộ nhớ) ─────────────────────────

const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(bucketKey: string, limit: number): { ok: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  let b = buckets.get(bucketKey);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + 60_000 };
    buckets.set(bucketKey, b);
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
  b.count++;
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), resetAt: b.resetAt };
}

export function clientIp(ctx: APIContext): string {
  if (env('TRUST_PROXY') === 'true') {
    const xff = ctx.request.headers.get('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
  }
  try {
    return ctx.clientAddress;
  } catch {
    return 'unknown';
  }
}

// ───────────────────────── Phản hồi JSON ─────────────────────────

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), { status, headers: { ...BASE_HEADERS, ...headers } });
}

export function errorJson(status: number, code: string, message: string, details?: unknown, headers: Record<string, string> = {}) {
  return json({ error: { code, message, ...(details !== undefined ? { details } : {}) } }, status, headers);
}

export function toErrorResponse(e: unknown): Response {
  if (e instanceof ApiError) return errorJson(e.status, e.code, e.message, e.details);
  if (e instanceof ZodError) return errorJson(400, 'invalid_request', 'Tham số yêu cầu không hợp lệ', e.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  console.error('[api]', e);
  return errorJson(500, 'internal_error', 'Lỗi máy chủ nội bộ. Kiểm tra log máy chủ để biết chi tiết.');
}

export async function readJsonBody(request: Request, maxBytes = 512 * 1024): Promise<Record<string, unknown>> {
  const ct = request.headers.get('content-type') ?? '';
  if (!ct.includes('application/json')) throw new ApiError(415, 'unsupported_media_type', 'Cần header Content-Type: application/json');
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBytes) throw new ApiError(413, 'payload_too_large', `Payload vượt quá ${Math.round(maxBytes / 1024)} KB`);
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch {
    throw new ApiError(400, 'invalid_json', 'Body không phải JSON object hợp lệ');
  }
}

// ───────────────────────── Xác thực ─────────────────────────

export type AuthResult = { ok: true; actor: Actor; headers: Record<string, string> } | { ok: false; response: Response };

export async function authenticate(ctx: APIContext, allowed: Role[]): Promise<AuthResult> {
  const ip = clientIp(ctx);
  const keys = keyTable();
  if (!keys.length) {
    return { ok: false, response: errorJson(503, 'api_not_configured', 'Admin API chưa được cấu hình: đặt TOIKHOE_ADMIN_API_KEY (≥ 32 ký tự) trong .env') };
  }

  // Giới hạn theo IP trước khi kiểm tra khóa để chặn dò khóa.
  const perIp = rateLimit(`ip:${ip}`, envInt('API_RATE_LIMIT_PER_MINUTE', 120));
  const rlHeaders = { 'x-ratelimit-limit': String(envInt('API_RATE_LIMIT_PER_MINUTE', 120)), 'x-ratelimit-remaining': String(perIp.remaining) };
  if (!perIp.ok) {
    return { ok: false, response: errorJson(429, 'rate_limited', 'Quá nhiều yêu cầu, thử lại sau.', undefined, { ...rlHeaders, 'retry-after': String(Math.ceil((perIp.resetAt - Date.now()) / 1000)) }) };
  }

  const auth = ctx.request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  const match = m ? keys.find((k) => safeEqual(k.key, m[1].trim())) : undefined;
  const rawActor = ctx.request.headers.get('x-admin-actor') ?? 'api-client';
  const actorId = /^[a-zA-Z0-9._-]{1,64}$/.test(rawActor) ? rawActor : 'invalid-actor';

  if (!match) {
    await appendAudit({ actor: { id: actorId, role: 'seo_analyst', ip }, action: 'auth_failed', status: 401, details: { path: new URL(ctx.request.url).pathname } }).catch(() => {});
    return { ok: false, response: errorJson(401, 'unauthorized', 'Thiếu hoặc sai header Authorization: Bearer <TOIKHOE_ADMIN_API_KEY>', undefined, { 'www-authenticate': 'Bearer realm="toikhoe-admin"', ...rlHeaders }) };
  }

  const requestedRole = ctx.request.headers.get('x-admin-role') as Role | null;
  if (requestedRole && !ROLES.includes(requestedRole)) {
    return { ok: false, response: errorJson(400, 'invalid_role', `X-Admin-Role phải là một trong: ${ROLES.join(', ')}`) };
  }
  const role: Role = requestedRole ?? match.maxRole;
  if (RANK[role] > RANK[match.maxRole]) {
    return { ok: false, response: errorJson(403, 'forbidden', `Khóa API này chỉ cho phép tối đa vai trò "${match.maxRole}"`) };
  }
  const actor: Actor = { id: actorId, role, ip };
  if (!allowed.includes(role)) {
    await appendAudit({ actor, action: 'forbidden', status: 403, details: { path: new URL(ctx.request.url).pathname, method: ctx.request.method } }).catch(() => {});
    return { ok: false, response: errorJson(403, 'forbidden', `Vai trò "${role}" không được phép thực hiện thao tác này (cần: ${allowed.join(' | ')})`) };
  }
  return { ok: true, actor, headers: rlHeaders };
}

/** Bọc handler API: xác thực, phân quyền, chuẩn hóa lỗi. */
export function guarded(allowed: Role[], handler: (ctx: APIContext, actor: Actor) => Promise<Response>) {
  return async (ctx: APIContext): Promise<Response> => {
    const auth = await authenticate(ctx, allowed);
    if (!auth.ok) return auth.response;
    try {
      const res = await handler(ctx, auth.actor);
      for (const [k, v] of Object.entries(auth.headers)) res.headers.set(k, v);
      return res;
    } catch (e) {
      const res = toErrorResponse(e);
      if (res.status >= 400) {
        await appendAudit({
          actor: auth.actor,
          action: `${ctx.request.method.toLowerCase()}_failed`,
          slug: typeof ctx.params.slug === 'string' ? ctx.params.slug : undefined,
          status: res.status,
          details: { path: new URL(ctx.request.url).pathname },
        }).catch(() => {});
      }
      return res;
    }
  };
}

export const ALL_ROLES: Role[] = ['admin', 'medical_reviewer', 'seo_analyst'];
export const EDITOR_ROLES: Role[] = ['admin', 'medical_reviewer'];
