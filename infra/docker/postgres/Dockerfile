# syntax=docker/dockerfile:1.11
#
# Bella Postgres — pgvector plus the tuning and roles the application expects.
#
#   prod    what the server runs
#   dev     + the database for the tests (the default)

ARG PG_MAJOR=17
FROM pgvector/pgvector:pg${PG_MAJOR} AS prod

# Scripts in this directory run once, in lexical order, on first initialisation of an
# empty data directory.
COPY initdb/01-roles.sql initdb/02-extensions.sql /docker-entrypoint-initdb.d/

CMD ["postgres", \
     "-c", "max_connections=200", \
     "-c", "shared_buffers=256MB", \
     "-c", "work_mem=16MB", \
     "-c", "maintenance_work_mem=128MB", \
     "-c", "effective_cache_size=1GB", \
     "-c", "random_page_cost=1.1", \
     "-c", "log_min_duration_statement=500", \
     "-c", "log_lock_waits=on", \
     "-c", "track_io_timing=on"]

FROM prod AS dev

COPY initdb/03-test-database.sql /docker-entrypoint-initdb.d/
