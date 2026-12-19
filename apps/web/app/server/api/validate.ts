import type { Visibility } from "@models/protocol";
import { badRequest } from "../http";

export const LIMITS = {
  maxFiles: 50,
  maxFileBytes: 256 * 1024,
  maxTotalBytes: 1024 * 1024,
  maxPathLength: 200,
  maxTitleLength: 200,
  maxMessageLength: 1000,
} as const;

export const DEFAULTS = {
  title: "Untitled",
  visibility: "private" as Visibility,
  runtime: "v0",
  entry: "model.tsx",
};

const VISIBILITIES: readonly Visibility[] = ["public", "unlisted", "private"];
const SEGMENT = /^[A-Za-z0-9._@+-]+$/;

/** Why `path` isn't an acceptable artifact file path, or null if it is. */
export function pathProblem(path: string): string | null {
  if (path.length === 0) return "path is empty";
  if (path.length > LIMITS.maxPathLength) return `path is longer than ${LIMITS.maxPathLength} characters`;
  if (path.startsWith("/")) return "path must be relative (no leading /)";
  if (path.includes("\\")) return "path must use / (no backslashes)";
  for (const seg of path.split("/")) {
    if (seg === "") return "path has an empty segment";
    if (seg === "." || seg === "..") return "path may not contain . or .. segments";
    if (!SEGMENT.test(seg)) return "path may only contain letters, digits and . _ - + @";
  }
  return null;
}

export function validatePath(path: unknown, what = "path"): string {
  if (typeof path !== "string") throw badRequest(`${what} must be a string`, "invalid_path");
  const problem = pathProblem(path);
  if (problem) throw badRequest(`${what} ${JSON.stringify(path)}: ${problem}`, "invalid_path");
  return path;
}

const utf8Length = (s: string) => new TextEncoder().encode(s).byteLength;

/** Validates a `{ path: source }` file set against the size caps and the entry. */
export function validateFiles(files: unknown, entry: string): Record<string, string> {
  if (typeof files !== "object" || files === null || Array.isArray(files)) {
    throw badRequest("files must be an object of { path: source }", "invalid_files");
  }
  const entries = Object.entries(files as Record<string, unknown>);
  if (entries.length === 0) throw badRequest("files must not be empty", "invalid_files");
  if (entries.length > LIMITS.maxFiles) {
    throw badRequest(`at most ${LIMITS.maxFiles} files`, "too_large");
  }
  let total = 0;
  const out: Record<string, string> = {};
  for (const [path, source] of entries) {
    validatePath(path);
    if (typeof source !== "string") throw badRequest(`file ${JSON.stringify(path)} must be a string`, "invalid_files");
    const bytes = utf8Length(source);
    if (bytes > LIMITS.maxFileBytes) {
      throw badRequest(`file ${JSON.stringify(path)} is larger than ${LIMITS.maxFileBytes} bytes`, "too_large");
    }
    total += bytes;
    out[path] = source;
  }
  if (total > LIMITS.maxTotalBytes) throw badRequest(`files total more than ${LIMITS.maxTotalBytes} bytes`, "too_large");
  if (!(entry in out)) throw badRequest(`entry file ${JSON.stringify(entry)} is missing from files`, "missing_entry");
  return out;
}

export function optionalString(value: unknown, what: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  if (value.length > max) throw badRequest(`${what} is longer than ${max} characters`);
  return value;
}

export function optionalVisibility(value: unknown): Visibility | undefined {
  if (value === undefined || value === null) return undefined;
  if (!VISIBILITIES.includes(value as Visibility)) {
    throw badRequest(`visibility must be one of ${VISIBILITIES.join(", ")}`, "invalid_visibility");
  }
  return value as Visibility;
}
