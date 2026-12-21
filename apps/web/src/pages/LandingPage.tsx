import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, ArrowUpRight, Bell, Check, ClipboardCheck, FileSearch, GitCompare, Layers,
  Lock, Megaphone, Menu, PenTool, Plus, ShieldCheck, Sparkles, Upload, X, BadgeIndianRupee, Paperclip,
} from "lucide-react";
import "../styles/landing.css";
import { useAuth } from "../auth/AuthContext";
import { Brand, Star } from "../components/Brand";
import { Sky } from "../components/Sky";
import { useCountUp, useReveal, useScrollY, useTyping } from "../lib/motion";

const v = (o: Record<string, string | number>) => o as CSSProperties;

const PHRASES = [
  "What changed between v1 and v2 of Cedar Heights?",
  "Entrance facade: limestone → terracotta",
  "Clubhouse area: 1,200 → 1,350 sqm",
  "Sales gallery opening moved to 22 March 2027",
];

const STEPS = [
  { k: "UPLOAD", t: "Upload the revised brief", d: "Drop a .txt or text-based PDF. Every upload becomes a new, immutable version with uploader and timestamp." },
  { k: "AI COMPARE", t: "AI finds what changed", d: "Old value, new value, verbatim evidence from both versions and the departments affected — every quote checked against the source." },
  { k: "REVIEW", t: "A reviewer approves", d: "Only authorised reviewers in the same organisation can decide. Comments and full history are kept." },
  { k: "ALERT", t: "Teams are alerted", d: "Approval updates the project's current values and alerts exactly the departments affected." },
];

const ROLES = [
  { role: "DESIGNER", n: "01", name: "Design", icon: PenTool, title: "Upload revisions in seconds", desc: "Drop the new brief, run an AI comparison and track what's still pending.", tags: ["UPLOAD", "AI COMPARE"] },
  { role: "REVIEWER", n: "02", name: "Review", icon: ClipboardCheck, title: "Approve with evidence", desc: "See both versions' exact wording side by side, then approve or reject with a comment.", tags: ["APPROVE", "AUDIT"] },
  { role: "MARKETING", n: "03", name: "Marketing", icon: Megaphone, title: "Never print a stale brochure", desc: "Only approved changes reach your feed — with alerts for renders and campaigns.", tags: ["FEED", "ALERTS"] },
  { role: "SALES", n: "04", name: "Sales", icon: BadgeIndianRupee, title: "Quote the current values", desc: "Price lists, timelines and specs that buyers hear are always the approved ones.", tags: ["TIMELINES", "SPECS"] },
];

const PROBLEMS = [
  { n: "01", c: "#ff4d6d", t: "Manual diffing", d: "Comparing long briefs line by line is slow, and the one change that matters is the one that gets missed." },
  { n: "02", c: "#4d7cff", t: "Teams hear last", d: "Marketing and Sales find out about a new facade or date after the brochure has gone to print." },
  { n: "03", c: "#34d399", t: "No proof", d: "Nobody can show who approved what, or when." },
];

const VERSUS = [
  { t: "Email threads", items: ["Changes buried in replies", "No single approver", "Marketing CC'd too late", "No audit trail"], note: "Great for talking. Terrible as a record." },
  { t: "Change Desk", main: true, items: ["AI diff with verbatim evidence", "One-click approve or reject", "Department alerts on approval", "Every decision on record"] },
  { t: "Spreadsheets", items: ["Manual copy-paste", "Values overwritten", "No version history", "Anyone can edit"], note: "Great for numbers. Terrible for sign-off." },
];

const FAQ = [
  ["What if the AI invents a change?", "Every quote the AI returns is searched for in the actual documents. If it isn't there, the change is flagged Unverified, set to low confidence, and a reviewer must write a reason to approve it."],
  ["Can one client ever see another client's projects?", "No. Every record carries its organisation, every query is filtered by the signed-in user's organisation, and other organisations' records simply return “not found”. Automated tests cover this."],
  ["Who can approve a change?", "Only Reviewers (or Admins) in the same organisation. The check runs on the server, so hiding a button is never the only protection."],
  ["What files are supported?", "Plain .txt and text-based PDFs up to 2 MB. Binary files, scanned PDFs and duplicates are rejected with a clear message."],
  ["What happens if the AI is slow or down?", "The comparison is saved first and processed in the background. A timeout marks it Failed with a reason and a Retry button — nothing is lost."],
];

export function LandingPage() {
  const { me } = useAuth();
  const y = useScrollY();
  const typed = useTyping(PHRASES);
  const [step, setStep] = useState(0);
  const [menu, setMenu] = useState(false);
  const [faq, setFaq] = useState(0);
  useReveal();

  useEffect(() => {
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 6000);
    return () => clearTimeout(t);
  }, [step]);

  const appHref = me ? "/app" : "/signup";
  const cta = me ? "Open dashboard" : "Get started";

  return (
    <div className="lp">
      {/* ================= NAV ================= */}
      <nav className={`lp-nav ${y > 30 ? "scrolled" : ""} ${menu ? "open" : ""}`}>
        <div className="lp-nav-pill">
          <Brand />
          <div className="lp-links">
            <a href="#platform">Platform</a>
            <a href="#teams">Teams</a>
            <a href="#security">Security</a>
            <a href="#faq">FAQ</a>
          </div>
        </div>
        <div className="lp-nav-right">
          {!me && <Link to="/login" className="lp-login">Log in</Link>}
          <Link to={appHref} className="btn btn-white">{cta}</Link>
          <button className="lp-burger" onClick={() => setMenu((m) => !m)} aria-label="Menu">{menu ? <X /> : <Menu />}</button>
        </div>
        <div className="lp-sheet" onClick={() => setMenu(false)}>
          <a href="#platform">Platform</a>
          <a href="#teams">Teams</a>
          <a href="#security">Security</a>
          <a href="#faq">FAQ</a>
          {!me && <Link to="/login">Log in</Link>}
          <Link to={appHref} className="btn btn-dark btn-lg">{cta} <ArrowRight /></Link>
        </div>
      </nav>

      {/* ================= HERO ================= */}
      <header className="hero2">
        <Sky variant="hero" />
        <div className="wrap hero2-copy">
          <a href="#platform" className="pill-chip in-1">
            <span className="pc-dot"><Sparkles size={11} /></span>
            AI change review for real-estate teams <ArrowRight size={13} />
          </a>
          <h1 className="h-hero in-2">
            Every design change,{" "}
            <span className="h-soft">approved before buyers see it.</span>
          </h1>
          <p className="lead-hero in-3">
            Upload a revised project brief. AI shows exactly what changed — with evidence. Reviewers approve, and Marketing and Sales are alerted instantly.
          </p>

          <div className="promptcard in-4">
            <div className="pc-top">
              <span className="pc-label">Ask about a revision</span>
              <div className="pc-text">{typed}<span className="caret" /></div>
            </div>
            <div className="pc-bottom">
              <span className="pc-chip"><Paperclip size={13} /> cedar-heights-v2.txt</span>
              <span className="pc-chip hide-sm"><GitCompare size={13} /> Compare with v1</span>
              <span className="pc-chip hide-sm"><ShieldCheck size={13} /> Evidence check</span>
              <Link to={appHref} className="pc-send" aria-label={cta}><ArrowUpRight size={18} /></Link>
            </div>
          </div>
          <div className="hero-ctas in-5">
            <Link to={appHref} className="btn btn-grad btn-lg">{me ? "Open dashboard" : "Get started for free"}</Link>
            <a href="#platform" className="btn btn-ghost-white btn-lg">See how it works</a>
          </div>
        </div>

      </header>

      {/* ================= PROBLEM (ribbed stage) ================= */}
      <section className="sec cream pstage-sec">
        <div className="pstage">
          <div className="ribs" aria-hidden />
          <div className="pstage-grid">
            {PROBLEMS.map((p, i) => (
              <article key={p.n} className={`pcard pc${i + 1} reveal`} style={v({ "--d": `${120 + i * 140}ms` })}>
                <div className="between"><span className="pnum">{p.n}.</span><span className="pdot" style={v({ "--c": p.c })} /></div>
                <h3>{p.t}</h3>
                <p>{p.d}</p>
              </article>
            ))}
            <div className="pmain reveal">
              <div className="pmain-glow" aria-hidden />
              <span className="mono-label pm-label">Why it matters</span>
              <h2>Every revision ripples through the business. Few teams catch it.</h2>
              <p>A changed facade or opening date lives in a PDF, an email thread and three spreadsheets — until a brochure goes to print with the wrong value.</p>
              <a href="#platform" className="ring-btn">See how we catch it <i><ArrowRight size={16} /></i></a>
            </div>
          </div>
          <p className="pstage-foot reveal">One place where every change is <em>found, proven, approved and shared.</em></p>
        </div>
      </section>

      {/* ================= PLATFORM (dark) ================= */}
      <section className="sec dark" id="platform">
        <div className="dark-glow" />
        <div className="wrap">
          <span className="chip-dark reveal">Platform</span>
          <h2 className="h-sec light reveal" style={{ maxWidth: 760, marginTop: "var(--s-4)" }}>From revised brief to approved change — in one flow.</h2>
          <p className="lead dim reveal">Four steps, one source of truth, a full audit trail.</p>

          <div className="flow">
            <div className="flow-list reveal">
              {STEPS.map((s, i) => (
                <button key={s.k} className={`flow-step ${step === i ? "on" : ""}`} onClick={() => setStep(i)}>
                  <span className="mono-label">0{i + 1} · {s.k}</span>
                  <h3>{s.t}</h3>
                  <p>{s.d}</p>
                </button>
              ))}
            </div>
            <div className="flow-stage reveal" style={v({ "--d": "120ms" })}>
              <Star tone="lime" className="star3d s-lime" />
              <div className="dwin">
                <div className="dwin-bar">
                  <span className="mono-label"><Sparkles size={11} /> 0{step + 1} · {STEPS[step].k}</span>
                  <span className="mono-label hide-sm">cedar-heights</span>
                </div>
                <div className="dwin-body">
                  <div className={`pane ${step === 0 ? "on" : ""}`}>
                    {["v1 · alpha-project-a-v1.txt", "v2 · alpha-project-a-v2.txt"].map((f, i) => (
                      <div className="drow" key={f}>
                        <span className="dfile">TXT</span>
                        <div className="grow">{f}<small>Alpha Designer · 157 B</small></div>
                        <span className="dtag">{i ? "Latest" : "Kept"}</span>
                      </div>
                    ))}
                    <div className="drow"><Upload size={15} /><div className="grow">Uploading v3…</div><div className="dbar"><i /></div></div>
                  </div>
                  <div className={`pane ${step === 1 ? "on" : ""}`}>
                    <div className="dprompt"><span className="mono-label">Prompt</span>Compare v1 and v2 of Cedar Heights and cite evidence from both.</div>
                    {[["Entrance facade", "limestone", "terracotta"], ["Clubhouse area", "1,200 sqm", "1,350 sqm"]].map(([f, o, n]) => (
                      <div className="drow col" key={f}>
                        <div className="between"><b>{f}</b><span className="dtag ok">✓ verified</span></div>
                        <small className="mono">“{f}: {o}.” → “{f}: {n}.”</small>
                      </div>
                    ))}
                  </div>
                  <div className={`pane ${step === 2 ? "on" : ""}`}>
                    <div className="drow col">
                      <b>Clubhouse area · 1,200 → 1,350 sqm</b>
                      <small className="mono">Comment: “Matches revised masterplan.”</small>
                      <div className="row" style={{ marginTop: 6 }}><span className="dbtn ok">Approve</span><span className="dbtn">Reject</span></div>
                    </div>
                    <div className="drow"><ShieldCheck size={15} color="#b8e986" /> Reviewer-only · same organisation · decided once</div>
                  </div>
                  <div className={`pane ${step === 3 ? "on" : ""}`}>
                    {["Marketing · update brochure & renders", "Sales · new opening date 22 March", "Design · facade spec now terracotta"].map((a) => (
                      <div className="drow" key={a}><Bell size={15} color="#eefedc" /> {a}</div>
                    ))}
                  </div>
                </div>
                <div className="dwin-foot"><span className="mono-label">Model · gpt-oss-120b</span><span className="dsend"><ArrowUpRight size={15} /></span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= TEAMS (bento) ================= */}
      <section className="sec cream" id="teams">
        <div className="wrap">
          <div className="sec-head">
            <h2 className="h-sec reveal">Built around how property teams actually work</h2>
            <p className="lead reveal">Everyone joins the same workspace and picks a role. The server makes sure each person sees exactly what they need — nothing more.</p>
          </div>
          <div className="bento">
            <Link to="/signup" className="b-feature reveal">
              <div className="b-img" />
              <div className="b-copy">
                <span className="mono-label">Use cases</span>
                <h3>One brief. Every department in sync.</h3>
                <p>From the design studio to the sales gallery, every approved change reaches the people who depend on it — with evidence attached.</p>
              </div>
            </Link>
            {ROLES.map((r, i) => (
              <Link key={r.role} to={`/signup?role=${r.role}`} className="b-card reveal" style={v({ "--d": `${(i % 2) * 100}ms` })}>
                <div className="between">
                  <span className="mono-label">{r.n} · {r.name}</span>
                  <span className="b-ic"><r.icon size={15} /></span>
                </div>
                <h3>{r.title}</h3>
                <p>{r.desc}</p>
                <div className="b-tags">{r.tags.map((t) => <span key={t}>{t}</span>)}</div>
                <span className="b-more">Join as {r.name.toLowerCase()} <ArrowRight size={13} /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ================= VERSUS (gradient bands) ================= */}
      <section className="sec vs-sec">
        <div className="vstage">
          <div className="bands" aria-hidden>
            <span className="band b1" /><span className="band b2" /><span className="band b3" /><span className="band b4" />
          </div>
          <h2 className="vs-title reveal">
            Email threads <span className="vs-pill" aria-hidden><GitCompare size={20} /></span> and spreadsheets weren&apos;t built for approvals
          </h2>
          <div className="dcols">
            {VERSUS.map((c, i) => (
              <div key={c.t} className={`dcol reveal${c.main ? " main" : ""}`} style={v({ "--d": `${i * 140}ms` })}>
                <div>
                  {c.main && <span className="dtag">The fix</span>}
                  <h3>{c.t}</h3>
                </div>
                <ul>
                  {c.items.map((t) => (
                    <li key={t}><i>{c.main ? <Check size={12} /> : <X size={12} />}</i>{t}</li>
                  ))}
                </ul>
                {c.main
                  ? <Link to={appHref} className="ring-btn light">{me ? "Open dashboard" : "Try Change Desk"} <i><ArrowRight size={16} /></i></Link>
                  : <span className="dnote">{c.note}</span>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= WHY + STATS ================= */}
      <section className="sec cream" id="security">
        <div className="wrap">
          <h2 className="h-sec reveal">Why teams choose Change Desk</h2>
          <div className="why4">
            {[
              [FileSearch, "01 · Evidence", "Every AI claim, proven.", "Quotes are checked against both documents. Anything unverifiable is flagged before a human sees it."],
              [ShieldCheck, "02 · Governance", "Approval can't be bypassed.", "Server-side roles, a single decision path, full history and an audit log of every attempt."],
              [Layers, "03 · Multi-org", "One codebase, many clients.", "Onboard an organisation with one config file — branding, departments and rules included."],
              [Lock, "04 · Security", "Isolation by default.", "Organisation-scoped queries, httpOnly sessions, API keys only ever on the server."],
            ].map(([Icon, kk, t, d], i) => {
              const I = Icon as typeof Lock;
              return (
                <div key={kk as string} className="why-col reveal" style={v({ "--d": `${i * 90}ms` })}>
                  <span className="itile"><I size={18} /></span>
                  <span className="mono-label">{kk as string}</span>
                  <h3>{t as string}</h3>
                  <p>{d as string}</p>
                </div>
              );
            })}
          </div>
          <div className="stats4">
            <Stat to={3} label="changes found in the sample brief, in 1.6 s" />
            <Stat to={100} suffix="%" label="of approvals recorded with reviewer & comment" />
            <Stat to={32} label="automated tests, incl. cross-org access" />
            <Stat to={0.001} prefix="<$" decimals={3} label="approximate AI cost per comparison" />
          </div>
        </div>
      </section>

      {/* ================= FAQ ================= */}
      <section className="sec" id="faq">
        <div className="wrap faq2">
          <div className="faq-side">
            <span className="mono-label reveal">FAQ</span>
            <h2 className="h-sec reveal" style={{ marginTop: "var(--s-3)" }}>Questions, answered.</h2>
            <p className="lead reveal">Still curious? Sign in with a demo account and try the whole flow in two minutes.</p>
            <Link to="/login" className="btn btn-dark btn-lg reveal" style={{ alignSelf: "flex-start" }}>Try the demo <ArrowRight /></Link>
          </div>
          <div className="faq-list">
            {FAQ.map(([q, a], i) => (
              // The scroll-reveal wrapper never re-renders its className, so the "in" class it gets
              // on scroll is not wiped when an item opens (that made the open item invisible).
              <div key={q} className="reveal" style={v({ "--d": `${i * 60}ms` })}>
                <div className={`fq${faq === i ? " open" : ""}`}>
                  <button onClick={() => setFaq(faq === i ? -1 : i)} aria-expanded={faq === i}>
                    <span>{q}</span>
                    <span className="fq-ic"><Plus size={16} /></span>
                  </button>
                  <div className="fq-a"><p>{a}</p></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= CTA ================= */}
      <section className="cta2">
        <div className="wrap">
          <div className="cta-sky reveal">
            <Sky variant="cta" />
            <Star tone="blue" className="star3d s-blue" />
            <Star tone="lime" className="star3d s-lime2" />
            <span className="pill-chip">Free for your first workspace</span>
            <h2>Ready to review your next revision?</h2>
            <p>Create a workspace in a minute, or join your team with an invite code.</p>
            <div className="hero-ctas" style={{ marginTop: "var(--s-3)" }}>
              <Link to="/signup" className="btn btn-white btn-lg">Get started for free</Link>
              <Link to="/login" className="btn btn-ghost-white btn-lg">Log in</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="foot">
        <div className="wrap">
          <div className="foot-cols">
            <div className="foot-brand">
              <Brand />
              <p>AI-assisted change review for real-estate design, marketing and sales teams.</p>
            </div>
            <div><h4>Product</h4><a href="#platform">Platform</a><a href="#teams">Teams</a><a href="#security">Security</a></div>
            <div><h4>Account</h4><Link to="/signup">Create workspace</Link><Link to="/signup">Join with invite</Link><Link to="/login">Log in</Link></div>
            <div><h4>Built with</h4><span>React · Node.js</span><span>PostgreSQL · Prisma</span><span>OpenAI-compatible AI</span></div>
          </div>
          <div className="foot-word">changedesk</div>
          <div className="foot-legal"><span>© 2026 Project Change Desk · assessment build · fictional data</span><span>Made for property teams</span></div>
        </div>
      </footer>
    </div>
  );
}

function Stat({ to, label, suffix = "", prefix = "", decimals = 0 }: { to: number; label: string; suffix?: string; prefix?: string; decimals?: number }) {
  const { ref, value } = useCountUp<HTMLDivElement>(to);
  return (
    <div className="stat reveal" ref={ref}>
      <div className="stat-n">{prefix}{value.toFixed(decimals)}{suffix}</div>
      <p>{label}</p>
    </div>
  );
}
