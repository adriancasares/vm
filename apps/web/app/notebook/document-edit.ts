import type { Block, ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { parseNotebook, resolveFile, serializeNotebook } from "@models/notebook";

export function uniqueName(doc: Notebook, base: string) {
  const reserved = new Set([...Object.keys(doc.inputs),
    ...doc.blocks.flatMap(block => block.language === "markdown" ? [] : [block.id])]);
  let name = base;
  for (let i = 2; reserved.has(name); i++) name = base + i;
  return name;
}

export function newBlock(doc: Notebook, language: "input" | "markdown" | "sql" | "python" | "tsx"): Block {
  if (language === "markdown") return { language, content: "Write in Markdown" };
  const uid = crypto.randomUUID();
  if (language === "input") return { language, uid, id: uniqueName(doc, "data") };
  const code = {
    python: 'import pyarrow as pa\noutput(pa.table({"value": [1]}))',
    sql: "SELECT 1 AS value",
    tsx: 'export default function Model() {\n  return <p>Hello, Models</p>\n}',
  }[language];
  return {
    uid, id: uniqueName(doc, language === "tsx" ? "view" : language === "sql" ? "query" : "analysis"),
    source: { type: "inline", code }, inputs: {}, outputs: [], language,
    execution: language === "tsx" ? "auto" : "manual",
  };
}

export function changeFile(source: NotebookFiles, path: string, value: string): NotebookFiles {
  return { ...source, files: { ...source.files, [path]: value } };
}

export function editBlocks(source: NotebookFiles, doc: Notebook, blocks: Block[]) {
  const text = serializeNotebook({ ...doc, blocks });
  // An unclosed Markdown fence could swallow the following runnable blocks.
  const parsed = parseNotebook(text);
  if (blocks.length !== parsed.blocks.length || blocks.some((b, i) => b.language !== parsed.blocks[i].language)) {
    throw Error("Check Markdown fences or edit the full source in Files.");
  }
  return changeFile(source, source.entry, text);
}

export function blockFile(source: NotebookFiles, block: ExecutableBlock) {
  if (block.source.type !== "file") return;
  const file = resolveFile(source.entry, block.source.path);
  if (file === source.entry || !Object.hasOwn(source.files, file)) throw Error("Check the file reference to " + file);
  return file;
}

export function readDocument(source: NotebookFiles) {
  try {
    if (!Object.hasOwn(source.files, source.entry)) throw Error("Missing notebook entry");
    const doc = parseNotebook(source.files[source.entry]);
    for (const b of doc.blocks) if (b.language !== "markdown" && b.language !== "input") blockFile(source, b);
    return { doc };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export const electionYears = ["2024", "2020", "2016"];
export function datasetReference(table: string, version: string) {
  if (electionYears.includes(table)) {
    if (version !== "latest" && version !== "medsl-v20") throw Error("Choose an election release.");
    return `models/president-${table}-county@${version}`;
  }
  const file = /^(?:files\/)?([A-Za-z0-9]{12})(?:@1)?$/.exec(table.trim());
  if (!file) throw Error("Enter a public file ID of 12 letters and numbers.");
  return "files/" + file[1] + "@1";
}

export function attachInput(doc: Notebook, alias: string, ref: string) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias) || Object.hasOwn(Object.prototype, alias)) {
    throw Error("Choose a name starting with a letter or underscore. Use only letters, numbers and underscores.");
  }
  if (uniqueName(doc, alias) !== alias) throw Error("That name is already used in this notebook.");
  return { ...doc.inputs, [alias]: ref };
}
