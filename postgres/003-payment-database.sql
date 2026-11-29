-- Idempotent provisioning also supports existing local platform volumes.
\getenv payment_password PAYMENT_DB_PASSWORD
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname='payment_db' AND pg_get_userbyid(datdba)<>'payment') THEN
    RAISE EXCEPTION 'Existing payment_db has a different owner; refusing to change its permissions';
  END IF;
END $$;
SELECT format('CREATE ROLE payment LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'payment_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='payment') \gexec
SELECT format('ALTER ROLE payment PASSWORD %L', :'payment_password') \gexec
SELECT 'CREATE DATABASE payment_db OWNER payment' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='payment_db') \gexec
REVOKE ALL ON DATABASE payment_db FROM PUBLIC;
\connect payment_db
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO payment;
