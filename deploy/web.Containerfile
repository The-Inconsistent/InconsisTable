# Build from the repo root:
#   podman build -f deploy/web.Containerfile -t inconsistable-web .
# NEXT_PUBLIC_* values are baked into the client bundle at build time. Never pass NEXT_PUBLIC_DEV_HOST.
FROM oven/bun:1.3.14-slim AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile
# Rewrites are fixed at build time, so API_ORIGIN is a build arg too (the compose service name by default).
ARG API_ORIGIN=http://api:4000
ENV API_ORIGIN=$API_ORIGIN
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun --filter @inconsistable/web build

FROM node:22-slim
# The server components fetch the api at run time (app/constants.ts), so the runtime stage needs it too, not only the
# build: without it they call localhost:4000 and every server-rendered page shows "No signal".
ARG API_ORIGIN=http://api:4000
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 API_ORIGIN=$API_ORIGIN
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
# The standalone output leaves public/ out, and its server serves only what is here: the print fonts live there.
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
