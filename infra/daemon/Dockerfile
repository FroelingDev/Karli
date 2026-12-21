FROM node:22-bookworm-slim AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/ ./packages/
COPY apps/daemon/ ./apps/daemon/

RUN pnpm install --frozen-lockfile --filter @karli/daemon...
RUN pnpm --filter @karli/daemon... build

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV KARLI_HOST=0.0.0.0
ENV PORT=4821
ENV KARLI_DATA_DIR=/data

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/daemon ./apps/daemon

VOLUME ["/data"]
EXPOSE 4821

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD sh -c 'curl -fsS "http://127.0.0.1:${KARLI_PORT:-${PORT:-4821}}/health" || exit 1'

CMD ["node", "--no-warnings", "apps/daemon/dist/index.js"]
