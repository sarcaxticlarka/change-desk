import { describe, expect, it } from "vitest";
import { parseChangeSummary, parseComparison } from "../src/ai/change-summary.js";
import { verifyEvidence, verifyUnchanged } from "../src/ai/evidence.js";
import { AiError } from "../src/ai/types.js";
import { GOOD_AI_RESPONSE, V1, V2 } from "./helpers.js";

const DEPTS = ["DESIGN", "MARKETING", "SALES"] as const;

describe("AI change-summary parsing", () => {
  it("parses a well-formed response", () => {
    const [c] = parseChangeSummary(GOOD_AI_RESPONSE, DEPTS);
    expect(c).toMatchObject({ field: "Entrance facade", oldValue: "limestone", newValue: "terracotta", confidence: "HIGH" });
    expect(c.impacts.map((i) => i.department)).toEqual(["DESIGN", "MARKETING"]);
  });

  it("tolerates a markdown code fence around the JSON", () => {
    expect(parseChangeSummary("```json\n" + GOOD_AI_RESPONSE + "\n```", DEPTS)).toHaveLength(1);
  });

  it("rejects non-JSON output with AI_INVALID_RESPONSE", () => {
    expect(() => parseChangeSummary("Sure! Here are the changes: ...", DEPTS)).toThrowError(AiError);
    try {
      parseChangeSummary("not json", DEPTS);
    } catch (e) {
      expect((e as AiError).code).toBe("AI_INVALID_RESPONSE");
    }
  });

  it("rejects JSON that does not match the schema", () => {
    expect(() => parseChangeSummary(JSON.stringify({ changes: [{ field: "x" }] }), DEPTS)).toThrowError(/schema/);
  });

  it("drops departments the organisation does not have, and de-duplicates", () => {
    const raw = JSON.stringify({
      changes: [{ field: "Clubhouse area", oldValue: "1,200 sqm", newValue: "1,350 sqm", evidenceOld: "Clubhouse area: 1,200 sqm", evidenceNew: "Clubhouse area: 1,350 sqm",
        impacts: [{ department: "marketing", inferred: true, reason: "a" }, { department: "MARKETING", inferred: true, reason: "b" }, { department: "FINANCE", inferred: true, reason: "c" }],
        suggestedAction: "Update brochure.", confidence: "high" }],
    });
    const [c] = parseChangeSummary(raw, DEPTS);
    expect(c.impacts).toEqual([{ department: "MARKETING", inferred: true, reason: "a" }]);
    expect(c.confidence).toBe("HIGH");
  });

  it("ignores 'changes' whose old and new values are identical", () => {
    const raw = JSON.stringify({ changes: [{ field: "Apartment mix", oldValue: "2 and 3 BHK", newValue: "2 and 3 BHK", evidenceOld: null, evidenceNew: null, impacts: [], suggestedAction: "None.", confidence: "LOW" }] });
    expect(parseChangeSummary(raw, DEPTS)).toEqual([]);
  });
});

describe("hallucination guard (evidence verification)", () => {
  it("marks a change VERIFIED when quotes and values exist in the documents", () => {
    const [c] = parseChangeSummary(GOOD_AI_RESPONSE, DEPTS);
    expect(verifyEvidence(c, V1, V2).verification).toBe("VERIFIED");
  });

  it("flags an invented change as UNVERIFIED and forces LOW confidence", () => {
    const invented = JSON.stringify({
      changes: [{ field: "Parking", oldValue: "200 bays", newValue: "350 bays", evidenceOld: "Parking: 200 bays.", evidenceNew: "Parking: 350 bays.",
        impacts: [{ department: "SALES", inferred: true, reason: "More parking" }], suggestedAction: "Update price list.", confidence: "HIGH" }],
    });
    const [c] = parseChangeSummary(invented, DEPTS);
    const v = verifyEvidence(c, V1, V2);
    expect(v.verification).toBe("UNVERIFIED");
    expect(v.confidence).toBe("LOW");
    expect(v.verificationNote).toMatch(/hallucination/i);
  });
});

describe("unchanged fields", () => {
  it("keeps only unchanged fields whose quote is in both versions (apartment mix)", () => {
    const raw = JSON.stringify({
      changes: [],
      unchanged: [
        { field: "Apartment mix", value: "2 and 3 BHK", evidence: "Apartment mix: 2 and 3 BHK." },
        { field: "Entrance facade", value: "limestone", evidence: "Entrance facade: limestone." }, // actually changed
        { field: "Parking", value: "500 spaces", evidence: "Parking: 500 spaces." }, // invented
      ],
    });
    const { unchanged } = parseComparison(raw, ["DESIGN", "MARKETING", "SALES"]);
    const kept = verifyUnchanged(unchanged, V1, V2, ["Entrance facade"]);
    expect(kept.map((u) => u.field)).toEqual(["Apartment mix"]);
  });

  it("a response without an unchanged list still parses (older prompt / weaker model)", () => {
    expect(parseComparison(GOOD_AI_RESPONSE, ["DESIGN", "MARKETING"]).unchanged).toEqual([]);
  });
});
