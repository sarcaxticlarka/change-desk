# Project Change Desk

A multi-tenant web app for real-estate developers that turns a revised project brief into reviewed, approved and
announced changes.

1. **Design** uploads a new version of a project brief (TXT / text-based PDF), or types the changes directly.
2. **AI** compares it with the previous version and lists every change: old value, new value, verbatim evidence from
   both versions, affected departments, a suggested action, and the fields that did **not** change.
3. An authorised **Reviewer** approves or rejects each change with a comment. Every decision is kept.
4. Only approved changes become current. **Marketing** and **Sales** see them in a feed and get in-app alerts for
   their department.

Two fictional organisations, **Alpha** and **Beta**, run on one codebase and can never see each other's data.
A new organisation is one JSON file, not a code change.

| | |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, React Router (`apps/web`) |
| Backend | Node.js 20+, Express 5, TypeScript, Prisma, zod (`apps/api`) |
| Database | PostgreSQL (Neon) in production · SQLite or Neon for local development (same schema, migrations for both) |
| AI | Any OpenAI-compatible Chat Completions API (Groq, OpenAI, Azure OpenAI) — called from the server only |
| Tests | Vitest + Supertest (41 tests) and a 50-check end-to-end audit script |
| Deploy | One Docker image on Render (the API also serves the web app) + Neon PostgreSQL — `render.yaml` included |

**Docs:** [High-level design](docs/01-HLD.md) · [Low-level design](docs/02-LLD.md) · [Security](docs/03-SECURITY.md) ·
[Demo script](docs/04-DEMO-SCRIPT.md) · [QA audit](docs/05-QA-AUDIT.md) ·
[Organisation config](config/organizations/organization.schema.md)

---

## Contents

1. [Features](#features)
2. [Architecture](#architecture)
3. [Run it locally](#run-it-locally)
4. [Test accounts](#test-accounts)
5. [Deploy to the cloud (Render + Neon)](#deploy-to-the-cloud-render--neon)
6. [Environment variables](#environment-variables)
7. [Tests](#tests)
8. [Project structure](#project-structure)
9. [Onboarding a new organisation](#onboarding-a-new-organisation)
10. [Failure handling](#failure-handling)
11. [AI usage and cost](#ai-usage-and-cost)
12. [Known limitations](#known-limitations)
13. [AI assistance and third-party code](#ai-assistance-and-third-party-code)

---

## Features

**Documents and versions**
- Upload `.txt` or text-based `.pdf` (≤ 2 MB). Empty, binary, scanned, oversized and duplicate files are rejected with
  a clear message.
- **Write or edit** mode for teams without a file: edit the latest version in the browser and save it as a new version.
- Every version is immutable and stores its number, uploader, timestamp, size and content hash. Nothing is overwritten.

**AI comparison**
- Structured output validated with a strict schema; malformed output is rejected, never half-saved.
- **Hallucination guard:** every quote and value is searched for in the real documents. Anything not found is marked
  *Unverified*, downgraded to low confidence, and a reviewer must write a reason to approve it.
- Department impacts the AI inferred (rather than read in the text) are labelled *AI-inferred*.
- Unchanged fields (e.g. apartment mix) are reported only if the same quote appears in both versions.
- Runs in the background; a timeout or provider error leaves the comparison *Failed* with a **Retry** button.

**Review and alerts**
- Pending-review screen with filters; approve or reject with a comment; full decision history.
- Approvals are atomic and race-safe: two reviewers clicking at once cannot approve twice.
- Approval updates the project's current values and creates alerts for exactly the affected departments.
- Marketing and Sales see an approved-change feed and their own alerts (with mark-as-read).

**Security and multi-tenancy**
- Every query is scoped to the signed-in user's organisation; another tenant's ids return *Not found*.
- Role permissions are enforced on the server for every request; denials are written to an audit log.
- httpOnly, SameSite=Strict session cookie backed by a server-side session that logout revokes.
- Rate limits on login, sign-up and AI calls; per-organisation daily AI limit.
- API keys live only in server environment variables.

**Product**
- Landing page, sign-in, and sign-up (join a team with an invite code and pick a role, or create a new workspace).
- Dashboard with counts, approval pipeline, 7-day activity and AI usage.
- Per-organisation branding, departments and approval rules from config.
- Organisation page with a "Who can do what" table generated from the server's own permission map.

## Architecture

```
            Browser (React SPA)
                  │  same origin, httpOnly session cookie
                  ▼
 ┌──────────────── Express API ───────────────────────────────────────────┐
 │ authenticate (session) → requirePermission(role) → service(ctx.orgId)  │
 │                                                                         │
 │  documents ── text extraction, versioning                               │
 │  comparisons ── background job ──▶ OpenAI-compatible LLM (Groq)         │
 │                   parse (zod) → verify evidence → ChangeItems           │
 │  changes ── decision (one transaction):                                 │
 │             history + current values + department alerts + audit        │
 └───────────────────────────────┬─────────────────────────────────────────┘
                                 ▼ Prisma
                 PostgreSQL on Neon (prod) / SQLite (dev)
```

Main tables: `Organization`, `User`, `Session`, `Project`, `DocumentVersion`, `Comparison`, `ChangeItem`,
`ReviewDecision`, `ProjectFact` (current approved values), `Alert`, `AlertRead`, `AuditLog`.
Schema: [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma) ·
Migrations: [`apps/api/prisma/migrations/`](apps/api/prisma/migrations/) · Full design: [HLD](docs/01-HLD.md), [LLD](docs/02-LLD.md).

### Roles

| Action | Designer | Reviewer | Marketing | Sales | Admin |
| --- | :-: | :-: | :-: | :-: | :-: |
| Upload or type a new version | ✔ | | | | ✔ |
| Run AI comparison | ✔ | ✔ | | | ✔ |
| See pending changes | ✔ | ✔ | | | ✔ |
| Approve / reject | | ✔ | | | ✔ |
| Approved-change feed | ✔ | ✔ | ✔ | ✔ | ✔ |
| Alerts | own dept | all | own dept | own dept | all |
| Audit log, invite code | | ✔ | | | ✔ |

Source of truth: [`apps/api/src/domain/rbac.ts`](apps/api/src/domain/rbac.ts).

## Run it locally

Requires **Node.js 20+** and npm.

```bash
git clone https://github.com/sarcaxticlarka/change-desk.git
cd change-desk
cp .env.example apps/api/.env
```

Edit `apps/api/.env`:

```bash
JWT_SECRET=<long random string>        # node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
AI_API_KEY=<your Groq key>
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=openai/gpt-oss-120b
SEED_DEFAULT_PASSWORD=<password for the test accounts, min 8 chars>
```

Then:

```bash
npm run setup     # install, create the SQLite database, seed Alpha + Beta
npm run dev       # web on http://localhost:5173, API on http://localhost:4000
```

Both apps reload on save. Useful commands:

| Command | What it does |
| --- | --- |
| `npm run db:reset -w apps/api` | Delete the local database and start fresh (new invite codes) |
| `npm run seed -w apps/api` | Add missing orgs/users/projects from config (never deletes data) |
| `npm test` | Run the automated tests |
| `npm run typecheck` | Type-check API and web |
| `npm run build` | Production build of both apps |

Sample briefs to upload are in [`sample-data/`](sample-data/).

### Production-like run with Docker

```bash
cp .env.example .env      # fill JWT_SECRET, AI_API_KEY, AI_BASE_URL, AI_MODEL, SEED_DEFAULT_PASSWORD
docker compose up --build -d
docker compose exec app npm run seed:prod
open http://localhost:8080
```

## Test accounts

All accounts use one password: the value of `SEED_DEFAULT_PASSWORD` (never committed — share it separately).
The login page lists them with a one-click **Log in** button locally (`DEMO_MODE=true`) and on the demo deployment
(`PUBLIC_TEST_ACCOUNTS=true` in `render.yaml`). Without either flag the list is hidden.

**Try the workflow:** sign in as Alpha Designer → open Cedar Heights → upload `sample-data/alpha-project-a-v1.txt`,
then `alpha-project-a-v2.txt` (or type the changes in **Write or edit**) → **Compare latest versions with AI** →
sign in as Alpha Reviewer → **Pending review** → approve/reject → sign in as Alpha Marketing or Sales → **Alerts**.
A comparison always needs two versions of the same project.

| Account | Email | Role |
| --- | --- | --- |
| Alpha Designer | designer@alpha.example | DESIGNER |
| Alpha Reviewer | reviewer@alpha.example | REVIEWER |
| Alpha Marketing | marketing@alpha.example | MARKETING |
| Alpha Sales | sales@alpha.example | SALES |
| Alpha Admin | admin@alpha.example | ADMIN |
| Beta Reviewer | reviewer@beta.example | REVIEWER |
| Beta Designer | designer@beta.example | DESIGNER |
| Beta Marketing | marketing@beta.example | MARKETING |

Accounts come from [`config/organizations/`](config/organizations/).

## Deploy to the cloud (Render + Neon)

The app runs as one Docker web service on [Render](https://render.com) (the API also serves the web app, so there is
no CORS to configure) and stores its data in a [Neon](https://neon.tech) PostgreSQL database. The Render Blueprint
([`render.yaml`](render.yaml)) describes the service.

### 1. Create the database on Neon

1. Sign in at [console.neon.tech](https://console.neon.tech) and click **New Project** (region: **AWS US East 2 (Ohio)**,
   which matches `region: ohio` in `render.yaml`).
2. Click **Connect**, choose the `neondb` database and turn **Connection pooling off**.
3. Copy the connection string and adjust it:
   - the host must **not** contain `-pooler` (migrations need a direct connection),
   - remove `&channel_binding=require` if present,
   - add `&connect_timeout=15` (Neon's free plan pauses when idle; this gives it time to wake up).

   ```
   postgresql://USER:PASSWORD@ep-xxxx.us-east-2.aws.neon.tech/neondb?sslmode=require&connect_timeout=15
   ```

You don't create any tables: the app applies its migrations on every start.

### 2. Create the web service on Render

1. Sign in at [render.com](https://render.com) with GitHub.
2. **New → Blueprint**, pick this repository and click **Apply**.
3. Enter the three secret values when asked (or later under the service's **Environment** tab):
   - `DATABASE_URL` — the Neon connection string from step 1
   - `AI_API_KEY` — your Groq API key
   - `SEED_DEFAULT_PASSWORD` — the password for the test accounts (min 8 characters)

   `JWT_SECRET` (auto-generated), `AI_BASE_URL`, `AI_MODEL` and `SEED_ON_BOOT=true` come from the blueprint.
4. Wait for the first deploy (≈ 5–10 minutes). On every start the container:
   1. applies database migrations (`prisma migrate deploy`),
   2. seeds Alpha and Beta if `SEED_ON_BOOT=true` (adds what is missing, never deletes data),
   3. starts the server.

   The logs should show `migrations` / `seeded Alpha Developments` / `API listening`.
5. Open `https://<your-service>.onrender.com/api/health` — it should return
   `{"status":"ok","db":"ok","ai":"configured"}` — then sign in with a test account.

### Notes

- **Free plans:** the Render service sleeps after ~15 minutes idle (first request then takes ~30–60 s) and the Neon
  database pauses after a few idle minutes (wakes in about a second). Open the app a few minutes before a demo.
- **Updates:** every push to `main` redeploys automatically; new migrations are applied on start.
- **Local development against Neon:** put the same `DATABASE_URL` in `apps/api/.env` with `DB_PROVIDER=postgresql`,
  then run `npm run db:setup -w apps/api && npm run seed -w apps/api`. `npm test` always uses its own throwaway SQLite
  file and switches the Prisma client back to your `.env` provider when it finishes.
- **Invite codes** for sign-up are shown to Reviewers/Admins on the **Organisation** page.
- **Other clouds:** the same image runs on AWS App Runner/ECS, Azure Container Apps or Google Cloud Run, with Neon or
  any managed PostgreSQL. Set the same environment variables; the Dockerfile already uses `npm run start:prod`.
- **Separate frontend host (e.g. Vercel):** not needed. If you do split them, proxy `/api/*` to the backend with a
  rewrite so the browser stays on one origin — the session cookie is `SameSite=Strict`.

## Environment variables

Set in `apps/api/.env` locally, or in the host's secret store in production. The app refuses to start if a required
variable is missing or invalid.

| Name | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | | `development` / `test` / `production` |
| `PORT` | | API port (default 4000; Docker 8080) |
| `CORS_ORIGINS` | | Allowed browser origins in development (Vite dev server) |
| `DB_PROVIDER` | ✔ | `sqlite` or `postgresql` |
| `DATABASE_URL` | ✔ | `file:../dev.db` or a PostgreSQL connection string (Neon: direct, non-pooled) |
| `JWT_SECRET` | ✔ | ≥ 32 characters; signs the session cookie |
| `SESSION_TTL_HOURS` | | Session lifetime (default 8) |
| `AI_API_KEY` | ✔ for AI | Provider key — server-side only |
| `AI_BASE_URL` | | e.g. `https://api.groq.com/openai/v1` |
| `AI_MODEL` | | e.g. `openai/gpt-oss-120b` |
| `AI_TIMEOUT_MS` / `AI_MAX_RETRIES` | | default 30000 / 1 |
| `AI_MAX_INPUT_CHARS` | | Max characters per document sent to the AI (cost guard) |
| `SEED_DEFAULT_PASSWORD` | ✔ to seed | Password for seeded test accounts |
| `SEED_ON_BOOT` | | `true` seeds on every production start (idempotent) |
| `DEMO_MODE` | | Local only: test accounts + invite codes on the login/sign-up pages; refused in production |
| `PUBLIC_TEST_ACCOUNTS` | | `true` lists the fictional test accounts and their password on the login page in a demo deployment (invite codes stay hidden). Remove for real use. |

## Tests

```bash
npm test             # 41 automated tests, isolated test database, fake AI — no key or network needed
npm run typecheck
```

| File | Covers |
| --- | --- |
| `apps/api/tests/access-control.test.ts` | Tenant isolation, role permissions, sessions and logout |
| `apps/api/tests/ai-parsing.test.ts` | AI output parsing, hallucination guard, unchanged fields |
| `apps/api/tests/workflow.test.ts` | Upload → AI → approve → alerts, timeout + retry, double approval, invalid files |
| `apps/api/tests/typed-version.test.ts` | Versions typed in the browser |
| `apps/api/tests/signup.test.ts` | Self-service sign-up and invite codes |

**End-to-end audit** against the running app with the real AI (50 checks):

```bash
npm run db:reset -w apps/api
npm run dev                          # keep running in another terminal
npm run qa:audit -w apps/api
# restart the API, then:
npm run qa:persistence -w apps/api
```

Latest results: [docs/05-QA-AUDIT.md](docs/05-QA-AUDIT.md).

## Project structure

```
apps/
  api/
    prisma/            schema.prisma + migrations for PostgreSQL and SQLite
    src/
      ai/              prompt, response parser, evidence verification, provider client
      config/          environment validation
      domain/          roles & permissions, request context, org settings
      middleware/      authentication, permission guard, error handler
      modules/         auth, projects, documents, comparisons, changes, alerts, audit, routes
      scripts/         seed and organisation onboarding
    scripts/           migrations, production entrypoint, QA audit
    tests/
  web/
    src/
      pages/           landing, login, signup, dashboard, project, comparison, review, feed, alerts, audit, settings
      components/      layout, cards, UI primitives
      auth/ lib/       session context, API client, hooks, types
      styles/          design tokens and page styles
config/organizations/  one JSON file per organisation (branding, departments, approval rules, users, projects)
docs/                  HLD, LLD, security, demo script, QA audit
sample-data/           the assessment's sample briefs and invalid files
```

## Onboarding a new organisation

```bash
cp config/organizations/beta.json config/organizations/gamma.json   # edit slug, name, branding, users, projects
npm run org:onboard -- config/organizations/gamma.json             # idempotent
```

Name, monogram, accent colour, departments, approval rules, sign-up roles and the daily AI limit all come from that
file, and the UI re-themes for that organisation. 100 organisations means 100 config files (or rows), not 100 codebases.

## Failure handling

- Invalid, empty, binary, oversized or duplicate files → clear 4xx error, nothing stored.
- AI timeout, provider error, invalid key, rate limit or malformed output → the comparison is kept as *Failed* with a
  reason and a **Retry** button; documents are never touched and nothing partial is saved.
- A restart during a comparison marks it retryable on the next boot.
- Concurrent approvals of the same change → one succeeds, the other gets *409 Conflict*.
- Health check at `/api/health` reports database and AI configuration status.

## AI usage and cost

- One call per comparison, temperature 0, JSON mode, strict schema validation.
- With the sample briefs on Groq `openai/gpt-oss-120b`: roughly 1,400 tokens and 1.5–2 s per comparison.
- At typical small-model prices that is **well under $0.001 per comparison** (about $1 per 1,000). Tokens are stored
  per comparison, so real spend can be calculated exactly.
- Guards: per-organisation daily limit, 6 AI requests per minute per user, input capped by `AI_MAX_INPUT_CHARS`,
  and comparing the same two versions again reuses the saved result.

## Known limitations

- AI jobs run inside the API process and rate limits are in memory — fine for one instance; use a queue and Redis to
  scale horizontally.
- No SSO, MFA or password reset.
- PDFs must contain text (no OCR for scanned files).
- Department routing is AI judgement and is labelled *AI-inferred* unless stated in the text.
- Organisation settings are edited in config files, not in the UI.

## AI assistance and third-party code

Built with help from an AI coding assistant (Claude). All application code is in this repository; third-party code is
limited to the open-source dependencies in the `package.json` files (Express, Prisma, zod, OpenAI SDK, React,
React Router, Vite, lucide-react, unpdf, pino, helmet, bcryptjs, jsonwebtoken, multer, vitest, supertest).
Photography is loaded from Unsplash.
