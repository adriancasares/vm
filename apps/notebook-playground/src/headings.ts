import { Extension } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

// Clear the heading level before a second Backspace can join adjacent blocks.
function clearHeading(view: EditorView, backwards: boolean) {
  const { state } = view;
  const { empty, $from } = state.selection;
  if (!empty || $from.parent.type !== state.schema.nodes.heading || $from.parentOffset !== 0) return false;
  if (!backwards && $from.parent.content.size) return false;
  view.dispatch(closeHistory(state.tr).setBlockType($from.pos, $from.pos, state.schema.nodes.paragraph));
  return true;
}

export const HeadingDeletion = Extension.create({
  name: "headingDeletion",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Backspace: () => clearHeading(this.editor.view, true),
      Delete: () => clearHeading(this.editor.view, false),
    };
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleDOMEvents: {
          beforeinput(view, event) {
            if (event.isComposing || !["deleteContentBackward", "deleteContentForward"].includes(event.inputType)) return false;
            if (!clearHeading(view, event.inputType === "deleteContentBackward")) return false;
            event.preventDefault();
            return true;
          },
        },
      },
      // Also cover cutting a selection and deleting the last character. Keep
      // newly inserted empty headings intact and undo the whole edit at once.
      appendTransaction(transactions, before, after) {
        const prev = before.selection.$from;
        const { $from, empty } = after.selection;
        if (!empty || $from.parent.type !== after.schema.nodes.heading || $from.parent.content.size ||
            prev.parent.type !== $from.parent.type || !prev.parent.content.size || prev.start() !== $from.start() ||
            transactions.some(tr => isHistoryTransaction(tr) || tr.getMeta("composition") !== undefined)) return;
        return after.tr.setBlockType($from.pos, $from.pos, after.schema.nodes.paragraph).setStoredMarks([]);
      },
    })];
  },
});
