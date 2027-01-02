# 10 — Decision Log (ADRs)

Compressed ADRs: the decision, the reason, the cost, and what would change our mind. Status is
**Proposed** for all of these until reviewed.

---

**ADR-001 — Rewrite rather than incrementally refactor `index.html`**

The file has 15 competing style layers, ~212 globals, no module boundaries and no tests.
Refactoring in place means changing a 315 KB file with no safety net for a user group that
includes children and elderly relatives. Instead: leave it in place on `main`, treat it as
the behavioural specification (`git show main:index.html`), and build alongside.
*Cost:* a period with two codebases. *Reconsider if:* the goal narrows to "fix security and
stop", in which case Phase 0 alone is the right scope.

---

**ADR-002 — Modular monolith, not microservices**

At 19–500 users, service boundaries cost distributed tracing, network failure modes and
deployment coordination while buying nothing. Module boundaries in one deployable give the same
design discipline at a fraction of the operational cost.
*Reconsider if:* voice or document processing develops a genuinely different scaling profile —
both are already queue-separated so extraction is a deployment change.

---

**ADR-003 — PostgreSQL as the single system of record**

The domain is relational; Postgres additionally covers vectors (pgvector), search (FTS) and
document-shaped data (JSONB), removing three services from the diagram. Google Sheets is
demoted to a read-only export target for the owner's existing workflow.
*Cost:* ~$70–100/month that a spreadsheet did not cost. *Reconsider if:* the workload becomes
overwhelmingly document-shaped, which it will not.

---

**ADR-004 — pgvector, not a dedicated vector database**

Expected volume is a few million vectors at most. HNSW in Postgres answers in single-digit
milliseconds there, keeps embeddings transactionally consistent with the rows they describe,
and makes user erasure one cascade instead of a two-system reconciliation.
*Reconsider at:* ~10M vectors, or when filtered-ANN recall degrades. The retrieval interface is
adapter-shaped so the swap touches one file.

---

**ADR-005 — Keep Firebase Auth as the identity provider**

Google sign-in and phone OTP already work, including reCAPTCHA and the returning-user path.
Rebuilding phone OTP is expensive and easy to get subtly wrong. The change is that the backend
now *verifies* the token instead of trusting a client-asserted email, and issues its own
session.
*Cost:* a dependency on Firebase and a second vendor alongside GCP (mild — same company).
*Reconsider if:* multi-tenant or enterprise SSO becomes a requirement.

---

**ADR-006 — Own session tokens rather than passing Firebase ID tokens through**

Firebase tokens are 1-hour, non-revocable-mid-life, and carry claims we do not control. Our own
15-minute access token plus a rotating refresh token gives immediate revocation, session
listing, family-level invalidation on reuse detection, and a role claim we own.
*Cost:* session table and rotation logic to maintain.

---

**ADR-007 — Python + FastAPI for the backend**

The AI-adjacent ecosystem — embeddings, rerankers, OCR, chunking, evaluation — is Python-first,
and the workload is I/O-bound where async FastAPI performs well. Pydantic gives one validation
layer across API, config and providers, and the generated OpenAPI keeps the TypeScript client
honest.
*Reconsider if:* the team is materially stronger in TypeScript — NestJS with the same
architecture is a legitimate substitute, paid for in the document pipeline.

---

**ADR-008 — Next.js for the frontend**

Routing conventions, first-class PWA support, streaming-friendly React, a public marketing and
legal surface from the same codebase, and the largest component ecosystem for the modal-heavy
UI this app has.
*Reconsider if:* the bundle budget becomes critical — a Vite SPA is meaningfully lighter and
otherwise adequate.

---

**ADR-009 — SSE for streaming, not WebSockets**

Traffic is one-directional. SSE passes proxies and Cloud Run without special handling,
reconnects natively, and works with `Last-Event-ID` resume backed by a Redis stream. WebSockets
add sticky-session and heartbeat concerns for no benefit here.
*Reconsider if:* real-time collaborative editing or duplex voice arrives.

---

**ADR-010 — All personal data moves out of the bundle into owner-scoped rows**

This is the central defect of the current system and the reason the rewrite is warranted, not
merely nice. Profiles, backgrounds, family context and follow-ups become `profiles` and
`relationships` rows readable only by their owner, with RLS underneath application scoping.
*Cost:* a migration that requires talking to 19 people about consent.

---

**ADR-011 — Retrieved memory, not concatenated memory**

Today every stored line is pasted into the system prompt. That grows linearly, dilutes
attention, and cannot express contradiction or decay. Replace with extract → dedupe → score →
retrieve top-k → decay, all user-visible and user-editable.
*Cost:* an embedding pipeline and a retrieval-quality metric to maintain.
*Benefit:* bounded cost, better recall, and a memory the user can actually correct.

---

**ADR-012 — Every provider behind an adapter; no SDK imported outside `providers/`**

The current backend is coupled to one model's payload shape, visible in the client's
`contents`/`candidates` handling. An interface plus a fallback per capability makes model
choice, cost routing and A/B testing configuration rather than refactoring.
*Cost:* a thin abstraction and the discipline to keep it thin — the adapter exposes the subset
we use, not every provider feature.

---

**ADR-013 — The system prompt is versioned data, not code**

`prompt_versions` rows with cohorts, activation and rollback, evaluated against a golden set
before promotion. Bella's persona is the product; changing it should be observable, reversible
and testable — not a 315 KB file diff.

---

**ADR-014 — Region `asia-south1` with a global edge**

Most users and the existing backend are in India, and keeping Indian personal data in-country
simplifies DPDP posture. Cloudflare in front gives US and UK family members edge termination
without a multi-region database.
*Reconsider if:* the user base tilts substantially to North America.

---

**ADR-015 — Adults only**

Google's Gemini API terms (effective 23 March 2026) require users to be 18 or over, and do not
allow a service that people under 18 are likely to use. They make no exception for family use. The
old app has refused under-18s since November 2026, and the new one does the same.
*Cost:* the children in the family cannot have their own Bella.
*Reconsider if:* another provider, whose terms allow children, writes every reply. Guardian consent
would then have to be built.

---

**ADR-016 — Deleting an account is immediate**

The first design had a request, seven days to change one's mind, and a nightly job. The app has no
background jobs yet, and the old app has deleted accounts at once since October 2026. So one
database statement removes the person and everything that belongs to them. The dialog offers a
download first and asks for a tick.
*Cost:* a mistake cannot be undone, and somebody at an unlocked phone can delete the account.
*Reconsider if:* background jobs exist, or somebody loses an account by accident.

---

**ADR-017 — The new app looks like the old one**

For one day in December 2026 the web app had the layout most chat apps share. It no longer looked
like Bella, so the original came back: the opening screen, the white sidebar, the top bar with its
cells, the navy and gold bubbles and the large message box. Text is larger than in the old app, and
colours have to pass the contrast test.
*Cost:* the top bar takes more room than a plain title would.
*Still missing:* the converter, the Workshop, attachments, emoji, recording and
voice. Each returns together with the feature behind it.

---

**ADR-018 — All of a person's memories go into the prompt, up to 100**

ADR-011 wants the relevant ones picked by embedding. A hundred short lines cost little to send, none
is missed, and no second model is needed. After each reply the model proposes what to add, correct
or forget. The code then refuses to store anything marked private, or to forget anything, unless the
person asked. A correction overwrites the old line and forgetting deletes it, so My Memory shows
everything there is.
*Cost:* one more model call per message, and no record of what a memory used to say. Whether a fact
is private is still the model's judgement.
*Reconsider if:* somebody needs more than 100, or the extra calls show up in the bill.

---

**ADR-019 — Weather and air quality come from Open-Meteo, through the API**

The old app gets current conditions from OpenWeather, which needs a key, and hours and days from
Open-Meteo, which does not. The new one uses Open-Meteo for everything, so it works on any computer
without an account. OpenStreetMap's Nominatim names the place. The API asks both, so neither learns
who is asking, and one answer serves everybody in the same place. Positions are rounded to about a
kilometre in the browser. They are not stored with the account.
Air quality is judged by particles alone, PM2.5 and PM10, on the five levels the old app uses.
Open-Meteo's own index counts ozone too. In December 2026 that made it two or more levels worse
than the particles in a third of Mumbai's daytime hours, with peaks that are hard to believe.
*Cost:* Open-Meteo does not report haze, so a day the old app calls hazy can show as clear. For air
in India it has only the worldwide Copernicus model, whose squares are about 45 km wide, and a day
with high ozone and few particles looks better than it is. Its
[free service](https://open-meteo.com/en/terms) allows no commercial use and fewer than 10,000
requests a day. [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) allows one
request a second for the whole app, and no suggestions while somebody types. Both must be credited
where their data is shown, and so must Copernicus.
*Reconsider if:* Bella starts to charge or show adverts, which needs a paid Open-Meteo plan, or has
so many users that place names need another source.

---

**ADR-020 — One rented server instead of Google Cloud**

The plan was Cloud Run, Cloud SQL, Memorystore and Terraform, for $200 to $500 a month. Bella is for
about twenty people, and nobody is paid to look after her. She runs on one Contabo server with Docker
Compose, where the cost is fixed and one script does everything. The containers are the same either
way, so moving to a cloud later changes the setup and not the code.
*Cost:* when the server is down, Bella is down. Updates, the restore and the watching are our own
work, and there is no alerting yet. Backups are on the server itself until there is a second place for
them. The server is in Europe, so people in India wait a little longer, and their data leaves the
country.
*Reconsider if:* an outage of a few hours becomes a real problem, one server gets too small, or the
data has to stay in India.

---

## Open questions for the owner

1. **Who owns this going forward?** The stack in [03](03-tech-stack.md) assumes at least one
   person comfortable with Python, TypeScript, SQL and GCP. If that is not the case, say so
   now — Supabase + Next.js is a smaller surface with real trade-offs, and it is better to
   choose it deliberately than to arrive there after a stalled migration.

2. **Is this staying a 19-person family app, or opening up?** The answer changes the calculus on
   HA, multi-region, cost ceilings and compliance depth. The architecture supports both; the
   spend does not need to.

3. **The git history.** Personal and medical details are in 174 public commits. Private
   repository, or history rewrite? Either way the 19 people should be told. This needs a
   decision before anything else ships.

4. **Consent for the biographies.** Health, bereavement and children's details are currently
   held without a consent record. Migrating them requires a conversation with each person.
   Who has it, and when?

5. **Backups outside the server.** Where may copies of everybody's conversations be kept? Until
   there is an answer, losing the server means losing them ([07 §6](07-infra-devops.md#6-reliability)).
