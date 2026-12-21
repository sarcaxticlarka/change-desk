import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./styles/global.css";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { ToastProvider } from "./components/Toast";
import { AppShell } from "./components/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { SignupPage } from "./pages/SignupPage";
import { LandingPage } from "./pages/LandingPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ProjectPage } from "./pages/ProjectPage";
import { ComparisonPage } from "./pages/ComparisonPage";
import { ReviewPage } from "./pages/ReviewPage";
import { FeedPage } from "./pages/FeedPage";
import { AlertsPage } from "./pages/AlertsPage";
import { AuditPage } from "./pages/AuditPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { Permission } from "./lib/types";

/** UX guard only. The API independently enforces auth on every request. */
function Protected({ children, need }: { children: ReactNode; need?: Permission }) {
  const { me, loading, can } = useAuth();
  if (loading) return <div className="page"><div className="skeleton" style={{ height: 240 }} /></div>;
  if (!me) return <Navigate to="/login" replace />;
  if (need && !can(need)) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/app" element={<Protected><AppShell /></Protected>}>
              <Route index element={<DashboardPage />} />
              <Route path="projects/:projectId" element={<ProjectPage />} />
              <Route path="comparisons/:comparisonId" element={<ComparisonPage />} />
              <Route path="review" element={<Protected need="change:read_pending"><ReviewPage /></Protected>} />
              <Route path="feed" element={<FeedPage />} />
              <Route path="alerts" element={<AlertsPage />} />
              <Route path="audit" element={<Protected need="audit:read"><AuditPage /></Protected>} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/app" replace />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
