FROM node:24.13.0-bookworm-slim AS client-build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts LICENSE THIRD_PARTY_NOTICES.md README.md CONTRIBUTING.md ./
COPY src ./src
COPY shared ./shared
COPY public ./public
# Build after copying the complete corresponding source.
# Supply the corresponding application source with the served application.
COPY server/*.mjs server/package.json server/package-lock.json ./server/
COPY server/notices ./server/notices
COPY Dockerfile compose.yaml .dockerignore ./
COPY scripts ./scripts
COPY docs/phase2/SELF_HOSTING.md ./docs/phase2/SELF_HOSTING.md
RUN npm run build
RUN tar -czf dist/source.tar.gz package.json package-lock.json index.html tsconfig.json vite.config.ts Dockerfile compose.yaml .dockerignore LICENSE THIRD_PARTY_NOTICES.md README.md CONTRIBUTING.md scripts src shared public server docs

FROM node:24.13.0-bookworm-slim AS server-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24.13.0-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 COFFEE_DB=/data/coffee.sqlite COFFEE_DIST=/app/dist COFFEE_BACKUP_DIR=/backups COFFEE_PASSWORD_FILE=/run/secrets/coffee_password
WORKDIR /app
COPY --from=server-deps /app/server/node_modules ./server/node_modules
COPY --from=client-build /build/dist ./dist
COPY server/*.mjs server/package.json server/package-lock.json ./server/
COPY server/notices ./server/notices
COPY shared ./shared
COPY LICENSE THIRD_PARTY_NOTICES.md ./
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
EXPOSE 3000
STOPSIGNAL SIGTERM
CMD ["node", "server/index.mjs"]
