FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 NPM_CONFIG_AUDIT=false NPM_CONFIG_FUND=false NPM_CONFIG_UPDATE_NOTIFIER=false

FROM base AS admin
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /src/admin
COPY admin/package.json admin/package-lock.json ./
RUN --mount=type=cache,id=school-npm-admin,target=/root/.npm npm ci --no-audit --no-fund
COPY admin/ ./
RUN npm run build && npm prune --omit=dev

FROM base AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,id=school-npm-web,target=/root/.npm npm ci --no-audit --no-fund
COPY web/ ./
ARG SITE_URL=https://school.octotech.az
ENV STANDALONE=1 SITE_URL=$SITE_URL INCLO_ADMIN_URL=http://127.0.0.1:4320
RUN --mount=type=cache,id=school-next,target=/src/web/.next/cache npm run build

FROM base
WORKDIR /app
ENV NODE_ENV=production PORT=4340
COPY --from=admin /src/admin/package.json ./admin/
COPY --from=admin /src/admin/node_modules ./admin/node_modules
COPY --from=admin /src/admin/dist ./admin/dist
COPY --from=web --chown=node:node /src/web/.next/standalone ./web
COPY --from=web --chown=node:node /src/web/.next/static ./web/.next/static
COPY --from=web --chown=node:node /src/web/public ./web/public
COPY start.mjs ./
RUN ln -s /app/data/db admin/data && ln -s /app/data/uploads admin/uploads
EXPOSE 4340
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=6 CMD ["node", "start.mjs", "check"]
CMD ["node", "start.mjs"]
