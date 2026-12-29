FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/package.json
COPY packages/sdk/package.json packages/sdk/package.json
COPY packages/cli/package.json packages/cli/package.json

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY site ./site

RUN pnpm --filter @newsdify/core exec vite build \
 && pnpm --filter @newsdify/core exec vite build --config vite.ui.config.ts \
 && pnpm --filter @newsdify/sdk exec vite build \
 && pnpm --filter @newsdify/cli exec tsc -p tsconfig.json --noCheck
RUN pnpm newsdify theme build site/themes/default

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV SITE_DIR=/app/site

COPY --from=builder /app/package.json ./
COPY --from=builder /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/core/drizzle ./packages/core/drizzle
COPY --from=builder /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=builder /app/packages/sdk/package.json ./packages/sdk/
COPY --from=builder /app/packages/sdk/dist ./packages/sdk/dist
COPY --from=builder /app/packages/sdk/node_modules ./packages/sdk/node_modules
COPY --from=builder /app/packages/cli/package.json ./packages/cli/
COPY --from=builder /app/packages/cli/dist ./packages/cli/dist
COPY --from=builder /app/packages/cli/node_modules ./packages/cli/node_modules
COPY --from=builder /app/site ./site

RUN ln -sf /app/packages/sdk/node_modules/vue /app/node_modules/vue \
 && mkdir -p /app/node_modules/@newsdify \
 && ln -sf /app/packages/sdk /app/node_modules/@newsdify/sdk

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "packages/cli/dist/bin.js", "start", "--site", "/app/site", "--port", "3000"]
