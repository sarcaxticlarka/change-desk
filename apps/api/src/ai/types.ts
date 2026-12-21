/**
 * Provider-agnostic AI port. The comparison workflow depends only on this
 * interface, so tests inject a fake and production can swap OpenAI / Groq /
 * Azure OpenAI by environment variables alone.
 */
export interface ChatCompletionResult {
  content: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs: number;
}

export interface AiProvider {
  readonly configured: boolean;
  completeJson(input: { system: string; user: string }): Promise<ChatCompletionResult>;
}

export type AiErrorCode = "AI_TIMEOUT" | "AI_UNAVAILABLE" | "AI_INVALID_RESPONSE" | "AI_NOT_CONFIGURED" | "AI_RATE_LIMITED";

export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
  }
}
