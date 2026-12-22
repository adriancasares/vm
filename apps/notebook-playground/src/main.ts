import "@models/ui/fonts.css";
import "./style.css";
import { Editor, type JSONContent } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { parseNotebook, serializeNotebook } from "@models/notebook";
import type { Block } from "@models/protocol";
import { Check, ChevronDown, CodeXml, Database, Download, Ellipsis, FilePlus, Keyboard, Play, RotateCcw } from "lucide";
import { Cell } from "./cell";
import { HeadingDeletion, controls } from "@models/notebook-editor";
import { toolbarModes } from "./toolbar";
import { columns, example, rows } from "./example";
import { table } from "./output";
import { button, dialog, element, icon, menu, openMenu } from "./ui";

const key = "models.notebook-playground.v1";
const title = document.querySelector<HTMLInputElement>("#title")!;
const status = document.querySelector("#save")!;
const nav = document.querySelector("nav")!;
let draft: { title: string; doc: JSONContent } | undefined;
try { draft = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* Storage can be disabled. */ }
title.value = draft?.title ?? "City bike ridership";

const editor = new Editor({
  element: document.querySelector("#editor")!,
  extensions: [
    StarterKit.configure({ codeBlock: false, link: false, underline: false, trailingNode: false, heading: { levels: [1, 2, 3] } }),
    Markdown, Cell, HeadingDeletion,
  ],
  content: draft?.doc ?? example,
  editorProps: {
    attributes: { role: "textbox", "aria-label": "Notebook content", "aria-multiline": "true" },
    handleKeyDown(view, event) {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return false;
      const { $head } = view.state.selection;
      if ($head.parent.type.name !== "codeBlock" || $head.parent.attrs.language !== "sql") return false;
      const cell = view.nodeDOM($head.before()) as HTMLElement;
      cell.querySelector<HTMLButtonElement>(".run")!.click();
      return true;
    },
  },
});

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ title: title.value, doc: editor.getJSON() }));
    status.replaceChildren(icon(Check, 15), "Saved locally");
  } catch { status.textContent = "Couldn’t save locally"; }
}
editor.on("update", save);
title.oninput = save;
title.onkeydown = e => {
  if (e.key !== "Enter" || e.isComposing) return;
  editor.commands.setTextSelection(1);
  editor.view.focus();
};
save();
controls(editor, { root: document.body, menu, toolbar: toolbarModes, header: document.querySelector("header")! });

function notebookSource() {
  const blocks: Block[] = [];
  for (const node of editor.getJSON().content ?? []) {
    const language = node.attrs?.language;
    if (node.type === "codeBlock" && ["sql", "python", "tsx"].includes(language)) {
      blocks.push({
        language, id: language + "_" + (blocks.length + 1),
        source: { type: "inline", code: node.content?.map(c => "text" in c ? c.text : "").join("") ?? "" },
        inputs: {}, outputs: [], execution: language === "tsx" ? "auto" : "manual",
      });
    } else {
      const content = editor.markdown!.serialize({ type: "doc", content: [node] });
      if (content.trim()) blocks.push({ language: "markdown", content });
    }
  }
  return { blocks, source: serializeNotebook({ title: title.value.trim() || "Untitled notebook", blocks, inputs: {} }) };
}

async function viewSource() {
  try {
    const { showSource } = await import("./source");
    showSource(notebookSource().source);
  } catch (e) {
    dialog("Couldn’t open source", element("p", "", (e as Error).message));
  }
}

function download() {
  try {
    const { blocks, source } = notebookSource();
    const parsed = parseNotebook(source);
    if (parsed.blocks.length !== blocks.length || parsed.blocks.some((b, i) => b.language !== blocks[i].language)) {
      throw Error("Check your Markdown fences and block separators.");
    }
    const link = element("a");
    link.href = URL.createObjectURL(new Blob([source], { type: "text/markdown" }));
    link.download = (title.value.trim() || "Untitled") + ".notebook.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (e) {
    dialog("Couldn’t export this notebook", element("p", "", (e as Error).message));
  }
}

function reset(blank: boolean) {
  if (!confirm("Replace the local draft? Export it first if you want to keep it.")) return;
  title.value = blank ? "" : "City bike ridership";
  editor.commands.setContent(blank ? { type: "doc", content: [{ type: "paragraph" }] } : example);
  save();
  window.scrollTo(0, 0);
  title.focus();
}

const dataset = button(Database, "Preview bike_share", () => dialog("bike_share",
  element("p", "", "60 sample rows · Fictional bike trips in June 2025. Each SQL block runs independently in SQLite. The sample table is local to this playground."),
  table(columns, rows)), "bike_share");
dataset.append(element("span", "", "Sample data"), icon(ChevronDown, 14));
document.querySelector("#dataset")!.append(dataset);
const run = button(Play, "Run all SQL blocks", () => {
  document.querySelectorAll<HTMLButtonElement>(".run").forEach(b => b.click());
}, "Run all");
run.className = "primary";
const more = button(Ellipsis, "Notebook options", () => openMenu(more.getBoundingClientRect(), [
  ["New blank notebook", FilePlus, () => reset(true)],
  ["Reset example", RotateCcw, () => reset(false)],
  ["Keyboard shortcuts", Keyboard, () => dialog("Keyboard shortcuts",
    element("p", "", "Type / on a blank line to insert a block. Use ↑ and ↓ to choose, Enter to insert and Escape to cancel."),
    element("p", "", "Move a block with Alt/Option + Shift + ↑ or ↓. Click its grip for more actions."),
    element("p", "", "Run SQL with ⌘/Ctrl + Enter. Python and TSX blocks are for editing and export only."))],
]));
nav.append(button(CodeXml, "View source", viewSource, "Source"),
  button(Download, "Export notebook", download, "Export"), run, more);
