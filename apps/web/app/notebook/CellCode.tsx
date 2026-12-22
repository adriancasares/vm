import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { sql } from "@codemirror/lang-sql";
import { Icon } from "./Icon";
import { tags as t } from "@lezer/highlight";
import { Check, ChevronRight, Copy, Ellipsis, Play } from "lucide";

const colors = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword], color: "light-dark(#8243b6, #d8adff)", fontWeight: "550" },
  { tag: [t.string, t.special(t.string)], color: "light-dark(#107051, #92ddbc)" },
  { tag: [t.number, t.bool, t.null], color: "light-dark(#a54924, #f6b37c)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.function(t.propertyName), t.function(t.variableName), t.className, t.tagName],
    color: "light-dark(#1e639a, #9acbff)" },
]));

interface Props {
  code?: string;
  file?: string;
  run?: () => void;
  running: boolean;
  busy: boolean;
  change: (code: string) => void;
  name: string;
  language: string;
  children: ReactNode;
}

export default function CellCode({ code, file, change, name, language, run, running, busy, children }: Props) {
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const editable = code !== undefined;
  const visual = language === "tsx" || language === "artifact";
  const [collapsed, setCollapsed] = useState(visual);
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ code, change, run, running });
  useLayoutEffect(() => { latest.current = { code, change, run, running }; });

  useLayoutEffect(() => {
    if (!parent.current) return;
    const editor = new EditorView({
      parent: parent.current,
      doc: latest.current.code,
      extensions: [
        language === "sql" ? sql() : language === "python" ? python() : javascript({ jsx: true, typescript: true }),
        indentUnit.of(language === "python" ? "    " : "  "),
        colors, history(), keymap.of([
          { key: "Mod-Enter", run: () => {
            if (!latest.current.run) return false;
            if (!latest.current.running) latest.current.run();
            return true;
          } },
          indentWithTab, ...defaultKeymap, ...historyKeymap,
        ]),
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
  }, [language, name, editable]);

  // A duplicated file-backed cell shares its source with the original.
  useLayoutEffect(() => {
    const editor = view.current;
    if (editor && code !== undefined && code !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
    }
  }, [code]);

  async function copy() {
    if (code === undefined) return;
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
  }

  return <>
    <div className="nd-rail">
      {run && <button type="button" disabled={running} aria-label={busy ? name + " is running" : "Run " + name}
        title="Run (⌘/Ctrl + Enter)" onClick={run}>
        {busy ? <span className="nb-spin" aria-hidden="true" /> : <Icon shape={Play} />}
      </button>}
      <button type="button" ref={details} aria-label={"Details for " + name}
        title="Block details and inputs" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon shape={Ellipsis} />
      </button>
    </div>
    {open && <div className="nd-settings" onKeyDown={e => {
      if (e.key === "Escape") { setOpen(false); details.current?.focus(); }
    }}>
      <div className="nd-bar">
        <strong>{visual ? "Artifact" : language === "sql" ? "SQL" : "Python"} · {name}</strong>
        {file && <code className="muted">{file}</code>}
        {editable && <>
          <button type="button" aria-label={(collapsed ? "Show" : "Hide") + " code for " + name}
            onClick={() => { setCollapsed(!collapsed); setOpen(false); details.current?.focus(); }}>
            {collapsed ? "Show code" : "Hide code"}
          </button>
          <button type="button" aria-label={"Copy code for " + name} title="Copy code" onClick={copy}>
            <Icon shape={copied ? Check : Copy} />
          </button>
        </>}
      </div>
      {children}
    </div>}
    {collapsed && !open && <button className="nd-fold" type="button" aria-label={editable ? "Show code for " + name : "Show " + name}
      onClick={() => editable ? setCollapsed(false) : setOpen(true)}>
      <Icon shape={ChevronRight} />{name}
    </button>}
    {editable && <div className="nd-code" ref={parent} hidden={collapsed} />}
  </>;
}
