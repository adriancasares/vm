import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Editor, Node, type JSONContent } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { StarterKit } from "@tiptap/starter-kit";
import { Plugin } from "@tiptap/pm/state";
import type { Node as DocNode } from "@tiptap/pm/model";
import { controls, createMenu, HeadingDeletion, type BlockAction } from "@models/notebook-editor";
import type { Block, ExecutableBlock, Notebook, NotebookFiles } from "@models/protocol";
import { editBlocks, newBlock, uniqueName } from "./document-edit";
import { Prose } from "./Prose";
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
  renderCell: (block: ExecutableBlock, replace: (block: ExecutableBlock) => void, actions: BlockAction[]) => ReactNode;
}

const entry = (block: Block): JSONContent => ({ type: "entry", attrs: { block } });

// Executable cells are indivisible in the document. Their controls, inputs and
// sandbox are React portals, never parsed as editor content or pasted as HTML.
const Entry = Node.create({
  name: "entry",
  group: "block",
  atom: true,
  isolating: true,
  addAttributes: () => ({ block: { rendered: false } }),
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

function initialContent(editor: Editor, doc: Notebook): JSONContent {
  const markdown = editor.markdown!;
  const content = doc.blocks.flatMap((block): JSONContent[] => {
    if (block.language === "markdown" && !block.content.includes("<")) {
      // Only edit Markdown we can round-trip. Keep raw HTML and unsupported
      // constructs inert and preserve their exact source through other edits.
      try {
        const parsed = markdown.parse(block.content);
        if (parsed.content?.length && markdown.serialize(parsed) === block.content) return parsed.content;
      } catch { /* The original block remains editable in Files. */ }
    }
    return [entry(block)];
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

function toBlocks(editor: Editor, doc: DocNode) {
  const blocks: Block[] = [];
  doc.forEach(node => {
    if (node.type.name === "entry") {
      blocks.push(node.attrs.block);
    } else {
      node.descendants(child => {
        if (child.type.name === "entry") throw Error("Keep notebook cells outside lists and quotes.");
      });
      const content = editor.markdown!.serialize({ type: "doc", content: [node.toJSON()] });
      if (content.trim()) blocks.push({ language: "markdown", content });
    }
  });
  return blocks;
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
    const editor = new Editor({
      element: shell.querySelector("#editor")!,
      extensions: [StarterKit.configure({ link: false, underline: false, trailingNode: false,
        heading: { levels: [1, 2, 3] } }), Markdown, Entry, HeadingDeletion],
      editorProps: {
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
          validated = editBlocks(source, doc, toBlocks(editor, tr.doc));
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
      createCell: language => entry(newBlock(latest.current.doc, language)),
      copy(node) {
        if (node.type.name !== "entry") return node;
        const block: Block = node.attrs.block;
        if (block.language === "markdown") return node;
        return node.type.create({ block: { ...block, id: uniqueName(latest.current.doc, block.id) } });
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

  return <div ref={root} className="notebook-editor" data-toolbar="bubble">
    <div id="toolbar" role="toolbar" aria-label="Formatting" hidden />
    <div id="canvas">
      <div id="editor" />
      <div id="gutter" />
    </div>
    <div id="menu" role="menu" hidden />
    <div id="announce" role="status" className="nd-announce" />
    {slots.map(({ dom, pos, block, actions }) => createPortal(block.language === "markdown"
      ? <div className="nd-original"><Prose content={block.content} follow={props.follow} />
          <button type="button" onClick={props.files}>Edit in Files</button></div>
      : block.language === "input" ? <p>{block.id}</p> : props.renderCell(block, next => {
          const editor = editorRef.current!;
          editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { block: next }));
        }, actions), dom, block.language === "markdown" ? "original-" + pos : block.id))}
  </div>;
}
