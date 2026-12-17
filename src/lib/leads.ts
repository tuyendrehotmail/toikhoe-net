/**
 * Thu thập lead cho sàn toikhoe.vn — có đồng ý tách riêng, tối thiểu hóa dữ liệu.
 *
 * Nguyên tắc (xem docs/tich-hop-erp.md):
 * - Thông tin sức khỏe là dữ liệu cá nhân nhạy cảm → chỉ nhận khi người dùng tự tích đồng ý xử lý.
 * - Web KHÔNG giữ danh sách khách hàng: thông tin liên hệ chỉ nằm trong hàng đợi gửi đi (outbox)
 *   tới khi ERP nhận (2xx) rồi bị xóa; quá LEAD_OUTBOX_MAX_DAYS mà chưa gửi được cũng bị xóa.
 * - Nhật ký đồng ý (consents.jsonl) chỉ chứa mã lead, số điện thoại đã băm HMAC, mục đích đồng ý,
 *   phiên bản chính sách và nguồn (bài/chuyên mục/UTM) — không chứa tên, số điện thoại, IP.
 * - Webhook ký HMAC-SHA256, có mã sự kiện để ERP chống trùng, gửi lại theo lũy thừa.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CATEGORY_SLUGS } from './categories';
import { dataDir, env, envInt } from './env';
import { ApiError, atomicWrite, safeJoin } from './article-manager';

/** Tăng khi nội dung /chinh-sach-du-lieu hoặc câu chữ ô đồng ý thay đổi. */
export const POLICY_VERSION = '2026-12-17';

export const leadsEnabled = () => env('LEADS_ENABLED') === 'true';

const leadsDir = () => path.join(dataDir(), 'leads');
const outboxDir = () => path.join(leadsDir(), 'outbox');
export const consentLog = () => path.join(leadsDir(), 'consents.jsonl');
const deliveryLog = () => path.join(leadsDir(), 'deliveries.jsonl');

// ───────────────────────── Kiểm tra đầu vào ─────────────────────────

/** Chuẩn hóa số di động Việt Nam về dạng 0xxxxxxxxx; trả về null nếu không hợp lệ. */
export function normalizePhone(raw: string): string | null {
  let p = raw.replace(/[\s.\-()]/g, '');
  if (p.startsWith('+84')) p = '0' + p.slice(3);
  else if (p.startsWith('84') && p.length === 11) p = '0' + p.slice(2);
  return /^0(3|5|7|8|9)\d{8}$/.test(p) ? p : null;
}

const utmField = z.string().trim().max(100).regex(/^[\w.\-+ %]*$/u, 'chỉ chữ, số và . - _ +').optional();
const sitePath = z.string().trim().max(200).regex(/^\/[a-z0-9/\-]*$/, 'đường dẫn trong trang').optional();
const bool = z.preprocess((v) => v === true || v === 'true' || v === 'on' || v === '1', z.boolean());

export const leadInputSchema = z.object({
  name: z.string().trim().min(2, 'Vui lòng nhập họ tên (ít nhất 2 ký tự)').max(60, 'Họ tên tối đa 60 ký tự'),
  phone: z.string().trim().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: 'custom', message: 'Số điện thoại di động chưa đúng, ví dụ 0912 345 678' });
    return p ?? '';
  }),
  zalo: bool.default(false),
  intent: z.enum(['tu-van', 'ban-tin']).default('tu-van'),
  interest: z.enum(CATEGORY_SLUGS),
  forWhom: z.enum(['ban-than', 'nguoi-than']).default('ban-than'),
  consentProcessing: bool.refine((v) => v === true, 'Cần đồng ý cho phép xử lý thông tin để được liên hệ tư vấn'),
  consentMarketing: bool.default(false),
  sourcePath: sitePath,
  landingPath: sitePath,
  utm_source: utmField,
  utm_medium: utmField,
  utm_campaign: utmField,
  utm_content: utmField,
  utm_term: utmField,
  /** Bẫy bot: trường ẩn, người thật để trống. */
  website: z.string().max(200).optional(),
});
export type LeadInput = z.infer<typeof leadInputSchema>;

export const withdrawInputSchema = z.object({
  phone: z.string().trim().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: 'custom', message: 'Số điện thoại di động chưa đúng' });
    return p ?? '';
  }),
  website: z.string().max(200).optional(),
});

/** Ngày theo giờ Việt Nam (YYYY-MM-DD) của một thời điểm. */
const vnFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
export const vnDay = (at: string | number | Date = Date.now()) => vnFormat.format(new Date(at));

// ───────────────────────── Băm, ghi nhật ký ─────────────────────────

let warnedSecret = false;
function hashSecret(): string {
  const s = env('LEAD_HASH_SECRET') || env('ERP_WEBHOOK_SECRET');
  if (!s) {
    if (!warnedSecret) console.warn('[leads] Chưa đặt LEAD_HASH_SECRET — dùng khóa tạm chỉ hợp lệ cho môi trường phát triển.');
    warnedSecret = true;
    return 'dev-only-not-secret';
  }
  return s;
}

/** Băm số điện thoại để ERP và nhật ký đối chiếu mà không lưu số thật. */
export function phoneHash(phone: string): string {
  return crypto.createHmac('sha256', hashSecret()).update(phone).digest('hex');
}

export async function appendJsonl(file: string, entry: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, JSON.stringify(entry) + '\n', 'utf8');
}

export async function readJsonl<T>(file: string): Promise<T[]> {
  if (!fssync.existsSync(file)) return [];
  const raw = await fs.readFile(file, 'utf8');
  const out: T[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line) as T); } catch { /* bỏ dòng hỏng */ }
  }
  return out;
}

// ───────────────────────── Sự kiện & hàng đợi webhook ─────────────────────────

export type LeadEventType = 'lead.created' | 'lead.consent_withdrawn';

interface OutboxItem {
  id: string; // mã sự kiện, dùng làm khóa chống trùng phía ERP
  type: LeadEventType;
  createdAt: string;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
  data: Record<string, unknown>;
}

const BACKOFF_MS = [0, 60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000];

async function enqueue(type: LeadEventType, data: Record<string, unknown>): Promise<string> {
  const item: OutboxItem = { id: `evt_${crypto.randomUUID()}`, type, createdAt: new Date().toISOString(), attempts: 0, nextAttemptAt: Date.now(), data };
  await atomicWrite(safeJoin(outboxDir(), `${item.id}.json`), JSON.stringify(item));
  void flushOutbox(); // gửi ngay, không chặn phản hồi cho người dùng
  return item.id;
}

/** Chữ ký: hex(HMAC_SHA256(ERP_WEBHOOK_SECRET, `${timestamp}.${body}`)). */
export function signPayload(secret: string, timestamp: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

let flushing = false;
export async function flushOutbox(): Promise<{ delivered: number; pending: number; expired: number }> {
  const stats = { delivered: 0, pending: 0, expired: 0 };
  if (flushing || !fssync.existsSync(outboxDir())) return stats;
  flushing = true;
  try {
    const url = env('ERP_WEBHOOK_URL');
    const secret = env('ERP_WEBHOOK_SECRET');
    const maxAgeMs = envInt('LEAD_OUTBOX_MAX_DAYS', 7) * 86_400_000;
    for (const f of (await fs.readdir(outboxDir())).filter((n) => n.endsWith('.json'))) {
      const file = safeJoin(outboxDir(), f);
      let item: OutboxItem;
      try { item = JSON.parse(await fs.readFile(file, 'utf8')); } catch { continue; }
      if (Date.now() - Date.parse(item.createdAt) > maxAgeMs) {
        await fs.rm(file, { force: true });
        await appendJsonl(deliveryLog(), { ts: new Date().toISOString(), event: item.id, type: item.type, status: 'expired', attempts: item.attempts });
        stats.expired++;
        continue;
      }
      if (!url || !secret || item.nextAttemptAt > Date.now()) { stats.pending++; continue; }
      const body = JSON.stringify({ id: item.id, type: item.type, createdAt: item.createdAt, policyVersion: POLICY_VERSION, data: item.data });
      const ts = String(Math.floor(Date.now() / 1000));
      let ok = false;
      let error = '';
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'toikhoe-webhook/1',
            'x-toikhoe-event': item.type,
            'x-toikhoe-delivery': item.id,
            'x-toikhoe-timestamp': ts,
            'x-toikhoe-signature': `sha256=${signPayload(secret, ts, body)}`,
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        ok = res.ok;
        if (!ok) error = `HTTP ${res.status}`;
      } catch (e) {
        error = e instanceof Error ? e.name : 'network_error';
      }
      if (ok) {
        await fs.rm(file, { force: true }); // xóa thông tin liên hệ khỏi web ngay khi ERP đã nhận
        stats.delivered++;
      } else {
        item.attempts++;
        item.lastError = error;
        item.nextAttemptAt = Date.now() + BACKOFF_MS[Math.min(item.attempts, BACKOFF_MS.length - 1)];
        await atomicWrite(file, JSON.stringify(item));
        stats.pending++;
      }
      await appendJsonl(deliveryLog(), { ts: new Date().toISOString(), event: item.id, type: item.type, status: ok ? 'delivered' : 'failed', attempts: item.attempts + (ok ? 1 : 0), ...(ok ? {} : { error }) });
    }
  } finally {
    flushing = false;
  }
  return stats;
}

// Gửi lại định kỳ (chỉ trong máy chủ đang chạy, không chạy lúc build)
const g = globalThis as unknown as { __toikhoeLeadTimer?: NodeJS.Timeout };
if (!g.__toikhoeLeadTimer && process.env.NODE_ENV !== 'test') {
  g.__toikhoeLeadTimer = setInterval(() => void flushOutbox().catch((e) => console.error('[leads] flush', e)), 60_000);
  g.__toikhoeLeadTimer.unref?.();
}

// ───────────────────────── Nghiệp vụ ─────────────────────────

export async function createLead(input: LeadInput): Promise<{ id: string; dropped?: boolean }> {
  if (!leadsEnabled()) throw new ApiError(503, 'leads_disabled', 'Chức năng đăng ký nhận tư vấn chưa được bật');
  const id = `lead_${crypto.randomUUID()}`;
  if (input.website) return { id, dropped: true }; // bot điền trường ẩn: trả lời như thành công, không lưu
  const hash = phoneHash(input.phone);
  const source = {
    path: input.sourcePath,
    landingPath: input.landingPath,
    articleSlug: input.sourcePath?.startsWith('/bai-viet/') ? input.sourcePath.slice('/bai-viet/'.length) : undefined,
    utm: { source: input.utm_source, medium: input.utm_medium, campaign: input.utm_campaign, content: input.utm_content, term: input.utm_term },
  };
  await appendJsonl(consentLog(), {
    ts: new Date().toISOString(),
    type: 'consent',
    leadId: id,
    phoneHash: hash,
    purposes: { processing: true, marketing: input.consentMarketing },
    policyVersion: POLICY_VERSION,
    intent: input.intent,
    interest: input.interest,
    source,
  });
  await enqueue('lead.created', {
    leadId: id,
    name: input.name,
    phone: input.phone,
    phoneHash: hash,
    zalo: input.zalo,
    intent: input.intent,
    interest: input.interest,
    forWhom: input.forWhom,
    consent: { processing: true, marketing: input.consentMarketing, policyVersion: POLICY_VERSION, at: new Date().toISOString() },
    source,
  });
  return { id };
}

export async function withdrawConsent(phone: string): Promise<void> {
  if (!leadsEnabled()) throw new ApiError(503, 'leads_disabled', 'Chức năng đăng ký nhận tư vấn chưa được bật');
  const hash = phoneHash(phone);
  await appendJsonl(consentLog(), { ts: new Date().toISOString(), type: 'withdraw', phoneHash: hash, policyVersion: POLICY_VERSION });
  // Xóa ngay mọi lead của số này còn nằm trong hàng đợi (chưa kịp gửi)
  if (fssync.existsSync(outboxDir())) {
    for (const f of await fs.readdir(outboxDir())) {
      const file = safeJoin(outboxDir(), f);
      try {
        const item = JSON.parse(await fs.readFile(file, 'utf8')) as OutboxItem;
        if (item.type === 'lead.created' && item.data.phoneHash === hash) await fs.rm(file, { force: true });
      } catch { /* bỏ qua */ }
    }
  }
  await enqueue('lead.consent_withdrawn', { phone, phoneHash: hash, at: new Date().toISOString(), request: 'erase' });
}

// ───────────────────────── Chỉ số (tổng hợp, không có dữ liệu cá nhân) ─────────────────────────

export interface ConsentEntry {
  ts: string;
  type: 'consent' | 'withdraw';
  leadId?: string;
  phoneHash?: string;
  policyVersion?: string;
  purposes?: { marketing: boolean };
  intent?: string;
  interest?: string;
  source?: { articleSlug?: string; utm?: { source?: string; medium?: string; campaign?: string } };
}

function bump(map: Record<string, number>, key: string | undefined) {
  const k = key || '(không có)';
  map[k] = (map[k] ?? 0) + 1;
}

export async function leadMetrics(fromDate: string, toDate: string) {
  const entries = (await readJsonl<ConsentEntry>(consentLog())).filter((e) => vnDay(e.ts) >= fromDate && vnDay(e.ts) <= toDate);
  const leads = entries.filter((e) => e.type === 'consent');
  const byDay: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  const byArticle: Record<string, number> = {};
  const byCampaign: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const byIntent: Record<string, number> = {};
  for (const l of leads) {
    bump(byDay, vnDay(l.ts));
    bump(byCategory, l.interest);
    bump(byArticle, l.source?.articleSlug);
    bump(byCampaign, l.source?.utm?.campaign);
    bump(bySource, l.source?.utm?.source);
    bump(byIntent, l.intent);
  }
  let outboxPending = 0;
  let outboxFailing = 0;
  if (fssync.existsSync(outboxDir())) {
    for (const f of await fs.readdir(outboxDir())) {
      try {
        const item = JSON.parse(await fs.readFile(safeJoin(outboxDir(), f), 'utf8')) as OutboxItem;
        outboxPending++;
        if (item.attempts > 0) outboxFailing++;
      } catch { /* bỏ qua */ }
    }
  }
  return {
    period: { from: fromDate, to: toDate },
    leads: leads.length,
    marketingOptIn: leads.filter((l) => l.purposes?.marketing).length,
    withdrawals: entries.filter((e) => e.type === 'withdraw').length,
    byDay,
    byCategory,
    byArticle,
    byCampaign,
    bySource,
    byIntent,
    delivery: { webhookConfigured: !!(env('ERP_WEBHOOK_URL') && env('ERP_WEBHOOK_SECRET')), outboxPending, outboxFailing },
  };
}
