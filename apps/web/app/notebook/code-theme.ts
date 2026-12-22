import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

// VS Code's Light Modern and Dark Modern colors. light-dark() follows the page.
const color = (light: string, dark: string) => `light-dark(${light}, ${dark})`;

const popup = {
  color: color("#3b3b3b", "#cccccc"), backgroundColor: color("#f8f8f8", "#202020"),
  border: "1px solid " + color("#c8c8c8", "#454545"), borderRadius: "3px",
};
const selection = color("#add6ff", "#264f78");

const theme = EditorView.theme({
  "&.cm-editor.cm-editor": { color: color("#3b3b3b", "#cccccc") },
  "&.cm-editor .cm-scroller .cm-content.cm-content": { caretColor: color("#000000", "#aeafad") },
  ".cm-content[aria-readonly=true]": { cursor: "default" },
  ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid " + color("#000000", "#aeafad") },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: selection },
  "& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: color("#e5ebf1", "#3a3d41") },
  ".cm-content ::selection": { backgroundColor: selection },
  ".cm-selectionMatch": { backgroundColor: color("#add6ff80", "#add6ff26") },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "transparent", outline: "1px solid " + color("#b9b9b9", "#888888"),
  },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent" },
  ".cm-searchMatch": { backgroundColor: color("#ea5c0055", "#ea5c0055") },
  ".cm-searchMatch-selected": { backgroundColor: color("#a8ac94", "#9e6a03") },
  ".cm-foldPlaceholder": { backgroundColor: "transparent", border: "none", color: "inherit" },
  ".cm-panels": { color: popup.color, backgroundColor: popup.backgroundColor },
  ".cm-tooltip": { ...popup, boxShadow: "0 2px 8px #0000003d" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { font: "13px/1.6 var(--models-font-mono)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "1px 6px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    color: color("#000000", "#ffffff"), backgroundColor: color("#e8e8e8", "#04395e"),
  },
  ".cm-completionMatchedText": { textDecoration: "none", color: color("#0066bf", "#2aaaff"), fontWeight: "600" },
});

// Full files get VS Code's canvas, gutter and current line. Cells stay on the page.
export const fileTheme = EditorView.theme({
  "&.cm-editor.cm-editor": { backgroundColor: color("#ffffff", "#1f1f1f") },
  "&.cm-editor .cm-gutters.cm-gutters": {
    color: "#6e7681", backgroundColor: color("#ffffff", "#1f1f1f"), border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "3.5ch", paddingLeft: "1rem" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine": { boxShadow: "inset 0 1px " + color("#eeeeee", "#282828") + ", inset 0 -1px " + color("#eeeeee", "#282828") },
  ".cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLineGutter": { color: color("#171184", "#cccccc") },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid " + color("#e5e5e5", "#2b2b2b") },
  ".cm-panel.cm-search": { padding: ".4rem 2rem .4rem .7rem", font: "13px/1.5 var(--models-font-sans)" },
  ".cm-panel.cm-search label": { fontSize: "inherit", marginLeft: ".3rem" },
  ".cm-panel.cm-search .cm-textfield": {
    width: "min(16rem, 100%)", boxSizing: "border-box", padding: ".2rem .4rem", font: "inherit", color: "inherit",
    backgroundColor: color("#ffffff", "#313131"), border: "1px solid " + color("#cecece", "#3c3c3c"), borderRadius: "2px",
  },
  ".cm-panel.cm-search .cm-textfield:focus": { outline: "1px solid " + color("#005fb8", "#0078d4"), outlineOffset: "-1px" },
  ".cm-panel.cm-search .cm-button": {
    padding: ".2rem .5rem", font: "inherit", color: "inherit", background: "transparent", border: "none", borderRadius: "4px",
  },
  ".cm-panel.cm-search .cm-button:hover": { background: color("#0000000f", "#ffffff14") },
  ".cm-panel.cm-search [name=close]": { top: ".4rem", right: ".7rem", color: "inherit", font: "18px/1 var(--models-font-sans)" },
});

const keyword = color("#0000ff", "#569cd6");
const control = color("#af00db", "#c586c0");
const variable = color("#001080", "#9cdcfe");
const type = color("#267f99", "#4ec9b0");
const func = color("#795e26", "#dcdcaa");

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.definitionKeyword, t.operatorKeyword, t.bool, t.null, t.self, t.atom], color: keyword },
  { tag: [t.controlKeyword, t.moduleKeyword], color: control },
  { tag: [t.string, t.special(t.string), t.docString], color: color("#a31515", "#ce9178") },
  { tag: t.regexp, color: color("#811f3f", "#d16969") },
  { tag: t.escape, color: color("#ee0000", "#d7ba7d") },
  { tag: t.number, color: color("#098658", "#b5cea8") },
  { tag: t.comment, color: color("#008000", "#6a9955") },
  { tag: [t.variableName, t.propertyName], color: variable },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)),
    t.function(t.definition(t.propertyName))], color: func },
  { tag: [t.typeName, t.className, t.definition(t.className), t.namespace, t.tagName], color: type },
  { tag: t.standard(t.tagName), color: color("#800000", "#569cd6") },
  { tag: t.attributeName, color: color("#e50000", "#9cdcfe") },
  { tag: t.angleBracket, color: color("#800000", "#808080") },
  { tag: [t.meta, t.standard(t.name)], color: func },
]);

export const codeTheme = [theme, syntaxHighlighting(highlight)];
