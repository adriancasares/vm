import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";

export function sourceView(parent: HTMLElement, doc: string, onChange: (text: string) => void) {
  return new EditorView({
    parent, doc,
    extensions: [
      basicSetup, javascript({ jsx: true, typescript: true }), EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Model source", spellcheck: "false" }),
      EditorView.updateListener.of(event => {
        if (event.docChanged) onChange(event.state.doc.toString());
      }),
    ],
  });
}
