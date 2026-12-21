import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  // Defence in depth: never log credentials even if a caller passes them.
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "password", "*.password", "apiKey", "*.apiKey"],
    censor: "[redacted]",
  },
});
