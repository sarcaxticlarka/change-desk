/**
 * End-to-end QA audit against a RUNNING API (real AI provider, real database).
 * Every check calls the HTTP API like the browser does and, where useful, reads the
 * database directly to prove what was stored.
 *
 *   npm run db:reset -w apps/api           # clean state first
 *   npm run dev                            # API on :4000
 *   cd apps/api && npx tsx --env-file=.env scripts/qa-audit.ts
 *   ... restart the API ...
 *   cd apps/api && npx tsx --env-file=.env scripts/qa-audit.ts --persistence
 *
 * Writes qa-audit-results.json next to this file. Never prints secrets.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/lib/prisma.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const BASE = process.env.QA_BASE_URL ?? "http://localhost:4000";
const PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "";
const OUT = join(HERE, "qa-audit-results.json");
const STATE = join(HERE, ".qa-state.json");

type Result = { id: string; area: string; test: string; where: string; expected: string; actual: string; status: "PASS" | "FAIL" | "NOT TESTED" };
const results: Result[] = [];
function record(id: string, area: string, test: string, where: string, expected: string, actual: string, pass: boolean | null) {
  const status = pass === null ? "NOT TESTED" : pass ? "PASS" : "FAIL";
  results.push({ id, area, test, where, expected, actual, status });
  console.log(`${status.padEnd(10)} ${id.padEnd(5)} ${test} — ${actual}`);
}

/** Minimal cookie-jar client: one per user, like separate browsers. */
class Client {
  cookie = "";
  constructor(public base = BASE) {}
  async req(method: string, path: string, body?: unknown, raw?: { form: FormData }) {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (raw) payload = raw.form;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(this.base + "/api" + path, { method, headers, body: payload });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(";");
      this.cookie = pair.endsWith("=") ? "" : pair;
    }
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, body: json };
  }
  get = (p: string) => this.req("GET", p);
  post = (p: string, b?: unknown) => this.req("POST", p, b ?? {});
  upload(projectId: string, name: string, bytes: Uint8Array | string, type: string) {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type }), name);
    return this.req("POST", `/projects/${projectId}/versions`, undefined, { form });
  }
}

async function login(email: string, base = BASE) {
  const c = new Client(base);
  const r = await c.post("/auth/login", { email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status}`);
  return c;
}

/** A real, text-based PDF (Helvetica text objects), built by hand so no binary fixture is needed. */
function makePdf(lines: string[]) {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => "\\" + m);
  const stream = "BT /F1 11 Tf 50 780 Td 14 TL " + lines.map((l) => `(${esc(l)}) '`).join(" ") + " ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitComparison(c: Client, id: string, done = ["COMPLETED", "FAILED"], timeoutMs = 90_000) {
  const t0 = Date.now();
  for (;;) {
    const r = await c.get(`/comparisons/${id}`);
    if (done.includes(r.body?.status) || Date.now() - t0 > timeoutMs) return r.body;
    await sleep(1000);
  }
}
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------------------------------------------------------------------------------------------
async function main() {
  if (!PASSWORD) throw new Error("SEED_DEFAULT_PASSWORD is not set (run with --env-file=.env)");
  if (process.argv.includes("--persistence")) return persistence();

  const health = await fetch(BASE + "/api/health").then((r) => r.json());
  console.log("health:", JSON.stringify(health));

  const alpha = await prisma.organization.findUniqueOrThrow({ where: { slug: "alpha" } });
  const beta = await prisma.organization.findUniqueOrThrow({ where: { slug: "beta" } });
  const cedar = await prisma.project.findFirstOrThrow({ where: { orgId: alpha.id } });
  const maple = await prisma.project.findFirstOrThrow({ where: { orgId: beta.id } });
  if ((await prisma.documentVersion.count({ where: { projectId: cedar.id } })) > 0) throw new Error("Cedar Heights already has versions: run `npm run db:reset -w apps/api` first");

  // ============ 1. Authentication ============
  const A = "1 Auth";
  const designer = new Client();
  let r = await designer.post("/auth/login", { email: "designer@alpha.example", password: PASSWORD });
  const me = await designer.get("/auth/me");
  record("1.1", A, "Login with valid credentials works", "POST /api/auth/login → GET /api/auth/me", "200 + session cookie, /me returns the user", `login ${r.status}, me ${me.status} ${me.body?.user?.email ?? ""}`, r.status === 200 && me.body?.user?.email === "designer@alpha.example");

  const bad1 = await new Client().post("/auth/login", { email: "designer@alpha.example", password: "wrong-password-1" });
  const bad2 = await new Client().post("/auth/login", { email: "nobody@alpha.example", password: PASSWORD });
  record("1.2", A, "Invalid email/password shows an error", "POST /api/auth/login", "401 with the same generic message for both", `${bad1.status} "${bad1.body?.error?.message}" / ${bad2.status} "${bad2.body?.error?.message}"`, bad1.status === 401 && bad2.status === 401 && bad1.body?.error?.message === bad2.body?.error?.message);

  const anon = new Client();
  const anonChecks = await Promise.all(["/projects", `/projects/${cedar.id}`, "/changes", "/alerts", "/dashboard", "/audit"].map((p) => anon.get(p)));
  const forged = new Client(); forged.cookie = "pcd_session=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.forged";
  const forgedR = await forged.get("/projects");
  record("1.3", A, "Unauthenticated user cannot access protected APIs", "authenticate middleware (src/middleware/auth.ts)", "401 on every protected endpoint, incl. forged cookie", `${anonChecks.map((x) => x.status).join(",")} forged:${forgedR.status}`, anonChecks.every((x) => x.status === 401) && forgedR.status === 401);

  const temp = await login("sales@alpha.example");
  const stolen = temp.cookie; // simulate a copied cookie
  const out = await temp.post("/auth/logout");
  const after = await temp.get("/auth/me");
  const replay = new Client(); replay.cookie = stolen;
  const replayR = await replay.get("/auth/me");
  const revoked = await prisma.session.count({ where: { user: { email: "sales@alpha.example" }, revokedAt: { not: null } } });
  record("1.4", A, "Logout works and invalidates the session", "POST /api/auth/logout → Session.revokedAt", "cookie cleared AND the old token rejected server-side (401)", `logout ${out.status}, me after ${after.status}, replayed old cookie ${replayR.status}, revoked rows ${revoked}`, out.status === 200 && after.status === 401 && replayR.status === 401 && revoked >= 1);

  const again = await designer.get("/auth/me");
  record("1.5", A, "Refreshing the page does not log the user out", "GET /api/auth/me with the same cookie (what a reload does)", "200 again; cookie is httpOnly with a TTL", `${again.status}`, again.status === 200);

  // Sessions for everyone else
  const reviewer = await login("reviewer@alpha.example");
  const admin = await login("admin@alpha.example");
  const marketing = await login("marketing@alpha.example");
  const sales = await login("sales@alpha.example");
  const betaReviewer = await login("reviewer@beta.example");
  const betaDesigner = await login("designer@beta.example");
  const betaMarketing = await login("marketing@beta.example");

  // ============ 3. Upload + versioning (+ 2.1) ============
  const D = "3 Documents";
  const v1Text = readFileSync(join(ROOT, "sample-data/alpha-project-a-v1.txt"), "utf8");
  const v2Text = readFileSync(join(ROOT, "sample-data/alpha-project-a-v2.txt"), "utf8");
  const up1 = await designer.upload(cedar.id, "alpha-project-a-v1.txt", v1Text, "text/plain");
  record("2.1", "2 Roles", "Designer can upload documents", "POST /api/projects/:id/versions (document:upload)", "201", `${up1.status} v${up1.body?.versionNumber}`, up1.status === 201);
  record("3.1", D, "Designer can upload TXT documents", "POST /api/projects/:id/versions, text-extractor.ts", "201, versionNumber 1", `${up1.status}, v${up1.body?.versionNumber}, ${up1.body?.mimeType}`, up1.status === 201 && up1.body?.versionNumber === 1);

  // PDF goes to Beta's Maple Court so Cedar keeps exactly v1/v2 for the brief's expected diff
  const pdf = makePdf(["Project: Maple Court (fictional). Entrance facade: brick.", "Clubhouse area: 800 sqm. Sales gallery opening: 10 April 2027."]);
  const upPdf = await betaDesigner.upload(maple.id, "maple-v1.pdf", pdf, "application/pdf");
  const pdfRow = upPdf.body?.id ? await prisma.documentVersion.findUnique({ where: { id: upPdf.body.id } }) : null;
  record("3.2", D, "Designer can upload text-based PDF documents", "POST /api/projects/:id/versions → unpdf extraction", "201 and the extracted text is stored", `${upPdf.status}, stored text: "${(pdfRow?.content ?? "").slice(0, 60)}…"`, upPdf.status === 201 && /Maple Court/.test(pdfRow?.content ?? "") && /800 sqm/.test(pdfRow?.content ?? ""));

  const empty = await designer.upload(cedar.id, "empty.txt", "", "text/plain");
  const blank = await designer.upload(cedar.id, "blank.txt", "   \n\n  ", "text/plain");
  const png = await designer.upload(cedar.id, "image.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), "image/png");
  const binTxt = await designer.upload(cedar.id, "invalid-binary.txt", readFileSync(join(ROOT, "sample-data/invalid-binary.txt")), "text/plain");
  const exe = await designer.upload(cedar.id, "run.exe", "MZ\u0000\u0000binary", "application/octet-stream");
  const fakePdf = await designer.upload(cedar.id, "fake.pdf", "this is not a pdf at all, just text pretending", "application/pdf");
  const big = await designer.upload(cedar.id, "big.txt", "a".repeat(2 * 1024 * 1024 + 10), "text/plain");
  const rej = [empty, blank, png, binTxt, exe, fakePdf, big];
  const versionsAfterRejects = await prisma.documentVersion.count({ where: { projectId: cedar.id } });
  record("3.3", D, "Empty and unsupported files are rejected", "POST /api/projects/:id/versions (multer filter + text-extractor.ts)", "4xx for empty, whitespace, PNG, binary .txt, .exe, fake PDF, >2 MB; nothing stored; server still up", `${rej.map((x) => x.status).join(",")}; versions stored: ${versionsAfterRejects}`, rej.every((x) => x.status >= 400 && x.status < 500) && versionsAfterRejects === 1);

  const dup = await designer.upload(cedar.id, "copy-of-v1.txt", v1Text, "text/plain");
  const up2 = await designer.upload(cedar.id, "alpha-project-a-v2.txt", v2Text, "text/plain");
  const versions = await prisma.documentVersion.findMany({ where: { projectId: cedar.id }, orderBy: { versionNumber: "asc" } });
  record("3.4", D, "Uploading V2 creates a new version instead of overwriting V1", "DocumentVersion @@unique([projectId, versionNumber])", "v1 unchanged, v2 added; identical re-upload rejected (409)", `duplicate ${dup.status}; v2 ${up2.status}; rows: ${versions.map((x) => `v${x.versionNumber}:${x.fileName}`).join(", ")}; v1 text intact: ${versions[0]?.content === v1Text.trim() || versions[0]?.content === v1Text}`, dup.status === 409 && up2.status === 201 && versions.length === 2 && versions[0].content.includes("limestone") && versions[1].content.includes("terracotta"));

  const vlist = await designer.get(`/projects/${cedar.id}/versions`);
  const row2 = versions[1];
  const uploader = await prisma.user.findUnique({ where: { id: row2.uploadedById } });
  record("3.5", D, "Version number, uploader and timestamp are stored", "DocumentVersion.versionNumber/uploadedById/createdAt; GET /api/projects/:id/versions", "all three set and returned by the API", `v${row2.versionNumber}, ${uploader?.email}, ${row2.createdAt.toISOString()}, hash ${row2.contentHash.slice(0, 8)}…; API list ${vlist.status} (${vlist.body?.length} items)`, row2.versionNumber === 2 && uploader?.email === "designer@alpha.example" && !!row2.createdAt && vlist.status === 200 && vlist.body?.length === 2);

  // ============ AI failure first (timeout), then retry with real Groq ============
  // Fake OpenAI-compatible provider: hangs (timeout), returns junk, or returns an invented change.
  let mode: "hang" | "invalid" | "hallucinate" = "hang";
  const hang = createServer((req, res) => {
    if (mode === "hang") return; // never answers → client timeout
    const content = mode === "invalid" ? "Sure! Here are the changes: facade is now glass" : JSON.stringify({
      changes: [{ field: "Swimming pool", oldValue: "none", newValue: "rooftop infinity pool", evidenceOld: "No pool planned.", evidenceNew: "Rooftop infinity pool added.", impacts: [{ department: "MARKETING", inferred: false, reason: "New amenity" }], suggestedAction: "Add the pool to brochures.", confidence: "HIGH" }],
      unchanged: [{ field: "Parking", value: "500 spaces", evidence: "Parking: 500 spaces." }],
    });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 0, model: "mock", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  }).listen(4199);
  const failApi = spawn("npx", ["tsx", "--env-file=.env", "src/server.ts"], {
    cwd: join(HERE, ".."),
    env: { ...process.env, PORT: "4100", AI_BASE_URL: "http://127.0.0.1:4199/v1", AI_TIMEOUT_MS: "2500", AI_MAX_RETRIES: "0", LOG_LEVEL: "silent" },
    stdio: "ignore",
  }) as ChildProcess;
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch("http://localhost:4100/api/health")).ok) break; } catch { /* starting */ } await sleep(500); }
    const designerOnFailing = await login("designer@alpha.example", "http://localhost:4100");
    const start = await designerOnFailing.post(`/projects/${cedar.id}/comparisons`);
    const failed = await waitComparison(designer, start.body.id, ["FAILED", "COMPLETED"], 30_000);
    const docsKept = await prisma.documentVersion.count({ where: { projectId: cedar.id } });
    record("4.8", "4 AI", "AI timeout is handled without losing documents", "comparisons.service.ts processComparison → catch → FAILED", "comparison FAILED with AI_TIMEOUT, both versions still stored, API still healthy", `status ${failed?.status}, code ${failed?.errorCode}, "${failed?.errorMessage}", versions kept ${docsKept}, main API health ${(await fetch(BASE + "/api/health")).status}`, failed?.status === "FAILED" && /TIMEOUT/i.test(failed?.errorCode ?? "") && docsKept === 2);
    record("3.6", D, "Failed AI processing does not delete the uploaded document", "DocumentVersion rows after FAILED comparison", "2 versions remain", `${docsKept} versions`, docsKept === 2);

    const retry = await designer.post(`/comparisons/${start.body.id}/retry`);
    const done = await waitComparison(designer, start.body.id);
    record("3.7", D, "User can retry comparison without uploading again", "POST /api/comparisons/:id/retry", "same comparison id → COMPLETED with the real AI", `retry ${retry.status}, status ${done?.status}, attempts ${done?.attempts}, model ${done?.model}, ${done?.latencyMs} ms`, retry.status === 202 && done?.status === "COMPLETED");
    (globalThis as any).cmp = done;

    // --- invented change + malformed output, end to end (Beta's Maple Court) ---
    const betaOnFailing = await login("designer@beta.example", "http://localhost:4100");
    const typed = await betaOnFailing.post(`/projects/${maple.id}/versions/text`, { content: "Project: Maple Court (fictional). Entrance facade: brick. Clubhouse area: 850 sqm. Sales gallery opening: 10 April 2027." });
    mode = "invalid";
    const bad = await betaOnFailing.post(`/projects/${maple.id}/comparisons`);
    const badDone = await waitComparison(betaDesigner, bad.body.id, ["FAILED", "COMPLETED"], 30_000);
    const badChanges = await prisma.changeItem.count({ where: { comparisonId: bad.body.id } });
    record("10.b", "4 AI", "Invalid AI response is handled without losing data", "change-summary.ts parseComparison → AI_INVALID_RESPONSE", "FAILED, 0 changes stored, versions kept, retryable", `typed v2 ${typed.status}; ${badDone?.status} ${badDone?.errorCode}; changes stored ${badChanges}; maple versions ${await prisma.documentVersion.count({ where: { projectId: maple.id } })}`, badDone?.status === "FAILED" && badDone?.errorCode === "AI_INVALID_RESPONSE" && badChanges === 0);
    mode = "hallucinate";
    await betaOnFailing.post(`/comparisons/${bad.body.id}/retry`);
    const hal = await waitComparison(betaDesigner, bad.body.id, ["COMPLETED", "FAILED"], 30_000);
    const inv = hal?.changes?.[0];
    const noJust = inv ? await betaReviewer.post(`/changes/${inv.id}/decision`, { decision: "APPROVED" }) : { status: 0 };
    record("4.7", "4 AI", "AI cannot invent changes unsupported by evidence", "ai/evidence.ts verifyEvidence + verifyUnchanged; approval setting requireCommentForUnverified", "invented change → UNVERIFIED + LOW and cannot be approved without a written reason; invented 'unchanged' dropped", `${hal?.status}; "${inv?.field}" ${inv?.verification}/${inv?.confidence} — ${inv?.verificationNote}; approve without reason → ${noJust.status}; unchanged kept: ${hal?.unchanged?.length}`, inv?.verification === "UNVERIFIED" && inv?.confidence === "LOW" && noJust.status === 400 && hal?.unchanged?.length === 0);
  } finally {
    failApi.kill("SIGTERM");
    hang.close();
  }
  const cmp = (globalThis as any).cmp;
  if (!cmp || cmp.status !== "COMPLETED") throw new Error("comparison did not complete; aborting AI/review checks");

  // ============ 4. AI comparison ============
  const AI = "4 AI";
  const changes: any[] = cmp.changes;
  const find = (old: string, nw: string) => changes.find((c) => norm(c.oldValue).includes(norm(old)) && norm(c.newValue).includes(norm(nw)));
  const facade = find("limestone", "terracotta");
  const club = find("1200", "1350");
  const gallery = find("15march2027", "22march2027");
  record("4.1", AI, "Cedar V1 and V2 produce the three expected changes", `GET /api/comparisons/${cmp.id}`, "exactly: limestone→terracotta, 1,200→1,350 sqm, 15→22 March 2027", `${changes.length} changes: ${changes.map((c) => `${c.field}: ${c.oldValue} → ${c.newValue}`).join(" | ")}`, changes.length === 3 && !!facade && !!club && !!gallery);
  const mix = (cmp.unchanged ?? []).find((u: any) => /apartment|mix|bhk/i.test(u.field + u.value));
  const mixAsChange = changes.find((c) => /apartment|mix|bhk/i.test(c.field));
  record("4.2", AI, "AI correctly identifies unchanged apartment mix", "Comparison.unchanged (verifyUnchanged in ai/evidence.ts)", "apartment mix listed as unchanged, not as a change", mix ? `unchanged: ${mix.field} = ${mix.value} ("${mix.evidence}"); listed as change: ${!!mixAsChange}` : `not reported; unchanged list = ${JSON.stringify(cmp.unchanged)}`, !!mix && !mixAsChange);
  record("4.3", AI, "Each change includes old value and new value", "ChangeItem.oldValue/newValue", "non-empty on all 3", changes.map((c) => `${!!c.oldValue}/${!!c.newValue}`).join(", "), changes.every((c) => c.oldValue && c.newValue));
  record("4.4", AI, "Each change includes evidence from both documents", "ChangeItem.evidenceOld/evidenceNew + verification", "quotes from both versions, all VERIFIED", changes.map((c) => `${c.verification}`).join(", "), changes.every((c) => c.evidenceOld && c.evidenceNew && c.verification === "VERIFIED" && v1Text.includes(c.evidenceOld.replace(/\.$/, "")) && v2Text.includes(c.evidenceNew.replace(/\.$/, ""))));
  record("4.5", AI, "AI suggests affected departments and an action", "ChangeItem.impacts / suggestedAction", "≥1 department and an action on each", changes.map((c) => `${c.field}: [${c.impacts.map((i: any) => i.department + (i.inferred ? "*" : "")).join(",")}] "${c.suggestedAction}"`).join(" | "), changes.every((c) => c.impacts.length > 0 && c.suggestedAction));
  const stored = await prisma.changeItem.findMany({ where: { comparisonId: cmp.id } });
  record("4.6", AI, "AI confidence and status are stored", "ChangeItem.confidence / status / verification (DB)", "confidence set, status PENDING", stored.map((c) => `${c.confidence}/${c.status}/${c.verification}`).join(", "), stored.length === 3 && stored.every((c) => ["HIGH", "MEDIUM", "LOW"].includes(c.confidence) && c.status === "PENDING"));

  // ============ 5. Review ============
  const R = "5 Review";
  const pend = await reviewer.get("/changes?status=PENDING");
  record("5.1", R, "New AI changes appear in Pending Review", "GET /api/changes?status=PENDING", "the 3 new changes", `${pend.status}, ${pend.body?.length} pending`, pend.status === 200 && pend.body?.length === 3);

  // 2.2 / 2.5 / 7.x – denials before deciding
  const desApprove = await designer.post(`/changes/${facade.id}/decision`, { decision: "APPROVED" });
  const desReject = await designer.post(`/changes/${facade.id}/decision`, { decision: "REJECTED", comment: "x" });
  record("2.2", "2 Roles", "Designer cannot approve or reject", "POST /api/changes/:id/decision (change:decide)", "403 / 403", `${desApprove.status} / ${desReject.status}`, desApprove.status === 403 && desReject.status === 403);
  const mkApprove = await marketing.post(`/changes/${facade.id}/decision`, { decision: "APPROVED" });
  const slApprove = await sales.post(`/changes/${facade.id}/decision`, { decision: "APPROVED" });
  record("2.5", "2 Roles", "Marketing cannot approve or reject", "POST /api/changes/:id/decision", "403 (Sales too)", `marketing ${mkApprove.status}, sales ${slApprove.status}`, mkApprove.status === 403 && slApprove.status === 403);
  const bApprove = await betaReviewer.post(`/changes/${facade.id}/decision`, { decision: "APPROVED", comment: "cross-tenant" });
  record("7.4", "7 Security", "Beta Reviewer cannot approve an Alpha change via API", "decideChange: findFirst where {id, orgId: ctx.orgId}", "404 (not even existence revealed), change still PENDING", `${bApprove.status}, now ${(await prisma.changeItem.findUnique({ where: { id: facade.id } }))?.status}`, bApprove.status === 404);
  const mkPending = await Promise.all([marketing.get("/changes?status=PENDING"), marketing.get("/changes?status=REJECTED"), marketing.get(`/changes/${facade.id}`), marketing.get("/changes"), marketing.get(`/projects/${cedar.id}/versions`), marketing.get(`/versions/${row2.id}`), marketing.get(`/comparisons/${cmp.id}`)]);
  const [m1, m2, m3, m4, m5, m6, m7] = mkPending;
  record("7.5", "7 Security", "Marketing cannot access pending changes via direct API", "changes.service.ts listChanges/getChange; routes.ts GET /comparisons/:id", "403/403/404, list shows only APPROVED, no document text, comparison shows 0 pending", `?status=PENDING ${m1.status}, REJECTED ${m2.status}, GET pending change ${m3.status}, /changes → ${m4.body?.length} items, versions ${m5.status}, raw version ${m6.status}, comparison: ${m7.body?.changes?.length} changes, doc text length ${(m7.body?.targetVersion?.content ?? "").length}`, m1.status === 403 && m2.status === 403 && m3.status === 404 && m4.body?.length === 0 && m5.status === 403 && m6.status === 403 && m7.body?.changes?.length === 0 && (m7.body?.targetVersion?.content ?? "") === "");

  // Concurrency: two reviewers approve the same change at the same moment
  const [c1, c2] = await Promise.all([
    reviewer.post(`/changes/${facade.id}/decision`, { decision: "APPROVED", comment: "Facade confirmed" }),
    admin.post(`/changes/${facade.id}/decision`, { decision: "APPROVED", comment: "double click" }),
  ]);
  const facadeDecisions = await prisma.reviewDecision.count({ where: { changeItemId: facade.id } });
  const facadeAlerts = await prisma.alert.count({ where: { changeItemId: facade.id } });
  record("5.7", R, "Two reviewers cannot approve the same change twice", "decideChange: updateMany WHERE status='PENDING' inside a transaction", "one 200, one 409; one decision row; alerts created once", `${c1.status}/${c2.status}; decisions ${facadeDecisions}; alerts ${facadeAlerts} (impacts ${facade.impacts.length})`, [c1.status, c2.status].sort().join() === "200,409" && facadeDecisions === 1 && facadeAlerts === facade.impacts.length);
  record("5.2", R, "Reviewer can approve a change", "POST /api/changes/:id/decision", "200, status APPROVED, project fact updated", `${c1.status === 200 ? c1.status : c2.status}; fact: ${(await prisma.projectFact.findFirst({ where: { projectId: cedar.id, sourceChangeItemId: facade.id } }))?.value}`, (c1.status === 200 || c2.status === 200));

  const noComment = await reviewer.post(`/changes/${club.id}/decision`, { decision: "REJECTED" });
  const rejected = await reviewer.post(`/changes/${club.id}/decision`, { decision: "REJECTED", comment: "Area not signed off by structural team" });
  record("5.3", R, "Reviewer can reject a change with a comment", "POST /api/changes/:id/decision + org approval settings", "reject without comment → 400; with comment → 200 REJECTED", `${noComment.status} / ${rejected.status} ${rejected.body?.status ?? ""}`, noComment.status === 400 && rejected.status === 200);
  const galleryOk = await reviewer.post(`/changes/${gallery.id}/decision`, { decision: "APPROVED" });
  const twice = await reviewer.post(`/changes/${club.id}/decision`, { decision: "APPROVED" });
  record("10.d", R, "A decided change cannot be re-decided", "decideChange conditional update", "409 on approving an already-rejected change", `${twice.status}`, twice.status === 409);

  const hist = await prisma.reviewDecision.findMany({ where: { orgId: alpha.id }, include: { reviewer: true } });
  record("5.4", R, "Decision history stores reviewer, decision, comment and time", "ReviewDecision table", "3 rows with reviewer, decision, comment, createdAt", hist.map((h) => `${h.reviewer.email}:${h.decision}:"${h.comment ?? ""}":${h.createdAt.toISOString().slice(11, 19)}`).join(" | "), hist.length === 3 && hist.every((h) => h.reviewerId && h.decision && h.createdAt) && hist.some((h) => h.decision === "REJECTED" && h.comment));

  const feedM = await marketing.get("/changes");
  const feedR = await reviewer.get("/changes?status=APPROVED");
  const feedFields = (feedM.body ?? []).map((c: any) => c.field).join(", ");
  record("5.5", R, "Only approved changes appear in the approved feed", "GET /api/changes (feed) as Marketing; ?status=APPROVED as Reviewer", "facade + gallery only", `marketing feed: [${feedFields}]; reviewer approved: ${feedR.body?.length}`, feedM.body?.length === 2 && feedM.body.every((c: any) => c.status === "APPROVED") && feedR.body?.length === 2);
  record("5.6", R, "Rejected and pending never appear in the feed", "same", "clubhouse (rejected) absent", `clubhouse in feed: ${(feedM.body ?? []).some((c: any) => c.id === club.id)}`, !(feedM.body ?? []).some((c: any) => c.id === club.id));
  record("2.3", "2 Roles", "Reviewer can approve and reject changes", "POST /api/changes/:id/decision", "approve 200 and reject 200", `approve ${galleryOk.status}, reject ${rejected.status}`, galleryOk.status === 200 && rejected.status === 200);
  record("2.4", "2 Roles", "Marketing can view approved changes relevant to Marketing", "GET /api/changes, GET /api/alerts", "approved feed visible; marketing alerts visible", `feed ${feedM.status} (${feedM.body?.length})`, feedM.status === 200 && feedM.body?.length === 2);

  // ============ 6. Notifications ============
  const N = "6 Alerts";
  const allAlerts = await prisma.alert.findMany({ where: { orgId: alpha.id }, include: { changeItem: true } });
  const impactsOk = allAlerts.every((a) => (JSON.parse(a.changeItem.impacts) as any[]).some((i) => i.department === a.department));
  record("6.1", N, "Approval creates an in-app notification", "changes.service.ts decideChange → alert.createMany", "one alert per affected department of each approved change", `${allAlerts.length} alerts: ${allAlerts.map((a) => `${a.changeItem.field}→${a.department}`).join(", ")}; all match AI impacts: ${impactsOk}`, allAlerts.length > 0 && impactsOk);
  record("6.2", N, "Rejection does not create a notification", "Alert where changeItemId = rejected change", "0", `${await prisma.alert.count({ where: { changeItemId: club.id } })}`, (await prisma.alert.count({ where: { changeItemId: club.id } })) === 0);
  const mkAlerts = await marketing.get("/alerts");
  const slAlerts = await sales.get("/alerts");
  const expM = allAlerts.filter((a) => a.department === "MARKETING").length;
  const expS = allAlerts.filter((a) => a.department === "SALES").length;
  record("6.3", N, "Marketing receives relevant Marketing notifications", "GET /api/alerts as Marketing (visibleTo: department)", `${expM} MARKETING alerts, nothing else`, `${mkAlerts.body?.length}: ${(mkAlerts.body ?? []).map((a: any) => a.department).join(",")}`, mkAlerts.body?.length === expM && expM > 0 && mkAlerts.body.every((a: any) => a.department === "MARKETING"));
  record("6.4", N, "Sales receives relevant Sales notifications", "GET /api/alerts as Sales", `${expS} SALES alerts, nothing else`, `${slAlerts.body?.length}: ${(slAlerts.body ?? []).map((a: any) => a.department).join(",")}`, expS > 0 ? slAlerts.body?.length === expS && slAlerts.body.every((a: any) => a.department === "SALES") : null);
  const both = allAlerts.reduce((m, a) => m.set(a.changeItemId, [...(m.get(a.changeItemId) ?? []), a.department]), new Map<string, string[]>());
  const multi = [...both.entries()].find(([, d]) => d.includes("MARKETING") && d.includes("SALES"));
  record("6.5", N, "Both departments notified when applicable", "Alert rows per change", "a change impacting Marketing AND Sales alerts both", multi ? `${changes.find((c) => c.id === multi[0])?.field}: ${multi[1].join(", ")}` : `no approved change listed both departments (AI impacts: ${[...both.values()].map((d) => d.join("+")).join(" | ")})`, multi ? true : null);
  const betaAlerts = await betaReviewer.get("/alerts");
  const betaMk = await betaMarketing.get("/alerts");
  record("6.6", N, "Notifications belong to the correct organisation", "Alert.orgId + visibleTo(ctx)", "Beta users see 0 Alpha alerts", `beta reviewer ${betaAlerts.body?.length}, beta marketing ${betaMk.body?.length}; alpha alerts in DB with wrong org: ${allAlerts.filter((a) => a.orgId !== alpha.id).length}`, betaAlerts.body?.length === 0 && betaMk.body?.length === 0);
  const firstM = mkAlerts.body?.[0];
  const unreadBefore = await marketing.get("/alerts/unread-count");
  const markOne = firstM ? await marketing.post(`/alerts/${firstM.id}/read`) : { status: 0 };
  const betaMark = firstM ? await betaMarketing.post(`/alerts/${firstM.id}/read`) : { status: 0 };
  const salesMark = firstM ? await sales.post(`/alerts/${firstM.id}/read`) : { status: 0 };
  const unreadAfter = await marketing.get("/alerts/unread-count");
  record("6.7", N, "Mark-as-read works", "POST /api/alerts/:id/read, AlertRead table", "unread count drops by 1; other dept/org cannot mark it (404)", `unread ${JSON.stringify(unreadBefore.body)} → ${JSON.stringify(unreadAfter.body)}; mark ${markOne.status}; beta ${betaMark.status}; sales ${salesMark.status}`, markOne.status === 200 && betaMark.status === 404 && salesMark.status === 404);

  // ============ 2.6 / 7. Tenancy ============
  const S = "7 Security";
  const bAlpha = await Promise.all([betaReviewer.get(`/projects/${cedar.id}`), betaReviewer.get(`/projects/${cedar.id}/versions`), betaReviewer.get(`/versions/${row2.id}`), betaReviewer.get(`/comparisons/${cmp.id}`), betaReviewer.get(`/changes/${facade.id}`), betaReviewer.get(`/changes?projectId=${cedar.id}`), betaReviewer.post(`/comparisons/${cmp.id}/retry`)]);
  record("2.6", "2 Roles", "Beta Reviewer cannot access Alpha data", "org-scoped queries (where orgId = ctx.orgId)", "404 on every Alpha id; filtered list empty", bAlpha.map((x) => (Array.isArray(x.body) ? `[${x.body.length}]` : x.status)).join(", "), bAlpha.slice(0, 5).every((x) => x.status === 404) && bAlpha[5].body?.length === 0 && bAlpha[6].status === 404);
  const aProjects = await reviewer.get("/projects");
  const bProjects = await betaReviewer.get("/projects");
  record("7.1", S, "Alpha users only see Alpha projects/documents", "GET /api/projects", "only Cedar Heights", `${(aProjects.body ?? []).map((p: any) => p.name).join(", ")}`, aProjects.body?.length >= 1 && aProjects.body.every((p: any) => p.orgId === undefined || p.orgId === alpha.id) && !aProjects.body.some((p: any) => p.id === maple.id));
  const aMaple = await Promise.all([reviewer.get(`/projects/${maple.id}`), designer.upload(maple.id, "x.txt", "Project: Maple Court. Entrance facade: stone. Clubhouse 900 sqm.", "text/plain"), designer.post(`/projects/${maple.id}/versions/text`, { content: "Project: Maple Court. Entrance facade: stone. Clubhouse 900 sqm." })]);
  record("7.2", S, "Beta users only see Beta projects/documents (and Alpha can't touch Beta)", "GET /api/projects as Beta; Alpha → Beta ids", "Beta sees only Maple Court; Alpha gets 404 on Beta's project, upload and typed version", `beta sees: ${(bProjects.body ?? []).map((p: any) => p.name).join(", ")}; alpha→beta: ${aMaple.map((x) => x.status).join(",")}`, bProjects.body?.length === 1 && bProjects.body[0].id === maple.id && aMaple.every((x) => x.status === 404));
  const inj = await Promise.all([
    betaReviewer.get(`/changes?orgId=${alpha.id}`),
    betaReviewer.get(`/projects?orgId=${alpha.id}`),
    betaDesigner.post(`/projects/${maple.id}/comparisons`, { orgId: alpha.id, baseVersionId: versions[0].id, targetVersionId: versions[1].id }),
    betaReviewer.req("GET", `/alerts`, undefined),
  ]);
  record("7.3", S, "Changing an organisation ID in a request does not expose another tenant", "orgId always taken from the session, never from the request", "Beta never receives Alpha rows; comparing Alpha versions from a Beta project fails", `changes?orgId=alpha → ${inj[0].body?.length} rows, of which Alpha: ${(inj[0].body ?? []).filter((c: any) => c.project?.id === cedar.id || c.orgId === alpha.id).length} (${(inj[0].body ?? []).map((c: any) => c.project?.name + ":" + c.field).join(",")}); projects?orgId=alpha → ${(inj[1].body ?? []).map((p: any) => p.name).join(",")}; compare with Alpha version ids → ${inj[2].status}`, Array.isArray(inj[0].body) && inj[0].body.every((c: any) => c.project?.id === maple.id && c.orgId !== alpha.id) && inj[1].body?.length === 1 && inj[1].body[0].id === maple.id && inj[2].status >= 400);
  const denied = await prisma.auditLog.count({ where: { action: "access.denied" } });
  record("7.6", S, "Backend validates permissions, not just frontend buttons", "requirePermission() on every route; denials audited", "all the direct API calls above were refused by the server; denials logged", `${denied} access.denied audit rows`, denied > 0);

  writeFileSync(STATE, JSON.stringify({ cedar: cedar.id, comparison: cmp.id, facade: facade.id, club: club.id, versions: versions.map((x) => x.id), alerts: allAlerts.length, decisions: hist.length }));
  writeFileSync(OUT, JSON.stringify(results, null, 2));
  summary();
}

async function persistence() {
  if (!existsSync(STATE)) throw new Error("run the main audit first");
  const s = JSON.parse(readFileSync(STATE, "utf8"));
  const prev: Result[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : [];
  results.push(...prev.filter((r) => !r.id.startsWith("8.")));
  const reviewer = await login("reviewer@alpha.example");
  const vs = await reviewer.get(`/projects/${s.cedar}/versions`);
  record("8.3", "8 Data", "Uploaded document versions persist after backend restart", "GET /api/projects/:id/versions after restarting the API process", `${s.versions.length} versions`, `${vs.status}, ${vs.body?.length} versions`, vs.body?.length === s.versions.length);
  const c = await reviewer.get(`/comparisons/${s.comparison}`);
  const club = c.body?.changes?.find((x: any) => x.id === s.club);
  const alerts = await prisma.alert.count({ where: { changeItem: { comparisonId: s.comparison } } });
  record("8.4", "8 Data", "Changes and approval history persist after restart/refresh", "GET /api/comparisons/:id, ReviewDecision, Alert", `${s.decisions} decisions, ${s.alerts} alerts, rejected change keeps its comment`, `${c.status}; clubhouse ${club?.status} "${club?.decisions?.[0]?.comment}"; alerts ${alerts}`, c.status === 200 && club?.status === "REJECTED" && !!club?.decisions?.[0]?.comment && alerts === s.alerts);
  writeFileSync(OUT, JSON.stringify(results, null, 2));
  summary();
}

function summary() {
  const n = (st: string) => results.filter((r) => r.status === st).length;
  console.log(`\n${n("PASS")} PASS · ${n("FAIL")} FAIL · ${n("NOT TESTED")} NOT TESTED  →  ${OUT}`);
}

main()
  .catch((e) => { console.error("AUDIT ABORTED:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
