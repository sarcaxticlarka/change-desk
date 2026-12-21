import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell, ClipboardCheck, LayoutGrid, LogOut, Megaphone, ScrollText, Settings2, ChevronRight } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import { initials, titleCase } from "../lib/format";
import { usePolling } from "../lib/hooks";

const CRUMBS: Record<string, string> = {
  "": "Overview",
  projects: "Projects",
  comparisons: "AI comparison",
  review: "Pending review",
  feed: "Approved changes",
  alerts: "Alerts",
  audit: "Audit log",
  settings: "Organisation",
};

export function AppShell() {
  const { me, can, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState(0);

  const refreshCounts = () => {
    api.get<{ count: number }>("/alerts/unread-count").then((r) => setUnread(r.count)).catch(() => undefined);
    if (can("change:read_pending"))
      api.get<unknown[]>("/changes?status=PENDING").then((r) => setPending(r.length)).catch(() => undefined);
  };
  useEffect(refreshCounts, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => refreshCounts();
    window.addEventListener("pcd:counts", on);
    return () => window.removeEventListener("pcd:counts", on);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  usePolling(refreshCounts, 15000, true);

  if (!me) return null;
  const section = pathname.split("/")[2] ?? "";

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <span className="o" />
            <span className="x" />
          </span>
          <span className="brand-name">changedesk</span>
        </div>

        <div className="eyebrow nav-label">Workspace</div>
        <nav className="nav">
          <NavLink to="/app" end>
            <LayoutGrid /> Overview
          </NavLink>
          {can("change:read_pending") && (
            <NavLink to="/app/review">
              <ClipboardCheck /> Pending review {pending > 0 && <span className="count">{pending}</span>}
            </NavLink>
          )}
          <NavLink to="/app/feed">
            <Megaphone /> Approved changes
          </NavLink>
          <NavLink to="/app/alerts">
            <Bell /> Alerts {unread > 0 && <span className="count">{unread}</span>}
          </NavLink>
        </nav>

        <div className="eyebrow nav-label">Governance</div>
        <nav className="nav">
          {can("audit:read") && (
            <NavLink to="/app/audit">
              <ScrollText /> Audit log
            </NavLink>
          )}
          <NavLink to="/app/settings">
            <Settings2 /> Organisation
          </NavLink>
        </nav>

        <div className="org-card">
          <div className="monogram">{me.org.branding.logoText}</div>
          <div className="who">
            <b>{me.org.branding.displayName}</b>
            <span>{titleCase(me.user.role)} workspace</span>
          </div>
          <button
            className="icon-btn"
            title="Sign out"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            <LogOut />
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span>{me.org.branding.displayName}</span>
            <ChevronRight size={14} />
            <b>{CRUMBS[section] ?? "Overview"}</b>
          </div>
          <div className="spacer" />
          <NavLink to="/app/alerts" className="btn btn-ghost bell" style={{ width: 38, padding: 0 }} title="Alerts">
            <Bell />
            {unread > 0 && <span className="pip" />}
          </NavLink>
          <div className="user-pill">
            <div className="avatar">{initials(me.user.name)}</div>
            <div>
              <b>{me.user.name}</b>
            </div>
            <span className="tag">{me.user.role}</span>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
