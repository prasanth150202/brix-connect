# syntax=docker/dockerfile:1

# ---------- dependencies ----------
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

# ---------- build ----------
FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx next build

# ---------- runtime ----------
FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S brix && adduser -S brix -G brix

# Self-contained server plus the assets it doesn't copy itself.
COPY --from=build --chown=brix:brix /app/.next/standalone ./
COPY --from=build --chown=brix:brix /app/.next/static ./.next/static
COPY --from=build --chown=brix:brix /app/public ./public
# Migrations and admin scripts (run outside Next, so their packages are copied explicitly).
COPY --from=build --chown=brix:brix /app/drizzle ./drizzle
COPY --from=build --chown=brix:brix /app/scripts/migrate.mjs /app/scripts/create-whitelabel.mjs /app/scripts/set-password.mjs ./scripts/
COPY --from=build --chown=brix:brix /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
COPY --from=build --chown=brix:brix /app/node_modules/postgres ./node_modules/postgres

USER brix
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node server.js"]
