import type { Editor, JSONContent } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { Bold, ChevronDown, Code, CodeXml, Database, FileCode, Heading1, Heading2, Heading3,
  Italic, List, ListOrdered, Minus, Plus, Quote, Redo2, Strikethrough, Type, Undo2 } from "lucide";
import { blocks, setupBlocks } from "./blocks";
import { toolbarModes } from "./toolbar";
import { button, closeMenu, element, icon, openMenu, type Item } from "./ui";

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

export function controls(editor: Editor) {
  function insert(index: number, replace = false): Item[] {
    return kinds.map(([name, shape, json]) => [name, shape, () => {
      const { from, to } = blocks(editor)[index];
      const node = editor.schema.nodeFromJSON(json);
      const start = replace ? from : to;
      const tr = closeHistory(editor.state.tr).replaceWith(start, to, node);
      tr.setSelection(Selection.near(tr.doc.resolve(start + 1)));
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
    }]);
  }
  const current = () => Math.min(editor.state.doc.childCount - 1, editor.state.selection.$head.index(0));
  setupBlocks(editor, i => insert(i));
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
    const options = insert(current(), true).filter(([name]) => name.toLowerCase().includes(match[1].toLowerCase()));
    if (options.length) {
      slash = true;
      openMenu(editor.view.coordsAtPos($head.pos), options, true);
    }
  });

  const bar = document.querySelector<HTMLElement>("#toolbar")!;
  const undo = button(Undo2, "Undo", () => editor.chain().focus().undo().run());
  const redo = button(Redo2, "Redo", () => editor.chain().focus().redo().run());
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
  history.append(undo, redo, separator());
  bar.append(style, separator());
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
    if (i === 4) bar.append(separator());
    const item = button(shape, label, run);
    bar.append(item);
    return { item, name };
  });
  const add = button(Plus, "Insert block", () => openMenu(add.getBoundingClientRect(), insert(current())), "Insert");
  add.append(icon(ChevronDown, 14));
  add.className = "insert";
  toolbarModes(editor, bar, history, add);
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
  const end = button(Plus, "Add block at end", () => openMenu(end.getBoundingClientRect(), insert(editor.state.doc.childCount - 1)), "Add block");
  document.querySelector("footer")!.append(end, element("span", "", "Type / for blocks · Drag ⠿ to reorder"));
}
