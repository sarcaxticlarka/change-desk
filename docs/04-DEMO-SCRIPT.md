# 30-minute live demo script

Before the call: `npm run db:reset -w apps/api` (fresh data), `npm run dev`, open http://localhost:5173 (or the cloud URL).
Have `sample-data/` open in Finder.

## 0–5 min · Architecture & data model
Show `docs/01-HLD.md` §3 and `docs/02-LLD.md` §2. Key sentences:
* "One codebase, shared Postgres schema, every tenant row carries `orgId`, and `orgId` only ever comes from the session."
* "AI runs in the background against a persisted Comparison record, so a timeout never loses work."
* "Only the approval transaction writes current values and alerts."

## 5–15 min · Main workflow
1. Login **Alpha Designer** → Cedar Heights → drop `alpha-project-a-v1.txt`, then `alpha-project-a-v2.txt`.
   Show both versions listed with uploader + timestamp (nothing overwritten). Optional: drop `invalid-binary.txt` → clean error; drop v2 again → "identical" 409.
2. **Compare latest versions with AI** → watch status → 3 changes, each with old/new, verbatim evidence (highlighted), departments with *AI-inferred* labels, confidence, suggested action, model/tokens/latency panel.
3. Point out: Designer sees changes but has **no Approve button**.
4. Login **Alpha Reviewer** → Pending review (status/evidence/project filters) → approve *Clubhouse area* (comment optional), reject one with a comment (required by org rule). Show decision history.
5. Login **Alpha Marketing** → bell shows unread → Alerts (marketing only, AI-inferred tag) → Approved changes feed → project "Current approved values" shows only approved values.

## 15–20 min · Security
* Login **Beta Reviewer** (UI turns green: tenant branding). Paste an Alpha URL `/projects/<alphaId>` → "Not found". In devtools console:
  `await (await fetch('/api/projects/<alphaId>')).status` → 404,
  `await (await fetch('/api/changes/<alphaChangeId>/decision',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"decision":"APPROVED"}'})).status` → 404.
* As **Alpha Marketing** run the same approve call on an Alpha change → 403. As Reviewer open **Audit log** → `access.denied` entries.
* `npm test` → 28 tests including these exact cases.

## 20–25 min · Live change (examples ready to go)
* *New status filter* → already exists on Review; e.g. add `confidence` filter: zod enum in `routes.ts` → `where.confidence` in `changes.service.ts#listChanges` → `<select>` in `ReviewPage.tsx` → test.
* *Validation rule* e.g. "comment ≥ 10 chars on reject": add check in `decideChange` → test with 400.
* *New org rule* → add key to `OrgSettingsSchema`, enforce in service, set in `beta.json`, `npm run org:onboard -- config/organizations/beta.json`.

## 25–30 min · Ops answers
* **Deploy:** one Docker image, managed Postgres, secrets in the platform secret store, migrations on start, `/api/health` check.
* **AI timeout:** comparison shows `AI_TIMEOUT`; logs (pino JSON) carry `comparisonId`, `orgId`, attempt, latency; `/api/health` shows AI configured; retry button.
* **Cloud outage:** health check fails → platform restarts/routes away; stuck jobs auto-marked INTERRUPTED on boot; data in managed DB with PITR backups.
* **Costs:** tokens stored per comparison → cost = Σ tokens × price; daily per-org cap, per-user rate limit, input cap, dedupe.
* **100 organisations:** add 100 config files (or an admin UI writing the same settings), same deployment; RLS as defence-in-depth; per-tenant DB for large clients via config.

## Discussion answers (short)
* **Isolation in queries/API:** session-derived `ctx.orgId` in every `where`; 404 on mismatch; tests prove it.
* **AI invents a change:** evidence verifier can't find the quote → UNVERIFIED + LOW + warning; reviewer must justify approval; nothing becomes current without a human.
* **Approval can't be bypassed:** single code path, server permission, org-scoped lookup, conditional update in a transaction, audit.
* **API keys:** env vars from secret store, validated at boot, never in browser or git, redacted from logs.
* **Another developer:** README quick start, `.env.example`, `npm test`, typed layers, docs/LLD "how to add a feature".
* **Before enterprise:** see HLD §9.
