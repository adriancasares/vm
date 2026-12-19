import type { CompiledDraft } from "@models/protocol";

export interface Diagnostic {
  message: string;
  file: string;
  /** One-based source positions, when known. */
  line?: number;
  column?: number;
}

/** Single compile boundary for editor and Worker. A failed edit has no runnable output. */
export type CompileResult =
  | { ok: true; draft: CompiledDraft; codeHash: string; usedExports: string[] }
  | { ok: false; diagnostics: Diagnostic[] };

export type Compile = (
  files: Readonly<Record<string, string>>,
  options: { entry: string },
) => Promise<CompileResult>;

export { compile } from "./compile.ts";
