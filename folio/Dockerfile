# syntax=docker/dockerfile:1.7
FROM node:22-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/plugin-api/package.json packages/plugin-api/
COPY packages/server/package.json packages/server/
COPY packages/admin/package.json packages/admin/
# every plugin is a workspace package, so npm ci needs their package.json files
COPY plugins/ plugins/
RUN npm ci --no-audit --no-fund
COPY . .
ARG FOLIO_COMMIT=unknown
RUN FOLIO_COMMIT=$FOLIO_COMMIT npm run build && npm prune --omit=dev && rm -rf packages/*/test plugins/*/test

FROM node:22-trixie-slim
ENV NODE_ENV=production FOLIO_DATA_DIR=/data FOLIO_PORT=8070 NODE_OPTIONS=--max-old-space-size=512
WORKDIR /app
COPY --from=build /src/package.json /src/version.json /src/THIRD_PARTY.md ./
COPY --from=build /src/node_modules node_modules
COPY --from=build /src/packages packages
COPY --from=build /src/themes themes
COPY --from=build /src/plugins plugins
COPY --from=build /src/templates templates
COPY --from=build /src/locales locales
COPY --from=build --chmod=0755 /src/docker/folio-cli.sh /usr/local/bin/folio
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8070
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8070/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "packages/server/dist/index.js"]
