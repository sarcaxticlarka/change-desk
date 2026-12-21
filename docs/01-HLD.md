# High-Level Design — Project Change Desk

## 1. Problem

A real-estate developer's Design team revises a project brief. Marketing and Sales
must learn **what changed**, but only **after an authorised reviewer approves it**.
Two (later: hundreds of) client organisations share one codebase and must never see
each other's data.

## 2. Goals and non-goals

| Goals | Non-goals |
| --- | --- |
| Immutable document versions | BIM/CAD comparison |
| AI change summary with evidence, departments, suggested action | Email / WhatsApp notifications |
| Human approval gate with history | Real-time collaboration |
| Department alerts after approval | SSO (designed for, not built) |
| Strict tenant isolation, server-side RBAC | Horizontal job queue (designed for, not built) |
| One codebase, tenants added by config | |

## 3. System context

```
 ┌──────────────┐   HTTPS (same origin)   ┌────────────────────────────────────┐
 │   Browser    │ ──────────────────────▶ │  Node.js app (Express + React SPA) │
 │ React SPA    │ ◀────────────────────── │  • REST API  /api/*                │
 │ httpOnly     │   JSON / multipart      │  • serves built UI                 │
 │ session      │                         │  • in-process job runner           │
 └──────────────┘                         └──────┬───────────────────┬─────────┘
                                                 │ Prisma (SQL)      │ HTTPS (server-side key)
                                          ┌──────▼──────┐     ┌──────▼──────────────────┐
                                          │ PostgreSQL  │     │ OpenAI-compatible LLM    │
                                          │ (SQLite dev)│     │ (OpenAI / Groq / Azure)  │
                                          └─────────────┘     └─────────────────────────┘
```

## 4. Main components

| Component | Responsibility |
| --- | --- |
| **Web (React + Vite)** | Login, dashboard, project versions/upload, AI comparison view, review queue, approved feed, alerts, audit, org settings. Hides actions the user can't do — for UX only. |
| **API (Express 5, TypeScript)** | Authentication, RBAC, tenant scoping, validation (zod), uploads, workflow state machine. |
| **AI module** | Provider port (`AiProvider`), prompt, strict response schema, evidence verifier (hallucination guard). |
| **Job runner** | Runs AI comparisons after the HTTP response; persists state so failures are retryable. |
| **Database** | Organisations, users, projects, immutable versions, comparisons, change items, decisions, current facts, alerts, audit log. |
| **Org config** | `config/organizations/<slug>.json`: branding, departments, approval rules, AI limits, users, projects. |

## 5. Core workflow

```
Designer uploads v1, v2 ──▶ DocumentVersion (immutable, numbered, hashed)
          │
          ▼
Designer clicks "Compare" ──▶ Comparison(PENDING) ──202──▶ UI polls
          │
          ▼  background job
   PROCESSING ──LLM──▶ parse (zod) ──▶ verify evidence in source text
          │                                      │
          ├── error/timeout ──▶ FAILED (errorCode, retry button)
          ▼
   COMPLETED + ChangeItems(PENDING, VERIFIED|UNVERIFIED)
          │
          ▼  Reviewer only, same org
   decision (conditional update WHERE status='PENDING') ── one transaction ──▶
          ├── ReviewDecision (history)
          ├── ProjectFact upsert  (only approvals change "current" values)
          ├── Alert per affected department
          └── AuditLog
          │
          ▼
 Marketing/Sales: approved feed + department alerts (never see pending)
```

## 6. Multi-tenancy model

* **Shared database, shared schema, `orgId` on every tenant-owned row** (indexed).
* `orgId` comes **only** from the verified session (re-loaded from DB each request),
  never from the URL, body or headers.
* Every service query includes `orgId: ctx.orgId`. A record from another org is
  returned as **404**, so the caller can't even learn it exists.
* Onboarding = one JSON file + `npm run org:onboard -- <file>` (idempotent upsert).
  No branch, fork or redeploy per client.

**Scaling to 100+ orgs:** same model. Add Postgres Row-Level Security as a second
line of defence (`SET app.org_id` per transaction), move config to an admin UI,
and partition hot tables by `orgId` if needed. Very large or regulated tenants can
get a dedicated database via a per-tenant `DATABASE_URL` without code changes.

## 7. Reliability

| Failure | Behaviour |
| --- | --- |
| Invalid file (binary, renamed, scanned PDF, empty, > 2 MB, wrong type) | 400 with a clear message, nothing stored |
| Duplicate upload | 409 "identical to v_n" |
| AI timeout / 5xx / bad key / rate limit | Comparison → `FAILED` with `errorCode`; **Retry** button; no partial data |
| AI returns malformed JSON | `AI_INVALID_RESPONSE`, nothing stored, retryable |
| AI invents a change | Evidence not found in source → `UNVERIFIED`, LOW confidence, warning banner, reviewer must comment to approve |
| Server crash mid-comparison | On boot, stuck jobs → `FAILED/INTERRUPTED`, retryable |
| Two reviewers click at once | Conditional update → exactly one wins, other gets 409 |
| Two uploads at once | Unique (projectId, versionNumber) + retry loop |

## 8. Deployment (target)

Single Docker image (API + built UI) on any container platform —
**AWS App Runner / ECS Fargate, Azure Container Apps, Google Cloud Run, or Render** —
plus managed PostgreSQL (Neon — used for this deployment — or RDS / Azure Database / Cloud SQL).
Secrets in the platform's secret store (AWS Secrets Manager, Azure Key Vault,
GCP Secret Manager) injected as environment variables. Migrations run on start
(`prisma migrate deploy`). Health check: `GET /api/health`.

## 9. Evolution path (before enterprise release)

1. Durable job queue (BullMQ/Redis or SQS) + worker process, idempotency keys.
2. Postgres Row-Level Security; per-tenant encryption keys for documents.
3. SSO (OIDC/SAML), MFA, password reset, user admin UI.
4. Object storage (S3) for original files; virus scanning.
5. OpenTelemetry tracing, dashboards, alerting on AI error rate and latency.
6. Per-org monthly AI budget with metering, not just a daily count.
7. Field-level deterministic diff as a second opinion next to the LLM.
