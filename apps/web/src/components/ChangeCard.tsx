import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Lightbulb, ShieldAlert, Sparkles, Users, X } from "lucide-react";
import type { Change } from "../lib/types";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "./Toast";
import { ChangeStatusBadge, ConfidenceTag, Eyebrow, VerificationTag } from "./ui";
import { dateTime, timeAgo, titleCase } from "../lib/format";

/** Highlights the changed value inside its evidence quote. */
function Quote({ text, value }: { text: string | null; value: string | null }) {
  if (!text) return <div className="quote faint">— not present in this version —</div>;
  if (!value) return <div className="quote">{text}</div>;
  const i = text.toLowerCase().indexOf(value.toLowerCase());
  if (i < 0) return <div className="quote">{text}</div>;
  return (
    <div className="quote">
      {text.slice(0, i)}
      <mark>{text.slice(i, i + value.length)}</mark>
      {text.slice(i + value.length)}
    </div>
  );
}

export function ChangeCard({
  change,
  onDecided,
  showProject,
  inComparison,
}: {
  change: Change;
  onDecided?: (c: Change) => void;
  showProject?: boolean;
  inComparison?: boolean;
}) {
  const { can, me } = useAuth();
  const toast = useToast();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<"APPROVED" | "REJECTED" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canDecide = can("change:decide") && change.status === "PENDING";
  const approval = me?.org.approval;

  const decide = async (decision: "APPROVED" | "REJECTED") => {
    setBusy(decision);
    setError(null);
    try {
      const updated = await api.post<Change>(`/changes/${change.id}/decision`, { decision, comment: comment.trim() || undefined });
      toast("ok", decision === "APPROVED" ? `Approved “${change.field}”. Departments alerted.` : `Rejected “${change.field}”.`);
      onDecided?.(updated);
      window.dispatchEvent(new Event("pcd:counts"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save the decision");
    } finally {
      setBusy(null);
    }
  };

  const needsComment =
    (approval?.requireCommentForUnverified && change.verification === "UNVERIFIED") || approval?.requireCommentOnApprove;

  return (
    <article className="card change">
      <div className="change-head">
        <div className="stack" style={{ gap: 8 }}>
          <Eyebrow index={change.comparison ? `v${change.comparison.baseVersion.versionNumber} → v${change.comparison.targetVersion.versionNumber}` : undefined}>
            {showProject && change.project ? change.project.name : "Detected change"}
          </Eyebrow>
          <h3 style={{ fontSize: 18 }}>{change.field}</h3>
        </div>
        <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
          <VerificationTag v={change.verification} />
          <ConfidenceTag c={change.confidence} />
          <ChangeStatusBadge status={change.status} />
        </div>
      </div>

      <div className="diff">
        <div className="diff-cell old">
          <Eyebrow>Previous</Eyebrow>
          <div className="val">{change.oldValue ?? "—"}</div>
        </div>
        <div className="diff-arrow">
          <ArrowRight size={18} />
        </div>
        <div className="diff-cell new">
          <Eyebrow>Revised</Eyebrow>
          <div className="val">{change.newValue ?? "Removed"}</div>
        </div>
      </div>

      <div className="evidence">
        <div className="stack" style={{ gap: 6 }}>
          <Eyebrow>Evidence · previous</Eyebrow>
          <Quote text={change.evidenceOld} value={change.oldValue} />
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <Eyebrow>Evidence · revised</Eyebrow>
          <Quote text={change.evidenceNew} value={change.newValue} />
        </div>
      </div>

      {change.verification === "UNVERIFIED" && (
        <div className="warnbox">
          <ShieldAlert />
          <span>
            <b>Check before approving.</b> {change.verificationNote}
          </span>
        </div>
      )}

      <div className="impacts">
        <Eyebrow>
          <Users size={12} /> Affected departments
        </Eyebrow>
        {change.impacts.length === 0 && <span className="impact faint">No department impact identified.</span>}
        {change.impacts.map((i) => (
          <div className="impact" key={i.department}>
            <span className="tag">{titleCase(i.department)}</span>
            {i.inferred ? (
              <span className="tag tag-dashed" title="The AI inferred this impact; it is not stated in the document">
                <Sparkles /> AI-inferred
              </span>
            ) : (
              <span className="tag" style={{ color: "#0f9d58" }}>
                Stated
              </span>
            )}
            <span>{i.reason}</span>
          </div>
        ))}
      </div>

      <div className="suggest">
        <Lightbulb />
        <span>
          <b>Suggested action · </b>
          {change.suggestedAction}
        </span>
      </div>

      <div className="change-foot">
        {canDecide && (
          <>
            <textarea
              className="textarea"
              placeholder={
                needsComment
                  ? "Comment required for approval…"
                  : approval?.requireCommentOnReject
                    ? "Add a comment (required to reject)…"
                    : "Add a comment (optional)…"
              }
              value={comment}
              maxLength={1000}
              onChange={(e) => setComment(e.target.value)}
            />
            {error && <div className="banner-error">{error}</div>}
            <div className="decision-row">
              <button className="btn btn-ok" disabled={!!busy} onClick={() => decide("APPROVED")}>
                {busy === "APPROVED" ? <span className="spinner" /> : <Check />} Approve
              </button>
              <button className="btn btn-bad" disabled={!!busy} onClick={() => decide("REJECTED")}>
                {busy === "REJECTED" ? <span className="spinner" /> : <X />} Reject
              </button>
              <span className="faint" style={{ marginLeft: "auto", fontSize: 12 }}>
                Detected {timeAgo(change.createdAt)}
                {change.comparison && ` · run by ${change.comparison.createdBy.name}`}
              </span>
            </div>
          </>
        )}
        {change.decisions.length > 0 && (
          <div className="history">
            <Eyebrow>Decision history</Eyebrow>
            {change.decisions.map((d) => (
              <div key={d.id}>
                <b>{d.reviewer.name}</b> {d.decision.toLowerCase()} · {dateTime(d.createdAt)}
                {d.comment && <> — “{d.comment}”</>}
              </div>
            ))}
          </div>
        )}
        {!canDecide && change.decisions.length === 0 && (
          <div className="between faint" style={{ fontSize: 12 }}>
            <span>Awaiting an authorised reviewer.</span>
            {!inComparison && (
              <Link to={`/app/comparisons/${change.comparisonId}`} className="btn btn-ghost btn-sm">
                Open comparison <ArrowRight />
              </Link>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
