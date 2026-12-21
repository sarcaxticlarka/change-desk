import { Link } from "react-router-dom";
import { ArrowRight, Megaphone, Sparkles } from "lucide-react";
import { useApi } from "../lib/hooks";
import type { Change } from "../lib/types";
import { Empty, ErrorBanner, Eyebrow, Skeleton } from "../components/ui";
import { dateTime, titleCase } from "../lib/format";

/** Approved-change feed: the only view Marketing/Sales get of design changes. */
export function FeedPage() {
  const { data, error, loading } = useApi<Change[]>("/changes?status=APPROVED");

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Eyebrow index="Feed">Source of truth</Eyebrow>
          <h1 style={{ marginTop: 6 }}>Approved changes</h1>
          <p className="lead">Reviewer-approved changes only. Use these values in brochures, renders, price lists and launch plans.</p>
        </div>
      </div>
      <ErrorBanner error={error} />
      {loading && !data && <Skeleton h={300} />}
      <div className="card">
        {data?.length === 0 && <Empty icon={<Megaphone size={20} />} title="No approved changes yet">When a reviewer approves a change it appears here.</Empty>}
        {data?.map((c) => (
          <div className="list-item" key={c.id}>
            <div className="li-icon" style={{ background: "var(--ok-soft)", color: "var(--ok)" }}>
              <Megaphone />
            </div>
            <div style={{ flex: 1, minWidth: 0 }} className="stack">
              <div className="between" style={{ alignItems: "flex-start" }}>
                <div>
                  <span className="eyebrow">{c.project?.name}</span>
                  <h3 style={{ marginTop: 2 }}>{c.field}</h3>
                </div>
                <span className="faint" style={{ fontSize: 12 }}>{c.decidedAt && dateTime(c.decidedAt)}</span>
              </div>
              <div className="row" style={{ gap: 12, fontSize: 15 }}>
                <span style={{ textDecoration: "line-through", color: "var(--faint)" }}>{c.oldValue ?? "—"}</span>
                <ArrowRight size={15} className="faint" />
                <b style={{ fontFamily: "var(--f-display)", fontWeight: 500, fontSize: 18 }}>{c.newValue ?? "Removed"}</b>
              </div>
              <div className="muted" style={{ fontSize: 13 }}>{c.suggestedAction}</div>
              <div className="row-wrap">
                {c.impacts.map((i) => (
                  <span key={i.department} className={`tag ${i.inferred ? "tag-dashed" : ""}`} title={i.reason}>
                    {i.inferred && <Sparkles />} {titleCase(i.department)}
                    {i.inferred ? " · inferred" : ""}
                  </span>
                ))}
                {c.decisions[0] && <span className="faint" style={{ fontSize: 12 }}>Approved by {c.decisions[0].reviewer.name}</span>}
                <Link to={`/app/comparisons/${c.comparisonId}`} className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }}>
                  Evidence <ArrowRight />
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
