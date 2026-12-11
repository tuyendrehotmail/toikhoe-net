/**
 * Render & phân tích nội dung bài viết lúc request.
 * Nội dung lưu dưới dạng .mdx nhưng chỉ dùng tập cú pháp Markdown/GFM (không import/JSX),
 * nên có thể render an toàn ở runtime mà không cần biên dịch MDX. HTML thô bị lọc bởi rehype-sanitize.
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSlug from 'rehype-slug';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';

const sanitizeSchema = {
  ...defaultSchema,
  // Giữ id do rehype-slug sinh (mặc định schema thêm tiền tố "user-content-").
  clobberPrefix: '',
  attributes: {
    ...defaultSchema.attributes,
    img: [...(defaultSchema.attributes?.img ?? []), 'loading', 'decoding', 'width', 'height'],
  },
};

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSlug)
  .use(rehypeSanitize, sanitizeSchema)
  .use(rehypeStringify);

export interface Heading {
  depth: number;
  text: string;
  id: string;
}

export interface MarkdownStats {
  headings: Heading[];
  images: { src: string; alt: string }[];
  links: { url: string; text: string; internal: boolean }[];
  wordCount: number;
  plainText: string;
}

type MdNode = { type: string; depth?: number; value?: string; url?: string; alt?: string | null; children?: MdNode[] };

function nodeText(node: MdNode): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? '';
  if (node.type === 'image') return node.alt ?? '';
  return (node.children ?? []).map(nodeText).join('');
}

/** Giống thuật toán của github-slugger (rehype-slug) cho tiếng Việt: giữ chữ có dấu. */
function headingId(text: string, seen: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n === 0 ? base : `${base}-${n}`;
}

export function analyzeMarkdown(body: string): MarkdownStats {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(body) as unknown as MdNode;
  const headings: Heading[] = [];
  const images: MarkdownStats['images'] = [];
  const links: MarkdownStats['links'] = [];
  const textParts: string[] = [];
  const seen = new Map<string, number>();

  const walk = (node: MdNode) => {
    if (node.type === 'heading') {
      const text = nodeText(node);
      headings.push({ depth: node.depth ?? 1, text, id: headingId(text, seen) });
    } else if (node.type === 'image') {
      images.push({ src: node.url ?? '', alt: (node.alt ?? '').trim() });
    } else if (node.type === 'link') {
      const url = node.url ?? '';
      links.push({ url, text: nodeText(node), internal: url.startsWith('/') || /^https?:\/\/(www\.)?toikhoe\.net/i.test(url) });
    }
    if (node.type === 'text') textParts.push(node.value ?? '');
    if (node.type !== 'code') (node.children ?? []).forEach(walk);
  };
  walk(tree);

  const plainText = textParts.join(' ').replace(/\s+/g, ' ').trim();
  const wordCount = plainText ? plainText.split(' ').length : 0;
  return { headings, images, links, wordCount, plainText };
}

export async function renderMarkdown(body: string): Promise<string> {
  const file = await processor.process(body);
  return String(file)
    .replace(/<img /g, '<img loading="lazy" decoding="async" ')
    .replace(/<a href="(https?:\/\/[^"]+)"/g, (m, url: string) =>
      /^https?:\/\/(www\.)?toikhoe\.net/i.test(url) ? m : `<a href="${url}" rel="noopener" target="_blank"`,
    );
}

/** Lỗi cấu trúc thân bài không được phép (trả về danh sách lỗi tiếng Việt). */
export function validateBody(body: string): string[] {
  const errors: string[] = [];
  if (body.length > 200_000) errors.push('nội dung vượt quá 200.000 ký tự');
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    if (/^#\s/.test(line)) errors.push('thân bài không được chứa tiêu đề H1 ("# ") — layout đã render H1 từ title; hãy bắt đầu bằng "## "');
    if (/^(import|export)\s/.test(line)) errors.push('không hỗ trợ câu lệnh import/export MDX trong nội dung (nội dung được render động)');
  }
  return [...new Set(errors)];
}
