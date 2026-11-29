\getenv tracking_app_password TRACKING_APP_DB_PASSWORD
\getenv tracking_migrator_password TRACKING_MIGRATOR_DB_PASSWORD
\getenv notification_app_password NOTIFICATION_APP_DB_PASSWORD
\getenv notification_migrator_password NOTIFICATION_MIGRATOR_DB_PASSWORD

SELECT format('CREATE ROLE tracking_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'tracking_app_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='tracking_app') \gexec
SELECT format('CREATE ROLE tracking_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'tracking_migrator_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='tracking_migrator') \gexec
SELECT format('CREATE ROLE notification_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'notification_app_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='notification_app') \gexec
SELECT format('CREATE ROLE notification_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'notification_migrator_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='notification_migrator') \gexec

-- Refuse to adopt an unrelated database; never reset an existing volume.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname IN ('tracking_db','notification_db') AND pg_get_userbyid(datdba) <> replace(datname, '_db', '_migrator')) THEN
    RAISE EXCEPTION 'Observer database ownership mismatch; refusing to adopt it';
  END IF;
END $$;
SELECT 'CREATE DATABASE tracking_db OWNER tracking_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='tracking_db') \gexec
SELECT 'CREATE DATABASE notification_db OWNER notification_migrator' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='notification_db') \gexec
REVOKE ALL ON DATABASE tracking_db FROM PUBLIC;
REVOKE ALL ON DATABASE notification_db FROM PUBLIC;
GRANT CONNECT ON DATABASE tracking_db TO tracking_app;
GRANT CONNECT ON DATABASE notification_db TO notification_app;

\connect tracking_db
CREATE SCHEMA IF NOT EXISTS tracking AUTHORIZATION tracking_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA tracking TO tracking_app;
ALTER DEFAULT PRIVILEGES FOR ROLE tracking_migrator IN SCHEMA tracking GRANT SELECT,INSERT,UPDATE ON TABLES TO tracking_app;
ALTER DEFAULT PRIVILEGES FOR ROLE tracking_migrator IN SCHEMA tracking GRANT USAGE,SELECT ON SEQUENCES TO tracking_app;

\connect notification_db
CREATE SCHEMA IF NOT EXISTS notification AUTHORIZATION notification_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA notification TO notification_app;
ALTER DEFAULT PRIVILEGES FOR ROLE notification_migrator IN SCHEMA notification GRANT SELECT,INSERT,UPDATE ON TABLES TO notification_app;
ALTER DEFAULT PRIVILEGES FOR ROLE notification_migrator IN SCHEMA notification GRANT USAGE,SELECT ON SEQUENCES TO notification_app;
