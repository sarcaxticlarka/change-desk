export type Role = "DESIGNER" | "REVIEWER" | "MARKETING" | "SALES" | "ADMIN";
export type Permission =
  | "project:read"
  | "org:invite"
  | "document:read"
  | "document:upload"
  | "comparison:run"
  | "change:read_pending"
  | "change:decide"
  | "feed:read"
  | "alert:read"
  | "alert:read_all"
  | "audit:read"
  | "org:read_settings";

export interface Branding {
  displayName: string;
  logoText: string;
  accentColor: string;
  heroImage?: string;
}

export interface ApprovalSettings {
  requireCommentOnReject: boolean;
  requireCommentOnApprove: boolean;
  requireCommentForUnverified: boolean;
  allowSelfApproval: boolean;
}

export interface Me {
  user: { id: string; name: string; email: string; role: Role; department: string };
  permissions: Permission[];
  org: { id: string; slug: string; name: string; branding: Branding; departments: string[]; approval: ApprovalSettings };
}

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  location: string | null;
  coverImage: string | null;
  versionCount: number;
  latestVersion: number | null;
  lastUploadAt: string | null;
  pendingChanges: number;
}

export interface ProjectDetail {
  id: string;
  code: string;
  name: string;
  location: string | null;
  coverImage: string | null;
  currentFacts: { field: string; value: string | null; previousValue: string | null; approvedAt: string | null; changeId: string }[];
}

export interface Version {
  id: string;
  versionNumber: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: { id: string; name: string };
  content?: string;
}

export type ComparisonStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface ComparisonSummary {
  id: string;
  status: ComparisonStatus;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  latencyMs: number | null;
  createdAt: string;
  completedAt: string | null;
  baseVersion: { versionNumber: number };
  targetVersion: { versionNumber: number };
  createdBy: { name: string };
  _count: { changes: number };
}

export interface Impact {
  department: string;
  inferred: boolean;
  reason: string;
}

export interface Decision {
  id: string;
  decision: "APPROVED" | "REJECTED";
  comment: string | null;
  createdAt: string;
  reviewer: { name: string };
}

export type ChangeStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface Change {
  id: string;
  projectId: string;
  comparisonId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  evidenceOld: string | null;
  evidenceNew: string | null;
  impacts: Impact[];
  suggestedAction: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  verification: "VERIFIED" | "UNVERIFIED";
  verificationNote: string | null;
  status: ChangeStatus;
  createdAt: string;
  decidedAt: string | null;
  decisions: Decision[];
  project?: { id: string; name: string; code: string };
  comparison?: { id: string; createdBy: { name: string }; baseVersion: { versionNumber: number }; targetVersion: { versionNumber: number } };
}

export interface ComparisonDetail extends Omit<ComparisonSummary, "baseVersion" | "targetVersion" | "_count" | "createdBy"> {
  project: { id: string; name: string; code: string };
  baseVersion: { id: string; versionNumber: number; fileName: string; content: string };
  targetVersion: { id: string; versionNumber: number; fileName: string; content: string };
  createdBy: { id: string; name: string };
  changes: Change[];
  /** Fields the AI found identical in both versions; each quote is verified against both documents. */
  unchanged: { field: string; value: string; evidence: string }[];
}

export interface Alert {
  id: string;
  department: string;
  title: string;
  body: string;
  inferred: boolean;
  createdAt: string;
  read: boolean;
  changeItemId: string;
  project: { id: string; name: string };
}

export interface Dashboard {
  projects: ProjectSummary[];
  stats: { pending: number | null; approved: number; unreadAlerts: number };
  pipeline: { versions: number; comparisons: number; pending: number | null; approved: number; rejected: number | null };
  aiUsage: { runsToday: number; limit: number; tokensToday: number; model: string };
  activity: { date: string; detected: number; approved: number }[];
  recentAlerts: Alert[];
  recentChanges: Change[];
}

export interface AuditEntry {
  id: string;
  action: string;
  actor: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}
