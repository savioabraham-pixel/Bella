# Development

Everything runs in Docker. You do **not** need Python, Node, pnpm or uv on your machine —
only Git, `make`, and Docker with Compose v2. [README.md](README.md) covers macOS, Windows and
the first sign-in.

```bash
git clone -b beta https://github.com/savioabraham-pixel/Bella.git
cd Bella
make bootstrap
```

That copies `.env.example` → `.env`, builds every image, starts the stack, and applies
migrations. When it finishes:

| | |
|---|---|
| Web | http://localhost:3000 |
| API docs | http://localhost:8000/docs |
| API health | http://localhost:8000/health/ready |
| Mail catcher | http://localhost:8025 |
| Postgres | `localhost:5432` (loopback only) |
| Redis | `localhost:6379` (loopback only) |

`make help` lists every target.

---

## Layout

```
apps/
  api/          FastAPI application + Alembic migrations + tests
  web/          Next.js 15 application
infra/
  docker/
    api/        API image        (base → deps → dev → prod)
    web/        Web image        (deps → dev → builder → prod, standalone output)
    postgres/   pgvector + roles and privileges (prod → dev, which adds the test database)
  server/       the script, web server settings and runbook for a real server
packages/
  api-client/   openapi.json, written by `make openapi`; never hand-edited
docs/           architecture, data model, API contract, roadmap
```

## Services

| Service | Image | Purpose |
|---|---|---|
| `postgres` | `bella-postgres:dev` | Postgres 17 + pgvector, roles, test database |
| `redis` | `redis:7.4-alpine` | Replies in progress (replay, locks, Stop) and signed-out sessions |
| `api` | `bella-api:dev` | FastAPI, hot reload |
| `web` | `bella-web:dev` | Next.js dev server |
| `mailpit` | `axllent/mailpit` | Catches all outbound mail |
| `migrate` | `bella-api:dev` | One-shot Alembic runner (`tools` profile) |

Each image is built from its own Dockerfile and can be built independently.

---

## Use the real model

By default a test model inside the API repeats your message back. It remembers a message only if it
starts with "remember". To talk to Gemini, put your key in `.env`:

```bash
LLM_API_KEY=your-key
```

Then create `compose.override.yaml` next to `compose.yaml`. Git ignores both files.

```yaml
services:
  api:
    environment:
      LLM_PROVIDER: gemini
      LLM_API_KEY: ${LLM_API_KEY}
```

Run `make up` to apply it. From then on Google receives your messages and the profile details in
the prompt, and bills your key. Delete `compose.override.yaml` and run `make up` to go back.

---

## Where feedback goes

Feedback is stored in the `feedback` table and then mailed to `FEEDBACK_EMAIL`. On your computer
Mailpit catches the mail, so nothing leaves it: open http://localhost:8025.

A server needs `FEEDBACK_EMAIL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME` and `SMTP_PASSWORD`.
`.env.example` says what to enter for Gmail. A mail that cannot be sent is not tried again: the
feedback stays in the table, and the log has `feedback_not_mailed` with its reference. To read what
is stored, run `make shell-db` and then:

```sql
SELECT 'FB-' || upper(right(id::text, 8)) AS reference, kind, content, created_at
FROM feedback ORDER BY created_at DESC;
```

---

## Use real Google sign-in

By default **Continue with Google** makes a test account and never contacts Google. For real
accounts, put the settings of a Firebase project in `.env` and run `make up`:

```bash
AUTH_PROVIDER=firebase
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_API_KEY=your-web-api-key
```

Both values are in the Firebase console under **Project settings**. The key is public, because every
visitor's browser is given it. The project needs Google as a sign-in method, and its list of
authorised domains must contain the address where you open Bella.

Bella's own project already allows `localhost`. Its values are in the old page:

```bash
git show origin/main:index.html | grep -A 4 "const FIREBASE_CONFIG"
```

With real sign-in, the API accepts only Gmail addresses, which is the owner's rule. Your test
accounts stay in the database, and you can use them again after setting `AUTH_PROVIDER=mock`.

### Codes by text message

With real sign-in, the last step of signing up texts a code to the person's mobile number, through
the same Firebase project. Later sign-ins don't ask for a code. The API creates no account without a
number that Firebase has confirmed (`phone_required`), and a number belongs to one account only
(`phone_taken`).

The project needs three things in the Firebase console:

- **Phone** switched on as a sign-in method
- the Blaze plan, because Google charges for the messages
- the countries where your people live allowed under **Authentication → Settings → SMS region policy**.
  The form offers every country, but Firebase sends a code only to the ones allowed there

Google's documentation says that it doesn't allow `localhost` for these codes. To try the step on your
own computer, add a made-up number with a code of your choice under **Authentication → Sign-in method
→ Phone → Phone numbers for testing**, for example +1 650-555-3434. No message is sent to it, and
nothing is billed.

Some numbers that were used in the old app have a Firebase user of their own, without an email
address. Signing up with such a number ends with "This mobile number already belongs to another Bella
account". Deleting that user in the console frees the number, but the live app uses the same list of
users, so ask the owner first.

---

## After pulling changes

```bash
make build
make up
make migrate
```

If `apps/api/uv.lock` or `apps/web/pnpm-lock.yaml` changed, remove the package volumes first.
Otherwise the old packages in them hide the new ones in the image. Your data is in other volumes and
stays:

```bash
make down
docker volume rm bella_api-venv bella_web-node-modules bella_web-next-cache
make build
make up
make migrate
```

---

## Database roles — read this before touching data access

There are three roles, and the distinction is load-bearing:

| Role | Used by | Rights | RLS |
|---|---|---|---|
| `bella` | superuser, local only | everything | bypassed |
| `bella_migrator` | Alembic, seeds, admin jobs | DDL + DML, owns the tables | bypassed (owner) |
| `bella_app` | **the API at runtime** | DML only | **enforced** |

Row-Level Security does not apply to superusers or table owners. If the application
connected as the owner, every policy in the schema would be decorative. That is why the
runtime `DATABASE_URL` uses `bella_app` and migrations use `bella_migrator`.

Application code sets the current user per transaction:

```python
async with session_for_user(user_id) as session:
    ...  # SET LOCAL app.user_id, so RLS policies resolve
```

A query that forgets its `WHERE user_id = …` returns **zero rows**, not another user's
data. `apps/api/tests/test_security_isolation.py` asserts this, and those tests fail if
RLS is removed — verified by disabling a policy and watching five of them go red.

---

## Migrations

```bash
make migrate                       # apply to head
make migrate-auto M="add widgets"  # autogenerate from model changes
make migrate-down                  # roll back one
make migrate-history               # what is applied
```

Rules:

- **Forward-only in production**, expand → migrate → contract. Add the column, backfill,
  dual-write, switch reads, drop the old column in a *later* release.
- Autogenerate is a starting point, not an output. Read the generated file — it will miss
  data migrations and it renders `server_default` changes conservatively.
- Every column that has a Python-side `default=` also needs `server_default=` if raw SQL,
  seeds or data migrations will ever insert into it. Python defaults exist only in the ORM.
- pgvector types are rendered by a `render_item` hook in `env.py`; it emits the
  `import pgvector.sqlalchemy` that autogenerate otherwise omits.

---

## Testing

```bash
make test          # api + web
make test-api      # migrates bella_test, then runs pytest as bella_app
make test-web      # needs `make up` first
```

`test-api` connects as the **runtime** role on purpose. Running the suite as the owner
would make every isolation assertion pass vacuously. The tests empty the database they are given,
so they stop at once if its name does not end in `_test`.

There are no browser tests yet.

Markers: `integration` (needs Postgres and Redis), `security` (cross-tenant isolation).

---

## Quality gates

```bash
make lint        # ruff check + ruff format --check + eslint
make typecheck   # mypy --strict + tsc --noEmit
make check       # lint + typecheck + test
docker compose exec web pnpm format:check   # prettier, which `make check` leaves out
```

They need the stack running (`make up`), and CI blocks on all of them. CI also scans for secrets and
for packages with known security problems, and runs the server's own script: install, backup, restore
and update. A newly published security problem can turn it red without a change to the code.

Two deliberate configuration choices, recorded so they are not "fixed" later:

- **Ruff's `TCH` rules are disabled.** They assume annotations are never needed at
  runtime. FastAPI resolves them for dependency injection, SQLAlchemy for mapper
  configuration, and Pydantic for model building — applying those fixes breaks all three
  at import time.
- **One `type: ignore` in `app/core/redis.py`.** `aclose()` exists at runtime in
  redis ≥ 5.0.1 and is the documented replacement for the deprecated `close()`; it is
  simply missing from the shipped annotations. The runtime code is correct.

---

## Gotchas worth knowing

**Changing a Postgres init script requires a rebuild *and* a volume reset.** Scripts in
`infra/docker/postgres/initdb/` are baked into the image by `COPY` and only run against an
empty data directory:

```bash
docker compose down -v && docker compose build postgres && make bootstrap
```

`down -v` deletes all your local data.

**`ALTER TABLE … DISABLE ROW LEVEL SECURITY` does not clear the `FORCE` flag.** A database
on which `FORCE` was ever set keeps it, and re-enabling RLS then locks the *owner* out of
its own tables — which breaks migrations, seeding, exports and erasure jobs. The RLS
migration sets `NO FORCE` explicitly so it is idempotent regardless of prior state.

**Tooling containers run as your host uid.** `make migrate-auto` and `make format` write
into the bind mount; without this they would leave root-owned files. Long-running services
keep their unprivileged in-image user.

**Async test fixtures must not share a connection pool.** pytest-asyncio gives each test
its own event loop, and a pooled asyncpg connection cannot cross loops. Test engines use
`NullPool` and are function-scoped.

**`pydantic-settings` JSON-decodes list fields from the environment before validators
run.** `cors_origins` and `trusted_hosts` are annotated `NoDecode` so a plain
comma-separated value works in compose files; a JSON array is still accepted.

---

## Adding an endpoint

1. Model changes in `app/db/models/<domain>.py`; add the table to `RLS_TABLES` in
   `app/db/models/__init__.py` if it holds user data.
2. `make migrate-auto M="…"`, then read the generated migration.
3. Add an RLS policy for any new user-owned table. The
   `test_every_user_owned_table_has_rls_enabled` test fails until you do, but it only checks
   the tables in `RLS_TABLES`: one you forgot in step 1 goes unnoticed.
4. Router in `app/modules/<domain>/router.py`, Pydantic schemas in the same module.
5. Mount it in `app/api/v1/router.py`.
6. Tests, including an isolation test if the resource is user-owned.
7. `make openapi` to refresh the published schema. The browser client in
   `apps/web/lib/client.ts` is written by hand, so update it too.

---

## Current state

Sessions, profiles, relationships, conversations with streamed replies, search, memory and feedback
are built. The web app covers registration, chat, search, My Profile, My Memory, the reply language
and feedback; relationships and the other preferences are API-only so far. Files and voice
have database tables but no endpoints. Of the tools, the weather, air quality and place names are built.
`app/api/v1/router.py` shows what is mounted and what comes in which phase.

Nothing is deployed yet. The setup for a server is in [infra/server](infra/server/README.md), and
there is no staging.
[docs/11-status.md](docs/11-status.md) compares the work with the roadmap, as of August 2026.

## The previous application

`main` still holds the original single-file build, and it remains the specification for
what Bella actually *does* — the persona, the conversation flow, the identity and memory
rules. Read the current version from there:

```bash
git show origin/main:index.html > /tmp/bella-legacy.html
```

[docs/01-current-state.md](docs/01-current-state.md), which lists what the old app gets wrong, and
[docs/11-status.md](docs/11-status.md) refer to line numbers in the version of 9 August 2026:

```bash
git show a8009a2:index.html > /tmp/bella-legacy-august.html
```

This branch has no copy of its own, because the file contains personal details of real people. Take
behaviour from it, never data, and use invented people in code, tests and docs.

A merge between the two branches stops at `index.html`, because one side changed it and the other
deleted it. Keep `main`'s copy until the new app replaces the old one: it is the live site.
