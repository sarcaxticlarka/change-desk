import type { ParsedChange, ParsedUnchanged } from "./change-summary.js";

/**
 * Guard against hallucinated changes: the quotes and values the model returned
 * must actually appear in the documents. Unverifiable changes are not dropped
 * silently — they are flagged UNVERIFIED, downgraded to LOW confidence, and the
 * reviewer must justify approving them (org setting requireCommentForUnverified).
 */
const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/[.,;:]+$/g, "")
    .trim();

const contains = (haystack: string, needle: string | null) => needle === null || normalise(haystack).includes(normalise(needle));

export interface VerifiedChange extends ParsedChange {
  verification: "VERIFIED" | "UNVERIFIED";
  verificationNote: string | null;
}

export function verifyEvidence(change: ParsedChange, baseText: string, targetText: string): VerifiedChange {
  const problems: string[] = [];
  if (!contains(baseText, change.evidenceOld)) problems.push("old-version quote not found in previous document");
  if (!contains(targetText, change.evidenceNew)) problems.push("new-version quote not found in revised document");
  if (!contains(baseText, change.oldValue)) problems.push("old value not found in previous document");
  if (!contains(targetText, change.newValue)) problems.push("new value not found in revised document");
  if (change.evidenceOld === null && change.evidenceNew === null) problems.push("no evidence supplied");

  if (problems.length === 0) return { ...change, verification: "VERIFIED", verificationNote: null };
  return {
    ...change,
    confidence: "LOW",
    verification: "UNVERIFIED",
    verificationNote: `Possible AI hallucination: ${problems.join("; ")}.`,
  };
}

/**
 * "Unchanged" claims are only kept when the quote is in BOTH documents and contains the value.
 * Anything else is dropped: an unverifiable "nothing changed here" would hide a real change.
 */
export function verifyUnchanged(items: ParsedUnchanged[], baseText: string, targetText: string, changedFields: string[]) {
  const changed = new Set(changedFields.map(normalise));
  const seen = new Set<string>();
  return items.filter((u) => {
    const key = normalise(u.field);
    if (changed.has(key) || seen.has(key)) return false;
    seen.add(key);
    return contains(baseText, u.evidence) && contains(targetText, u.evidence) && normalise(u.evidence).includes(normalise(u.value));
  });
}
