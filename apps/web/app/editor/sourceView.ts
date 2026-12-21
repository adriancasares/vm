import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { tags as t } from "@lezer/highlight";

const ink = { bg: "#15191c", text: "#d5dbd7", dim: "#5f6b66", line: "#1c2125", select: "#2a4a3e" };

const theme = EditorView.theme({
  "&": { color: ink.text, backgroundColor: ink.bg },
  ".cm-content": { caretColor: "#9fd6b4" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#9fd6b4" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: ink.select },
  ".cm-gutters": { backgroundColor: ink.bg, color: ink.dim, border: "none" },
  ".cm-activeLine": { backgroundColor: ink.line },
  ".cm-activeLineGutter": { backgroundColor: ink.line, color: "#a3ada8" },
  ".cm-selectionMatch": { backgroundColor: "#24302c" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "#2c3a35", outline: "1px solid #46574f" },
  ".cm-foldPlaceholder": { backgroundColor: "#242b2e", border: "none", color: "#9aa59f" },
  ".cm-searchMatch": { backgroundColor: "#4a4226" },
  ".cm-panels": { backgroundColor: "#1b2023", color: ink.text },
  ".cm-tooltip": { backgroundColor: "#1f2528", border: "1px solid #2e363a", color: ink.text },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: ink.select, color: ink.text },
}, { dark: true });

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword], color: "#c792ea" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#a5d6a7" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#f5a97f" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6b7a73", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#82aaff" },
  { tag: [t.typeName, t.className, t.namespace], color: "#ffcb6b" },
  { tag: [t.tagName], color: "#f07178" },
  { tag: [t.attributeName], color: "#ffcb6b" },
  { tag: [t.propertyName], color: "#b2ccd6" },
  { tag: [t.definition(t.variableName)], color: "#e6ebe8" },
  { tag: [t.operator, t.punctuation, t.bracket, t.angleBracket], color: "#89ddff" },
  { tag: t.invalid, color: "#ff6e6e" },
]);

export function sourceView(parent: HTMLElement, doc: string, onChange: (text: string) => void) {
  return new EditorView({
    parent, doc,
    extensions: [
      basicSetup, theme, syntaxHighlighting(highlight), javascript({ jsx: true, typescript: true }), EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Model source", spellcheck: "false" }),
      EditorView.updateListener.of(event => {
        if (event.docChanged) onChange(event.state.doc.toString());
      }),
    ],
  });
}
