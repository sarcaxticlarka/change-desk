import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowRight, Check, Copy, Eye, EyeOff, LogIn } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { api, ApiError } from "../lib/api";
import { initials } from "../lib/format";
import { AuthLayout } from "../components/AuthLayout";

interface DemoAccount {
  email: string;
  name: string;
  role: string;
  org: string;
}

const ROLE_HINT: Record<string, string> = {
  DESIGNER: "uploads & edits versions, runs AI",
  REVIEWER: "approves or rejects changes",
  MARKETING: "approved feed & alerts",
  SALES: "approved feed & alerts",
  ADMIN: "everything, incl. audit log",
};

export function LoginPage() {
  const { me, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoAccount[]>([]);
  const [demoPassword, setDemoPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [quick, setQuick] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ accounts: DemoAccount[]; password?: string | null }>("/auth/demo-accounts")
      .then((r) => { setDemo(r.accounts); setDemoPassword(r.password ?? null); })
      .catch(() => undefined);
  }, []);

  if (me) return <Navigate to="/app" replace />;

  /** One-click sign-in with a seeded test account (DEMO_MODE only). */
  const quickLogin = async (a: DemoAccount) => {
    if (!demoPassword) { setEmail(a.email); return; }
    setQuick(a.email);
    setError(null);
    try {
      await login(a.email, demoPassword);
      navigate("/app");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Login failed");
    } finally {
      setQuick(null);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate("/app");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back to your change desk."
      subtitle="Pick up where your team left off — pending reviews, approved changes and alerts are waiting."
      top={<>New here? <Link to="/signup">Create an account</Link></>}
    >
      <div>
        <span className="eyebrow">Sign in</span>
        <h2 style={{ marginTop: 8 }}>Log in</h2>
      </div>
      <form className="stack" style={{ gap: "var(--s-4)" }} onSubmit={submit}>
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <div style={{ position: "relative" }}>
            <input id="password" className="input" style={{ width: "100%", paddingRight: 46 }} type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" />
            <button type="button" className="btn btn-ghost btn-sm" style={{ position: "absolute", right: 6, top: 7, width: 32, padding: 0 }} onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </div>
        {error && <div className="banner-error">{error}</div>}
        <button className="btn btn-dark btn-lg" disabled={busy} type="submit">
          {busy && <span className="spinner" />} Continue <ArrowRight />
        </button>
      </form>

      {demo.length > 0 && (
        <div className="testbox">
          <div className="between">
            <span className="eyebrow">Test accounts · one-click login</span>
            {demoPassword && (
              <button type="button" className="pw-chip" title="Copy password" onClick={() => { void navigator.clipboard?.writeText(demoPassword); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
                <span className="faint">Password</span> <b className="mono">{demoPassword}</b> {copied ? <Check size={13} /> : <Copy size={13} />}
              </button>
            )}
          </div>
          {[...new Set(demo.map((a) => a.org))].map((org) => (
            <div key={org} className="testgroup">
              <span className="testorg">{org}</span>
              {demo.filter((a) => a.org === org).map((a) => (
                <div key={a.email} className="testrow">
                  <div className="avatar">{initials(a.name)}</div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 6 }}><b>{a.name}</b><span className="role-pill" data-role={a.role}>{a.role}</span></div>
                    <div className="testmeta"><button type="button" className="linkish mono" onClick={() => setEmail(a.email)} title="Fill email">{a.email}</button> · {ROLE_HINT[a.role] ?? ""}</div>
                  </div>
                  <button type="button" className="btn btn-light btn-sm" onClick={() => void quickLogin(a)} disabled={!!quick} aria-label={`Log in as ${a.name}`}>
                    {quick === a.email ? <span className="spinner" /> : <LogIn />} Log in
                  </button>
                </div>
              ))}
            </div>
          ))}
          <span className="faint" style={{ fontSize: 11.5 }}>Shown only in demo mode. The server refuses to start in production with demo mode on.</span>
        </div>
      )}
    </AuthLayout>
  );
}
