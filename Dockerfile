# syntax=docker/dockerfile:1
# Images de production (docs/08) : une par processus, construites par GitHub Actions, téléchargées par le serveur.
#   docker build --target app    -t live-manager-app .
#   docker build --target worker -t live-manager-worker .   (le worker, et le script de migration)
# Même version de Node que .nvmrc ; versions épinglées, vérifiées par packages/db/test/version.test.ts.

FROM node:22.23.5-alpine3.25 AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Dépendances : seulement les manifestes, pour profiter du cache tant qu'ils ne changent pas.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/services/package.json packages/services/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build && pnpm worker:build

# Application : serveur Next autonome, sans le dépôt ni les dépendances de développement.
FROM node:22.23.5-alpine3.25 AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# Worker et migrations : deux fichiers compilés (apps/worker/build.mjs) et les migrations SQL à côté.
FROM node:22.23.5-alpine3.25 AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/worker/dist ./dist
COPY --from=build --chown=node:node /repo/apps/worker/migrations ./migrations
# Fichiers de déploiement de cette même version, extraits par ops/deploy/lm-deploy sur le serveur.
COPY --chown=node:node docker-compose.yml ./deploy/docker-compose.yml
COPY --chown=node:node ops/caddy ./deploy/ops/caddy
USER node
CMD ["node", "dist/worker.mjs"]
