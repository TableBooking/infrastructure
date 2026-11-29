\getenv auth_password AUTH_DB_PASSWORD
\getenv booking_password BOOKING_DB_PASSWORD
\getenv operations_password OPERATIONS_DB_PASSWORD

SELECT format('CREATE ROLE auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'auth_password') \gexec
SELECT format('CREATE ROLE booking LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'booking_password') \gexec
SELECT format('CREATE ROLE operations LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', :'operations_password') \gexec

CREATE DATABASE auth_db OWNER auth;
CREATE DATABASE booking_db OWNER booking;
CREATE DATABASE operations_db OWNER operations;
REVOKE ALL ON DATABASE auth_db FROM PUBLIC;
REVOKE ALL ON DATABASE booking_db FROM PUBLIC;
REVOKE ALL ON DATABASE operations_db FROM PUBLIC;

\connect operations_db
CREATE SCHEMA operations AUTHORIZATION operations;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
