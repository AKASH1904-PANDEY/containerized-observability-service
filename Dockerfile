# syntax=docker/dockerfile:1

ARG NODE_VERSION=24-alpine

# ---- Stage 1: Install production dependencies only ----
FROM node:${NODE_VERSION} AS deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- Stage 2: Minimal non-root runtime image ----
FROM node:${NODE_VERSION} AS runtime

LABEL org.opencontainers.image.title="containerized-observability-service" \
      org.opencontainers.image.description="Node.js Express service with structured JSON logging, health probes, and Prometheus RED metrics" \
      org.opencontainers.image.source="https://github.com/AKASH1904-PANDEY/containerized-observability-service"

ENV NODE_ENV=production \
    PORT=3000 \
    LOG_LEVEL=info \
    SHUTDOWN_TIMEOUT_MS=10000

# Patch Alpine OS security fixes (e.g., busybox/ssl_client CVEs) and remove unused
# package managers (npm/corepack/yarn, including bundled tar) from the runtime stage.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm \
              /usr/local/lib/node_modules/corepack \
              /usr/local/bin/npm \
              /usr/local/bin/npx \
              /usr/local/bin/corepack \
              /opt/yarn* \
              /usr/local/bin/yarn \
              /usr/local/bin/yarnpkg

WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src

# Drop privileges to the unprivileged built-in node user (UID/GID 1000)
USER node

EXPOSE 3000
STOPSIGNAL SIGTERM

# Built-in Node.js probe avoids bundling curl/wget in the Alpine runtime image
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/live').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Exec form ensures node runs as PID 1 and receives SIGTERM/SIGINT directly
CMD ["node", "src/server.js"]
