import { useApi } from "../lib/hooks";
import type { AuditEntry } from "../lib/types";
import { ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { dateTime } from "../lib/format";

const TONE: Record<string, string> = {
  "access.denied": "badge-bad",
  "auth.login_failed": "badge-bad",
  "change.approved": "badge-ok",
  "change.rejected": "badge-warn",
};

export function AuditPage() {
  const { data, error, loading } = useApi<AuditEntry[]>("/audit");
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Eyebrow index="Audit">Append-only</Eyebrow>
          <h1 style={{ marginTop: 6 }}>Audit log</h1>
          <p className="lead">Logins, uploads, AI runs, decisions and denied access attempts for this organisation.</p>
        </div>
      </div>
      <ErrorBanner error={error} />
      {loading && !data && <Skeleton h={300} />}
      {data && (
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="table">
            <thead>
              <tr>
                <th className="eyebrow">When</th>
                <th className="eyebrow">Event</th>
                <th className="eyebrow">Actor</th>
                <th className="eyebrow">Details</th>
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id}>
                  <td className="mono faint" style={{ whiteSpace: "nowrap" }}>{dateTime(e.createdAt)}</td>
                  <td><span className={`badge plain ${TONE[e.action] ?? "badge-neutral"}`}>{e.action}</span></td>
                  <td>{e.actor}</td>
                  <td className="mono muted" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
                    {e.entityType && `${e.entityType} `}
                    {e.metadata ? JSON.stringify(e.metadata) : e.entityId}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
