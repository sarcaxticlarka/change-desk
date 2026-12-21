import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, BadgeIndianRupee, Building2, Check, ClipboardCheck, KeyRound, Megaphone, PenTool, Users } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { api, ApiError } from "../lib/api";
import { AuthLayout } from "../components/AuthLayout";
import type { Branding } from "../lib/types";

type Mode = "join" | "create";
type Role = "DESIGNER" | "REVIEWER" | "MARKETING" | "SALES";

const ROLES: { role: Role; name: string; color: string; icon: typeof PenTool; desc: string }[] = [
  { role: "DESIGNER", name: "Designer", color: "#3983F7", icon: PenTool, desc: "Upload briefs, run AI comparisons" },
  { role: "REVIEWER", name: "Reviewer", color: "#7C3AED", icon: ClipboardCheck, desc: "Approve or reject changes" },
  { role: "MARKETING", name: "Marketing", color: "#E8590C", icon: Megaphone, desc: "Approved feed & brochure alerts" },
  { role: "SALES", name: "Sales", color: "#0F9D74", icon: BadgeIndianRupee, desc: "Pricing & timeline alerts" },
];
const COLORS = ["#3983F7", "#7C3AED", "#0F9D74", "#E8590C", "#D6336C", "#111111"];

interface InvitePreview {
  name: string;
  branding: Branding;
  roles: Role[];
}

function strength(p: string) {
  let s = 0;
  if (p.length >= 10) s++;
  if (/[A-Za-z]/.test(p) && /[0-9]/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  if (p.length >= 14) s++;
  return s;
}

export function SignupPage() {
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const preRole = (params.get("role")?.toUpperCase() as Role) || null;

  const [mode, setMode] = useState<Mode | null>(preRole ? "join" : null);
  const [stage, setStage] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [inviteErr, setInviteErr] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(ROLES.some((r) => r.role === preRole) ? preRole : null);
  const [orgName, setOrgName] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoCodes, setDemoCodes] = useState<{ org: string; code: string }[]>([]);

  useEffect(() => {
    api.get<{ invites?: { org: string; code: string }[] }>("/auth/demo-accounts").then((r) => setDemoCodes(r.invites ?? [])).catch(() => undefined);
  }, []);

  // Live invite preview (debounced).
  useEffect(() => {
    setInvite(null);
    setInviteErr(null);
    const c = code.trim();
    if (c.length < 8) return;
    const t = setTimeout(() => {
      api.get<InvitePreview>(`/auth/invite/${encodeURIComponent(c)}`).then(setInvite).catch(() => setInviteErr("We couldn't find that invite code."));
    }, 350);
    return () => clearTimeout(t);
  }, [code]);

  const pw = useMemo(() => strength(password), [password]);
  if (me) return <Navigate to="/app" replace />;

  const step1Ready = mode === "create" ? orgName.trim().length >= 2 : !!invite && !!role && invite.roles.includes(role);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body =
        mode === "join"
          ? { mode, inviteCode: code.trim(), role, name, email, password }
          : { mode, orgName, accentColor: color, name, email, password };
      await api.post("/auth/signup", body);
      await refresh();
      navigate("/app");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-up failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Every change, found, proven and approved."
      subtitle="Join your team's workspace and pick your role — or create a new workspace for your organisation."
      top={<>Already have an account? <Link to="/login">Log in</Link></>}
    >
      <div className="stepper"><i className="on" /><i className={stage === 2 ? "on" : ""} /></div>
      <div>
        <span className="eyebrow">Step {stage} of 2</span>
        <h2 style={{ marginTop: 8 }}>{stage === 1 ? "Create your account" : "Your details"}</h2>
      </div>

      {stage === 1 && (
        <>
          <div className="choice-grid">
            <button type="button" className={`choice ${mode === "join" ? "on" : ""}`} onClick={() => setMode("join")}>
              <span className="tick"><Check size={12} /></span>
              <div className="ci"><Users size={18} /></div>
              <b>Join my team</b>
              <span>Use an invite code and choose your role</span>
            </button>
            <button type="button" className={`choice ${mode === "create" ? "on" : ""}`} style={{ "--rc": "#111" } as React.CSSProperties} onClick={() => setMode("create")}>
              <span className="tick"><Check size={12} /></span>
              <div className="ci"><Building2 size={18} /></div>
              <b>New workspace</b>
              <span>Set up your organisation; you'll be its admin</span>
            </button>
          </div>

          {mode === "join" && (
            <>
              <div className="field">
                <label htmlFor="code">Invite code</label>
                <div style={{ position: "relative" }}>
                  <KeyRound size={16} style={{ position: "absolute", left: 14, top: 15, color: "var(--faint)" }} />
                  <input id="code" className="input mono" style={{ width: "100%", paddingLeft: 40, textTransform: "uppercase", fontSize: 15 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="ALPHA-XXXX-XXXX" autoComplete="off" />
                </div>
                {demoCodes.length > 0 && !invite && (
                  <div className="row-wrap" style={{ marginTop: 4 }}>
                    <span className="faint" style={{ fontSize: 12 }}>Demo codes:</span>
                    {demoCodes.map((d) => (
                      <button type="button" key={d.code} className="code-chip" onClick={() => setCode(d.code)} title={d.org}>{d.code}</button>
                    ))}
                  </div>
                )}
                {inviteErr && <span style={{ color: "var(--bad)", fontSize: 13 }}>{inviteErr}</span>}
              </div>
              {invite && (
                <div className="org-preview">
                  <div className="monogram" style={{ background: invite.branding.accentColor }}>{invite.branding.logoText}</div>
                  <div><span className="eyebrow">You're joining</span><div style={{ fontWeight: 500, color: "var(--ink)" }}>{invite.name}</div></div>
                </div>
              )}
              <div className="field">
                <label>Choose your role</label>
                <div className="choice-grid">
                  {ROLES.map((r) => {
                    const allowed = !invite || invite.roles.includes(r.role);
                    return (
                      <button type="button" key={r.role} disabled={!allowed} className={`choice ${role === r.role ? "on" : ""}`} style={{ "--rc": r.color, opacity: allowed ? 1 : 0.45 } as React.CSSProperties} onClick={() => setRole(r.role)}>
                        <span className="tick"><Check size={12} /></span>
                        <div className="ci"><r.icon size={18} /></div>
                        <b>{r.name}</b>
                        <span>{r.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {mode === "create" && (
            <>
              <div className="field">
                <label htmlFor="org">Organisation name</label>
                <input id="org" className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="e.g. Gamma Homes" maxLength={80} />
              </div>
              <div className="field">
                <label>Brand colour</label>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="swatches">
                    {COLORS.map((c) => (
                      <button type="button" key={c} className={`swatch ${color === c ? "on" : ""}`} style={{ background: c, color: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />
                    ))}
                  </div>
                  <div className="monogram" style={{ background: color, transition: "background .3s" }}>{(orgName.trim()[0] ?? "G").toUpperCase()}</div>
                </div>
              </div>
            </>
          )}

          <button className="btn btn-dark btn-lg" disabled={!step1Ready} onClick={() => setStage(2)}>
            Continue <ArrowRight />
          </button>
        </>
      )}

      {stage === 2 && (
        <form className="stack" style={{ gap: "var(--s-4)" }} onSubmit={submit}>
          <div className="org-preview">
            <div className="monogram" style={{ background: mode === "join" ? invite?.branding.accentColor : color }}>
              {mode === "join" ? invite?.branding.logoText : (orgName.trim()[0] ?? "O").toUpperCase()}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 500, color: "var(--ink)" }}>{mode === "join" ? invite?.name : orgName}</div>
              <span className="faint" style={{ fontSize: 12.5 }}>{mode === "join" ? `as ${ROLES.find((r) => r.role === role)?.name}` : "as workspace admin"}</span>
            </div>
            <button type="button" className="linkish" onClick={() => setStage(1)}><ArrowLeft size={14} /> Change</button>
          </div>
          <div className="field">
            <label htmlFor="name">Full name</label>
            <input id="name" className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" autoComplete="name" />
          </div>
          <div className="field">
            <label htmlFor="semail">Work email</label>
            <input id="semail" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="email" />
          </div>
          <div className="field">
            <label htmlFor="spw">Password</label>
            <input id="spw" className="input" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 10 characters, with a number" autoComplete="new-password" />
            <div className="strength">
              {[0, 1, 2, 3].map((i) => (
                <i key={i} style={{ background: i < pw ? ["#d93025", "#e8590c", "#0f9d58", "#0f9d58"][pw - 1] : undefined }} />
              ))}
            </div>
          </div>
          {error && <div className="banner-error">{error}</div>}
          <button className="btn btn-grad btn-lg" disabled={busy} type="submit" style={{ borderRadius: "var(--pill)" }}>
            {busy && <span className="spinner" />} {mode === "join" ? "Join workspace" : "Create workspace"} <ArrowRight />
          </button>
          <span className="faint" style={{ fontSize: 12, textAlign: "center" }}>Your role is enforced on the server — you'll only see what it allows.</span>
        </form>
      )}
    </AuthLayout>
  );
}
