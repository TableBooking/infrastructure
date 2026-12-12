#!/bin/sh
set -eu
export PGPASSWORD="$POSTGRES_PASSWORD"
export PGSSLMODE=verify-full
export PGSSLROOTCERT=/run/secrets/platform_db_ca
exec psql -h postgres -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -f /opt/platform/002-observer-databases.sql
