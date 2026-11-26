# syntax=docker/dockerfile:1
# Multi-stage build: compile the front end and server, then ship only runtime dependencies,
# the built files and (by default) the local fallback model, running as a non-root user.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run lint && npm test && npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data \
    MODEL_CACHE_DIR=/app/.cache/models
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY scripts ./scripts

# Bake the local model into the image so the container starts without internet access.
# Build with --build-arg PRELOAD_MODEL=false to download it on first start instead.
ARG PRELOAD_MODEL=true
RUN if [ "$PRELOAD_MODEL" = "true" ]; then node scripts/download-model.mjs; fi

RUN mkdir -p /app/data /app/.cache/models && chown -R node:node /app/data /app/.cache
USER node

# Users, sessions and feedback are stored here. Mount a persistent volume (EBS/EFS) in production.
VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.cjs"]
