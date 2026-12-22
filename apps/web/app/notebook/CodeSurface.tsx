import { useLayoutEffect, useRef } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { sql } from "@codemirror/lang-sql";
import { tags as t } from "@lezer/highlight";

const colors = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword], color: "light-dark(#8243b6, #d8adff)", fontWeight: "550" },
  { tag: [t.string, t.special(t.string)], color: "light-dark(#107051, #92ddbc)" },
  { tag: [t.number, t.bool, t.null], color: "light-dark(#a54924, #f6b37c)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.function(t.propertyName), t.function(t.variableName), t.className, t.tagName],
    color: "light-dark(#1e639a, #9acbff)" },
]));

export default function CodeSurface({ code, change, label, language, run, running, file }: {
  code: string; change?: (code: string) => void; label: string; language: string;
  run?: () => void; running?: boolean; file?: boolean;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const editable = !!change;
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ code, change, run, running });
  useLayoutEffect(() => { latest.current = { code, change, run, running }; });

  useLayoutEffect(() => {
    if (!parent.current) return;
    const editor = new EditorView({
      parent: parent.current,
      doc: latest.current.code,
      extensions: [
        EditorView.editable.of(editable),
        file ? lineNumbers() : [],
        language === "sql" ? sql() : language === "python" ? python() : language === "text" ? [] : javascript({ jsx: true, typescript: true }),
        indentUnit.of(language === "python" ? "    " : "  "),
        colors, editable ? [history(), keymap.of([
          { key: "Mod-Enter", run: () => {
            if (!latest.current.run) return false;
            if (!latest.current.running) latest.current.run();
            return true;
          } },
          indentWithTab, ...defaultKeymap, ...historyKeymap,
        ])] : [],
        EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false", ...(editable ? {} : { "aria-readonly": "true" }) }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            const text = update.state.doc.toString();
            if (text !== latest.current.code) latest.current.change?.(text);
          }
        }),
      ],
    });
    view.current = editor;
    return () => { editor.destroy(); view.current = null; };
  }, [language, label, editable, file]);

  // Synchronize external changes, including undo in the rich document.
  useLayoutEffect(() => {
    const editor = view.current;
    if (editor && code !== undefined && code !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
    }
  }, [code]);

  return <div ref={parent} className={file ? "nb-file-code" : "nd-code"} />;
}
