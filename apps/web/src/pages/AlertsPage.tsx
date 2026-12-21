import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCheck, Sparkles } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../lib/hooks";
import { api } from "../lib/api";
import type { Alert } from "../lib/types";
import { Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { timeAgo, titleCase } from "../lib/format";

export function AlertsPage() {
  const { me, can } = useAuth();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, error, loading, reload, setData } = useApi<Alert[]>(`/alerts${unreadOnly ? "?unread=true" : ""}`);

  const markRead = async (id: string) => {
    setData((d) => d?.map((a) => (a.id === id ? { ...a, read: true } : a)) ?? d);
    await api.post(`/alerts/${id}/read`).catch(() => reload());
  };
  const markAll = async () => {
    await api.post("/alerts/read-all");
    void reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Eyebrow index="Alerts">{can("alert:read_all") ? "All departments" : `${titleCase(me?.user.department ?? "")} department`}</Eyebrow>
          <h1 style={{ marginTop: 6 }}>Alerts</h1>
          <p className="lead">Created automatically when a change affecting your department is approved.</p>
        </div>
        <div className="row">
          <div className="segmented">
            <button className={!unreadOnly ? "active" : ""} onClick={() => setUnreadOnly(false)}>All</button>
            <button className={unreadOnly ? "active" : ""} onClick={() => setUnreadOnly(true)}>Unread</button>
          </div>
          <button className="btn btn-light" onClick={markAll}>
            <CheckCheck /> Mark all read
          </button>
        </div>
      </div>
      <ErrorBanner error={error} />
      {loading && !data && <Skeleton h={240} />}
      <div className="card">
        {data?.length === 0 && <Empty icon={<Bell size={20} />} title="You're all caught up">No alerts for your department.</Empty>}
        {data?.map((a) => (
          <div key={a.id} className={`list-item ${a.read ? "" : "unread"}`}>
            <div className="li-icon" style={!a.read ? { background: "var(--accent)", color: "#fff", borderColor: "transparent" } : undefined}>
              <Bell />
            </div>
            <div style={{ flex: 1, minWidth: 0 }} className="stack">
              <div className="between" style={{ alignItems: "flex-start" }}>
                <h3>{a.title}</h3>
                <span className="faint" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{timeAgo(a.createdAt)}</span>
              </div>
              <p className="muted" style={{ fontSize: 13.5 }}>{a.body}</p>
              <div className="row-wrap">
                <span className="tag">{titleCase(a.department)}</span>
                {a.inferred && (
                  <span className="tag tag-dashed" title="Impact inferred by AI, not stated in the document">
                    <Sparkles /> AI-inferred impact
                  </span>
                )}
                <Link to="/app/feed" className="btn btn-ghost btn-sm">View in feed</Link>
                {!a.read && (
                  <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => markRead(a.id)}>
                    Mark read
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
