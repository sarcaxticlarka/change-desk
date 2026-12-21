import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, Cpu, Equal, RotateCcw, Sparkles } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useApi, usePolling } from "../lib/hooks";
import { api, ApiError } from "../lib/api";
import type { Change, ComparisonDetail } from "../lib/types";
import { ComparisonStatusBadge, Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { ChangeCard } from "../components/ChangeCard";
import { useToast } from "../components/Toast";
import { dateTime } from "../lib/format";

export function ComparisonPage() {
  const { comparisonId } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, reload, setData } = useApi<ComparisonDetail>(`/comparisons/${comparisonId}`);
  const [retrying, setRetrying] = useState(false);
  const running = data?.status === "PENDING" || data?.status === "PROCESSING";
  usePolling(() => void reload(), 1500, running);

  if (error) return <div className="page"><ErrorBanner error={error} /></div>;
  if (!data) return <div className="page"><Skeleton h={300} /></div>;

  const retry = async () => {
    setRetrying(true);
    try {
      await api.post(`/comparisons/${data.id}/retry`);
      await reload();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Retry failed");
    } finally {
      setRetrying(false);
    }
  };

  const onDecided = (updated: Change) =>
    setData((d) => (d ? { ...d, changes: d.changes.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)) } : d));

  const tokens = (data.promptTokens ?? 0) + (data.completionTokens ?? 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Link to={`/app/projects/${data.project.id}`} className="btn btn-ghost btn-sm" style={{ marginLeft: -12 }}>
            <ArrowLeft /> {data.project.name}
          </Link>
          <h1 style={{ marginTop: 6 }}>
            v{data.baseVersion.versionNumber} → v{data.targetVersion.versionNumber} change summary
          </h1>
          <p className="lead">
            AI-detected differences between <b>{data.baseVersion.fileName}</b> and <b>{data.targetVersion.fileName}</b>. Nothing here is current until a reviewer approves it.
          </p>
        </div>
        <ComparisonStatusBadge status={data.status} />
      </div>

      <div className="split">
        <div className="stack" style={{ gap: 16 }}>
          {running && (
            <div className="card card-pad row" style={{ gap: 14 }}>
              <div className="stat-icon"><Sparkles className="pulse" /></div>
              <div>
                <h3>AI is comparing the two versions…</h3>
                <span className="muted">This usually takes a few seconds. You can leave this page — the result is saved.</span>
              </div>
            </div>
          )}
          {data.status === "FAILED" && (
            <div className="card card-pad stack">
              <div className="row" style={{ alignItems: "flex-start" }}>
                <div className="stat-icon" style={{ background: "var(--bad-soft)", color: "var(--bad)" }}><AlertTriangle /></div>
                <div style={{ flex: 1 }}>
                  <h3>The AI comparison did not complete</h3>
                  <p className="muted" style={{ marginTop: 4 }}>{data.errorMessage}</p>
                  <div className="row-wrap" style={{ marginTop: 10 }}>
                    <span className="tag">{data.errorCode}</span>
                    <span className="tag">attempt {data.attempts}</span>
                  </div>
                </div>
              </div>
              {can("comparison:run") && (
                <button className="btn btn-dark" style={{ alignSelf: "flex-start" }} onClick={retry} disabled={retrying}>
                  {retrying ? <span className="spinner" /> : <RotateCcw />} Retry comparison
                </button>
              )}
            </div>
          )}
          {data.status === "COMPLETED" && data.changes.length === 0 && (
            <div className="card"><Empty title={can("change:read_pending") ? "No changes detected" : "No approved changes yet"}>
              {can("change:read_pending") ? "The AI found no factual differences between these versions." : "Only approved changes are visible to your role."}
            </Empty></div>
          )}
          {data.changes.map((c) => (
            <ChangeCard key={c.id} change={{ ...c, comparison: undefined }} onDecided={onDecided} inComparison />
          ))}
        </div>

        <aside className="stack" style={{ gap: 16, position: "sticky", top: 82 }}>
          <div className="dark-band stack" style={{ gap: 12 }}>
            <Eyebrow><Cpu size={12} /> AI run</Eyebrow>
            <div className="stack" style={{ gap: 8, fontSize: 13 }}>
              <Row k="Model" v={data.model ?? "—"} />
              <Row k="Latency" v={data.latencyMs ? `${(data.latencyMs / 1000).toFixed(2)} s` : "—"} />
              <Row k="Tokens" v={tokens ? tokens.toLocaleString() : "—"} />
              <Row k="Attempts" v={String(data.attempts)} />
              <Row k="Run by" v={data.createdBy.name} />
              <Row k="Started" v={dateTime(data.createdAt)} />
            </div>
          </div>
          {data.status === "COMPLETED" && (
            <div className="card card-pad stack" style={{ gap: 10 }}>
              <Eyebrow><Equal size={12} /> Unchanged · {data.unchanged?.length ?? 0}</Eyebrow>
              {(data.unchanged ?? []).length === 0 ? (
                <span className="faint" style={{ fontSize: 13 }}>No unchanged fields reported.</span>
              ) : (
                data.unchanged.map((u) => (
                  <div key={u.field} className="stack" style={{ gap: 2, fontSize: 13 }} title={`Found in both versions: “${u.evidence}”`}>
                    <div className="between"><span className="muted">{u.field}</span><b style={{ fontWeight: 500 }}>{u.value}</b></div>
                  </div>
                ))
              )}
              <span className="faint" style={{ fontSize: 11.5 }}>Each value is quoted identically in v{data.baseVersion.versionNumber} and v{data.targetVersion.versionNumber}, checked by the server.</span>
            </div>
          )}
          {can("document:read") && (
            <div className="card window">
              <div className="window-bar">
                <div className="traffic"><i /><i /><i /></div>
                <span className="eyebrow">Source · v{data.targetVersion.versionNumber}</span>
              </div>
              <pre className="mono" style={{ margin: 0, padding: 16, whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.7, maxHeight: 320, overflow: "auto" }}>
                {data.targetVersion.content}
              </pre>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="between">
      <span style={{ color: "#8a8a8a" }}>{k}</span>
      <span className="mono" style={{ color: "#fff" }}>{v}</span>
    </div>
  );
}
