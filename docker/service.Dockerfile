FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
ARG SERVICE_DIRECTORY
WORKDIR /app
COPY ${SERVICE_DIRECTORY}/package*.json ./
RUN --mount=type=bind,source=${SERVICE_DIRECTORY},target=/service-source \
    if [ -d /service-source/vendor ]; then cp -R /service-source/vendor ./vendor; fi
RUN --mount=type=secret,id=npm_ca \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund
COPY ${SERVICE_DIRECTORY}/ ./
RUN mkdir -p migrations contracts && npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package*.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/migrations ./migrations
COPY --from=build --chown=node:node /app/contracts ./contracts
COPY infrastructure/scripts/platform-manager.mjs infrastructure/scripts/operations-schema.mjs /opt/platform/
USER node
CMD ["node", "dist/main.js"]
