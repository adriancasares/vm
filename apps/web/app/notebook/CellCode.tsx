import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { sql } from "@codemirror/lang-sql";
import { tags as t } from "@lezer/highlight";
import { Check, ChevronDown, ChevronRight, Copy, type IconNode } from "lucide";

const colors = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword], color: "light-dark(#753c97, #d8adff)" },
  { tag: [t.string, t.special(t.string)], color: "light-dark(#107051, #92ddbc)" },
  { tag: [t.number, t.bool, t.null], color: "light-dark(#a54924, #f6b37c)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.function(t.propertyName), t.function(t.variableName), t.className, t.tagName],
    color: "light-dark(#1e639a, #9acbff)" },
]));

function Icon({ shape }: { shape: IconNode }) {
  return <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" fill="none">
    {shape.map(([Tag, attrs], i) => <Tag {...attrs} key={i} />)}
  </svg>;
}

interface Props {
  code: string;
  change: (code: string) => void;
  name: string;
  language: string;
  file?: string;
  children: ReactNode;
}

export default function CellCode({ code, change, name, language, file, children }: Props) {
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ code, change });
  useLayoutEffect(() => { latest.current = { code, change }; });

  useLayoutEffect(() => {
    const editor = new EditorView({
      parent: parent.current!,
      doc: latest.current.code,
      extensions: [
        language === "sql" ? sql() : language === "python" ? python() : javascript({ jsx: true, typescript: true }),
        indentUnit.of(language === "python" ? "    " : "  "),
        colors, lineNumbers(), history(), keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ "aria-label": name + " code", spellcheck: "false" }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            const text = update.state.doc.toString();
            if (text !== latest.current.code) latest.current.change(text);
          }
        }),
      ],
    });
    view.current = editor;
    return () => { editor.destroy(); view.current = null; };
  }, [language, name]);

  // A duplicated file-backed cell shares its source with the original.
  useLayoutEffect(() => {
    const editor = view.current!;
    if (code !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
    }
  }, [code]);

  return <>
    <div className="nd-bar">
      <button type="button" className="nd-toggle" aria-expanded={!collapsed}
        aria-label={(collapsed ? "Show" : "Hide") + " code for " + name} onClick={() => setCollapsed(!collapsed)}>
        <Icon shape={collapsed ? ChevronRight : ChevronDown} />
        <small>{language.toUpperCase()}</small>
        <strong>{name}</strong>
      </button>
      {file && <span className="nd-path" title={file}>{file}</span>}
      <button type="button" className="nd-copy" aria-label={"Copy code for " + name} title="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          } catch {
            setCollapsed(false);
            requestAnimationFrame(() => {
              const editor = view.current;
              editor?.focus();
              editor?.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
            });
          }
        }}>
        <Icon shape={copied ? Check : Copy} />
      </button>
      {children}
    </div>
    <div className="nd-code" ref={parent} hidden={collapsed} />
  </>;
}
