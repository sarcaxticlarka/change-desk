import { useMemo, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { useApi } from "../lib/hooks";
import type { Change, ChangeStatus, ProjectSummary } from "../lib/types";
import { ChangeCard } from "../components/ChangeCard";
import { Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";

const STATUSES: (ChangeStatus | "ALL")[] = ["PENDING", "APPROVED", "REJECTED", "ALL"];

/** Pending-review screen. Filters are applied server-side via query params. */
export function ReviewPage() {
  const [status, setStatus] = useState<ChangeStatus | "ALL">("PENDING");
  const [projectId, setProjectId] = useState("");
  const [verification, setVerification] = useState("");
  const projects = useApi<ProjectSummary[]>("/projects");

  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (status !== "ALL") q.set("status", status);
    if (projectId) q.set("projectId", projectId);
    if (verification) q.set("verification", verification);
    return `/changes?${q}`;
  }, [status, projectId, verification]);
  const { data, error, loading, setData } = useApi<Change[]>(query);
  const all = useApi<Change[]>("/changes");
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: all.data?.length ?? 0 };
    all.data?.forEach((x) => (c[x.status] = (c[x.status] ?? 0) + 1));
    return c;
  }, [all.data]);

  const onDecided = (u: Change) => {
    setData((d) => (d ? (status === "PENDING" ? d.filter((c) => c.id !== u.id) : d.map((c) => (c.id === u.id ? u : c))) : d));
    void all.reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Eyebrow index="Review">Approval gate</Eyebrow>
          <h1 style={{ marginTop: 6 }}>Pending review</h1>
          <p className="lead">Only approved changes become current and reach Marketing &amp; Sales. Every decision is recorded.</p>
        </div>
      </div>

      <div className="between" style={{ flexWrap: "wrap" }}>
        <div className="segmented" role="tablist" aria-label="Status filter">
          {STATUSES.map((s) => (
            <button key={s} className={status === s ? "active" : ""} onClick={() => setStatus(s)}>
              {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
              <span className="n">{counts[s] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="row">
          <select className="select" value={verification} onChange={(e) => setVerification(e.target.value)} aria-label="Evidence filter">
            <option value="">Any evidence</option>
            <option value="VERIFIED">Evidence verified</option>
            <option value="UNVERIFIED">Unverified only</option>
          </select>
          <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project filter">
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ErrorBanner error={error} />
      {loading && !data && <Skeleton h={320} />}
      {data?.length === 0 && (
        <div className="card">
          <Empty icon={<ClipboardCheck size={20} />} title={status === "PENDING" ? "Inbox zero" : "Nothing here"}>
            {status === "PENDING" ? "No changes are waiting for review." : "No changes match these filters."}
          </Empty>
        </div>
      )}
      <div className="stack" style={{ gap: 16 }}>
        {data?.map((c) => <ChangeCard key={c.id} change={c} onDecided={onDecided} showProject />)}
      </div>
    </div>
  );
}
