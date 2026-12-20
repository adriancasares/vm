/** Editor preview v1. Paths are relative to the artifact root and refer to emitted ES modules. */
export interface CompiledDraft {
  entry: string;
  files: Record<string, string>;
}

export type Theme = "light" | "dark";
export type ParamValue = number | boolean | string;
export type ParamSchema = { name: string; label?: string } & (
  | { kind: "number"; default: number; min: number; max: number; step: number }
  | { kind: "boolean"; default: boolean }
  | { kind: "enum"; default: string; options: readonly string[] }
);

/** Installed on globalThis.__models inside the frame. Functions never cross postMessage. */
export interface ModelsHost {
  register(schema: ParamSchema): () => void;
  get(name: string): ParamValue | undefined;
  set(name: string, value: ParamValue): void;
  subscribe(name: string, notify: () => void): () => void;
  theme(): Theme;
  subscribeTheme(notify: () => void): () => void;
}

declare global {
  var __models: ModelsHost | undefined;
}

/** requestId increases per edit within a frame. It is independent of saved revision hashes. */
type Envelope = { v: 1; requestId: number };

export type HostToFrame = Envelope & (
  | { type: "preview"; draft: CompiledDraft; values: Record<string, ParamValue>; mode: Theme }
  | { type: "params"; values: Record<string, ParamValue> }
  | { type: "capture"; captureId: number }
  | { type: "theme"; mode: Theme }
);

export type FrameToHost =
  | { v: 1; type: "booted" }
  | (Envelope & (
      | { type: "ready"; paramsSchema: readonly ParamSchema[] }
      | { type: "paramChange"; name: string; value: ParamValue }
      | { type: "captured"; captureId: number; image: ArrayBuffer | null }
      | { type: "error"; message: string; file?: string; line?: number; stack?: string }
    ));
