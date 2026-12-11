# syntax=docker/dockerfile:1.7
# ─── toikhoe.net — ảnh chạy Astro SSR (Node standalone) ───

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
WORKDIR /app
# Tên miền dùng cho sitemap, canonical, JSON-LD lúc build
ARG SITE_URL=https://toikhoe.net
ENV SITE_URL=$SITE_URL
COPY . .
# Build Astro + kiểm tra schema mọi bài viết + lập chỉ mục Pagefind ban đầu
RUN npm run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4321 \
    CONTENT_DIR=/app/src/content \
    DATA_DIR=/app/data
WORKDIR /app
# git: tự động commit nội dung khi CONTENT_DIR nằm trong repo; tini: xử lý tín hiệu dừng gọn gàng
RUN apt-get update \
 && apt-get install -y --no-install-recommends git tini ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && git config --system --add safe.directory '*'
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/content ./src/content
COPY --from=build /app/public/robots.txt ./public/robots.txt
RUN mkdir -p /app/data/revisions && chown -R node:node /app
USER node
EXPOSE 4321
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4321)+'/api/v1/openapi.json').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server/entry.mjs"]
