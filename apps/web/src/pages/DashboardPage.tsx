import { Link } from "react-router-dom";
import {
  ArrowRight, Bell, CheckCircle2, ClipboardCheck, Cpu, FileText, GitCompare, Megaphone, Settings2, Sparkles, Upload, XCircle,
} from "lucide-react";
import "../styles/dashboard.css";
import { useAuth } from "../auth/AuthContext";
import { Sky } from "../components/Sky";
import { useApi } from "../lib/hooks";
import type { Dashboard } from "../lib/types";
import { ChangeStatusBadge, Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { timeAgo, titleCase } from "../lib/format";

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });

export function DashboardPage() {
  const { me, can } = useAuth();
  const { data, error } = useApi<Dashboard>("/dashboard");
  if (!me) return null;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = data?.projects[0];
  const reviewer = can("change:decide");
  const uploader = can("document:upload");
  const line = uploader
    ? "Upload a revised brief and let AI find what changed."
    : reviewer
      ? `${data?.stats.pending ?? "…"} change${data?.stats.pending === 1 ? "" : "s"} waiting for your decision.`
      : "Here's what was approved and what it means for your team.";

  const spark = (key: "detected" | "approved") => {
    const vals = data?.activity.map((a) => a[key]) ?? [];
    const max = Math.max(1, ...vals);
    return vals.map((v) => `${Math.max(8, (v / max) * 100)}%`);
  };
  const p = data?.pipeline;
  const pipeMax = Math.max(1, p?.versions ?? 0, p?.comparisons ?? 0, p?.pending ?? 0, p?.approved ?? 0, p?.rejected ?? 0);
  const chartMax = Math.max(1, ...(data?.activity.flatMap((a) => [a.detected, a.approved]) ?? [1]));
  const usagePct = data ? Math.min(100, Math.round((data.aiUsage.runsToday / data.aiUsage.limit) * 100)) : 0;

  return (
    <div className="page" style={{ gap: "var(--s-5)" }}>
      {error && <ErrorBanner error={error} />}

      {/* Row 1 — golden split: welcome (φ) · AI usage (1) */}
      <div className="dash">
        <section className="welcome">
          <Sky variant="card" />
          <span className="date-chip">{new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</span>
          <Eyebrow>{me.org.branding.displayName} · {titleCase(me.user.role)}</Eyebrow>
          <h1>{greet}, {me.user.name.split(" ")[0]}.</h1>
          <p>{line}</p>
          {first && (
            <div className="promptbar">
              {uploader ? <Upload /> : reviewer ? <ClipboardCheck /> : <Bell />}
              <span>
                {uploader
                  ? `${first.name} · drop v${(first.latestVersion ?? 0) + 1} of the project brief`
                  : reviewer
                    ? "Open the review queue"
                    : `${data?.stats.unreadAlerts ?? 0} unread alert(s) for ${titleCase(me.user.department)}`}
              </span>
              <Link to={uploader ? `/app/projects/${first.id}` : reviewer ? "/app/review" : "/app/alerts"} className="btn btn-dark">
                {uploader ? "Upload" : "Open"} <ArrowRight />
              </Link>
            </div>
          )}
        </section>

        <section className="ai-card">
          <div className="between">
            <Eyebrow><Cpu size={12} /> AI usage today</Eyebrow>
            <span className="badge plain" style={{ background: "rgba(255,255,255,.08)", color: "#ddd" }}>server-side</span>
          </div>
          <div className="ring-wrap">
            <div className="ring" style={{ "--p": usagePct } as React.CSSProperties}>
              <div className="ring-inner">
                <div>
                  <b>{data?.aiUsage.runsToday ?? "–"}</b>
                  <span>of {data?.aiUsage.limit ?? "–"}</span>
                </div>
              </div>
            </div>
            <div className="kv">
              <div><span>Model</span><span className="mono">{data?.aiUsage.model.split("/").pop() ?? "—"}</span></div>
              <div><span>Tokens</span><span className="mono">{data?.aiUsage.tokensToday.toLocaleString() ?? "—"}</span></div>
              <div><span>Est. cost</span><span className="mono">${data ? ((data.aiUsage.tokensToday / 1e6) * 0.6).toFixed(4) : "—"}</span></div>
              <div><span>Limit used</span><span className="mono">{usagePct}%</span></div>
            </div>
          </div>
          <h3 style={{ marginTop: "auto" }}>{usagePct < 80 ? "Plenty of AI budget left today." : "Approaching today's AI limit."}</h3>
        </section>
      </div>

      {/* Row 2 — KPI tiles with 7-day sparklines */}
      <div className="kpis">
        <Kpi d={0} color="#3983F7" icon={<FileText />} label="Document versions" value={p?.versions} bars={spark("detected")} to={first ? `/app/projects/${first.id}` : "/app"} />
        <Kpi d={80} color="#7C3AED" icon={<GitCompare />} label="AI comparisons" value={p?.comparisons} bars={spark("detected")} to={first ? `/app/projects/${first.id}` : "/app"} />
        {can("change:read_pending") ? (
          <Kpi d={160} color="#E8590C" icon={<ClipboardCheck />} label="Pending review" value={p?.pending} bars={spark("detected")} to="/app/review" />
        ) : (
          <Kpi d={160} color="#E8590C" icon={<Bell />} label="Unread alerts" value={data?.stats.unreadAlerts} bars={spark("approved")} to="/app/alerts" />
        )}
        <Kpi d={240} color="#0F9D58" icon={<CheckCircle2 />} label="Approved changes" value={p?.approved} bars={spark("approved")} to="/app/feed" />
      </div>

      {/* Row 3 — golden split: pipeline+chart+activity (φ) · projects/alerts/actions (1) */}
      <div className="dash">
        <div className="dash-col">
          <div className="card">
            <div className="card-head">
              <div>
                <Eyebrow index="01">Workflow</Eyebrow>
                <h3 style={{ marginTop: 4 }}>Approval pipeline</h3>
              </div>
              <span className="faint" style={{ fontSize: 12.5 }}>Only approved changes reach Marketing & Sales</span>
            </div>
            <div className="pipe">
              {[
                ["Uploaded", p?.versions, "#3983F7", FileText],
                ["AI compared", p?.comparisons, "#7C3AED", Sparkles],
                ["Pending", p?.pending, "#E8590C", ClipboardCheck],
                ["Approved", p?.approved, "#0F9D58", CheckCircle2],
                ["Rejected", p?.rejected, "#D93025", XCircle],
              ].map(([label, n, color, Icon], i) => {
                const I = Icon as typeof FileText;
                const val = n as number | null | undefined;
                return (
                  <div key={label as string} className="pipe-step" style={{ "--pc": color, "--d": `${i * 120}ms` } as React.CSSProperties}>
                    <span className="eyebrow"><I size={12} color={color as string} /> {label as string}</span>
                    <span className="n">{val ?? "—"}</span>
                    <div className="bar"><i style={{ "--w": `${val ? Math.max(6, (val / pipeMax) * 100) : 0}%` } as React.CSSProperties} /></div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <Eyebrow index="02">Last 7 days</Eyebrow>
                <h3 style={{ marginTop: 4 }}>Change activity</h3>
              </div>
              <div className="legend">
                <span><i style={{ background: "color-mix(in srgb, var(--accent) 25%, white)" }} />Detected</span>
                <span><i style={{ background: "#0f9d58" }} />Approved</span>
              </div>
            </div>
            {!data ? <div style={{ padding: 20 }}><Skeleton h={150} /></div> : (
              <div className="chart" style={{ paddingBottom: "var(--s-4)" }}>
                {data.activity.map((a, i) => (
                  <div className="chart-col" key={a.date} title={`${a.date}: ${a.detected} detected, ${a.approved} approved`}>
                    <div className="chart-bars">
                      <i style={{ "--h": `${(a.detected / chartMax) * 100}%`, "--d": `${i * 60}ms` } as React.CSSProperties} />
                      <i className="ap" style={{ "--h": `${(a.approved / chartMax) * 100}%`, "--d": `${i * 60 + 30}ms` } as React.CSSProperties} />
                    </div>
                    <span>{DAY.format(new Date(a.date + "T12:00:00Z"))}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <Eyebrow index="03">Activity</Eyebrow>
                <h3 style={{ marginTop: 4 }}>{can("change:read_pending") ? "Recent changes" : "Recently approved"}</h3>
              </div>
              <Link to={can("change:read_pending") ? "/app/review" : "/app/feed"} className="btn btn-light btn-sm">View all <ArrowRight /></Link>
            </div>
            {data && data.recentChanges.length === 0 && <Empty title="No changes yet">Changes found by AI comparisons will appear here.</Empty>}
            {data?.recentChanges.map((c) => (
              <Link key={c.id} to={`/app/comparisons/${c.comparisonId}`} className="list-item" style={{ alignItems: "center" }}>
                <div className="li-icon"><GitCompare /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontWeight: 500 }}>{c.field}</b>{" "}
                  <span className="muted">{c.oldValue ?? "—"} → {c.newValue ?? "removed"}</span>
                  <div className="faint" style={{ fontSize: 12 }}>{c.project?.name} · {timeAgo(c.decidedAt ?? c.createdAt)}</div>
                </div>
                <ChangeStatusBadge status={c.status} />
              </Link>
            ))}
          </div>
        </div>

        <div className="dash-col">
          <div className="card">
            <div className="card-head"><Eyebrow index="04">Projects</Eyebrow><span className="faint mono">{data?.projects.length ?? 0}</span></div>
            {!data && <div style={{ padding: 16 }}><Skeleton h={60} /></div>}
            {data?.projects.map((pr) => (
              <Link key={pr.id} to={`/app/projects/${pr.id}`} className="proj-row">
                <div className="proj-thumb" style={{ backgroundImage: pr.coverImage ? `url(${pr.coverImage})` : undefined }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontWeight: 500, color: "var(--ink)" }}>{pr.name}</b>
                  <div className="faint" style={{ fontSize: 12 }}>{pr.code} · {pr.versionCount} version{pr.versionCount === 1 ? "" : "s"} · {timeAgo(pr.lastUploadAt)}</div>
                </div>
                {pr.pendingChanges > 0 && can("change:read_pending") ? <span className="badge badge-warn">{pr.pendingChanges}</span> : <ArrowRight size={16} className="faint" />}
              </Link>
            ))}
          </div>

          <div className="card">
            <div className="card-head">
              <Eyebrow index="05">Alerts</Eyebrow>
              <Link to="/app/alerts" className="btn btn-ghost btn-sm">All <ArrowRight /></Link>
            </div>
            {data && data.recentAlerts.length === 0 && <div className="faint" style={{ padding: "var(--s-4)", fontSize: 13 }}>No alerts yet. They appear when a change affecting {can("alert:read_all") ? "a department" : "your department"} is approved.</div>}
            {data?.recentAlerts.map((a) => (
              <div key={a.id} className={`mini-alert ${a.read ? "read" : ""}`}>
                <span className="pip" />
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontWeight: 500, color: "var(--ink)" }}>{a.title}</b>
                  <div className="faint" style={{ fontSize: 12 }}>{titleCase(a.department)} · {timeAgo(a.createdAt)}{a.inferred ? " · AI-inferred" : ""}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="card-head"><Eyebrow index="06">Quick actions</Eyebrow></div>
            <div className="qa">
              {uploader && first && <Link to={`/app/projects/${first.id}`}><Upload /><b>Upload version</b><span>Add a revised brief</span></Link>}
              {reviewer && <Link to="/app/review"><ClipboardCheck /><b>Review queue</b><span>Approve or reject</span></Link>}
              <Link to="/app/feed"><Megaphone /><b>Approved feed</b><span>Current values</span></Link>
              <Link to="/app/alerts"><Bell /><b>Alerts</b><span>Your department</span></Link>
              <Link to="/app/settings"><Settings2 /><b>Organisation</b><span>{can("org:invite") ? "Invite your team" : "Branding & rules"}</span></Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Kpi({ icon, label, value, bars, to, color, d }: { icon: React.ReactNode; label: string; value: number | null | undefined; bars: string[]; to: string; color: string; d: number }) {
  return (
    <Link to={to} className="card kpi" style={{ "--kc": color, "--d": `${d}ms` } as React.CSSProperties}>
      <div className="between">
        <span className="eyebrow">{label}</span>
        <span className="ic">{icon}</span>
      </div>
      <div className="between" style={{ alignItems: "flex-end" }}>
        <span className="v">{value ?? "–"}</span>
        <div className="spark" style={{ width: 84 }}>{bars.map((h, i) => <i key={i} style={{ height: h }} />)}</div>
      </div>
    </Link>
  );
}
