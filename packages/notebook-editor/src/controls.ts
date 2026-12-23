import type {} from "@tiptap/starter-kit";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor, JSONContent } from "@tiptap/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { Bold, ChevronDown, Code, CodeXml, Database, FileCode, Heading1, Heading2, Heading3,
  Eraser, Inbox, Italic, List, ListOrdered, Minus, Plus, Quote, Redo2, Strikethrough, Type, Undo2 } from "lucide";
import { blocks, setupBlocks } from "./blocks";
import { bubble } from "./bubble";
import { button, element, icon, type Menu, type Item } from "./ui";

const p = { type: "paragraph" };
const kinds: [string, Item[1], JSONContent][] = [
  ["Text", Type, p],
  ["Heading 1", Heading1, { type: "heading", attrs: { level: 1 } }],
  ["Heading 2", Heading2, { type: "heading", attrs: { level: 2 } }],
  ["Heading 3", Heading3, { type: "heading", attrs: { level: 3 } }],
  ["Bulleted list", List, { type: "bulletList", content: [{ type: "listItem", content: [p] }] }],
  ["Numbered list", ListOrdered, { type: "orderedList", content: [{ type: "listItem", content: [p] }] }],
  ["Quote", Quote, { type: "blockquote", content: [p] }],
  ["Divider", Minus, { type: "horizontalRule" }],
  ["SQL", Database, { type: "codeBlock", attrs: { language: "sql" } }],
  ["Python", FileCode, { type: "codeBlock", attrs: { language: "python" } }],
  ["Artifact (TSX)", CodeXml, { type: "codeBlock", attrs: { language: "tsx" } }],
];

interface Options {
  root: HTMLElement;
  menu: Menu;
  header?: HTMLElement;
  createClear?: () => JSONContent;
  createInput?: () => JSONContent;
  createCell?: (language: "sql" | "python" | "tsx") => JSONContent;
  copy?: (node: ProseMirrorNode) => ProseMirrorNode;
  toolbar?: (bar: HTMLElement, history: HTMLElement, add: HTMLElement, setMode: (mode: string) => void) => void;
}

// The space around cells belongs to the document. Leave selections inside
// paragraphs and embedded editors to their normal mouse handlers.
function enableWriting(editor: Editor, canvas: HTMLElement, signal: AbortSignal) {
  // Leaving a nested contenteditable can focus the document with no native
  // caret until the next frame. Restore it before the first keystroke.
  editor.view.dom.addEventListener("click", event => {
    const { view, state } = editor;
    if (!view.hasFocus() || window.getSelection()?.rangeCount || !(event.target instanceof Element)
        || event.target.closest(".cell")) return;
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (hit && state.doc.resolve(hit.pos).parent.inlineContent) {
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, hit.pos)));
      view.focus();
    }
  }, { signal });

  canvas.addEventListener("mousedown", event => {
    if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    const { view, state } = editor;
    if (event.target !== canvas && event.target !== view.dom && event.target !== view.dom.parentElement) return;
    const items = blocks(editor);
    const next = items.find(item => item.el.getBoundingClientRect().top > event.clientY);
    const pos = next?.from ?? state.doc.content.size;
    const { nodeBefore, nodeAfter } = state.doc.resolve(pos);
    const paragraph = state.schema.nodes.paragraph;
    const isCell = (node: ProseMirrorNode | null) => node && (node.isAtom || node.type.spec.code);
    // Leave gaps beside prose to the editor's native caret handling.
    if (nodeAfter && (!isCell(nodeAfter) || (nodeBefore && !isCell(nodeBefore)))) return;

    const tr = state.tr;
    let caret = pos + 1;
    if (nodeBefore?.type === paragraph && !nodeBefore.content.size) caret = pos - 1;
    else if (nodeAfter?.type !== paragraph || nodeAfter.content.size) {
      // Placing the caret shouldn't create an undo step or dirty a saved draft.
      tr.insert(pos, paragraph.create()).setMeta("addToHistory", false).setMeta("preventUpdate", true);
    }
    event.preventDefault();
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
    view.focus();
  }, { capture: true, signal });
}

export function controls(editor: Editor, options: Options) {
  const { root, menu, header } = options;
  const { openMenu, closeMenu } = menu;
  const listeners = new AbortController();
  editor.on("destroy", () => listeners.abort());
  const available = [...kinds];
  if (options.createInput) available.push(["Input", Inbox, { type: "input" }]);
  if (options.createClear) available.push(["Free up space", Eraser, { type: "clear" }]);
  function insert(index: number, replace = false): Item[] {
    return available.map(([name, shape, json]) => [name, shape, () => {
      const { from, to } = blocks(editor)[index];
      const node = editor.schema.nodeFromJSON(json.type === "input" && options.createInput ? options.createInput()
        : json.type === "clear" && options.createClear ? options.createClear()
        : json.type === "codeBlock" && options.createCell
        ? options.createCell(json.attrs!.language) : json);
      const start = replace ? from : to;
      const tr = closeHistory(editor.state.tr).replaceWith(start, to, node);
      tr.setSelection(Selection.near(tr.doc.resolve(start + 1)));
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
    }]);
  }
  const current = () => Math.min(editor.state.doc.childCount - 1, editor.state.selection.$head.index(0));
  const actions = setupBlocks(editor, i => insert(i), root, menu, listeners.signal, options.copy, header);
  let slash = false;
  editor.on("transaction", ({ transaction }) => {
    if (!transaction.docChanged && !transaction.selectionSet) return;
    if (slash) closeMenu();
    slash = false;
    const { $head, empty } = editor.state.selection;
    if (!transaction.docChanged || !empty || $head.depth !== 1 || $head.parent.type.name !== "paragraph" ||
        $head.parentOffset !== $head.parent.content.size) return;
    const match = /^\/([\w ]*)$/.exec($head.parent.textContent);
    if (!match) return;
    const query = match[1].toLowerCase();
    const options = insert(current(), true).filter(([name]) =>
      name.toLowerCase().includes(query) || (name === "Free up space" && "clear".startsWith(query)));
    if (options.length) {
      slash = true;
      openMenu(() => editor.view.coordsAtPos($head.pos), options, true);
    }
  });

  const bar = root.querySelector<HTMLElement>("#toolbar")!;
  // Tiptap's focus command schedules a frame. It can steal the first edit
  // from a code editor that just remounted after undo or redo.
  function restore(command: "undo" | "redo") {
    editor.view.focus();
    editor.commands[command]();
  }
  const undo = button(Undo2, "Undo", () => restore("undo"));
  const redo = button(Redo2, "Redo", () => restore("redo"));
  const separator = () => element("span", "separator");
  const style = button(Type, "Text style", () => {
    const items: Item[] = kinds.slice(0, 4).map(([name, shape, json]) => [name, shape, () => {
      const chain = editor.chain().focus();
      if (json.attrs) chain.setHeading({ level: json.attrs.level }).run();
      else chain.setParagraph().run();
    }]);
    const buttonRect = style.getBoundingClientRect();
    const selection = window.getSelection();
    const anchor = bar.classList.contains("contextual") && selection?.rangeCount
      ? selection.getRangeAt(0).getBoundingClientRect() : buttonRect;
    openMenu({ left: buttonRect.left, top: anchor.top, bottom: anchor.bottom }, items);
  });
  style.className = "style";
  const styleText = element("span");
  style.replaceChildren(styleText, icon(ChevronDown, 14));
  const history = element("div", "history");
  history.replaceChildren(undo, redo, separator());
  bar.replaceChildren(style, separator());
  const formats: [string, Item[1], string, () => void][] = [
    ["Bold", Bold, "bold", () => editor.chain().focus().toggleBold().run()],
    ["Italic", Italic, "italic", () => editor.chain().focus().toggleItalic().run()],
    ["Strikethrough", Strikethrough, "strike", () => editor.chain().focus().toggleStrike().run()],
    ["Inline code", Code, "code", () => editor.chain().focus().toggleCode().run()],
    ["Bulleted list", List, "bulletList", () => editor.chain().focus().toggleBulletList().run()],
    ["Numbered list", ListOrdered, "orderedList", () => editor.chain().focus().toggleOrderedList().run()],
    ["Quote", Quote, "blockquote", () => editor.chain().focus().toggleBlockquote().run()],
  ];
  const controls = formats.map(([label, shape, name, run], i) => {
    if (i === 4) bar.appendChild(separator());
    const item = button(shape, label, run);
    bar.appendChild(item);
    return { item, name };
  });
  const add = button(Plus, "Insert block", () => openMenu(add.getBoundingClientRect(), insert(current())), "Insert");
  add.appendChild(icon(ChevronDown, 14));
  add.className = "insert";
  const setMode = bubble(editor, bar, listeners.signal, header);
  if (options.toolbar) options.toolbar(bar, history, add, setMode);
  else {
    root.querySelector(".quick")!.replaceChildren(history, add);
    setMode("bubble");
  }
  function update() {
    undo.disabled = !editor.can().undo();
    redo.disabled = !editor.can().redo();
    style.disabled = editor.isActive("codeBlock");
    styleText.textContent = style.disabled ? "Code" : editor.isActive("heading")
      ? "H" + editor.getAttributes("heading").level : "Text";
    for (const { item, name } of controls) {
      item.disabled = style.disabled;
      item.setAttribute("aria-pressed", String(editor.isActive(name)));
    }
  }
  editor.on("transaction", update);
  update();
  enableWriting(editor, root.querySelector<HTMLElement>("#canvas")!, listeners.signal);
  return { actions };
}
