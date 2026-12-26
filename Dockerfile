# syntax=docker/dockerfile:1
ARG NODE_VERSION=22

# ---- build -----------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- runtime ---------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production

LABEL org.opencontainers.image.source="https://github.com/jozefbonnar/firefly-attachments-s3-backup" \
      org.opencontainers.image.description="Scheduled backups of Firefly III attachments into S3-compatible storage" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

USER node
CMD ["node", "dist/src/index.js"]
