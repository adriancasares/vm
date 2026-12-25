import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Editor, Mark, Node, type JSONContent } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { StarterKit } from "@tiptap/starter-kit";
import { Plugin } from "@tiptap/pm/state";
import type { Node as DocNode } from "@tiptap/pm/model";
import { controls, createMenu, HeadingDeletion, type BlockAction } from "@models/notebook-editor";
import type { Block, ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { editBlocks, newBlock, uniqueName } from "./document-edit";
import { InputCell } from "./InputCell";
import { canFollow, Prose } from "./Prose";
import "@models/notebook-editor/editor.css";
import "./rich.css";

interface Props {
  source: NotebookFiles;
  doc: Notebook;
  write: (next: NotebookFiles) => void;
  report: (message: string) => void;
  files: () => void;
  follow: (href: string) => void;
  quick: RefObject<HTMLDivElement | null>;
  renderClear: (id: string) => ReactNode;
  renderCell: (block: ExecutableBlock, replace: (block: ExecutableBlock) => void, actions: BlockAction[]) => ReactNode;
}

const entry = (block: Block, reference?: string): JSONContent => ({ type: "entry", attrs: { block, reference } });

// Executable cells are indivisible in the document. Their controls, inputs and
// sandbox are React portals, never parsed as editor content or pasted as HTML.
const Entry = Node.create({
  name: "entry",
  group: "block",
  atom: true,
  isolating: true,
  addAttributes: () => ({ block: { rendered: false }, reference: { rendered: false } }),
  renderHTML({ node }) {
    const block: Block = node.attrs.block;
    return ["div", block.language === "markdown" ? block.content : block.id];
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = "cell";
      dom.contentEditable = "false";
      return {
        dom,
        update: next => next.type === node.type && next.attrs.block.id === node.attrs.block.id,
        ignoreMutation: () => true,
        stopEvent: () => true,
      };
    };
  },
});

// Keep link text editable without letting Markdown load resources or navigate
// the browser to an arbitrary URL. Files and web references use the viewer.
const NotebookLink = Mark.create({
  name: "link",
  inclusive: false,
  addAttributes: () => ({ href: { default: "" } }),
  parseMarkdown(token, helpers) {
    if (token.title) throw Error("Preserve the link title in Markdown.");
    return helpers.applyMark("link", helpers.parseInline(token.tokens ?? []), { href: token.href });
  },
  renderMarkdown(node, helpers) {
    return "[" + helpers.renderChildren(node) + "](" + node.attrs?.href + ")";
  },
  renderHTML({ mark }) {
    const href = mark.attrs.href;
    if (/^\/[a-z]/i.test(href)) return ["a", { href }, 0];
    if (!canFollow(href)) return ["span", {}, 0];
    return ["span", { class: "nd-link", role: "button", tabindex: 0, "data-follow": href }, 0];
  },
});

function OriginalMarkdown({ content, change, follow, files }: {
  content: string; change: (value: string) => void; follow: Props["follow"]; files: Props["files"];
}) {
  const [editing, setEditing] = useState(false);
  return <div className="nd-original">
    {editing ? <textarea autoFocus aria-label="Edit Markdown" value={content}
      onChange={e => change(e.target.value)}
      onKeyDown={e => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          setEditing(false);
        }
      }} /> : <div onClick={e => {
        if (!(e.target as Element).closest("a, button") && window.getSelection()?.isCollapsed) setEditing(true);
      }}><Prose content={content} follow={follow} /></div>}
    <button type="button" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit Markdown"}</button>
    <button type="button" onClick={files}>Edit in Files</button>
  </div>;
}

function initialContent(editor: Editor, doc: Notebook): JSONContent {
  const markdown = editor.markdown!;
  const content = doc.blocks.flatMap((block): JSONContent[] => {
    if (block.language === "markdown" && !block.content.includes("<")) {
      // Only edit Markdown we can round-trip. Keep raw HTML and unsupported
      // constructs inert and preserve their exact source through other edits.
      try {
        const parsed = markdown.parse(block.content);
        if (parsed.content?.length && markdown.serialize(parsed) === block.content) return parsed.content;
      } catch { /* Keep the original Markdown editable in place. */ }
    }
    return [entry(block, block.language === "input" ? doc.inputs[block.id] : undefined)];
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

function toBlocks(editor: Editor, doc: DocNode) {
  // Rebuild bindings from the nodes so undo, duplication and deletion
  // always restore the matching references.
  const inputs: Notebook["inputs"] = {};
  const blocks: Block[] = [];
  doc.forEach(node => {
    if (node.type.name === "entry") {
      const { block, reference } = node.attrs;
      if (block.language === "input") {
        if (Object.hasOwn(inputs, block.id)) throw Error("That name is already used in this notebook.");
        if (reference) inputs[block.id] = reference;
      }
      if (block.language !== "markdown" || block.content.trim()) blocks.push(block);
    } else {
      node.descendants(child => {
        if (child.type.name === "entry") throw Error("Keep notebook cells outside lists and quotes.");
      });
      const content = editor.markdown!.serialize({ type: "doc", content: [node.toJSON()] });
      if (content.trim()) blocks.push({ language: "markdown", content });
    }
  });
  return { blocks, inputs };
}

interface Slot { dom: HTMLElement; pos: number; actions: BlockAction[]; block: Block }

export default function RichDocument(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const editorRef = useRef<Editor | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  useLayoutEffect(() => { latest.current = props; });

  useLayoutEffect(() => {
    const shell = root.current!;
    function followLink(event: Event) {
      const href = (event.target as Element).closest<HTMLElement>("[data-follow]")?.dataset.follow;
      if (!href) return false;
      event.preventDefault();
      latest.current.follow(href);
      return true;
    }
    const editor = new Editor({
      element: shell.querySelector("#editor")!,
      extensions: [StarterKit.configure({ link: false, underline: false, trailingNode: false,
        heading: { levels: [1, 2, 3] } }), Markdown, NotebookLink, Entry, HeadingDeletion],
      editorProps: {
        handleDOMEvents: {
          click: (_, event) => followLink(event),
          keydown: (_, event) => (event.key === "Enter" || event.key === " ") && followLink(event),
        },
        attributes: { role: "textbox", "aria-label": "Notebook content", "aria-multiline": "true" },
      },
    });
    editorRef.current = editor;
    editor.chain().setMeta("addToHistory", false).setContent(initialContent(editor, latest.current.doc)).run();
    function portals() {
      const next: Slot[] = [];
      editor.state.doc.forEach((node, pos, index) => {
        if (node.type.name === "entry") next.push({
          dom: editor.view.nodeDOM(pos) as HTMLElement, pos, actions: actions(index), block: node.attrs.block,
        });
      });
      setSlots(next);
    }

    // Reject invalid connections, dangling inputs and ambiguous fences before
    // they can separate the visible document from the draft that Save will use.
    let validated: NotebookFiles;
    editor.registerPlugin(new Plugin({
      filterTransaction(tr) {
        if (!tr.docChanged) return true;
        const { source, doc, report } = latest.current;
        try {
          const { blocks, inputs } = toBlocks(editor, tr.doc);
          validated = editBlocks(source, { ...doc, inputs }, blocks);
          return true;
        } catch (e) {
          report((e as Error).message);
          return false;
        }
      },
    }));
    // Even an unsaved empty line can shift the positions used by cell actions.
    editor.on("transaction", ({ transaction }) => {
      if (transaction.docChanged) portals();
    });
    editor.on("update", () => latest.current.write(validated));
    const listeners = new AbortController();
    const quick = latest.current.quick.current!;
    const { actions } = controls(editor, {
      root: shell,
      header: shell.closest(".nb-work")?.querySelector<HTMLElement>(".nb-head") ?? undefined,
      toolbar(_bar, history, add, setMode) {
        quick.replaceChildren(history, add);
        setMode("bubble");
      },
      menu: createMenu(shell.querySelector("#menu")!, listeners.signal),
      createClear: () => entry(newBlock(latest.current.doc, "clear")),
      createInput: () => entry(newBlock(latest.current.doc, "input")),
      createCell: language => entry(newBlock(latest.current.doc, language)),
      copy(node) {
        if (node.type.name !== "entry") return node;
        const block: Block = node.attrs.block;
        if (block.language === "markdown") return node;
        return node.type.create({ ...node.attrs, block: { ...block, uid: crypto.randomUUID(), id: uniqueName(latest.current.doc, block.id) } });
      },
    });
    portals();
    if (!latest.current.doc.blocks.length && document.activeElement === document.body) editor.view.focus();
    return () => {
      listeners.abort();
      editor.destroy();
      editorRef.current = null;
      quick.replaceChildren();
      shell.querySelectorAll("#toolbar, #gutter, #menu").forEach(el => el.replaceChildren());
    };
  }, []);

  function replace(pos: number, block: Block, reference?: string) {
    const editor = editorRef.current!;
    const before = editor.state.doc;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { block, reference }));
    return before !== editor.state.doc;
  }

  return <div ref={root} className="notebook-editor" data-toolbar="bubble">
    <div id="toolbar" role="toolbar" aria-label="Formatting" hidden />
    <div id="canvas">
      <div id="editor" />
      <div id="gutter" />
    </div>
    <div id="menu" role="menu" hidden />
    <div id="announce" role="status" className="nd-announce" />
    {slots.map(({ dom, pos, block, actions }) => createPortal(block.language === "markdown"
      ? <OriginalMarkdown content={block.content} follow={props.follow} files={props.files}
          change={content => replace(pos, { ...block, content })} />
      : block.language === "clear" ? props.renderClear(block.id)
      : block.language === "input" ? <InputCell block={block} reference={props.doc.inputs[block.id]}
          replace={(next, reference) => replace(pos, next, reference)} />
      : props.renderCell(block, next => replace(pos, next), actions),
      dom, block.language === "markdown" ? "original-" + pos : block.id))}
  </div>;
}
