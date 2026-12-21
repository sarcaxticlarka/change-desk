/**
 * Typed application errors. Services throw these; the error middleware maps
 * them to HTTP responses. Anything else becomes a generic 500 (details logged,
 * never sent to the client).
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Authentication required") => new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "You do not have permission to perform this action") =>
  new AppError(403, "FORBIDDEN", message);
/** Used for cross-tenant access too, so a caller cannot learn that a resource exists in another org. */
export const notFound = (what = "Resource") => new AppError(404, "NOT_FOUND", `${what} not found`);
export const conflict = (message: string, details?: unknown) => new AppError(409, "CONFLICT", message, details);
export const unprocessable = (code: string, message: string) => new AppError(422, code, message);
export const tooMany = (message: string) => new AppError(429, "RATE_LIMITED", message);
