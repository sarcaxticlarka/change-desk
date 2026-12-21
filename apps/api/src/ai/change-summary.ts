import { z } from "zod";
import { AiError } from "./types.js";
import type { Department } from "../domain/rbac.js";

/**
 * Strict schema for the model's answer. Anything that does not match is
 * rejected (AI_INVALID_RESPONSE) and the comparison stays retryable — we never
 * store half-parsed AI output.
 */
const nullableText = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim()));

const ImpactSchema = z.object({
  department: z.string().transform((s) => s.trim().toUpperCase()),
  inferred: z.boolean().default(true),
  reason: z.string().trim().max(300).default(""),
});

const ChangeSchema = z.object({
  field: z.string().trim().min(1).max(120),
  oldValue: nullableText,
  newValue: nullableText,
  evidenceOld: nullableText,
  evidenceNew: nullableText,
  impacts: z.array(ImpactSchema).default([]),
  suggestedAction: z.string().trim().min(1).max(300),
  confidence: z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .pipe(z.enum(["HIGH", "MEDIUM", "LOW"]))
    .catch("LOW"),
});

const UnchangedSchema = z.object({
  field: z.string().trim().min(1).max(120),
  value: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  evidence: z.string().trim().min(1).max(500),
});

const ResponseSchema = z.object({
  changes: z.array(ChangeSchema).max(100),
  // Optional: an older/weaker model that omits it must not fail the whole comparison.
  unchanged: z.array(UnchangedSchema).max(100).catch([]).default([]),
});

export type ParsedUnchanged = z.infer<typeof UnchangedSchema>;

export type ParsedImpact = { department: Department; inferred: boolean; reason: string };
export type ParsedChange = Omit<z.infer<typeof ChangeSchema>, "impacts"> & { impacts: ParsedImpact[] };

export function parseChangeSummary(raw: string, allowedDepartments: readonly Department[]): ParsedChange[] {
  return parseComparison(raw, allowedDepartments).changes;
}

export function parseComparison(raw: string, allowedDepartments: readonly Department[]): { changes: ParsedChange[]; unchanged: ParsedUnchanged[] } {
  let json: unknown;
  try {
    // Tolerate models that wrap JSON in a markdown fence.
    json = JSON.parse(raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, ""));
  } catch {
    throw new AiError("AI_INVALID_RESPONSE", "AI response was not valid JSON");
  }

  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new AiError("AI_INVALID_RESPONSE", `AI response did not match the expected schema: ${parsed.error.issues[0]?.message ?? "unknown"}`);
  }

  const allowed = new Set<string>(allowedDepartments);
  const changes = parsed.data.changes
    .filter((c) => c.oldValue !== c.newValue) // a "change" with identical values is noise
    .map((c) => {
      const seen = new Set<string>();
      const impacts = c.impacts
        .filter((i) => allowed.has(i.department) && !seen.has(i.department) && seen.add(i.department))
        .map((i) => ({ department: i.department as Department, inferred: i.inferred, reason: i.reason }));
      return { ...c, impacts };
    });
  return { changes, unchanged: parsed.data.unchanged };
}
