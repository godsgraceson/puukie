FROM node:24-bookworm-slim AS workspace
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json ./client/
COPY server/package.json ./server/

FROM workspace AS build-deps
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
RUN npm ci

FROM build-deps AS database-tools
COPY server/prisma7.config.ts ./server/
COPY server/prisma ./server/prisma
COPY server/src/prisma.js ./server/src/prisma.js
RUN npm run prisma:generate --workspace server
USER node

FROM build-deps AS web-build
COPY client ./client
RUN npm run build --workspace client

FROM workspace AS app
ENV NODE_ENV=production \
    PORT=5001 \
    PUUKIE_HOST=0.0.0.0 \
    PUUKIE_SERVE_WEB=1
RUN npm ci --omit=dev --workspace server
COPY server/src ./server/src
COPY --from=database-tools /app/server/generated ./server/generated
COPY --from=web-build /app/client/dist ./client/dist
USER node
WORKDIR /app/server
EXPOSE 5001
CMD ["node", "src/index.js"]
