/**
 * Trợ lý Hỏi - Đáp có kiểm soát (Grounded RAG).
 * - Chỉ truy xuất từ bài viết medically_approved.
 * - Luôn trả về nguồn trích dẫn; không có nguồn phù hợp → không trả lời.
 * - Từ chối chẩn đoán / kê đơn; câu hỏi có dấu hiệu cấp cứu → hướng dẫn gọi 115 trước tiên.
 * - Có ANTHROPIC_API_KEY: Claude tổng hợp câu trả lời CHỈ từ các đoạn trích. Không có: trả về đoạn trích.
 */
import Anthropic from '@anthropic-ai/sdk';
import { analyzeMarkdown } from './markdown';
import { listPublishedArticles } from './article-manager';
import { env } from './env';
import { normalizeForSearch } from './text';

interface Chunk {
  slug: string;
  articleTitle: string;
  section: string;
  anchor: string;
  text: string;
  tokens: string[];
}

export interface AssistantAnswer {
  answer: string;
  mode: 'llm' | 'extractive' | 'no_source' | 'refused';
  emergency: boolean;
  declinedDiagnosis: boolean;
  citations: { n: number; title: string; section: string; url: string; excerpt: string }[];
  disclaimer: string;
}

const DISCLAIMER =
  'Thông tin chỉ nhằm mục đích giáo dục sức khỏe, không thay thế chẩn đoán hay đơn thuốc của nhân viên y tế. Khi khẩn cấp, gọi 115.';

const STOP = new Set('la va cua co cho khi thi nhu the nao gi bi duoc khong nhung cac mot nay do voi de toi ban em anh chi minh o tai ve len ra vao lam sao bao nhieu'.split(' '));

function tokenize(s: string): string[] {
  const syl = normalizeForSearch(s).split(' ').filter((w) => w.length > 1);
  const out = syl.filter((w) => !STOP.has(w));
  for (let i = 0; i < syl.length - 1; i++) out.push(`${syl[i]}_${syl[i + 1]}`); // từ ghép 2 âm tiết
  return out;
}

const EMERGENCY = /(kho tho|khong tho|dau nguc|bat tinh|ngat xiu|hon me|co giat|tu tu|muon chet|ket lieu|dot quy|meo mieng|liet nua nguoi|chay mau nhieu|mat nhieu mau|ngo doc|uong nham|hoc di vat|sac nuoc|duoi nuoc|bong nang|tim tai)/;
const DIAGNOSIS = /(ke don|don thuoc|lieu luong|lieu dung|uong thuoc gi|uong bao nhieu|bao nhieu mg|\d+\s?mg|chan doan|toi bi benh gi|co phai (toi|em|con|me|bo) bi|minh bi benh gi|nen uong thuoc|thay thuoc|doi thuoc|ngung thuoc)/;

const RED_FLAG_INTENT = /(di vien|nhap vien|di kham ngay|nguy hiem|canh bao|dau hieu nang|khi nao can|luc nao can|cap cuu)/;

function buildChunks(articles: Awaited<ReturnType<typeof listPublishedArticles>>): Chunk[] {
  const chunks: Chunk[] = [];
  for (const a of articles) {
    const fm = a.frontmatter;
    const push = (section: string, anchor: string, text: string) => {
      const t = text.replace(/\s+/g, ' ').trim();
      if (t.length > 30) chunks.push({ slug: a.slug, articleTitle: fm.title, section, anchor, text: t, tokens: tokenize(`${fm.title} ${section} ${t}`) });
    };
    push('Tóm tắt dễ hiểu', '', [fm.description, ...fm.plainSummary].join(' '));
    if (fm.redFlags.length) push('Khi nào cần đi viện ngay', 'dau-hieu-nguy-hiem', fm.redFlags.join(' '));
    fm.faq.forEach((f) => push(f.question, 'cau-hoi-thuong-gap', `${f.question} ${f.answer}`));
    // Tách thân bài theo mục H2
    const parts = a.body.split(/^##\s+/m);
    const stats = analyzeMarkdown(a.body);
    const h2 = stats.headings.filter((h) => h.depth === 2);
    parts.forEach((p, i) => {
      if (i === 0) return push(fm.title, '', p);
      const [title, ...rest] = p.split('\n');
      push(title.trim(), h2[i - 1]?.id ?? '', analyzeMarkdown(rest.join('\n')).plainText);
    });
  }
  return chunks;
}

function rank(chunks: Chunk[], query: string, k = 4) {
  const q = [...new Set(tokenize(query))];
  if (!q.length) return [];
  const N = chunks.length;
  const avgLen = chunks.reduce((s, c) => s + c.tokens.length, 0) / Math.max(1, N);
  const df = new Map<string, number>();
  for (const c of chunks) for (const t of new Set(c.tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  const scored = chunks.map((c) => {
    const tf = new Map<string, number>();
    for (const t of c.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (c.tokens.length / avgLen))) * (t.includes('_') ? 1.5 : 1);
    }
    return { c, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

const SYSTEM_PROMPT = `Bạn là trợ lý thông tin sức khỏe của toikhoe.net, cổng tri thức y tế cộng đồng tiếng Việt.

Nguyên tắc bắt buộc:
- Chỉ dùng thông tin trong các đoạn trích được đánh số bên dưới. Không thêm kiến thức bên ngoài, không suy đoán.
- Mỗi câu chứa thông tin phải có trích dẫn dạng [1], [2] tương ứng đoạn trích đã dùng.
- Nếu các đoạn trích không đủ để trả lời, nói rõ: "Kho bài viết đã duyệt chưa có thông tin này" và gợi ý hỏi nhân viên y tế.
- Không chẩn đoán bệnh cho một người cụ thể, không kê đơn, không nêu liều thuốc cho cá nhân, không khuyên ngừng hay đổi thuốc. Khi được hỏi những điều này, nói rõ bạn không làm được và khuyên gặp bác sĩ/trạm y tế, rồi chỉ cung cấp thông tin chung có trong đoạn trích.
- Nếu câu hỏi có dấu hiệu cấp cứu, câu đầu tiên phải là: "Nếu đây là tình huống khẩn cấp, hãy gọi 115 ngay."
- Văn phong: tiếng Việt đơn giản, câu ngắn, thân thiện, tối đa khoảng 180 từ. Không dùng tiêu đề markdown.`;

async function llmAnswer(question: string, sources: { n: number; c: Chunk }[], emergency: boolean, diagnosis: boolean): Promise<string | null> {
  const apiKey = env('ANTHROPIC_API_KEY');
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 });
  const context = sources.map(({ n, c }) => `[${n}] ${c.articleTitle} — ${c.section}\n${c.text.slice(0, 1800)}`).join('\n\n');
  const flags = [emergency && 'Câu hỏi có thể là tình huống cấp cứu.', diagnosis && 'Câu hỏi đòi chẩn đoán hoặc kê đơn: phải từ chối phần đó.'].filter(Boolean).join(' ');
  try {
    const response = await client.beta.messages.create({
      model: env('ASSISTANT_MODEL', 'claude-opus-5-5'),
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Các đoạn trích từ bài viết đã được bác sĩ thẩm định:\n\n${context}\n\n${flags ? `Lưu ý: ${flags}\n\n` : ''}Câu hỏi của người dùng: ${question}` }],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    return /\[\d+\]/.test(text) || text.includes('chưa có thông tin') ? text : null; // không trích dẫn → không tin cậy
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error(`[assistant] Claude API ${e.status}: ${e.message}`);
    else console.error('[assistant]', e);
    return null;
  }
}

export async function answerQuestion(question: string): Promise<AssistantAnswer> {
  const nq = normalizeForSearch(question);
  const emergency = EMERGENCY.test(nq);
  const declinedDiagnosis = DIAGNOSIS.test(nq);
  const emergencyLead = emergency ? 'Nếu đây là tình huống khẩn cấp, hãy gọi 115 ngay. ' : '';
  const diagnosisLead = declinedDiagnosis
    ? 'Trợ lý không thể chẩn đoán bệnh hay kê đơn, chỉ định liều thuốc. Hãy gặp bác sĩ hoặc trạm y tế để được khám. Dưới đây là thông tin chung từ bài viết đã được thẩm định. '
    : '';

  const chunks = buildChunks(await listPublishedArticles());
  // Hỏi "khi nào đi viện / dấu hiệu nguy hiểm" → ưu tiên mục dấu hiệu nguy hiểm (an toàn quan trọng hơn tóm tắt chung).
  const asksRedFlags = RED_FLAG_INTENT.test(nq);
  const top = rank(chunks, question, 8)
    .map((t) => ({ ...t, score: asksRedFlags && t.c.anchor === 'dau-hieu-nguy-hiem' ? t.score * 2 : t.score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  if (!top.length || top[0].score < 1.5) {
    return {
      answer: `${emergencyLead}Kho bài viết đã duyệt chưa có thông tin phù hợp với câu hỏi này. Bạn nên hỏi nhân viên y tế tại trạm y tế xã/phường gần nhất.`,
      mode: 'no_source',
      emergency,
      declinedDiagnosis,
      citations: [],
      disclaimer: DISCLAIMER,
    };
  }
  const sources = top.map((t, i) => ({ n: i + 1, c: t.c }));
  const citations = sources.map(({ n, c }) => ({
    n,
    title: c.articleTitle,
    section: c.section,
    url: `/bai-viet/${c.slug}${c.anchor ? `#${c.anchor}` : ''}`,
    excerpt: c.text.length > 320 ? `${c.text.slice(0, 320).replace(/\s+\S*$/, '')}…` : c.text,
  }));

  const llm = await llmAnswer(question, sources, emergency, declinedDiagnosis);
  if (llm) {
    const used = new Set([...llm.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
    return { answer: llm, mode: 'llm', emergency, declinedDiagnosis, citations: citations.filter((c) => used.has(c.n)), disclaimer: DISCLAIMER };
  }
  const best = citations.slice(0, 2);
  return {
    answer: `${emergencyLead}${diagnosisLead}Thông tin liên quan nhất trong kho bài viết: ${best.map((c) => `${c.excerpt} [${c.n}]`).join(' ')}`,
    mode: declinedDiagnosis ? 'refused' : 'extractive',
    emergency,
    declinedDiagnosis,
    citations: best,
    disclaimer: DISCLAIMER,
  };
}
