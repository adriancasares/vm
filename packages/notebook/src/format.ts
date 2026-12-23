import type { Block, ExecutableBlock, InputBinding, Notebook, NotebookFiles } from "@models/protocol";
import { Lexer } from "marked";
import { parse, stringify } from "smol-toml";
import { executionOrder } from "./graph.ts";

const proseBoundary = "<!-- models:block -->";

type Fields = Record<string, unknown>;

function fields(value: unknown, context: string): Fields {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value) || value instanceof Date) {
    throw Error(`Expected a table for ${context}`);
  }
  return value as Fields;
}

function text(value: unknown, context: string) {
  if (typeof value !== "string" || !value.trim()) throw Error(`Expected a nonempty string for ${context}`);
  return value;
}

function list(value: unknown, context: string) {
  if (!Array.isArray(value)) throw Error(`Expected an array for ${context}`);
  return value.map(v => text(v, context));
}

function bindings(value: unknown): InputBinding {
  if (!Array.isArray(value)) return Object.fromEntries(Object.entries(fields(value, "inputs"))
    .map(([name, ref]) => [name, text(ref, name)]));
  const entries = list(value, "inputs").map(ref => [ref.split(".").at(-1)!, ref]);
  const result = Object.fromEntries(entries);
  if (Object.keys(result).length !== entries.length) throw Error("Duplicate input name, provide aliases");
  return result;
}

function datasets(value: unknown) {
  return Object.fromEntries(Object.entries(fields(value, "inputs")).map(([name, spec]) => {
    if (typeof spec === "string") return [name, text(spec, name)];
    const table = fields(spec, name);
    only(table, ["dataset", "version"]);
    return [name, text(table.dataset, name) + "@" + text(table.version, name)];
  }));
}

function only(table: Fields, keys: string[]) {
  for (const key of Object.keys(table)) if (!keys.includes(key)) throw Error(`Unknown property "${key}"`);
}

function readToml(source: string, context: string) {
  try {
    return parse(source);
  } catch (error) {
    throw Error(`${context}: ${error instanceof Error ? error.message : error}`);
  }
}

function defaultExecution(language: ExecutableBlock["language"]) {
  return language === "tsx" || language === "artifact" ? "auto" : "manual";
}

type Fence = Exclude<Block, { language: "markdown" }>;

function readFence(language: Fence["language"], info: string, code: string,
  options: Fields, inputs: Notebook["inputs"]): Fence {
  // TOML assignments on the fence are separated by spaces. Keep quoted values intact.
  const toml = info.replace(/"(?:[^"\\]|\\.)*"|'[^']*'|[ \t]+(?=[\w-]+\s*=)/g, match =>
    match.startsWith('"') || match.startsWith("'") ? match : "\n");
  const properties = readToml(toml, language + " fence");
  const id = text(properties.id, language + " block id");
  const config = fields(Object.hasOwn(options, id) ? options[id] : undefined, id);
  delete options[id];
  for (const key of Object.keys(config)) {
    if (Object.hasOwn(properties, key)) throw Error(`${id}: duplicate property "${key}"`);
  }
  const all = { ...properties, ...config };
  const identity = all.uid === undefined ? {} : { uid: text(all.uid, "uid") };
  if (language === "clear") {
    only(all, ["id", "uid"]);
    if (code.trim()) throw Error(id + ": clear fences cannot contain code");
    return { language, id, ...identity };
  }
  if (language === "input") {
    only(all, ["id", "uid", "domain", "ref"]);
    if (code.trim()) throw Error(id + ": input fences cannot contain code");
    if (Object.hasOwn(inputs, id)) throw Error("Duplicate input " + id);
    if (all.ref !== undefined) {
      Object.defineProperty(inputs, id, { value: text(all.ref, "ref"), enumerable: true, configurable: true, writable: true });
    }
    return { language, id, ...identity, ...(all.domain === undefined ? {} : { domain: text(all.domain, "domain") }) };
  }
  only(all, ["id", "uid", "inputs", "outputs", "execution", "src", "use"]);
  if (Number(all.src !== undefined) + Number(all.use !== undefined) + Number(!!code.trim()) > 1) {
    throw Error(`${id}: choose one of src, use or inline code`);
  }
  if (all.use !== undefined && language !== "artifact") throw Error(`${id}: use requires an artifact block`);
  const execution = all.execution ?? defaultExecution(language);
  if (execution !== "manual" && execution !== "auto") throw Error(`${id}: expected auto or manual execution`);
  return {
    language, id, execution, ...identity,
    source: all.src !== undefined ? { type: "file", path: text(all.src, "src") }
      : all.use !== undefined ? { type: "published", reference: text(all.use, "use") }
        : { type: "inline", code },
    inputs: bindings(all.inputs),
    outputs: list(all.outputs ?? [], "outputs"),
  };
}

export function parseNotebook(source: string): Notebook {
  return parseDocument(source).doc;
}

function parseDocument(source: string, onFence?: (block: Fence, position: number) => void) {
  const body = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let offset = 0;
  let meta: Fields = {};
  if (/^\+\+\+[ \t]*(?:\n|$)/.test(body)) {
    const end = /^\+\+\+[ \t]*(?:\n|$)/gm;
    end.lastIndex = 3;
    const close = end.exec(body);
    if (!close) throw Error("Unclosed TOML front matter");
    meta = readToml(body.slice(3, close.index), "Notebook front matter");
    only(meta, ["title", "run", "inputs", "blocks"]);
    offset = end.lastIndex;
  }
  if (meta.run !== undefined && meta.run !== "local") throw Error('Expected run = "local" in front matter');
  const options = fields(meta.blocks, "blocks");
  const inputs = datasets(meta.inputs);
  const legacy = Object.keys(inputs);
  const blocks: Block[] = [];
  let prose = "";
  function flush() {
    const content = prose.replace(/^\n+|\n+$/g, "");
    if (content.trim()) blocks.push({ language: "markdown", content });
    prose = "";
  }
  for (const token of Lexer.lex(body.slice(offset))) {
    const start = offset;
    offset += token.raw.length;
    if (token.type === "html" && token.raw.trim() === proseBoundary) {
      flush();
      continue;
    }
    // Only annotated top-level fences are executable. Code examples stay prose.
    const match = token.type === "code" && /^ {0,3}(`{3,}|~{3,})[ \t]*(sql|python|tsx|artifact|input|clear)[ \t]+([^\n]+)\n/.exec(token.raw);
    if (!match) {
      prose += token.raw;
      continue;
    }
    const [, fence, lang, info] = match;
    const close = new RegExp(`\\n {0,3}${fence[0]}{${fence.length},}[ \\t]*\\n?$`).exec(token.raw);
    if (!close) throw Error(`Unclosed ${lang} fence`);
    flush();
    const code = token.raw.slice(match[0].length, close.index);
    const block = readFence(lang as Fence["language"], info, code, options, inputs);
    blocks.push(block);
    onFence?.(block, start + match[0].length - info.length - 1);
  }
  flush();
  for (const key of Object.keys(options)) throw Error(`Unknown block "${key}" in front matter`);
  // Older notebooks declared tables in the header. Keep introductory prose
  // first and leave the relative order of all authored blocks unchanged.
  if (legacy.length) {
    const first = blocks.findIndex(b => b.language !== "markdown");
    blocks.splice(first < 0 ? blocks.length : first, 0, ...legacy.map((id): Block => ({ language: "input", id })));
  }
  const doc: Notebook = {
    ...(meta.title === undefined ? {} : { title: text(meta.title, "title") }),
    ...(meta.run === "local" ? { run: meta.run } : {}),
    inputs, blocks,
  };
  executionOrder(doc);
  return { doc, legacy };
}

function usesAliases(inputs: InputBinding) {
  return Object.entries(inputs).some(([key, ref]) => key !== ref.split(".").at(-1));
}

function renderBlock(block: Block, references: Notebook["inputs"]) {
  if (block.language === "markdown") return block.content;
  const props = [`id=${JSON.stringify(block.id)}`];
  if (block.language === "clear") {
    if (block.uid) props.push("uid=" + JSON.stringify(block.uid));
    return "```clear " + props.join(" ") + "\n```";
  }
  if (block.language === "input") {
    if (block.domain) props.push("domain=" + JSON.stringify(block.domain));
    if (Object.hasOwn(references, block.id)) props.push("ref=" + JSON.stringify(references[block.id]));
    if (block.uid) props.push("uid=" + JSON.stringify(block.uid));
    return "```input " + props.join(" ") + "\n```";
  }
  const { language, source, inputs, outputs, execution } = block;
  if (source.type === "file") props.push(`src=${JSON.stringify(source.path)}`);
  if (source.type === "published") props.push(`use=${JSON.stringify(source.reference)}`);
  if (Object.keys(inputs).length && !usesAliases(inputs)) {
    props.push(`inputs=${JSON.stringify(Object.values(inputs))}`);
  }
  if (outputs.length) props.push(`outputs=${JSON.stringify(outputs)}`);
  if (execution !== defaultExecution(language)) props.push(`execution="${execution}"`);
  if (block.uid) props.push("uid=" + JSON.stringify(block.uid));
  const code = source.type === "inline" && source.code ? source.code + "\n" : "";
  let fence = "```";
  for (const match of code.matchAll(/^ {0,3}(`+)/gm)) if (match[1].length >= fence.length) fence = match[1] + "`";
  return fence + language + " " + props.join(" ") + "\n" + code + fence;
}

/** Canonical source keeps named aliases in TOML and simple options on the fence. */
export function serializeNotebook(doc: Notebook): string {
  executionOrder(doc);
  const blocks: Record<string, { inputs: InputBinding }> = {};
  for (const block of doc.blocks) {
    if ("inputs" in block && usesAliases(block.inputs)) {
      blocks[block.id] = { inputs: block.inputs };
    }
  }
  const meta = stringify({
    ...(doc.title === undefined ? {} : { title: doc.title }),
    ...(doc.run === undefined ? {} : { run: doc.run }),
    ...(Object.keys(blocks).length ? { blocks } : {}),
  }).trimEnd();
  const body = doc.blocks.map((block, index) => {
    const adjacent = block.language === "markdown" && doc.blocks[index - 1]?.language === "markdown";
    return (adjacent ? proseBoundary + "\n\n" : "") + renderBlock(block, doc.inputs);
  });
  return (meta ? "+++\n" + meta + "\n+++\n\n" : "") + body.join("\n\n") + "\n";
}

/** Upgrade legacy table declarations on save. Otherwise add identities in place
 * to preserve comments, spacing and examples. Leave invalid drafts alone. */
export function ensureBlockIds<T extends NotebookFiles>(source: T, previous?: NotebookFiles): T {
  const text = source.files[source.entry];
  if (!text) return source;
  const known = new Map<string, string>();
  if (previous) {
    try {
      for (const block of parseNotebook(previous.files[previous.entry]).blocks) {
        if (block.language !== "markdown" && block.uid) known.set(block.id, block.uid);
      }
    } catch { /* A broken previous draft has no reliable block mapping. */ }
  }
  const positions: { id: string; position: number }[] = [];
  try {
    const { doc, legacy } = parseDocument(text, (block, position) => {
      if (!block.uid) positions.push({ id: block.id, position });
    });
    if (!positions.length && !legacy.length) return source;
    const used = new Set(doc.blocks.flatMap(b => b.language !== "markdown" && b.uid ? [b.uid] : []));
    function identity(id: string) {
      const old = known.get(id);
      const uid = old && !used.has(old) ? old : crypto.randomUUID();
      used.add(uid);
      return uid;
    }
    if (legacy.length) {
      for (const block of doc.blocks) {
        if (block.language !== "markdown") block.uid ??= identity(block.id);
      }
      return { ...source, files: { ...source.files, [source.entry]: serializeNotebook(doc) } };
    }
    // Map normalized Markdown positions back to the source, including BOM and CRLF.
    let start = 0;
    let cursor = text.startsWith("\uFEFF") ? 1 : 0;
    let normalized = 0;
    let entry = "";
    for (const { id, position } of positions) {
      while (normalized < position) {
        if (text[cursor] === "\r" && text[cursor + 1] === "\n") cursor++;
        cursor++;
        normalized++;
      }
      entry += text.slice(start, cursor) + 'uid="' + identity(id) + '" ';
      start = cursor;
    }
    entry += text.slice(start);
    parseNotebook(entry);
    return { ...source, files: { ...source.files, [source.entry]: entry } };
  } catch { return source; }
}
