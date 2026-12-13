FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
RUN apk add --no-cache openssl
WORKDIR /bundle/infrastructure
COPY infrastructure/scripts ./scripts
COPY infrastructure/config ./config
COPY infrastructure/rabbitmq ./rabbitmq
COPY infrastructure/.env.example ./.env.example
# Never copy the whole deployment directory. A live checkout also contains keys and DB URLs.
COPY infrastructure/deploy/manager/compose.yaml \
     infrastructure/deploy/manager/VERSION \
     infrastructure/deploy/manager/settings.env.example \
     infrastructure/deploy/manager/configure-supabase.mjs \
     infrastructure/deploy/manager/supabase.mjs \
     infrastructure/deploy/manager/run.ps1 \
     infrastructure/deploy/manager/run.sh \
     infrastructure/deploy/manager/README.md \
     infrastructure/deploy/manager/.gitignore ./deploy/manager/
COPY auth-service/package.json /bundle/auth-service/package.json
COPY auth-service/scripts/generate-keys.mjs /bundle/auth-service/scripts/generate-keys.mjs
COPY booking-service/package.json /bundle/booking-service/package.json
COPY operations-service/package.json /bundle/operations-service/package.json
COPY payment-service/package.json /bundle/payment-service/package.json
COPY tracking-service/package.json /bundle/tracking-service/package.json
COPY notification-service/package.json /bundle/notification-service/package.json
COPY Api-gateway/package.json /bundle/Api-gateway/package.json
COPY web-client/package.json /bundle/web-client/package.json
ARG RELEASE_VERSION
RUN if [ -n "$RELEASE_VERSION" ]; then printf '%s\n' "$RELEASE_VERSION" > ./deploy/manager/VERSION; fi \
    && ln -s /deploy/runtime ./generated \
    && ln -s /deploy/runtime/broker.env ./.env \
    && ln -s /deploy/runtime/auth-keys /bundle/auth-service/keys
ENTRYPOINT ["node", "/bundle/infrastructure/scripts/manager-setup.mjs"]
CMD ["init"]
