import { useState } from "react";
import { Check, Copy, KeyRound, Minus } from "lucide-react";
import { useApi } from "../lib/hooks";
import type { ApprovalSettings, Branding, Role } from "../lib/types";
import { ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { titleCase } from "../lib/format";

interface OrgSettings {
  slug: string;
  name: string;
  settings: { branding: Branding; departments: string[]; approval: ApprovalSettings; ai: { dailyComparisonLimit: number } };
  users: { name: string; email: string; role: Role; department: string }[];
  aiProvider: { model: string; configured: boolean };
  inviteCode?: string | null;
  roles: { role: Role; permissions: string[] }[];
}

const APPROVAL_LABELS: Record<keyof ApprovalSettings, string> = {
  requireCommentOnReject: "Comment required to reject",
  requireCommentOnApprove: "Comment required to approve",
  requireCommentForUnverified: "Comment required to approve unverified AI findings",
  allowSelfApproval: "Person who ran the comparison may approve it",
};

const ACTIONS: [permission: string, label: string][] = [
  ["document:upload", "Upload or type a new version"],
  ["comparison:run", "Run AI comparison"],
  ["change:read_pending", "See pending (unapproved) changes"],
  ["change:decide", "Approve or reject changes"],
  ["feed:read", "Approved-change feed"],
  ["alert:read_all", "Alerts for every department"],
  ["audit:read", "Audit log"],
  ["org:invite", "See invite code"],
];

/** Read-only view of the tenant config (config/organizations/<slug>.json). */
export function SettingsPage() {
  const { data, error } = useApi<OrgSettings>("/org/settings");
  const [copied, setCopied] = useState(false);
  if (error) return <div className="page"><ErrorBanner error={error} /></div>;
  if (!data) return <div className="page"><Skeleton h={300} /></div>;
  const s = data.settings;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Eyebrow index="Org">Configuration</Eyebrow>
          <h1 style={{ marginTop: 6 }}>{data.name}</h1>
          <p className="lead">
            Loaded from <span className="mono">config/organizations/{data.slug}.json</span>. New organisations are onboarded with one config file — no code changes.
          </p>
        </div>
      </div>

      {data.inviteCode && (
        <div className="card" style={{ padding: "var(--s-5)", display: "flex", gap: "var(--s-4)", alignItems: "center", flexWrap: "wrap" }}>
          <div className="icon-tile" style={{ width: 42, height: 42, borderRadius: 10, display: "grid", placeItems: "center", background: "#e8f0fe", color: "#3983f7" }}><KeyRound size={20} /></div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <Eyebrow>Invite your team</Eyebrow>
            <div style={{ marginTop: 4 }}>Share this code. New members pick their role at <span className="mono">/signup</span> and join {data.name} only.</div>
          </div>
          <span className="mono" style={{ fontSize: 18, padding: "10px 14px", borderRadius: 10, background: "var(--chip)", border: "1px solid var(--line)" }}>{data.inviteCode}</span>
          <button className="btn btn-dark" onClick={() => { navigator.clipboard?.writeText(data.inviteCode!); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      <div className="grid grid-2">
        <div className="card card-pad stack" style={{ gap: 16 }}>
          <Eyebrow index="01">Branding</Eyebrow>
          <div className="row" style={{ gap: 14 }}>
            <div className="monogram" style={{ width: 52, height: 52, fontSize: 22, borderRadius: 14 }}>{s.branding.logoText}</div>
            <div>
              <h3>{s.branding.displayName}</h3>
              <span className="mono faint">{s.branding.accentColor}</span>
            </div>
            <div style={{ marginLeft: "auto", width: 120, height: 36, borderRadius: 999, background: `linear-gradient(90deg, ${s.branding.accentColor}, var(--mint))` }} />
          </div>
          <Eyebrow index="02">Departments</Eyebrow>
          <div className="row-wrap">{s.departments.map((d) => <span key={d} className="tag">{titleCase(d)}</span>)}</div>
          <Eyebrow index="03">AI</Eyebrow>
          <div className="row-wrap">
            <span className="tag">{data.aiProvider.model}</span>
            <span className={`badge ${data.aiProvider.configured ? "badge-ok" : "badge-bad"}`}>{data.aiProvider.configured ? "Key configured (server-side)" : "No API key"}</span>
            <span className="tag">limit {s.ai.dailyComparisonLimit}/day</span>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><Eyebrow index="04">Approval rules</Eyebrow></div>
          {(Object.keys(APPROVAL_LABELS) as (keyof ApprovalSettings)[]).map((k) => (
            <div className="fact" key={k}>
              <span>{APPROVAL_LABELS[k]}</span>
              {s.approval[k] ? <span className="badge badge-ok"><Check size={13} /> On</span> : <span className="badge badge-neutral"><Minus size={13} /> Off</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ overflow: "auto" }}>
        <div className="card-head">
          <Eyebrow index="05">Who can do what</Eyebrow>
          <span className="faint" style={{ fontSize: 12.5 }}>Enforced on the server for every request — hiding a button is never the only protection.</span>
        </div>
        <table className="table perm-table">
          <thead>
            <tr>
              <th className="eyebrow">Action</th>
              {data.roles.map((r) => <th key={r.role} className="eyebrow" style={{ textAlign: "center" }}>{titleCase(r.role)}</th>)}
            </tr>
          </thead>
          <tbody>
            {ACTIONS.map(([perm, label]) => (
              <tr key={perm}>
                <td>{label}</td>
                {data.roles.map((r) => (
                  <td key={r.role} style={{ textAlign: "center" }}>
                    {r.permissions.includes(perm)
                      ? <span className="badge badge-ok" aria-label="Allowed"><Check size={13} /></span>
                      : <Minus size={14} className="faint" aria-label="Not allowed" />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-head"><Eyebrow index="06">Members</Eyebrow></div>
        <table className="table">
          <thead><tr><th className="eyebrow">Name</th><th className="eyebrow">Email</th><th className="eyebrow">Role</th><th className="eyebrow">Department</th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.email}><td>{u.name}</td><td className="mono">{u.email}</td><td><span className="tag">{u.role}</span></td><td>{titleCase(u.department)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
