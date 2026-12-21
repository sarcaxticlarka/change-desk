import type { ReactNode } from "react";
import { AlertTriangle, BadgeCheck, Inbox, ShieldAlert } from "lucide-react";
import type { ChangeStatus, ComparisonStatus } from "../lib/types";
import type { ApiError } from "../lib/api";

export function Eyebrow({ children, index }: { children: ReactNode; index?: string }) {
  return (
    <span className="eyebrow">
      {index && (
        <>
          {index}
          <span className="dot" />
        </>
      )}
      {children}
    </span>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico">{icon ?? <Inbox size={20} />}</div>
      <h3>{title}</h3>
      {children && <div style={{ maxWidth: 380 }}>{children}</div>}
    </div>
  );
}

export function ErrorBanner({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <div className="banner-error">
      <AlertTriangle size={16} style={{ flex: "none", marginTop: 2 }} />
      <div>
        {error.status === 404 ? "Not found, or you do not have access to it." : error.message}
        {error.requestId && <div className="mono faint">ref {error.requestId.slice(0, 8)}</div>}
      </div>
    </div>
  );
}

export function Skeleton({ h = 120 }: { h?: number }) {
  return <div className="skeleton" style={{ height: h }} />;
}

const CHANGE_BADGE: Record<ChangeStatus, string> = { PENDING: "badge-warn", APPROVED: "badge-ok", REJECTED: "badge-bad" };
export function ChangeStatusBadge({ status }: { status: ChangeStatus }) {
  return <span className={`badge ${CHANGE_BADGE[status]}`}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}

const CMP_BADGE: Record<ComparisonStatus, [string, string]> = {
  PENDING: ["badge-neutral", "Queued"],
  PROCESSING: ["badge-info", "AI analysing"],
  COMPLETED: ["badge-ok", "Completed"],
  FAILED: ["badge-bad", "Failed"],
};
export function ComparisonStatusBadge({ status }: { status: ComparisonStatus }) {
  const [cls, label] = CMP_BADGE[status];
  return (
    <span className={`badge ${cls} ${status === "PROCESSING" || status === "PENDING" ? "pulse" : ""}`}>{label}</span>
  );
}

export function VerificationTag({ v }: { v: "VERIFIED" | "UNVERIFIED" }) {
  return v === "VERIFIED" ? (
    <span className="tag" title="Evidence quotes were found in both documents">
      <BadgeCheck color="#0f9d58" /> Evidence verified
    </span>
  ) : (
    <span className="tag tag-dashed" title="The AI's quotes could not be found in the documents">
      <ShieldAlert /> Unverified
    </span>
  );
}

export function ConfidenceTag({ c }: { c: "HIGH" | "MEDIUM" | "LOW" }) {
  const color = c === "HIGH" ? "#0f9d58" : c === "MEDIUM" ? "#b26a00" : "#d93025";
  return (
    <span className="tag">
      <span style={{ width: 6, height: 6, borderRadius: 2, background: color, display: "inline-block" }} />
      {c.toLowerCase()} confidence
    </span>
  );
}
