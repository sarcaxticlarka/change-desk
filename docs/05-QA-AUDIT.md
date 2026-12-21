# Pre-submission QA & security audit — Project Change Desk

**Date:** 21 Dec 2026 · **Environment:** local (`npm run dev`), SQLite, **real Groq AI** (`openai/gpt-oss-120b`) · **Method:** every check below was executed against the running HTTP API by [`apps/api/scripts/qa-audit.ts`](../apps/api/scripts/qa-audit.ts) using one cookie session per user (exactly what the browser does), with direct database reads to prove what was stored. Nothing is marked PASS without having been executed.

**Result: 50 PASS · 0 FAIL · 0 NOT TESTED** (end-to-end) and **41/41** automated unit/integration tests (`npm test`).
Cloud-only items in section 8 could not be executed locally and are listed in §5.

Re-run it yourself:

```bash
npm run db:reset -w apps/api      # the audit needs a clean Cedar Heights
npm run dev                       # API :4000 (keep running)
npm run qa:audit -w apps/api      # 48 checks, ~40 s, real AI
# restart the API (Ctrl+C, npm run dev), then:
npm run qa:persistence -w apps/api
```

How the hard cases were produced, not mocked away:
* **AI timeout** — the script starts a *second* API process on :4100 pointing at a local server that never answers (`AI_TIMEOUT_MS=2500`). The comparison FAILS with `AI_TIMEOUT`, then the **same comparison id** is retried on the main API and completes with real Groq.
* **Invalid AI output / invented change** — the same second process is pointed at a fake OpenAI-compatible endpoint that returns prose, then an invented "rooftop infinity pool" change plus an invented "unchanged" field.
* **Double approval** — Alpha Reviewer and Alpha Admin approve the same change in parallel (`Promise.all`).
* **PDF** — a real text-based PDF is built in the script and parsed by the server.

## 1. Feature-wise results

| # | Test | Where (file / endpoint / table) | Expected | Actual (from the run) | Result |
|---|---|---|---|---|---|
| 1.1 | Login with valid credentials works | POST /api/auth/login → GET /api/auth/me | 200 + session cookie, /me returns the user | login 200, me 200 designer@alpha.example | **PASS** |
| 1.2 | Invalid email/password shows an error | POST /api/auth/login | 401 with the same generic message for both | 401 "Invalid email or password" / 401 "Invalid email or password" | **PASS** |
| 1.3 | Unauthenticated user cannot access protected APIs | authenticate middleware (src/middleware/auth.ts) | 401 on every protected endpoint, incl. forged cookie | 401,401,401,401,401,401 forged:401 | **PASS** |
| 1.4 | Logout works and invalidates the session | POST /api/auth/logout → Session.revokedAt | cookie cleared AND the old token rejected server-side (401) | logout 200, me after 401, replayed old cookie 401, revoked rows 1 | **PASS** |
| 1.5 | Refreshing the page does not log the user out | GET /api/auth/me with the same cookie (what a reload does) | 200 again; cookie is httpOnly with a TTL | 200 | **PASS** |
| 2.1 | Designer can upload documents | POST /api/projects/:id/versions (document:upload) | 201 | 201 v1 | **PASS** |
| 2.2 | Designer cannot approve or reject | POST /api/changes/:id/decision (change:decide) | 403 / 403 | 403 / 403 | **PASS** |
| 2.3 | Reviewer can approve and reject changes | POST /api/changes/:id/decision | approve 200 and reject 200 | approve 200, reject 200 | **PASS** |
| 2.4 | Marketing can view approved changes relevant to Marketing | GET /api/changes, GET /api/alerts | approved feed visible; marketing alerts visible | feed 200 (2) | **PASS** |
| 2.5 | Marketing cannot approve or reject | POST /api/changes/:id/decision | 403 (Sales too) | marketing 403, sales 403 | **PASS** |
| 2.6 | Beta Reviewer cannot access Alpha data | org-scoped queries (where orgId = ctx.orgId) | 404 on every Alpha id; filtered list empty | 404, 404, 404, 404, 404, [0], 404 | **PASS** |
| 3.1 | Designer can upload TXT documents | POST /api/projects/:id/versions, text-extractor.ts | 201, versionNumber 1 | 201, v1, text/plain | **PASS** |
| 3.2 | Designer can upload text-based PDF documents | POST /api/projects/:id/versions → unpdf extraction | 201 and the extracted text is stored | 201, stored text: "Project: Maple Court (fictional). Entrance facade: brick. Cl…" | **PASS** |
| 3.3 | Empty and unsupported files are rejected | POST /api/projects/:id/versions (multer filter + text-extractor.ts) | 4xx for empty, whitespace, PNG, binary .txt, .exe, fake PDF, >2 MB; nothing stored; server still up | 400,400,400,400,400,400,400; versions stored: 1 | **PASS** |
| 3.4 | Uploading V2 creates a new version instead of overwriting V1 | DocumentVersion @@unique([projectId, versionNumber]) | v1 unchanged, v2 added; identical re-upload rejected (409) | duplicate 409; v2 201; rows: v1:alpha-project-a-v1.txt, v2:alpha-project-a-v2.txt; v1 text intact: true | **PASS** |
| 3.5 | Version number, uploader and timestamp are stored | DocumentVersion.versionNumber/uploadedById/createdAt; GET /api/projects/:id/versions | all three set and returned by the API | v2, designer@alpha.example, 2026-12-21T08:23:45.278Z, hash 1c48f372…; API list 200 (2 items) | **PASS** |
| 3.6 | Failed AI processing does not delete the uploaded document | DocumentVersion rows after FAILED comparison | 2 versions remain | 2 versions | **PASS** |
| 3.7 | User can retry comparison without uploading again | POST /api/comparisons/:id/retry | same comparison id → COMPLETED with the real AI | retry 202, status COMPLETED, attempts 2, model openai/gpt-oss-120b, 1950 ms | **PASS** |
| 4.1 | Cedar V1 and V2 produce the three expected changes | GET /api/comparisons/cmxx0d6yp0005j1p6404xlinq | exactly: limestone→terracotta, 1,200→1,350 sqm, 15→22 March 2027 | 3 changes: Entrance facade: limestone → terracotta \| Clubhouse area: 1,200 sqm → 1,350 sqm \| Sales gallery opening: 15 March 2027 → 22 March 2027 | **PASS** |
| 4.2 | AI correctly identifies unchanged apartment mix | Comparison.unchanged (verifyUnchanged in ai/evidence.ts) | apartment mix listed as unchanged, not as a change | unchanged: Apartment mix = 2 and 3 BHK ("Apartment mix: 2 and 3 BHK."); listed as change: false | **PASS** |
| 4.3 | Each change includes old value and new value | ChangeItem.oldValue/newValue | non-empty on all 3 | true/true, true/true, true/true | **PASS** |
| 4.4 | Each change includes evidence from both documents | ChangeItem.evidenceOld/evidenceNew + verification | quotes from both versions, all VERIFIED | VERIFIED, VERIFIED, VERIFIED | **PASS** |
| 4.5 | AI suggests affected departments and an action | ChangeItem.impacts / suggestedAction | ≥1 department and an action on each | Entrance facade: [DESIGN*] "Revise design specifications to use terracotta for the entrance facade." \| Clubhouse area: [DESIGN*] "Update clubhouse layout drawings to reflect the larger area." \| Sales gallery opening: [MARKETING*,SALES*] "Adjust marketing cal | **PASS** |
| 4.6 | AI confidence and status are stored | ChangeItem.confidence / status / verification (DB) | confidence set, status PENDING | HIGH/PENDING/VERIFIED, HIGH/PENDING/VERIFIED, HIGH/PENDING/VERIFIED | **PASS** |
| 4.7 | AI cannot invent changes unsupported by evidence | ai/evidence.ts verifyEvidence + verifyUnchanged; approval setting requireCommentForUnverified | invented change → UNVERIFIED + LOW and cannot be approved without a written reason; invented 'unchanged' dropped | COMPLETED; "Swimming pool" UNVERIFIED/LOW — Possible AI hallucination: old-version quote not found in previous document; new-version quote not found in revised document; old value not found in previous document; new value not found in revised document.; approv | **PASS** |
| 4.8 | AI timeout is handled without losing documents | comparisons.service.ts processComparison → catch → FAILED | comparison FAILED with AI_TIMEOUT, both versions still stored, API still healthy | status FAILED, code AI_TIMEOUT, "The AI provider did not respond within 3s", versions kept 2, main API health 200 | **PASS** |
| 5.1 | New AI changes appear in Pending Review | GET /api/changes?status=PENDING | the 3 new changes | 200, 3 pending | **PASS** |
| 5.2 | Reviewer can approve a change | POST /api/changes/:id/decision | 200, status APPROVED, project fact updated | 200; fact: terracotta | **PASS** |
| 5.3 | Reviewer can reject a change with a comment | POST /api/changes/:id/decision + org approval settings | reject without comment → 400; with comment → 200 REJECTED | 400 / 200 REJECTED | **PASS** |
| 5.4 | Decision history stores reviewer, decision, comment and time | ReviewDecision table | 3 rows with reviewer, decision, comment, createdAt | reviewer@alpha.example:APPROVED:"Facade confirmed":08:23:58 \| reviewer@alpha.example:REJECTED:"Area not signed off by structural team":08:23:58 \| reviewer@alpha.example:APPROVED:"":08:23:58 | **PASS** |
| 5.5 | Only approved changes appear in the approved feed | GET /api/changes (feed) as Marketing; ?status=APPROVED as Reviewer | facade + gallery only | marketing feed: [Sales gallery opening, Entrance facade]; reviewer approved: 2 | **PASS** |
| 5.6 | Rejected and pending never appear in the feed | same | clubhouse (rejected) absent | clubhouse in feed: false | **PASS** |
| 5.7 | Two reviewers cannot approve the same change twice | decideChange: updateMany WHERE status='PENDING' inside a transaction | one 200, one 409; one decision row; alerts created once | 200/409; decisions 1; alerts 1 (impacts 1) | **PASS** |
| 6.1 | Approval creates an in-app notification | changes.service.ts decideChange → alert.createMany | one alert per affected department of each approved change | 3 alerts: Entrance facade→DESIGN, Sales gallery opening→MARKETING, Sales gallery opening→SALES; all match AI impacts: true | **PASS** |
| 6.2 | Rejection does not create a notification | Alert where changeItemId = rejected change | 0 | 0 | **PASS** |
| 6.3 | Marketing receives relevant Marketing notifications | GET /api/alerts as Marketing (visibleTo: department) | 1 MARKETING alerts, nothing else | 1: MARKETING | **PASS** |
| 6.4 | Sales receives relevant Sales notifications | GET /api/alerts as Sales | 1 SALES alerts, nothing else | 1: SALES | **PASS** |
| 6.5 | Both departments notified when applicable | Alert rows per change | a change impacting Marketing AND Sales alerts both | Sales gallery opening: MARKETING, SALES | **PASS** |
| 6.6 | Notifications belong to the correct organisation | Alert.orgId + visibleTo(ctx) | Beta users see 0 Alpha alerts | beta reviewer 0, beta marketing 0; alpha alerts in DB with wrong org: 0 | **PASS** |
| 6.7 | Mark-as-read works | POST /api/alerts/:id/read, AlertRead table | unread count drops by 1; other dept/org cannot mark it (404) | unread {"count":1} → {"count":0}; mark 200; beta 404; sales 404 | **PASS** |
| 7.1 | Alpha users only see Alpha projects/documents | GET /api/projects | only Cedar Heights | Cedar Heights | **PASS** |
| 7.2 | Beta users only see Beta projects/documents (and Alpha can't touch Beta) | GET /api/projects as Beta; Alpha → Beta ids | Beta sees only Maple Court; Alpha gets 404 on Beta's project, upload and typed version | beta sees: Maple Court; alpha→beta: 404,404,404 | **PASS** |
| 7.3 | Changing an organisation ID in a request does not expose another tenant | orgId always taken from the session, never from the request | Beta never receives Alpha rows; comparing Alpha versions from a Beta project fails | changes?orgId=alpha → 1 rows, of which Alpha: 0 (Maple Court:Swimming pool); projects?orgId=alpha → Maple Court; compare with Alpha version ids → 404 | **PASS** |
| 7.4 | Beta Reviewer cannot approve an Alpha change via API | decideChange: findFirst where {id, orgId: ctx.orgId} | 404 (not even existence revealed), change still PENDING | 404, now PENDING | **PASS** |
| 7.5 | Marketing cannot access pending changes via direct API | changes.service.ts listChanges/getChange; routes.ts GET /comparisons/:id | 403/403/404, list shows only APPROVED, no document text, comparison shows 0 pending | ?status=PENDING 403, REJECTED 403, GET pending change 404, /changes → 0 items, versions 403, raw version 403, comparison: 0 changes, doc text length 0 | **PASS** |
| 7.6 | Backend validates permissions, not just frontend buttons | requirePermission() on every route; denials audited | all the direct API calls above were refused by the server; denials logged | 6 access.denied audit rows | **PASS** |
| 8.3 | Uploaded document versions persist after backend restart | GET /api/projects/:id/versions after restarting the API process | 2 versions | 200, 2 versions | **PASS** |
| 8.4 | Changes and approval history persist after restart/refresh | GET /api/comparisons/:id, ReviewDecision, Alert | 3 decisions, 3 alerts, rejected change keeps its comment | 200; clubhouse REJECTED "Area not signed off by structural team"; alerts 3 | **PASS** |
| 10.b | Invalid AI response is handled without losing data | change-summary.ts parseComparison → AI_INVALID_RESPONSE | FAILED, 0 changes stored, versions kept, retryable | typed v2 201; FAILED AI_INVALID_RESPONSE; changes stored 0; maple versions 3 | **PASS** |
| 10.d | A decided change cannot be re-decided | decideChange conditional update | 409 on approving an already-rejected change | 409 | **PASS** |

## 2. Security findings

| Severity | Finding | Status |
|---|---|---|
| **High** | `GET /api/comparisons/:id` returned the **full text of both document versions** to Marketing/Sales (`project:read`). The text contains values that are not approved yet, so the "Marketing only sees approved changes" rule could be bypassed with one API call. | **Fixed** — `routes.ts` blanks `content` unless the role has `document:read`. Regression test: *Marketing never receives raw document text*. Audit 7.5 re-run: PASS. |
| **Medium** | **Logout did not invalidate the session.** It only cleared the cookie; a copied cookie stayed valid for the full JWT lifetime (12 h). | **Fixed** — new `Session` table; the JWT carries the session id (`jti`), every request checks it, logout sets `revokedAt`. Per-session, so one tester logging out does not log out others on a shared demo account. Tests: *logout revokes the session…*, *a validly signed token without a session row is rejected*. Audit 1.4: PASS. |
| Info | Tenant isolation: every query is scoped by `orgId` from the session; `orgId` sent in query/body is ignored; cross-tenant ids return **404** (no existence leak). | Verified (2.6, 7.1–7.4, 6.6, 6.7). |
| Info | Permissions enforced by `requirePermission()` on every route; denials are written to the audit log. | Verified (2.2, 2.5, 7.5, 7.6). |
| Info | Secrets: web bundle contains no key, env names or Groq host; `apps/api/.env` is git-ignored; no committable file contains a `gsk_` key or the demo password. | Verified (§ 5 commands). |
| Low (accepted) | Login rate limit (20 / 15 min / IP) and AI limit (6 / min / user) are **in-memory**, i.e. per instance. | Documented; use a shared store (Redis) when running >1 instance. |
| Low (accepted) | Demo mode exposes the shared test password on the login page. | By design for the assessment; the server **refuses to boot** with `DEMO_MODE=true` in production and the Docker image sets `DEMO_MODE=false`. |
| Action for you | The Groq key was shared in chat. | **Rotate it** before submitting. |

## 3. Missing or incomplete features (found and resolved)

| Item | Before | Now |
|---|---|---|
| Unchanged fields (checklist 4.2) | Not implemented — the AI only returned changes. | Prompt v2 asks for `unchanged[]`; the server keeps an entry **only if its quote appears in both versions and the field was not changed** (`verifyUnchanged`), stores it on `Comparison.unchanged`, and the comparison page shows an **Unchanged** card. Real run: *Apartment mix = 2 and 3 BHK*. |

Still not built (out of scope for the brief): email/WhatsApp notifications, SSO, per-org custom roles, OCR for scanned PDFs.

## 4. Bugs fixed during the audit

1. **Pending values leaked through `GET /comparisons/:id`** (above) — `apps/api/src/modules/routes.ts`.
2. **Logout did not revoke the session** — `prisma/schema.prisma` (`Session`), `src/middleware/auth.ts` (`issueSession`, `endSession`, `authenticate`), `src/modules/auth/auth.routes.ts`.
3. **Unchanged fields missing** — `src/ai/prompt.ts` (v2), `src/ai/change-summary.ts` (`parseComparison`), `src/ai/evidence.ts` (`verifyUnchanged`), `comparisons.service.ts`, `apps/web/src/pages/ComparisonPage.tsx`.

The initial migration (`prisma/migrations/{sqlite,postgresql}/20261221000000_init`) was regenerated to include `Session` and `Comparison.unchanged`. This is safe only because nothing has been deployed yet; after the first deploy, schema changes must be new migrations.
New tests: 5 (41 total, all passing). `npm run typecheck` clean.

## 5. Tests that could not be executed here, and why

| Checklist item | Why not | What was done instead / how to verify |
|---|---|---|
| 8.2 Migrations run on production | No cloud deployment yet. | **Partly verified since:** the PostgreSQL migration was applied to the Neon database (`All migrations have been successfully applied`), seeding worked and the app ran against Neon (health `db: ok`, login, project list). Still to confirm on the first Render deploy. |
| 8.5 Frontend on Vercel works with Render backend | This project deploys as **one** Render service (API serves the built web app on the same origin). No Vercel project exists. | See §6 — a split deploy needs a proxy rewrite, otherwise login breaks. |
| 8.6 Production API URL, CORS, env vars | Not deployed. | `render.yaml` lists every variable; `env.ts` validates them at boot and refuses to start on bad config. |
| 8.1 Tables/relations on PostgreSQL | Audit ran on SQLite. | Tables and relations created on Neon PostgreSQL by the same migration (see 8.2). |
| Docker image build | Docker Desktop not running. | Run `docker compose up --build` once before the demo. |

## 6. Production deployment issues

1. **Not deployed.** The brief requires a working cloud URL. `render.yaml` + `Dockerfile` are ready: create a Neon database, connect the repo on Render, set `DATABASE_URL` (Neon), `AI_API_KEY` and `SEED_DEFAULT_PASSWORD`, and keep `SEED_ON_BOOT=true` (already in `render.yaml`) so the demo accounts are created on first boot — the free plan has no shell.
2. **Vercel + Render split (if you choose it):** the session cookie is `SameSite=Strict` and CORS is only open to the Vite dev server, so a Vercel page calling `https://…onrender.com` directly will **not** stay logged in. Either keep the single Render service (recommended), or add a Vercel rewrite `/api/:path* → https://<render-app>/api/:path*` so the browser stays same-origin.
3. **Render free tier:** the web service sleeps after ~15 min idle (first request ~30–60 s) and the Neon free database pauses when idle (wakes in about a second). Open the app a few minutes before the live demo.
4. **Single-instance assumptions:** AI jobs run in-process and `recoverInterruptedComparisons()` marks *all* PROCESSING jobs FAILED at boot; rate limits are in-memory. Fine for one instance; for horizontal scaling move jobs to a queue (e.g. BullMQ/SQS) and limits to Redis.
5. **Session table** grows by one row per login; add a nightly cleanup of expired rows before real traffic.
6. **Rotate the Groq key** and set it only in the Render dashboard.

## 7. Final submission recommendation

**Application: READY** — all 50 executable checks pass against the real AI, the two security bugs and the missing "unchanged" feature found by this audit are fixed and covered by tests.

**Submission as a whole: NOT READY until** you (1) deploy to Render and run the 5 cloud checks in §5 against the live URL, (2) rotate the Groq key, (3) fill in your actual hours in the README. These need your accounts and cannot be done from here.
