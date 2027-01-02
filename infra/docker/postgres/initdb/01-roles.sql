-- Roles.
--
-- The application does NOT connect as a superuser. This matters for Row-Level Security:
-- superusers and table owners bypass RLS entirely, so if the app connected as the owner
-- every policy in the schema would be decorative.
--
-- Two roles:
--   bella_migrator  owns the schema, runs Alembic, has DDL rights
--   bella_app       the runtime role — DML only, and RLS applies to it
--
-- The server gives each role a password of its own through the environment; compose.prod.yaml
-- refuses to start without them. The ones written here are for development.

\set ON_ERROR_STOP on

\set migrator_password bella_migrator_local
\getenv migrator_password BELLA_MIGRATOR_PASSWORD
\set app_password bella_app_local
\getenv app_password BELLA_APP_PASSWORD

CREATE ROLE bella_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE bella_app LOGIN PASSWORD :'app_password';

GRANT CONNECT ON DATABASE bella TO bella_migrator, bella_app;

\connect bella

GRANT USAGE, CREATE ON SCHEMA public TO bella_migrator;
GRANT USAGE ON SCHEMA public TO bella_app;

-- Whatever bella_migrator creates from now on is automatically usable by bella_app,
-- so a new table does not need a follow-up GRANT to become readable.
ALTER DEFAULT PRIVILEGES FOR ROLE bella_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bella_app;

ALTER DEFAULT PRIVILEGES FOR ROLE bella_migrator IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO bella_app;

ALTER DEFAULT PRIVILEGES FOR ROLE bella_migrator IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO bella_app;
