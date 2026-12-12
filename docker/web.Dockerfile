FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
WORKDIR /app
COPY web-client/package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund
COPY web-client/ ./
# The integration build always uses same-origin Gateway calls and real Auth.
ENV VITE_API_URL=/api VITE_USE_MOCK_API=false VITE_ENABLE_TRACKING=true VITE_ENABLE_NOTIFICATIONS=true
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.28-alpine@sha256:7377697a821c131a924a7105fafbe7414db4e9fcc77a6f08f776f33f141ec3f8
COPY --from=build /app/dist /usr/share/nginx/html
COPY infrastructure/nginx/web.conf /etc/nginx/conf.d/default.conf
USER 101
EXPOSE 8080
