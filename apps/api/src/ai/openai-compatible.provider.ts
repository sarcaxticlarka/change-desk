import OpenAI, { APIConnectionTimeoutError, APIError, APIUserAbortError } from "openai";
import { AiError, type AiProvider, type ChatCompletionResult } from "./types.js";

interface Options {
  apiKey: string;
  baseURL: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
}

/**
 * Works with any OpenAI-compatible Chat Completions endpoint (OpenAI, Groq,
 * Azure OpenAI, local vLLM). Runs server-side only; the key never leaves the API.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  private client: OpenAI | null;

  constructor(private readonly opts: Options) {
    this.client = opts.apiKey
      ? new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL, timeout: opts.timeoutMs, maxRetries: opts.maxRetries })
      : null;
  }

  get configured() {
    return this.client !== null;
  }

  async completeJson({ system, user }: { system: string; user: string }): Promise<ChatCompletionResult> {
    if (!this.client) throw new AiError("AI_NOT_CONFIGURED", "AI_API_KEY is not set on the server");
    const started = Date.now();
    try {
      const res = await this.client.chat.completions.create({
        model: this.opts.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      const content = res.choices[0]?.message?.content;
      if (!content) throw new AiError("AI_INVALID_RESPONSE", "The model returned an empty response");
      return {
        content,
        model: res.model ?? this.opts.model,
        promptTokens: res.usage?.prompt_tokens,
        completionTokens: res.usage?.completion_tokens,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      throw toAiError(err, this.opts.timeoutMs);
    }
  }
}

function toAiError(err: unknown, timeoutMs: number): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof APIConnectionTimeoutError || err instanceof APIUserAbortError) {
    return new AiError("AI_TIMEOUT", `The AI provider did not respond within ${Math.round(timeoutMs / 1000)}s`);
  }
  if (err instanceof APIError) {
    if (err.status === 429) return new AiError("AI_RATE_LIMITED", "The AI provider rate-limited the request");
    if (err.status === 401 || err.status === 403) return new AiError("AI_NOT_CONFIGURED", "The AI provider rejected the API key");
    return new AiError("AI_UNAVAILABLE", `AI provider error (${err.status ?? "network"})`);
  }
  return new AiError("AI_UNAVAILABLE", "Could not reach the AI provider");
}
