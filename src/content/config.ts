/**
 * Zod Schema y khoa cho kho bài viết toikhoe.net.
 *
 * Bài viết KHÔNG đi qua Astro Content Collections (vốn chỉ đọc lúc build): Admin API ghi file
 * .mdx lúc chạy và trang /bai-viet/[slug] đọc trực tiếp từ đĩa, nên nội dung cập nhật ngay
 * mà không cần build lại. Schema ở đây là nguồn sự thật duy nhất cho cả API lẫn giao diện.
 */
import { z } from 'zod';
import { CATEGORY_SLUGS } from '../lib/categories';

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const slugSchema = z.string().min(3).max(120).regex(SLUG_RE, 'slug chỉ gồm a-z, 0-9 và dấu gạch ngang');

const isoDate = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'ngày phải có dạng YYYY-MM-DD'));

export const REVIEW_STATUSES = ['draft', 'editorial_reviewed', 'medically_approved', 'archived'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const referenceSchema = z.object({
  title: z.string().min(3).max(300),
  publisher: z.string().min(2).max(160),
  url: z.string().url().optional(),
  year: z.number().int().min(1900).max(2100).optional(),
});

export const faqSchema = z.object({
  question: z.string().min(5).max(300),
  answer: z.string().min(10).max(1500),
});

export const icdSchema = z.object({
  code: z.string().regex(/^[0-9A-Z]{2,4}(\.[0-9A-Z]{1,3})?$/, 'mã ICD-11 không hợp lệ'),
  title: z.string().min(2).max(200),
});

export const articleFrontmatterSchema = z
  .object({
    title: z.string().min(10).max(120),
    slug: slugSchema,
    description: z.string().min(50).max(220),
    category: z.enum(CATEGORY_SLUGS),
    seoTitle: z.string().max(70).optional(),
    metaDescription: z.string().max(170).optional(),
    keywords: z.array(z.string().min(2).max(60)).max(12).default([]),
    audience: z.enum(['patient', 'caregiver', 'public', 'health_worker']).default('public'),
    icd11: z.array(icdSchema).max(10).default([]),
    plainSummary: z.array(z.string().min(5).max(300)).max(6).default([]),
    redFlags: z.array(z.string().min(5).max(300)).max(12).default([]),
    faq: z.array(faqSchema).max(12).default([]),
    references: z.array(referenceSchema).max(30).default([]),
    author: z.string().min(2).max(120),
    medicalReviewer: slugSchema.optional(),
    reviewStatus: z.enum(REVIEW_STATUSES).default('draft'),
    reviewNotes: z.string().max(2000).optional(),
    publishedDate: isoDate,
    updatedDate: isoDate,
    lastReviewedDate: isoDate.optional(),
    nextReviewDue: isoDate.optional(),
    offlineEssential: z.boolean().default(false),
    heroImage: z.object({ src: z.string().min(1), alt: z.string().min(5).max(200), width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
    license: z.literal('CC-BY-4.0').default('CC-BY-4.0'),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.reviewStatus === 'medically_approved') {
      if (!a.medicalReviewer) ctx.addIssue({ code: 'custom', path: ['medicalReviewer'], message: 'bài đã duyệt y khoa phải có medicalReviewer' });
      if (!a.lastReviewedDate) ctx.addIssue({ code: 'custom', path: ['lastReviewedDate'], message: 'bài đã duyệt y khoa phải có lastReviewedDate' });
      if (!a.nextReviewDue) ctx.addIssue({ code: 'custom', path: ['nextReviewDue'], message: 'bài đã duyệt y khoa phải có nextReviewDue' });
      if (a.references.length < 1) ctx.addIssue({ code: 'custom', path: ['references'], message: 'bài đã duyệt y khoa phải có ít nhất 1 tài liệu tham khảo' });
    }
  });

export type ArticleFrontmatter = z.infer<typeof articleFrontmatterSchema>;
export type ArticleFrontmatterInput = z.input<typeof articleFrontmatterSchema>;

export const reviewerSchema = z
  .object({
    id: slugSchema,
    name: z.string().min(3).max(120),
    title: z.string().min(2).max(120), // học hàm/học vị, ví dụ "BSCKII"
    specialty: z.string().min(2).max(160),
    affiliation: z.string().min(2).max(200),
    bio: z.string().min(20).max(1200),
    credentials: z.array(z.string()).default([]),
    isSample: z.boolean().default(false),
  })
  .strict();

export type Reviewer = z.infer<typeof reviewerSchema>;

// Collections của Astro được khai báo tại src/content.config.ts với loader rỗng (bài viết đọc lúc chạy).
