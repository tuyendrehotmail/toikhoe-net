import type { APIRoute } from 'astro';
import { listPublishedArticles } from '../lib/article-manager';
import { CATEGORIES } from '../lib/categories';
import { siteUrl } from '../lib/env';
import { escapeXml } from '../lib/text';

export const prerender = false;

/** Sinh động: bài vừa được duyệt qua API có mặt ngay trong sitemap. */
export const GET: APIRoute = async () => {
  const site = siteUrl();
  const articles = await listPublishedArticles();
  const latest = articles[0]?.frontmatter.updatedDate;
  const urls: { loc: string; lastmod?: string; priority: string }[] = [
    { loc: `${site}/`, lastmod: latest, priority: '1.0' },
    { loc: `${site}/so-cuu-khan-cap`, priority: '0.9' },
    ...CATEGORIES.map((c) => ({
      loc: `${site}/chuyen-muc/${c.slug}`,
      lastmod: articles.find((a) => a.frontmatter.category === c.slug)?.frontmatter.updatedDate,
      priority: '0.7',
    })),
    ...articles.map((a) => ({ loc: `${site}/bai-viet/${a.slug}`, lastmod: a.frontmatter.updatedDate, priority: '0.8' })),
    { loc: `${site}/hoi-dong-chuyen-mon`, priority: '0.5' },
    { loc: `${site}/gioi-thieu`, priority: '0.4' },
    { loc: `${site}/giay-phep-mo`, priority: '0.3' },
    { loc: `${site}/chinh-sach-du-lieu`, priority: '0.2' },
  ];
  const body = urls
    .map((u) => `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`)
    .join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`, {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
  });
};
