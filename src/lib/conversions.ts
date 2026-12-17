/**
 * Chuyển đổi (đơn hàng) do ERP toikhoe.vn báo ngược về, để biết bài/chuyên mục/chiến dịch nào hiệu quả.
 *
 * Nguyên tắc (xem docs/tich-hop-erp.md mục 4.4):
 * - Chỉ nhận mã lead, mã đơn, số tiền, thời điểm. Trường lạ (tên sản phẩm, số điện thoại…) bị từ chối:
 *   sản phẩm đã mua có thể tiết lộ bệnh, web không cần biết.
 * - Mã đơn chỉ lưu dạng băm. Nguồn (bài, chuyên mục, UTM) lấy từ nhật ký đồng ý của web, không tin ERP gửi.
 * - Chỉ ghép đơn với lead đồng ý từ phiên bản chính sách có nêu việc này và chưa rút đồng ý.
 * - Khi người dùng rút đồng ý, mã lead trong nhật ký chuyển đổi bị thay bằng mã ngẫu nhiên.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ApiError, atomicWrite } from './article-manager';
import { dataDir, env } from './env';
import { appendJsonl, consentLog, phoneHash, readJsonl, signPayload, vnDay, type ConsentEntry } from './leads';

/** Phiên bản chính sách đầu tiên nêu việc ghép đơn hàng với đăng ký. Lead đồng ý trước đó không được ghép. */
export const CONVERSION_POLICY_SINCE = '2026-12-17';

const SIGNATURE_MAX_SKEW_S = 300;
const conversionLog = () => path.join(dataDir(), 'leads', 'conversions.jsonl');

// ───────────────────────── Chữ ký ERP → web ─────────────────────────

/** Khóa chiều về tách khỏi ERP_WEBHOOK_SECRET để sự kiện chiều đi không thể bị phát ngược lại. */
export function verifyErpSignature(headers: Headers, rawBody: string): void {
  const secret = env('ERP_INBOUND_SECRET');
  if (secret.length < 32) throw new ApiError(503, 'conversions_not_configured', 'Chưa đặt ERP_INBOUND_SECRET (≥ 32 ký tự)');
  const ts = headers.get('x-toikhoe-timestamp') ?? '';
  const given = (headers.get('x-toikhoe-signature') ?? '').replace(/^sha256=/, '');
  const fresh = /^\d{10}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) <= SIGNATURE_MAX_SKEW_S;
  const expected = signPayload(secret, ts, rawBody);
  const match = /^[0-9a-f]{64}$/.test(given) && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!fresh || !match) throw new ApiError(401, 'invalid_signature', 'Chữ ký hoặc thời điểm gửi không hợp lệ');
}

// ───────────────────────── Đầu vào ─────────────────────────

const ref = (max: number) => z.string().regex(new RegExp(`^[A-Za-z0-9._-]{1,${max}}$`), 'chỉ gồm chữ, số và . _ -');
const base = {
  id: ref(100),
  orderId: ref(64),
  /** Đồng Việt Nam, số nguyên. */
  amount: z.number().int().positive().max(10_000_000_000),
  occurredAt: z.string().datetime({ offset: true }).refine((v) => Date.parse(v) <= Date.now() + SIGNATURE_MAX_SKEW_S * 1000, 'không được ở tương lai'),
};
export const conversionInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('order.paid'), leadId: z.string().regex(/^lead_[0-9a-f-]{36}$/), ...base }).strict(),
  z.object({ type: z.literal('order.refunded'), ...base }).strict(),
]);
export type ConversionInput = z.infer<typeof conversionInputSchema>;

interface Attribution { category?: string; article?: string; campaign?: string; source?: string }
interface ConversionEntry {
  ts: string;
  event: string;
  type: ConversionInput['type'];
  order: string; // mã đơn đã băm
  lead: string;
  leadDay: string;
  day: string;
  amount: number;
  from: Attribution;
}

export type ConversionResult = { status: 'recorded' | 'duplicate' } | { status: 'ignored'; reason: 'consent_withdrawn' | 'policy_version' | 'before_lead' };

// Mọi thao tác đọc-rồi-ghi nhật ký chuyển đổi chạy lần lượt để không tính trùng đơn.
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

const attributionOf = (c: ConsentEntry): Attribution => ({
  category: c.interest, article: c.source?.articleSlug, campaign: c.source?.utm?.campaign, source: c.source?.utm?.source,
});

export function recordConversion(input: ConversionInput): Promise<ConversionResult> {
  return exclusive(async () => {
    const log = await readJsonl<ConversionEntry>(conversionLog());
    if (log.some((e) => e.event === input.id)) return { status: 'duplicate' };
    const order = phoneHash(`order:${input.orderId}`);
    const paid = log.find((e) => e.order === order && e.type === 'order.paid');
    const common = { ts: new Date().toISOString(), event: input.id, type: input.type, order, day: vnDay(input.occurredAt), amount: input.amount };

    if (input.type === 'order.refunded') {
      if (!paid) throw new ApiError(404, 'order_not_found', 'Chưa có đơn đã thanh toán với mã này');
      const refunded = log.filter((e) => e.order === order && e.type === 'order.refunded').reduce((s, e) => s + e.amount, 0);
      if (refunded + input.amount > paid.amount) throw new ApiError(422, 'refund_exceeds_order', 'Tổng tiền hoàn vượt quá giá trị đơn');
      await appendJsonl(conversionLog(), { ...common, lead: paid.lead, leadDay: paid.leadDay, from: paid.from } satisfies ConversionEntry);
      return { status: 'recorded' };
    }

    if (paid) throw new ApiError(409, 'order_exists', 'Đơn này đã được ghi nhận bằng một sự kiện khác');
    const consents = await readJsonl<ConsentEntry>(consentLog());
    const i = consents.findIndex((c) => c.type === 'consent' && c.leadId === input.leadId);
    if (i < 0) throw new ApiError(404, 'lead_not_found', 'Không có lead với mã này');
    const lead = consents[i];
    if (consents.slice(i + 1).some((c) => c.type === 'withdraw' && c.phoneHash === lead.phoneHash)) return { status: 'ignored', reason: 'consent_withdrawn' };
    if ((lead.policyVersion ?? '') < CONVERSION_POLICY_SINCE) return { status: 'ignored', reason: 'policy_version' };
    if (Date.parse(input.occurredAt) < Date.parse(lead.ts)) return { status: 'ignored', reason: 'before_lead' };
    await appendJsonl(conversionLog(), { ...common, lead: input.leadId, leadDay: vnDay(lead.ts), from: attributionOf(lead) } satisfies ConversionEntry);
    return { status: 'recorded' };
  });
}

/** Cắt liên hệ giữa đơn hàng và người vừa rút đồng ý; giữ lại số liệu tổng hợp. */
export function unlinkConversions(hash: string): Promise<void> {
  return exclusive(async () => {
    if (!fssync.existsSync(conversionLog())) return;
    const ids = new Set((await readJsonl<ConsentEntry>(consentLog())).filter((c) => c.type === 'consent' && c.phoneHash === hash).map((c) => c.leadId));
    const anon = new Map<string, string>();
    const log = await readJsonl<ConversionEntry>(conversionLog());
    let changed = false;
    for (const e of log) {
      if (!ids.has(e.lead)) continue;
      if (!anon.has(e.lead)) anon.set(e.lead, `anon_${crypto.randomUUID()}`);
      e.lead = anon.get(e.lead)!;
      changed = true;
    }
    if (changed) await atomicWrite(conversionLog(), log.map((e) => JSON.stringify(e) + '\n').join(''));
  });
}

// ───────────────────────── Chỉ số ─────────────────────────

const DIMENSIONS = { byCategory: 'category', byArticle: 'article', byCampaign: 'campaign', bySource: 'source' } as const;
const NONE = '(không có)';

interface Cell { leads: number; converted: Set<string>; orders: number; netRevenue: number }
const newCell = (): Cell => ({ leads: 0, converted: new Set(), orders: 0, netRevenue: 0 });
const finish = (c: Cell) => ({
  leads: c.leads,
  convertedLeads: c.converted.size,
  conversionRate: c.leads ? Math.round((c.converted.size / c.leads) * 10_000) / 10_000 : 0,
  orders: c.orders,
  netRevenue: c.netRevenue,
});

/**
 * revenue: dòng tiền theo ngày phát sinh đơn/hoàn trong kỳ.
 * performance: hiệu quả của các lead ĐĂNG KÝ trong kỳ, tính mọi đơn của họ tới nay (kể cả sau kỳ).
 */
export async function conversionMetrics(fromDate: string, toDate: string) {
  const inPeriod = (d: string) => d >= fromDate && d <= toDate;
  await chain;
  const log = await readJsonl<ConversionEntry>(conversionLog());
  const leads = (await readJsonl<ConsentEntry>(consentLog())).filter((c) => c.type === 'consent' && inPeriod(vnDay(c.ts)));

  const revenue = { currency: 'VND', orders: 0, refunds: 0, gross: 0, refunded: 0, net: 0 };
  const byDay = new Map<string, number>();
  // Đơn bị hoàn toàn bộ không tính là chuyển đổi
  const netByOrder = new Map<string, number>();
  for (const e of log) {
    const signed = e.type === 'order.paid' ? e.amount : -e.amount;
    netByOrder.set(e.order, (netByOrder.get(e.order) ?? 0) + signed);
    if (!inPeriod(e.day)) continue;
    if (signed > 0) { revenue.orders++; revenue.gross += e.amount; } else { revenue.refunds++; revenue.refunded += e.amount; }
    revenue.net += signed;
    byDay.set(e.day, (byDay.get(e.day) ?? 0) + signed);
  }

  const total = newCell();
  const tables = Object.fromEntries(Object.keys(DIMENSIONS).map((k) => [k, new Map<string, Cell>()])) as Record<keyof typeof DIMENSIONS, Map<string, Cell>>;
  const cellsFor = (from: Attribution): Cell[] => [total, ...(Object.keys(DIMENSIONS) as (keyof typeof DIMENSIONS)[]).map((dim) => {
    const key = from[DIMENSIONS[dim]] || NONE;
    if (!tables[dim].has(key)) tables[dim].set(key, newCell());
    return tables[dim].get(key)!;
  })];
  for (const l of leads) for (const c of cellsFor(attributionOf(l))) c.leads++;
  for (const e of log) {
    const net = netByOrder.get(e.order) ?? 0;
    if (e.type !== 'order.paid' || !inPeriod(e.leadDay) || net <= 0) continue;
    for (const c of cellsFor(e.from)) { c.converted.add(e.lead); c.orders++; c.netRevenue += net; }
  }
  const table = (m: Map<string, Cell>) => Object.fromEntries([...m].sort((a, b) => b[1].netRevenue - a[1].netRevenue || b[1].leads - a[1].leads).map(([k, c]) => [k, finish(c)]));
  return {
    revenue: { ...revenue, netByDay: Object.fromEntries([...byDay].sort(([a], [b]) => a.localeCompare(b))) },
    performance: { total: finish(total), byCategory: table(tables.byCategory), byArticle: table(tables.byArticle), byCampaign: table(tables.byCampaign), bySource: table(tables.bySource) },
  };
}
