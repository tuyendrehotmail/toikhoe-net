// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import AstroPWA from '@vite-pwa/astro';

const SITE_URL = process.env.SITE_URL || 'https://toikhoe.net';

export default defineConfig({
  site: SITE_URL,
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  // Các endpoint API tự kiểm tra Bearer token; tắt kiểm tra Origin để n8n/ERP gọi được.
  security: { checkOrigin: false },
  integrations: [
    mdx(),
    AstroPWA({
      registerType: 'autoUpdate',
      injectRegister: null, // đăng ký thủ công trong BaseLayout
      manifest: false, // dùng public/manifest.webmanifest
      workbox: {
        navigateFallback: null,
        globPatterns: ['**/*.{css,js,html,svg,png,woff2,webmanifest}'],
        globIgnores: ['pagefind/**', 'admin/**'],
        // Prerender "x/index.html" -> URL sạch "/x" để khớp liên kết trong trang.
        manifestTransforms: [
          async (entries) => ({
            manifest: entries.map((e) => {
              if (e.url === 'index.html') return { ...e, url: '/' };
              if (e.url.endsWith('/index.html')) return { ...e, url: '/' + e.url.slice(0, -'/index.html'.length) };
              return e;
            }),
            warnings: [],
          }),
        ],
        runtimeCaching: [
          {
            // Mọi trang HTML đã xem (gồm bài viết render động) đọc được khi mất mạng.
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/admin'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'toikhoe-pages',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/pagefind/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'toikhoe-search', expiration: { maxEntries: 300 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  vite: {
    // Ép kiểu: @tailwindcss/vite khai báo kiểu theo bản Vite riêng, khác bản Vite nội bộ của Astro (chạy vẫn đúng).
    plugins: [/** @type {any} */ (tailwindcss())],
  },
});
