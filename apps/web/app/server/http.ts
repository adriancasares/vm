import { DraftConflict, NotFoundError } from "./store/store";

/** JSON error body for every `/api` failure: `{ error: { code, message } }`. */
export interface ErrorBody {
  error: { code: string; message: string };
}

/** Throw from a handler; `handle` turns it into a JSON error Response. */
export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = "invalid_request") => new ApiError(400, code, message);
export const unauthorized = (message = "Sign in or send Authorization: Bearer <api key>") =>
  new ApiError(401, "unauthorized", message);
export const forbidden = (message: string, code = "forbidden") => new ApiError(403, code, message);
export const notFound = (message = "Not found") => new ApiError(404, "not_found", message);

export function errorResponse(status: number, code: string, message: string, init?: ResponseInit): Response {
  const body: ErrorBody = { error: { code, message } };
  return Response.json(body, { ...init, status });
}

/** Maps a thrown value to a JSON error Response. */
export function toErrorResponse(err: unknown): Response {
  if (err instanceof Response) return err;
  if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message);
  if (err instanceof DraftConflict) return errorResponse(409, "draft_conflict", err.message);
  if (err instanceof NotFoundError) return errorResponse(404, "not_found", "Not found");
  console.error(err);
  return errorResponse(500, "internal", "Internal server error");
}

/** Runs a handler, converting anything thrown into a JSON error Response. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Parses a JSON object body. An empty body is `{}`. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest("Body is not valid JSON", "invalid_json");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("Body must be a JSON object", "invalid_json");
  }
  return body as Record<string, unknown>;
}

export const methodNotAllowed = (allow: string) =>
  errorResponse(405, "method_not_allowed", `Use ${allow}`, { headers: { allow } });

// Bound the request even if the client omits Content-Length.
export async function readBytes(request: Request, limit: number, tooLarge: () => ApiError) {
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw badRequest("Choose a file.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}
