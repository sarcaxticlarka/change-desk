import type { ReactNode } from "react";
import { ArrowRight, Bell, CheckCircle2 } from "lucide-react";
import "../styles/landing.css";
import "../styles/auth.css";
import { Brand } from "./Brand";
import { Sky } from "./Sky";

/** Golden split: animated sky story (61.8%) + form (38.2%). */
export function AuthLayout({ title, subtitle, top, children }: { title: string; subtitle: string; top: ReactNode; children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-art">
        <Sky variant="panel" />
        <Brand />
        <div className="auth-art-body">
          <span className="kicker" style={{ alignSelf: "flex-start" }}><b>AI</b> change review for property teams</span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          <div className="float-card">
            <div className="between">
              <span className="eyebrow">Cedar Heights · v1 → v2</span>
              <span className="badge badge-ok">Approved</span>
            </div>
            <b style={{ fontWeight: 500, color: "var(--ink)" }}>Clubhouse area</b>
            <div className="mrow">
              <div className="mval old" style={{ textDecoration: "line-through" }}>1,200 sqm</div>
              <ArrowRight size={16} className="faint" />
              <div className="mval new">1,350 sqm</div>
            </div>
            <span className="tag" style={{ alignSelf: "flex-start" }}><CheckCircle2 color="#0f9d58" /> Evidence verified</span>
          </div>
        </div>
        <div className="float-card second">
          <div className="row"><Bell size={16} color="#eefedc" /> <b>Marketing alert</b></div>
          <span style={{ fontSize: 13 }}>Clubhouse is now 1,350 sqm — update brochure and renders.</span>
        </div>
      </aside>
      <main className="auth-form">
        <div className="auth-top">{top}</div>
        <div className="auth-form-inner">{children}</div>
      </main>
    </div>
  );
}
