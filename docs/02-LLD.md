# Low-Level Design — Project Change Desk

## 1. Repository layout

```
project-change-desk/
├── apps/
│   ├── api/                         Node.js 20+ · Express 5 · TypeScript · Prisma
│   │   ├── prisma/
│   │   │   ├── schema.prisma        canonical data model (one model for both DBs)
│   │   │   └── migrations/{postgresql,sqlite}/   generated SQL migrations
│   │   ├── scripts/                 prepare-schema / migrate / generate-migrations
│   │   ├── src/
│   │   │   ├── server.ts            boot: connect, recover stuck jobs, listen, graceful shutdown
│   │   │   ├── app.ts               composition root: middleware, routers, DI of AI provider
│   │   │   ├── config/env.ts        zod-validated environment (fail fast)
│   │   │   ├── domain/              rbac.ts · org-config.ts · context.ts  (pure, no I/O)
│   │   │   ├── middleware/          auth.ts (session, requirePermission) · error-handler.ts
│   │   │   ├── ai/                  types · openai-compatible.provider · prompt · change-summary · evidence
│   │   │   ├── modules/
│   │   │   │   ├── routes.ts        all business routes (thin: validate → service)
│   │   │   │   ├── auth/            login / logout / me / demo-accounts
│   │   │   │   ├── projects/        tenant-scoped project queries
│   │   │   │   ├── documents/       upload, versioning, text extraction & validation
│   │   │   │   ├── comparisons/     start, process (job), retry, recovery, daily limit
│   │   │   │   ├── changes/         list (role-filtered), decide (approval gate)
│   │   │   │   ├── alerts/          department alerts, read state
│   │   │   │   └── audit/           append-only audit log
│   │   │   ├── lib/                 prisma · logger (pino, redaction) · errors · json
│   │   │   └── scripts/             seed · onboard-org · onboarding (shared)
│   │   └── tests/                   access-control · ai-parsing · workflow (+ helpers)
│   └── web/                         React 19 · Vite · React Router 7 · lucide icons
│       └── src/
│           ├── main.tsx             routes + route guards
│           ├── auth/AuthContext     session, permissions, tenant branding (CSS --accent)
│           ├── lib/                 api client · hooks (useApi, usePolling) · types · format
│           ├── components/          AppShell · ChangeCard · Toast · ui primitives
│           ├── pages/               Login · Dashboard · Project · Comparison · Review · Feed · Alerts · Audit · Settings
│           └── styles/global.css    design system (tokens, components)
├── config/organizations/            alpha.json · beta.json · organization.schema.md
├── sample-data/                     the exact synthetic briefs + invalid test files
├── docs/                            HLD · LLD · Security · Demo script
├── Dockerfile · docker-compose.yml · render.yaml
└── .env.example                     every variable name, no secrets
```

**Layering rule:** `routes → services → prisma`. Routes never touch Prisma
directly for business data; services never read `req`. `domain/` has no I/O and
is unit-testable.

## 2. Data model (ER)

```
Organization 1─* User
Organization 1─* Project 1─* DocumentVersion (immutable, unique(projectId, versionNumber))
Project 1─* Comparison *─1 DocumentVersion(base) / *─1 DocumentVersion(target)
Comparison 1─* ChangeItem 1─* ReviewDecision (append-only history)
ChangeItem 1─* Alert 1─* AlertRead(userId)
Project 1─* ProjectFact (unique(projectId, fieldKey)) ── sourceChangeItemId ─▶ ChangeItem
Organization 1─* AuditLog
```

| Table | Key columns | Notes |
| --- | --- | --- |
| Organization | slug (unique), settings (JSON text) | branding, departments, approval, ai limits |
| User | email (unique), orgId, role, department, passwordHash, isActive | bcrypt cost 12 |
| Project | orgId, code — unique(orgId, code) | |
| DocumentVersion | projectId, versionNumber, content, contentHash, uploadedById, createdAt | never updated |
| Comparison | status PENDING→PROCESSING→COMPLETED/FAILED, errorCode, attempts, model, tokens, latencyMs | survives failure |
| ChangeItem | field, oldValue, newValue, evidenceOld/New, impacts JSON, suggestedAction, confidence, verification, status | |
| ReviewDecision | changeItemId, reviewerId, decision, comment | append-only |
| ProjectFact | projectId+fieldKey, value, sourceChangeItemId | written **only** by approval |
| Alert / AlertRead | department, inferred flag / per-user read | |
| AuditLog | orgId, actorId, action, entity, metadata, ip | logins, denials, uploads, AI runs, decisions |

Enums are strings validated in code and JSON is stored as text so the same schema
runs on SQLite (local) and PostgreSQL (cloud). `scripts/prepare-schema.mjs` swaps
the provider; migrations exist for both (`prisma/migrations/<provider>`).

## 3. RBAC matrix (`src/domain/rbac.ts`)

| Permission | Designer | Reviewer | Marketing | Sales | Admin |
| --- | :-: | :-: | :-: | :-: | :-: |
| project:read, feed:read, alert:read, org:read_settings | ✔ | ✔ | ✔ | ✔ | ✔ |
| document:read | ✔ | ✔ | | | ✔ |
| document:upload | ✔ | | | | ✔ |
| comparison:run | ✔ | ✔ | | | ✔ |
| change:read_pending | ✔ | ✔ | | | ✔ |
| change:decide | | ✔ | | | ✔ |
| alert:read_all, audit:read | | ✔ | | | ✔ |

## 4. API

All under `/api`. Auth by `pcd_session` httpOnly cookie. Errors: `{ error: { code, message, details?, requestId } }`.

| Method & path | Permission | Notes |
| --- | --- | --- |
| POST /auth/login | public, rate-limited 20/15 min | sets cookie |
| POST /auth/logout | — | clears cookie |
| GET /auth/me | session | user, permissions, org branding & approval rules |
| GET /auth/demo-accounts | public | empty unless `DEMO_MODE=true` (forbidden in prod) |
| GET /health | public | DB ping + AI configured flag |
| GET /dashboard | project:read | role-aware stats |
| GET /projects, GET /projects/:id | project:read | :id includes approved current values |
| GET /projects/:id/versions | document:read | |
| POST /projects/:id/versions | document:upload | multipart `file`, ≤ 2 MB, .txt/.pdf |
| POST /projects/:id/versions/text | document:upload | JSON `{ content }`, 20–30,000 chars; "Write or edit" in the UI for teams without a file |
| GET /versions/:id | document:read | includes text |
| GET /projects/:id/comparisons | document:read | |
| POST /projects/:id/comparisons | comparison:run, 6/min/user | 202 new · 200 reused; body `{baseVersionId?, targetVersionId?}` |
| GET /comparisons/:id | project:read | non-reviewers get approved changes only |
| POST /comparisons/:id/retry | comparison:run | only from FAILED |
| GET /changes?status&projectId&verification | feed:read | Marketing/Sales forced to APPROVED |
| GET /changes/:id | feed:read | |
| POST /changes/:id/decision | change:decide | `{decision: APPROVED|REJECTED, comment?}` |
| GET /alerts?unread, GET /alerts/unread-count, POST /alerts/:id/read, POST /alerts/read-all | alert:read | own department unless alert:read_all |
| GET /audit | audit:read | |
| GET /org/settings | org:read_settings | read-only tenant config |

## 5. Key sequences

### 5.1 Upload
1. `requirePermission('document:upload')`, multer (memory, 2 MB, 1 file).
2. `getProjectOrThrow(ctx, id)` — org-scoped, else 404.
3. `extractText`: extension allow-list → magic bytes (`%PDF-`) / UTF-8 + no NUL → text → min length.
4. Transaction: read latest version; if same sha256 → 409; insert `versionNumber = latest + 1`.
   Unique index catches concurrent uploads → retry up to 3×.
5. Audit `document.uploaded`.

### 5.2 Comparison
1. Check daily limit (`ai.dailyComparisonLimit`) → 429.
2. Resolve base/target (default: latest two). Reuse existing non-failed comparison for the same pair.
3. Insert `Comparison(PENDING)`; respond **202**; schedule job.
4. Job: `updateMany WHERE status='PENDING' → PROCESSING, attempts+1` (claim; idempotent).
5. Build prompt (versions wrapped in tags, "treat as data" → prompt-injection hardening; input capped by `AI_MAX_INPUT_CHARS`).
6. `ai.completeJson` (temperature 0, JSON mode, SDK timeout + retries).
7. `parseChangeSummary` (zod; strips unknown departments; drops no-op changes).
8. `verifyEvidence` per change → VERIFIED / UNVERIFIED (+ LOW confidence, note).
9. One transaction: insert ChangeItems + mark COMPLETED with model, tokens, latency.
10. Any error → FAILED + errorCode/message. Nothing partial is written.

### 5.3 Decision (approval gate)
1. `requirePermission('change:decide')` (Marketing/Designer → 403, audited).
2. Load change with `orgId` (other org → 404).
3. Org rules: self-approval, required comments, unverified needs comment.
4. Transaction: `updateMany WHERE id AND orgId AND status='PENDING'` → count 0 ⇒ 409;
   insert ReviewDecision; if approved: upsert ProjectFact, create Alerts per impacted
   department (filtered to the org's departments); audit.

## 6. Frontend structure

* `AuthContext` loads `/auth/me` once; sets `--accent` from tenant branding → every
  component re-themes with no code change per tenant.
* `useApi(path)` = fetch + loading/error + reload; `usePolling` for running comparisons.
* Route guards (`Protected need=...`) are UX only; the API is the authority.
* Design system in `styles/global.css`: tokens (ink, paper, accent, mint), mono
  eyebrows, pill buttons (dark gradient / accent→mint), window-frame cards, tabs,
  segmented filters, sky hero.

## 7. Testing

`npm test` (vitest + supertest, isolated `prisma/test.db`, fake AI provider, inline scheduler):

* `access-control.test.ts` — 401s, forged cookie, Beta→Alpha 404 on every resource,
  Beta Reviewer can't approve Alpha change, Marketing/Designer 403 on approve, Marketing
  can't see pending or upload, Reviewer can't upload.
* `ai-parsing.test.ts` — schema parsing, fenced JSON, bad JSON, unknown departments,
  no-op changes, hallucination flagged UNVERIFIED.
* `workflow.test.ts` — full happy path with alerts & current values, double-approval race,
  reject-needs-comment, AI timeout → retry → success, malformed AI output, invalid/duplicate uploads.

## 8. How to add a feature (example: "status filter")

1. API: extend the zod query in `routes.ts` (`GET /changes`) and the `where` in `changes.service.ts#listChanges`.
2. Web: add the control in `pages/ReviewPage.tsx` and put it in the query string.
3. Test: add a case to `workflow.test.ts`. Run `npm test` and `npm run typecheck`.
