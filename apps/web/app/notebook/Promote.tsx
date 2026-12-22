import { useState } from "react";
import type { ArrowTable } from "@models/data";
import { fileLimit } from "../lib/datasets";
import { editorPath } from "../lib/urls";

type RunOutput = { runId: string; name: string };
type ArtifactProps = { source: string; title: string; input?: RunOutput };

async function loadOutput({ runId, name }: RunOutput) {
  const query = new URLSearchParams({ id: runId, output: name });
  const response = await fetch("/api/v1/runs?" + query, { cache: "no-store" });
  if (!response.ok) throw Error("Couldn’t read this output. Check access and run again.");
  const { readArrowTable } = await import("@models/data");
  return readArrowTable(new Uint8Array(await response.arrayBuffer()));
}

async function post(path: string, body: string) {
  const response = await fetch(path, { method: "POST", body, headers: { "Content-Type": "application/json" } });
  const result = await response.json() as { id?: string; error?: { message?: string } };
  if (!response.ok || !result.id) throw Error(result.error?.message ?? "Couldn’t save a private copy.");
  return result.id;
}

export async function saveTable(input: RunOutput) {
  const table = await loadOutput(input);
  if (!table.total) throw Error("A dataset needs at least one row.");
  const body = JSON.stringify(table.rows);
  if (new Blob([body]).size > fileLimit) throw Error("The JSON exceeds 10 MiB. Try a smaller table.");
  await post("/api/v1/datasets?name=" + encodeURIComponent(input.name.slice(0, 195) + ".json"), body);
  return "/datasets";
}

// Alias only a real named value import. Leave comments, string literals, nested
// declarations and an optional first-line market declaration untouched.
async function aliasSelection(source: string) {
  const { tsxLanguage } = await import("@codemirror/lang-javascript");
  const tree = tsxLanguage.parser.parse(source);
  const text = (node: { from: number; to: number }) => source.slice(node.from, node.to);
  let match: { from: number; to: number; local: string } | undefined;
  for (const statement of tree.topNode.getChildren("ImportDeclaration")) {
    const module = statement.getChild("String");
    if (!module || !/^["']@models\/data["']$/.test(text(module)) || statement.getChild("type")) continue;
    for (const local of statement.getChild("ImportGroup")?.getChildren("VariableDefinition") ?? []) {
      const imported = local.prevSibling?.name === "as" ? local.prevSibling.prevSibling : local;
      if (!imported || text(imported) !== "selectedTable" || imported.prevSibling?.name === "type") continue;
      if (match) throw Error("Use a single selectedTable import to embed an output.");
      match = { from: imported.from, to: local.to, local: text(local) };
    }
  }
  if (!match) throw Error('Import { selectedTable } from "@models/data" to embed an output.');
  let alias = "viewerTable";
  while (source.includes(alias)) alias += "_";
  return {
    local: match.local, alias,
    source: source.slice(0, match.from) + "selectedTable as " + alias + source.slice(match.to),
  };
}

export async function freezeTable(source: string, table: ArrowTable) {
  const binding = await aliasSelection(source);
  const compressed = new Blob([JSON.stringify(table)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  let encoded = "";
  // Batches must be multiples of three to concatenate unpadded base64 segments.
  for (let i = 0; i < bytes.length; i += 12288) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(i, i + 12288)));
  }
  return binding.source + `

// Saved snapshot. A viewer can override it with My input.
async function ${binding.local}() {
  const selected = await ${binding.alias}();
  if (selected) return selected;
  const bytes = Uint8Array.from(atob("${encoded}"), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}
`;
}

export async function saveArtifact({ source, title, input }: ArtifactProps) {
  const entry = "model.tsx";
  const code = input ? await freezeTable(source, await loadOutput(input)) : source;
  if (new Blob([code]).size > 256 * 1024) throw Error("Artifact exceeds 256 KiB. Try a smaller output.");
  const files = { [entry]: code };
  const { compile } = await import("@models/compile");
  const result = await compile(files, { entry });
  if (!result.ok) throw Error(result.diagnostics[0].message);
  const id = await post("/api/v1/artifacts", JSON.stringify({ title, visibility: "private", entry, files }));
  return editorPath(id);
}

function Promote({ kind, save, warn }: { kind: "artifact" | "dataset"; save: () => Promise<string>; warn?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [href, setHref] = useState("");
  const [error, setError] = useState("");
  async function submit() {
    if (warn && !confirm("Embed all rows and columns in the private draft? Publishing the artifact will expose this data to viewers.")) return;
    setBusy(true);
    setError("");
    try { setHref(await save()); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn’t save the draft."); }
    finally { setBusy(false); }
  }
  return <>
    {href ? <a href={href} target="_blank" rel="noopener noreferrer">{kind === "artifact" ? "Edit artifact" : "Manage dataset"} ↗</a> :
      <button type="button" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save private " + kind}</button>}
    {error && <span role="alert">{error}</span>}
  </>;
}

export function PromoteTable(input: RunOutput) {
  return <Promote key={input.runId + "/" + input.name} kind="dataset" save={() => saveTable(input)} />;
}

export function PromoteArtifact(props: ArtifactProps) {
  return <Promote key={JSON.stringify(props)} kind="artifact" warn={!!props.input} save={() => saveArtifact(props)} />;
}
