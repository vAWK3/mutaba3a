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
# tsc needs more than Node's default heap for this codebase (api 0.26.0 ran out at 2 GB, api 0.40.0 at 4 GB).
RUN NODE_OPTIONS=--max-old-space-size=6144 npm run build
# MUTABA3A-API-4: Debug IDs go into dist/ and its source maps go to Sentry, filed under the release the running API
# reports (SENTRY_RELEASE = mutaba3a-api@<version>+<short sha>, set by scripts/deploy.sh), so a crash shows the
# TypeScript source. The token comes from a BuildKit secret (docker build --secret id=sentry_auth_token), never an
# ARG or ENV, so no layer holds it. Without it (CI, a local build) this step does nothing. An upload that fails, or
# finds no map, fails the build: a release never ships stacks nobody can read.
ARG SENTRY_RELEASE
RUN --mount=type=secret,id=sentry_auth_token \
    if [ -s /run/secrets/sentry_auth_token ]; then \
      test -n "${SENTRY_RELEASE}" && \
      SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token)" SENTRY_URL=https://de.sentry.io SENTRY_ORG=barmajiyat-ltd SENTRY_PROJECT=mutaba3a-api \
        npx --yes @sentry/cli@4.8.0 sourcemaps upload dist --release "${SENTRY_RELEASE}" --wait; \
    else echo "no sentry_auth_token secret: source maps not uploaded"; fi
RUN npm prune --omit=dev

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
