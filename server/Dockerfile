# Mutaba3a API — Cloud Run image. Multi-stage, non-root, health-checked.
#
# Built on the operator's machine by scripts/deploy.sh (docker build
# --platform linux/amd64) and pushed to Artifact Registry; CI builds it to prove
# it still assembles. Migrations are NOT in this image and never run at
# container start: the operator runs `prisma migrate deploy` from server/
# through the Cloud SQL Auth Proxy before each rollout (ADR-025 §9, ADR-026).
#
# The hosted-portal bundle (MUT-45, hosted-portal.md §9) is built outside this
# image — `npm run build:hosted` at the repo root — and copied into this build
# context as `dist-hosted/` by the caller (scripts/deploy.sh, server-ci.yml)
# before `docker build` runs. This stage never imports frontend source
# (ADR-024): it only copies the already-built output.

FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY prisma ./prisma
# MUT-640: npm ci's postinstall applies the pdfmake-rtl patch (patch-package), so the patch is in place first.
COPY patches ./patches
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
# tsc needs more than Node's default 2 GB heap for this codebase (api 0.26.0 ran out at 2 GB).
RUN NODE_OPTIONS=--max-old-space-size=4096 npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Prisma's query engine links against OpenSSL 3 on musl.
RUN apk add --no-cache openssl
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
# MUT-640: the issued-document PDF fonts (src/pdf/fonts.ts resolves /app/assets/fonts/pdf from dist/).
COPY assets ./assets
COPY dist-hosted ./portal
# MUT-1332 (ADR-462): the receipt thumbnail renderers are native (sharp's libvips, @napi-rs/canvas, both musl builds
# from npm): draw a PDF and a PNG in the worker sandbox here, so an image that can't render never ships.
COPY scripts/thumbnail-smoke.mjs ./scripts/thumbnail-smoke.mjs
RUN node scripts/thumbnail-smoke.mjs && rm -r scripts
ENV PORTAL_DIST_DIR=/app/portal
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT:-8787}/health || exit 1
CMD ["node", "dist/index.js"]
