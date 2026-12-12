FROM rabbitmq:4.4.0-management-alpine@sha256:4841f6384ef8313c3594cd3f2e9f40c10805f8a61c45f08a9a5d9ddea8199267
COPY infrastructure/rabbitmq/rabbitmq.conf /etc/rabbitmq/conf.d/20-restaurant.conf
