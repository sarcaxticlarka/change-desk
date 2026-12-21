import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Eye, FileText, GitCompare, History, RotateCcw, Sparkles, Upload, CheckCircle2, PenLine, Save, Undo2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useApi, usePolling } from "../lib/hooks";
import { api, ApiError } from "../lib/api";
import type { ComparisonSummary, ProjectDetail, Version } from "../lib/types";
import { ComparisonStatusBadge, Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { useToast } from "../components/Toast";
import { bytes, dateTime, timeAgo } from "../lib/format";

type Tab = "versions" | "comparisons" | "current";

export function ProjectPage() {
  const { projectId } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("versions");
  const project = useApi<ProjectDetail>(`/projects/${projectId}`);
  const versions = useApi<Version[]>(can("document:read") ? `/projects/${projectId}/versions` : null);
  const comparisons = useApi<ComparisonSummary[]>(can("document:read") ? `/projects/${projectId}/comparisons` : null);
  const [viewing, setViewing] = useState<Version | null>(null);
  const [running, setRunning] = useState(false);

  const active = comparisons.data?.some((c) => c.status === "PENDING" || c.status === "PROCESSING") ?? false;
  usePolling(() => void comparisons.reload(), 2000, active);

  if (project.error) return <div className="page"><ErrorBanner error={project.error} /></div>;
  if (!project.data) return <div className="page"><Skeleton h={220} /></div>;
  const p = project.data;
  const vs = versions.data ?? [];

  const runComparison = async () => {
    setRunning(true);
    try {
      const c = await api.post<ComparisonSummary & { reused: boolean }>(`/projects/${projectId}/comparisons`, {});
      toast("ok", c.reused ? "These versions were already compared — opening the result." : "AI comparison started.");
      navigate(`/app/comparisons/${c.id}`);
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Could not start comparison");
    } finally {
      setRunning(false);
    }
  };

  const retry = async (id: string) => {
    try {
      await api.post(`/comparisons/${id}/retry`);
      toast("ok", "Retrying comparison…");
      void comparisons.reload();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Retry failed");
    }
  };

  return (
    <div className="page">
      <section
        className="card"
        style={{
          overflow: "hidden",
          display: "grid",
          gridTemplateColumns: "minmax(0,1fr) 320px",
        }}
      >
        <div className="card-pad stack" style={{ gap: 14, padding: 28 }}>
          <Eyebrow index={p.code}>Project</Eyebrow>
          <h1>{p.name}</h1>
          <p className="muted">{p.location}</p>
          <div className="row-wrap">
            <span className="tag">
              <FileText /> {vs.length} versions
            </span>
            <span className="tag">
              <CheckCircle2 /> {p.currentFacts.length} approved values
            </span>
          </div>
          <div className="row-wrap" style={{ marginTop: 6, gap: 12, alignItems: "center" }}>
            {can("comparison:run") && (
              <button className="btn btn-accent" disabled={vs.length < 2 || running} onClick={runComparison} title={vs.length < 2 ? "Upload at least two versions" : undefined}>
                {running ? <span className="spinner" /> : <Sparkles />} Compare latest versions with AI
              </button>
            )}
            {vs.length >= 2 ? (
              <span className="faint" style={{ fontSize: 12.5 }}>
                v{vs[1].versionNumber} → v{vs[0].versionNumber}
              </span>
            ) : (
              <span className="muted" style={{ fontSize: 13 }}>
                {vs.length === 0
                  ? "No versions yet."
                  : "Only one version so far — AI compares an old and a new version."}{" "}
                {can("document:upload")
                  ? <b style={{ fontWeight: 500 }}>Upload or type the revised brief below to create v{vs.length + 1}.</b>
                  : "A designer needs to add the revised brief first."}
              </span>
            )}
          </div>
        </div>
        <div style={{ background: `var(--paper-2) url(${p.coverImage}) center/cover`, minHeight: 220 }} />
      </section>

      <div className="card window">
        <div className="tabs" role="tablist">
          {can("document:read") && (
            <button className={tab === "versions" ? "active" : ""} onClick={() => setTab("versions")}>
              <History /> Versions <span className="tab-count">{vs.length}</span>
            </button>
          )}
          {can("document:read") && (
            <button className={tab === "comparisons" ? "active" : ""} onClick={() => setTab("comparisons")}>
              <GitCompare /> AI comparisons <span className="tab-count">{comparisons.data?.length ?? 0}</span>
            </button>
          )}
          <button className={tab === "current" || !can("document:read") ? "active" : ""} onClick={() => setTab("current")}>
            <CheckCircle2 /> Current approved values <span className="tab-count">{p.currentFacts.length}</span>
          </button>
        </div>

        {tab === "versions" && can("document:read") && (
          <div>
            {can("document:upload") && (
              <div style={{ padding: 20, borderBottom: "1px solid var(--line)" }}>
                <NewVersionPanel
                  projectId={p.id}
                  latest={vs[0]}
                  canCompare={can("comparison:run")}
                  onSaved={() => { void versions.reload(); void project.reload(); }}
                  onCompared={(id) => navigate(`/app/comparisons/${id}`)}
                />
              </div>
            )}
            {vs.length === 0 && <Empty icon={<FileText size={20} />} title="No versions yet">Upload the first project brief (.txt or text-based .pdf).</Empty>}
            <div className="timeline">
              {vs.map((v, i) => (
                <div className="tl-item" key={v.id}>
                  <div className={`vchip ${i === 0 ? "latest" : ""}`}>v{v.versionNumber}</div>
                  <div>
                    <div className="row" style={{ gap: 8 }}>
                      <b style={{ fontWeight: 500 }}>{v.fileName}</b>
                      {i === 0 && <span className="badge badge-accent plain">Latest</span>}
                      {v.fileName.startsWith("typed-in-browser") && <span className="tag"><PenLine /> Typed in browser</span>}
                    </div>
                    <div className="faint" style={{ fontSize: 12.5 }}>
                      {v.uploadedBy.name} · {dateTime(v.createdAt)} · {bytes(v.sizeBytes)} · {v.mimeType === "application/pdf" ? "PDF" : "TXT"}
                    </div>
                  </div>
                  <button
                    className="btn btn-light btn-sm"
                    onClick={async () => setViewing(await api.get<Version>(`/versions/${v.id}`))}
                  >
                    <Eye /> View
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "comparisons" && can("document:read") && (
          <div>
            {comparisons.data?.length === 0 && <Empty icon={<GitCompare size={20} />} title="No comparisons yet">Upload two versions, then run an AI comparison.</Empty>}
            {comparisons.data?.map((c) => (
              <div className="tl-item" key={c.id} style={{ gridTemplateColumns: "auto 1fr auto" }}>
                <ComparisonStatusBadge status={c.status} />
                <div>
                  <b style={{ fontWeight: 500 }}>
                    v{c.baseVersion.versionNumber} → v{c.targetVersion.versionNumber}
                  </b>{" "}
                  <span className="muted">· {c.status === "COMPLETED" ? `${c._count.changes} change(s) found` : c.errorMessage ?? "Waiting for AI…"}</span>
                  <div className="faint" style={{ fontSize: 12.5 }}>
                    {c.createdBy.name} · {timeAgo(c.createdAt)} · attempt {c.attempts}
                    {c.model && ` · ${c.model}`}
                    {c.latencyMs && ` · ${(c.latencyMs / 1000).toFixed(1)}s`}
                  </div>
                </div>
                <div className="row">
                  {c.status === "FAILED" && can("comparison:run") && (
                    <button className="btn btn-light btn-sm" onClick={() => retry(c.id)}>
                      <RotateCcw /> Retry
                    </button>
                  )}
                  <Link to={`/app/comparisons/${c.id}`} className="btn btn-dark btn-sm">
                    Open <ArrowRight />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {(tab === "current" || !can("document:read")) && (
          <div>
            {p.currentFacts.length === 0 && (
              <Empty icon={<CheckCircle2 size={20} />} title="No approved changes yet">
                Values appear here only after a reviewer approves a change. Pending AI findings are never shown as current.
              </Empty>
            )}
            {p.currentFacts.map((f) => (
              <div className="fact" key={f.field}>
                <div>
                  <span className="eyebrow">{f.field}</span>
                  <div className="faint" style={{ fontSize: 12 }}>
                    was {f.previousValue ?? "—"} · approved {timeAgo(f.approvedAt)}
                  </div>
                </div>
                <div className="v">{f.value ?? "—"}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {viewing && (
        <div
          onClick={() => setViewing(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(5,5,6,.45)", backdropFilter: "blur(4px)", display: "grid", placeItems: "center", zIndex: 50, padding: 20 }}
        >
          <div className="card window" style={{ width: "min(760px, 100%)", boxShadow: "var(--shadow-3)" }} onClick={(e) => e.stopPropagation()}>
            <div className="window-bar">
              <div className="traffic"><i /><i /><i /></div>
              <span className="eyebrow">v{viewing.versionNumber} · {viewing.fileName}</span>
              <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setViewing(null)}>Close</button>
            </div>
            <pre className="mono" style={{ margin: 0, padding: 22, whiteSpace: "pre-wrap", maxHeight: "60vh", overflow: "auto", fontSize: 13, lineHeight: 1.7 }}>
              {viewing.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

function UploadBox({ projectId, nextVersion, onUploaded }: { projectId: string; nextVersion: number; onUploaded: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    // Client-side checks are for UX only; the server re-validates everything.
    if (!/\.(txt|pdf)$/i.test(file.name)) return setError("Only .txt and text-based .pdf files are accepted.");
    if (file.size > 2 * 1024 * 1024) return setError("File is too large (max 2 MB).");
    setBusy(true);
    try {
      const v = await api.upload<Version>(`/projects/${projectId}/versions`, file);
      toast("ok", `Uploaded ${file.name} as v${v.versionNumber}`);
      onUploaded();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void send(e.dataTransfer.files[0]);
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div
        className={`dropzone ${drag ? "drag" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        role="button"
        tabIndex={0}
      >
        <div className="ico">{busy ? <span className="spinner" /> : <Upload size={20} />}</div>
        <b style={{ fontWeight: 500, color: "var(--ink)" }}>{busy ? "Uploading…" : `Drop the revised brief here to create v${nextVersion}`}</b>
        <span className="faint" style={{ fontSize: 12.5 }}>.txt or text-based .pdf · max 2 MB · previous versions are never overwritten</span>
        <input ref={input} type="file" accept=".txt,.pdf,text/plain,application/pdf" hidden onChange={(e) => void send(e.target.files?.[0])} />
      </div>
      {error && <div className="banner-error">{error}</div>}
    </div>
  );
}

const TEMPLATE = `Project: <project name>.
Entrance facade: <material>.
Clubhouse area: <area> sqm.
Sales gallery opening: <date>.
Apartment mix: <unit types>.`;

/** Lines in `next` that are not in `prev` (cheap, order-insensitive change counter for the editor). */
function changedLines(prev: string, next: string) {
  const before = new Set(prev.split("\n").map((l) => l.trim()).filter(Boolean));
  return next.split("\n").map((l) => l.trim()).filter((l) => l && !before.has(l)).length;
}

/**
 * Create the next version either from a file or by typing/editing the brief in the browser
 * (for teams without a version file). Both paths create a new immutable version on the server.
 */
function NewVersionPanel({ projectId, latest, canCompare, onSaved, onCompared }: {
  projectId: string;
  latest?: Version;
  canCompare: boolean;
  onSaved: () => void;
  onCompared: (comparisonId: string) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<"file" | "text">("file");
  const [base, setBase] = useState<string>("");
  const [text, setText] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "compare">(null);
  const [error, setError] = useState<string | null>(null);
  const next = (latest?.versionNumber ?? 0) + 1;

  // Load the latest version's text as the starting point whenever the editor opens or a new version lands.
  useEffect(() => {
    if (mode !== "text") return;
    if (!latest) { setBase(""); setText(TEMPLATE); return; }
    setLoading(true);
    api.get<Version>(`/versions/${latest.id}`)
      .then((v) => { setBase(v.content ?? ""); setText(v.content ?? ""); })
      .catch(() => setError("Could not load the latest version"))
      .finally(() => setLoading(false));
  }, [mode, latest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = useMemo(() => (latest ? changedLines(base, text) : 0), [base, text, latest]);
  const unchanged = !!latest && text.trim() === base.trim();

  const save = async (thenCompare: boolean) => {
    setError(null);
    if (text.trim().length < 20) return setError("Write at least a few lines (20+ characters).");
    setBusy(thenCompare ? "compare" : "save");
    try {
      const v = await api.post<Version>(`/projects/${projectId}/versions/text`, { content: text });
      toast("ok", `Saved as v${v.versionNumber}`);
      onSaved();
      if (thenCompare) {
        const c = await api.post<ComparisonSummary>(`/projects/${projectId}/comparisons`, {});
        toast("ok", `AI is comparing v${v.versionNumber - 1} → v${v.versionNumber}…`);
        onCompared(c.id);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div>
          <b style={{ fontWeight: 500, color: "var(--ink)" }}>Create v{next}</b>
          <div className="faint" style={{ fontSize: 12.5 }}>Upload the revised brief, or type the changes directly — previous versions are never overwritten.</div>
        </div>
        <div className="segmented" role="tablist" aria-label="How to add the new version">
          <button className={mode === "file" ? "active" : ""} onClick={() => setMode("file")}><Upload size={14} /> Upload file</button>
          <button className={mode === "text" ? "active" : ""} onClick={() => setMode("text")}><PenLine size={14} /> Write or edit</button>
        </div>
      </div>

      {mode === "file" && <UploadBox projectId={projectId} nextVersion={next} onUploaded={onSaved} />}

      {mode === "text" && (
        <div className="stack" style={{ gap: 10 }}>
          <div style={{ position: "relative" }}>
            <textarea
              className="textarea mono"
              style={{ width: "100%", minHeight: 220, fontSize: 13.5, lineHeight: 1.7, resize: "vertical" }}
              value={loading ? "Loading latest version…" : text}
              disabled={loading}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              aria-label={`Text of version ${next}`}
            />
          </div>
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <span className="faint" style={{ fontSize: 12.5 }}>
              {latest
                ? unchanged
                  ? `Starting from v${latest.versionNumber}. Edit any value, e.g. "Clubhouse area: 1,350 sqm".`
                  : `${changed} line${changed === 1 ? "" : "s"} changed from v${latest.versionNumber} · ${text.length.toLocaleString()} characters`
                : "First version: replace the placeholders with the project's details."}
            </span>
            <div className="row" style={{ gap: 8 }}>
              {latest && !unchanged && (
                <button className="btn btn-ghost btn-sm" onClick={() => setText(base)} disabled={!!busy}><Undo2 /> Reset</button>
              )}
              <button className="btn btn-light" onClick={() => save(false)} disabled={!!busy || loading || unchanged}>
                {busy === "save" ? <span className="spinner" /> : <Save />} Save as v{next}
              </button>
              {latest && canCompare && (
                <button className="btn btn-accent" onClick={() => save(true)} disabled={!!busy || loading || unchanged}>
                  {busy === "compare" ? <span className="spinner" /> : <Sparkles />} Save & compare with AI
                </button>
              )}
            </div>
          </div>
          {error && <div className="banner-error">{error}</div>}
        </div>
      )}
    </div>
  );
}
