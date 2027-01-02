# 07 — Infrastructure & DevOps

## 1. Environments

| Env | Purpose | Data | Deploy |
|---|---|---|---|
| `local` | Development | Docker Compose, test accounts | `make up` |
| `CI` | Every push to `main` and `beta`, and every pull request | Empty, thrown away | GitHub Actions |
| `production` | Live | Real | `bella.sh deploy` on the server, by hand |

There is no staging. CI installs Bella with the server's own script, backs her up, restores her and
updates her, which covers most of what staging would. Real Google sign-in, text messages and Gemini
are only tried for real in production.

## 2. Local development

```yaml
# docker-compose.yml (shape)
services:
  postgres:    { image: pgvector/pgvector:pg16, ports: ["5432:5432"] }
  redis:       { image: redis:7-alpine,          ports: ["6379:6379"] }
  api:         { build: apps/api,     command: uvicorn --reload, depends_on: [postgres, redis] }
  worker:      { build: apps/api,     command: arq workers.main.WorkerSettings }
  web:         { build: apps/web,     command: pnpm dev }
  mock-providers: { build: tools/mock-providers }   # deterministic LLM/TTS/search stubs
  mailpit:     { image: axllent/mailpit }           # catches outbound mail
```

`make bootstrap` → dependencies, `.env` from `.env.example`, migrations, seed data, a demo
user. A new contributor should be running the full stack in under ten minutes with no cloud
credentials — the mock provider server makes that possible.

## 3. One server

[ADR-020](10-decision-log.md) says why this is one rented server at Contabo and not Google Cloud.
`compose.prod.yaml` describes it, and [the runbook](../infra/server/README.md) says how to run it.

```
internet ── 80, 443 ──► caddy ─┬─ /api/v1/* ──► api ──┬─► postgres ◄── backup, migrate
                               │                      ├─► redis
                               └─ the rest ───► web   └─► Gemini, Google, Open-Meteo, OpenStreetMap
```

- Only Caddy has open ports. It gets and renews the HTTPS certificate by itself.
- Postgres, Redis, the backups and the migrations are on a network without a way in or out. Of the
  services that face people, only the API is connected to it.
- The API and the web app run without root rights, on a read-only file system.
- The passwords are made on the server, at random, and stay there in `.env.prod`.
- Replies go from the API through Caddy to the browser. They don't pass through Next.js.

The server is in Europe and most users are in India, so each request takes a fraction of a second
longer than it would from Mumbai.

## 4. Infrastructure as code

The server itself was set up by hand: SSH with keys only, a firewall for the ports 22, 80 and 443,
automatic security updates, and Docker. Everything that runs on it is in this repository. The
settings in `.env.prod` and the database exist only on the server.

## 5. CI/CD

```
PR opened
├─ lint          ruff, mypy --strict, eslint, prettier, tsc --noEmit
├─ test          pytest (unit + integration on testcontainers) · vitest · coverage gate
├─ security      gitleaks, pip-audit, npm audit, Trivy on the built image, Semgrep
├─ server        install, back up, restore and update with infra/server/bella.sh
├─ e2e           Playwright (not built yet)
└─ a11y          axe-core on the key screens (not built yet)

on the server, by hand: git pull, bella.sh deploy
├─ build the images on the server
├─ back up the database
├─ migrate (forward-only, backwards-compatible)
├─ replace the services that changed; Caddy holds requests until they answer
└─ check the page and the API through the public address
```

**Migration discipline.** Expand → migrate → contract. Add the column, backfill, dual-write,
switch reads, then drop the old column in a later release. Never a destructive migration in the
same deploy as the code that needs it.

**Secrets.** Only in `.env.prod` on the server, readable by root and injected as env vars at
runtime. No `.env` in an image, no secret in CI logs. A new `JWT_SECRET` signs everybody out.

## 6. Reliability

| | Target |
|---|---|
| API availability | 99.5% monthly |
| Chat first-token p95 | < 2.0 s |
| Chat completion p95 | < 12 s |
| Page load (LCP) p75 | < 2.5 s |
| Error budget | 0.5% ≈ 3.6 h/month |

**Failure handling.**

- Provider timeouts: 30 s for chat, 10 s for TTS, 5 s for tools.
- Circuit breaker per provider — open after 5 consecutive failures, half-open after 30 s.
- Retries with jittered exponential backoff on idempotent calls only.
- Graceful degradation: TTS unavailable → text-only reply with a notice; search unavailable →
  answer from the model with a caveat; primary model unavailable → fallback model, and the
  reply is labelled.
- Backpressure: queue depth thresholds shed non-critical work (embeddings, title generation)
  before user-facing work.

**Backups.** The whole database once a day and before every update, kept for 14 days. CI restores
one on every push. They are on the same disk as the database, so losing the server still means
losing everything. Copies somewhere else are the next step.

**DR.** After a mistake or a bad update, up to a day of conversations is lost, and a restore takes
minutes. Nothing covers the loss of the server yet.

## 7. Cost model

The server costs the same every month, however much Bella is used. Two things grow with use:

- Gemini, for every reply, summary, title and memory. The daily limit per person caps it.
- Google's text messages, one for each sign-up.

The number of accounts has no limit, so set a budget alert in the Google Cloud console.

## 8. Operations

- **On-call** is one person; the alert policy must respect that. Page only on: API down,
  error rate > 5% for 5 minutes, DB unreachable, or budget exceeded. Everything else is a
  daily digest.
- **Runbooks** in `docs/runbooks/`: provider outage, DB failover, bad deploy rollback, data
  request handling, security incident.
- **Status page** for the family — they will otherwise text the owner.
- **Change log** in-app, replacing the hardcoded "What's New" modal.
