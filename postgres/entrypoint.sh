#!/bin/sh
set -eu
# The broker/service secrets are never copied into this image. PostgreSQL needs
# its TLS private key owned by its runtime user, including on Linux bind mounts.
mkdir -p /run/postgresql-tls
cp /run/secrets/postgres_server_key /run/postgresql-tls/server.key
cp /run/secrets/postgres_server_cert /run/postgresql-tls/server.crt
chown -R postgres:postgres /run/postgresql-tls
chmod 700 /run/postgresql-tls
chmod 600 /run/postgresql-tls/server.key
exec /usr/local/bin/docker-entrypoint.sh "$@"
