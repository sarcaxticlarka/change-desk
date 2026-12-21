# Security design

| Threat | Control | Where |
| --- | --- | --- |
| Cross-tenant data access (IDOR) | `orgId` from session only; every query scoped; cross-org → 404 | `middleware/auth.ts`, all `*.service.ts` |
| Privilege escalation (Marketing approves) | Server-side permission per route; denial audited | `domain/rbac.ts`, `requirePermission` |
| Approval bypass | Only `decideChange` writes ProjectFact/Alerts; conditional `status='PENDING'` update in a transaction | `changes.service.ts` |
| Double approval / race | Conditional update → exactly one winner, 409 for the other | same |
| Session theft via XSS | httpOnly cookie, no token in JS; React escapes output; CSP `script-src 'self'` | `issueSession`, `helmet` |
| CSRF | `SameSite=Strict` cookie; JSON API; CORS only for dev origin | `auth.ts`, `app.ts` |
| Credential stuffing | bcrypt(12), timing-equalised login, 20 attempts / 15 min / IP, generic error | `auth.routes.ts` |
| Stale permissions | User re-loaded from DB on every request (deactivation/role change is immediate) | `authenticate` |
| Malicious upload | Extension allow-list, magic-byte & UTF-8 checks, 2 MB limit, memory storage, filename sanitised, text only stored | `text-extractor.ts` |
| Prompt injection in documents | Documents wrapped in tags + "treat as data"; output schema-validated; evidence verified against source; humans approve | `ai/*` |
| AI hallucination | `UNVERIFIED` flag, LOW confidence, mandatory reviewer comment | `ai/evidence.ts` |
| AI cost abuse | Daily per-org limit, 6/min/user, input char cap, dedupe of identical comparisons | `comparisons.service.ts`, `routes.ts` |
| Secret leakage | Keys only in env (validated at boot), `.env` git-ignored, never sent to browser, logger redaction | `config/env.ts`, `lib/logger.ts` |
| Info leakage in errors | Generic 500 with request id; details only in server logs | `error-handler.ts` |
| Demo shortcuts in prod | `DEMO_MODE=true` refuses to boot with `NODE_ENV=production` | `config/env.ts` |
| Clickjacking / sniffing | helmet: frame-ancestors, nosniff, HSTS, referrer-policy | `app.ts` |
| Forensics | Append-only audit log of logins, failures, denials, uploads, AI runs, decisions | `audit.service.ts` |

## Secrets

* Local: `apps/api/.env` (git-ignored, `chmod 600`).
* Cloud: platform secret store → env vars. Rotate the AI key by updating the secret and restarting; no code change.
* The repository contains only `.env.example` with variable **names**.

## Known gaps before enterprise use

No MFA/SSO, no password reset, no Postgres RLS yet, documents not encrypted at the application layer, in-process job runner, no malware scanning.
