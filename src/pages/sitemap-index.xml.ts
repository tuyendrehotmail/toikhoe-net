import type { APIRoute } from 'astro';
import { siteUrl } from '../lib/env';
import { todayVN } from '../lib/text';

export const prerender = false;

export const GET: APIRoute = () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${siteUrl()}/sitemap-0.xml</loc><lastmod>${todayVN()}</lastmod></sitemap>
</sitemapindex>`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
};
