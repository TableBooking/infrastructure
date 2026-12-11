FROM postgres:17-alpine
COPY infrastructure/postgres/ /opt/platform/
COPY infrastructure/postgres/entrypoint.sh /opt/platform/postgres-entrypoint.sh
COPY infrastructure/postgres/manager-provision-observers.sh /opt/platform/provision-observers.sh
