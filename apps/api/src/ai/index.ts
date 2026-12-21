import { env } from "../config/env.js";
import { OpenAiCompatibleProvider } from "./openai-compatible.provider.js";
import type { AiProvider } from "./types.js";

export function createAiProvider(): AiProvider {
  return new OpenAiCompatibleProvider({
    apiKey: env.AI_API_KEY,
    baseURL: env.AI_BASE_URL,
    model: env.AI_MODEL,
    timeoutMs: env.AI_TIMEOUT_MS,
    maxRetries: env.AI_MAX_RETRIES,
  });
}

export * from "./types.js";
