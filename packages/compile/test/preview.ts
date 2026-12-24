// Compile-time examples for an editor with a fake compiler or a runtime with a fake host.
import type { CompileResult } from "../src/index.ts";
import type { FrameToHost, HostToFrame, ModelsHost } from "@models/protocol";

const compiled = {
  ok: true,
  draft: { market: { name: "weight", tokenId: "123" }, entry: "model.js", files: { "model.js": "export default function Model() { return 'Hello' }" } },
  codeHash: "fixture",
  usedExports: [],
} satisfies CompileResult;

export const edits = [
  { v: 1, type: "preview", requestId: 1, draft: compiled.draft, values: {}, mode: "light",
    localTable: { columns: ["id"], rows: [{ id: "001" }], total: 1 } },
  { v: 1, type: "shown", requestId: 1 },
  { v: 1, type: "params", requestId: 1, values: { swing: 2 } },
  { v: 1, type: "market", requestId: 1, name: "weight",
    snapshot: { status: "live", bid: 0.3, ask: 0.5, midpoint: 0.4, checkedAt: 1234 } },
  { v: 1, type: "capture", requestId: 1, captureId: 2 },
] satisfies HostToFrame[];

export const replies = [
  { v: 1, type: "booted" },
  { v: 1, type: "ready", requestId: 1, paramsSchema: [
    { name: "swing", kind: "number", default: 0, min: -10, max: 10, step: 0.5 },
  ] },
  { v: 1, type: "paramChange", requestId: 1, name: "swing", value: 3 },
  { v: 1, type: "captured", requestId: 1, captureId: 2, image: null },
] satisfies FrameToHost[];

// @ts-expect-error Parameter patches cannot replace the selected table.
const invalid: HostToFrame = { v: 1, type: "params", requestId: 1, values: { votes: [1, 2] } };
// @ts-expect-error The UI must also work without a runtime in Ladle.
const requiredHost: ModelsHost = globalThis.__models;
