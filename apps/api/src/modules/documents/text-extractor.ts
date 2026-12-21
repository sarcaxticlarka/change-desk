import { badRequest } from "../../lib/errors.js";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Typed briefs are short documents; this keeps AI input (and cost) bounded. */
export const MAX_TYPED_CHARS = 30_000; // stays well under the 100 kB JSON body limit
const MIN_TEXT_CHARS = 20;

export interface ExtractedDocument {
  text: string;
  mimeType: "text/plain" | "application/pdf";
}

/**
 * Validates by content, not by the client-supplied MIME type or extension alone:
 *  - PDF must start with the %PDF- magic bytes and contain a text layer
 *  - TXT must be valid UTF-8 with no NUL bytes (i.e. not a renamed binary)
 */
export async function extractText(fileName: string, buffer: Buffer): Promise<ExtractedDocument> {
  if (!buffer?.length) throw badRequest("The file is empty");
  if (buffer.length > MAX_UPLOAD_BYTES) throw badRequest("File is too large (max 2 MB)");

  const ext = fileName.toLowerCase().split(".").pop();
  let text: string;
  let mimeType: ExtractedDocument["mimeType"];

  if (ext === "pdf") {
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw badRequest("This file is not a valid PDF");
    try {
      const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const out = await pdfText(pdf, { mergePages: true });
      text = Array.isArray(out.text) ? out.text.join("\n") : out.text;
    } catch {
      throw badRequest("Could not read this PDF. Upload a text-based (not scanned) PDF.");
    }
    mimeType = "application/pdf";
  } else if (ext === "txt") {
    if (buffer.includes(0)) throw badRequest("This .txt file contains binary data");
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw badRequest("This .txt file is not valid UTF-8 text");
    }
    mimeType = "text/plain";
  } else {
    throw badRequest("Only .txt and text-based .pdf files are accepted");
  }

  text = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (text.length < MIN_TEXT_CHARS) {
    throw badRequest(mimeType === "application/pdf" ? "No readable text found in this PDF (is it scanned?)" : "The document has too little text to compare");
  }
  return { text, mimeType };
}

/** Same rules as a .txt upload, applied to text typed in the browser. */
export function normaliseTypedText(raw: string): string {
  if (raw.includes("\u0000")) throw badRequest("The text contains invalid characters");
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (text.length > MAX_TYPED_CHARS) throw badRequest(`The text is too long (max ${MAX_TYPED_CHARS.toLocaleString("en")} characters)`);
  if (text.length < MIN_TEXT_CHARS) throw badRequest("The document has too little text to compare");
  return text;
}
