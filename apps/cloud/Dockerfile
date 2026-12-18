FROM node:22-bookworm-slim AS builder

WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/ ./packages/
COPY apps/desktop/ ./apps/desktop/
COPY apps/daemon/ ./apps/daemon/
COPY apps/cloud/ ./apps/cloud/

RUN pnpm install --frozen-lockfile --filter @karli/cloud... --filter @karli/desktop...
RUN pnpm --filter @karli/desktop^... build
RUN pnpm --filter @karli/desktop build:renderer
RUN pnpm --filter @karli/cloud build

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV KARLI_WEB_DIST_DIR=/app/public

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/apps/cloud/dist ./dist
COPY --from=builder /app/apps/cloud/package.json ./package.json
COPY --from=builder /app/apps/desktop/dist ./public

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD sh -c 'curl -fsS "http://127.0.0.1:${PORT:-8080}/health" || exit 1'

CMD ["node", "--no-warnings", "dist/index.js"]
