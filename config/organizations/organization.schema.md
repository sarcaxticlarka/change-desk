# Organisation config file

One JSON file per tenant. Onboarding a new organisation = add a file here and run

```bash
npm run org:onboard -- config/organizations/<slug>.json
```

No code change, no new deployment, no copied codebase. The command is idempotent
(upsert), so re-running it applies config edits such as a new accent colour.

| Key | Type | Purpose |
| --- | --- | --- |
| `slug` | string `[a-z0-9-]` | Stable tenant identifier |
| `name` | string | Legal / display name |
| `branding.displayName` | string | Shown in the sidebar |
| `branding.logoText` | 1–2 chars | Monogram logo |
| `branding.accentColor` | `#RRGGBB` | Primary UI colour for this tenant |
| `branding.heroImage` | URL (optional) | Dashboard banner |
| `departments` | `DESIGN \| MARKETING \| SALES \| LEGAL \| CONSTRUCTION`[] | Departments the AI may route impacts to; alerts go only to these |
| `approval.requireCommentOnReject` | bool | Reject needs a reason |
| `approval.requireCommentOnApprove` | bool | Approve needs a reason |
| `approval.requireCommentForUnverified` | bool | Approving a change whose AI evidence could not be found in the source needs a reason |
| `approval.allowSelfApproval` | bool | Whether the user who ran the comparison may approve its changes |
| `ai.dailyComparisonLimit` | int | Cost guard: AI comparisons per org per UTC day |
| `users[]` | `{email,name,role,department}` | Roles: `DESIGNER`, `REVIEWER`, `MARKETING`, `SALES`, `ADMIN` |
| `projects[]` | `{code,name,location?,coverImage?,seedDocuments?}` | Seed documents are optional |

Passwords are never stored in these files. Seeded users get `SEED_DEFAULT_PASSWORD` from the environment.
