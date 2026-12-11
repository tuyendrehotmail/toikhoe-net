import type { APIRoute } from 'astro';
import { z } from 'zod';
import { clientIp, errorJson, json, rateLimit, readJsonBody, toErrorResponse } from '../../../lib/auth';
import { answerQuestion } from '../../../lib/assistant';
import { envInt } from '../../../lib/env';

export const prerender = false;

const input = z.object({ question: z.string().trim().min(3, 'Câu hỏi quá ngắn').max(500, 'Câu hỏi tối đa 500 ký tự') });

/** POST /api/v1/assistant { "question": "..." } — hỏi đáp dựa trên bài viết đã duyệt. Công khai, có giới hạn tần suất theo IP. */
export const POST: APIRoute = async (ctx) => {
  const limit = envInt('ASSISTANT_RATE_LIMIT_PER_MINUTE', 20);
  const rl = rateLimit(`assistant:${clientIp(ctx)}`, limit);
  if (!rl.ok) return errorJson(429, 'rate_limited', 'Bạn hỏi quá nhanh, vui lòng thử lại sau 1 phút.', undefined, { 'retry-after': String(Math.ceil((rl.resetAt - Date.now()) / 1000)) });
  try {
    const { question } = input.parse(await readJsonBody(ctx.request, 8 * 1024));
    return json(await answerQuestion(question));
  } catch (e) {
    return toErrorResponse(e);
  }
};
