import { useLayoutEffect, useRef } from "react";
import { autocompletion, closeBrackets } from "@codemirror/autocomplete";
import { history } from "@codemirror/commands";
import { bracketMatching, foldGutter, indentOnInput, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import {
  crosshairCursor, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap,
  lineNumbers, rectangularSelection, tooltips,
} from "@codemirror/view";
import { vscodeKeymap } from "@replit/codemirror-vscode-keymap";
import { languageSupport } from "./code-language";
import { codeTheme, fileTheme } from "./code-theme";

// No linter runs here, so leave its shortcuts to the browser.
const fileKeymap = vscodeKeymap.filter(({ key }) => key !== "F8" && key !== "Mod-Shift-m");
// In a cell, the browser's find covers the whole notebook.
const cellKeymap = fileKeymap.filter(({ key }) => key !== "Mod-f");

const editing = [
  history(), drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true),
  rectangularSelection(), crosshairCursor(), indentOnInput(), bracketMatching(), closeBrackets(),
  autocompletion({ icons: false }), highlightSelectionMatches(),
  // Cells and panels scroll and clip, so suggestions float above them.
  tooltips({ parent: document.body }),
];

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
        EditorState.readOnly.of(!editable),
        file ? [lineNumbers(), foldGutter(), highlightActiveLine(), highlightActiveLineGutter(), search({ top: true }), fileTheme] : [],
        languageSupport(language),
        indentUnit.of(language === "python" ? "    " : "  "),
        codeTheme, editable ? [editing, keymap.of([
          { key: "Mod-Enter", run: () => {
            if (!latest.current.run) return false;
            if (!latest.current.running) latest.current.run();
            return true;
          } },
          ...(file ? fileKeymap : cellKeymap),
        ])] : [],
        EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false", ...(editable ? {} : { "aria-readonly": "true", tabindex: "0" }) }),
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
