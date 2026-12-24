# NutroPact API — multi-stage image. Build context = REPO ROOT (see render.yaml: dockerContext "." / dockerfilePath apps/api/Dockerfile).
#   docker build -f apps/api/Dockerfile -t nutropact-api .
#
# Base image: node:22-bookworm-slim (glibc) rather than alpine — Prisma's query/schema engines and the jsdom/DOMPurify stack are
# best supported on glibc, and `openssl` is installed explicitly because Prisma needs libssl at runtime.
# pnpm is pinned to the repo's `packageManager` version so `--frozen-lockfile` reads the lockfile exactly as it was written.

# ── Stage 1: deps — install only what the API (and the packages it uses) needs ──
FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.28.0
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/api/package.json ./apps/api/
COPY packages/database/package.json ./packages/database/
COPY packages/blocks/package.json ./packages/blocks/
# @nutropact/blocks (workspace dependency of the API, compiled with it) brings its own dependency, zod. Without this line pnpm doesn't
# know the package exists in this stage, installs nothing for it, and `tsc` can't resolve zod from packages/blocks/src.
# @nutropact/config supplies the shared tsconfig the API extends.
COPY packages/config/package.json ./packages/config/
RUN pnpm install --frozen-lockfile --filter "@nutropact/api..." --filter "@nutropact/database" --filter "@nutropact/blocks"

# ── Stage 2: builder — generate the Prisma client and compile the API ──
FROM node:22-bookworm-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.28.0
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/packages/database/node_modules ./packages/database/node_modules
COPY --from=deps /app/packages/blocks/node_modules ./packages/blocks/node_modules
COPY . .
RUN pnpm --filter @nutropact/database db:generate
# tsc emit + tsc-alias → apps/api/dist/apps/api/src/main.js (the shared @nutropact/database source is compiled alongside it)
RUN pnpm --filter @nutropact/api build

# ── Stage 3: runner — only what is needed to migrate and run ──
FROM node:22-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
# The Prisma schema + migrations + CLI are needed by scripts/db-migrate.sh (`prisma migrate deploy`).
COPY --from=builder /app/packages/database ./packages/database
COPY scripts/db-migrate.sh ./scripts/db-migrate.sh
RUN chmod +x ./scripts/db-migrate.sh && chown -R node:node /app
USER node

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrate, then start. If the migration fails the container exits and the previous deploy keeps serving.
CMD ["sh", "-c", "./scripts/db-migrate.sh && exec node apps/api/dist/apps/api/src/main.js"]
