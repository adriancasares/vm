import { posToDOMRect, type Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { BetweenHorizontalStart, ChevronDown, MessageSquareMore, PanelTop, Pin, TextCursor } from "lucide";
import { button, element, icon, openMenu } from "./ui";

const modes = [
  { id: "bubble", name: "Bubble", shape: MessageSquareMore, hint: "Select text to show formatting" },
  { id: "floating", name: "Floating", shape: TextCursor, hint: "Follows the active line as you type" },
  { id: "sticky", name: "Sticky", shape: Pin, hint: "Pins to the top as you scroll" },
  { id: "fixed", name: "Fixed", shape: PanelTop, hint: "Stays below the header" },
  { id: "inline", name: "Inline", shape: BetweenHorizontalStart, hint: "Scrolls away with the document" },
];
type Mode = typeof modes[number];
const key = "models.notebook-playground.toolbar";

export function toolbarModes(editor: Editor, bar: HTMLElement, historyButtons: HTMLElement, add: HTMLElement) {
  const header = document.querySelector("header")!;
  const quick = element("div", "quick");
  const picker = button(MessageSquareMore, "Toolbar style", () => {
    openMenu(picker.getBoundingClientRect(), modes.map(option => [
      option.name, option.shape, () => choose(option), option.hint,
    ]), true, modes.indexOf(mode));
  });
  picker.className = "picker";
  picker.setAttribute("aria-haspopup", "menu");
  const hint = element("span", "hint");
  header.querySelector("#save")!.before(picker, hint);
  header.querySelector("nav")!.before(quick);

  let mode: Mode;
  let dismissed = false;
  function choose(next: Mode) {
    mode = next;
    dismissed = false;
    const contextual = mode.id === "bubble" || mode.id === "floating";
    document.body.dataset.toolbar = mode.id;
    bar.classList.toggle("contextual", contextual);
    bar.style.removeProperty("top");
    bar.style.removeProperty("left");
    if (contextual) quick.append(historyButtons, add);
    else {
      bar.prepend(historyButtons);
      bar.append(add);
    }
    picker.replaceChildren(icon(mode.shape), element("span", "", "Toolbar"), mode.name, icon(ChevronDown, 14));
    picker.title = mode.hint;
    hint.textContent = contextual ? mode.hint : "";
    position();
    const url = new URL(location.href);
    url.searchParams.set("toolbar", mode.id);
    history.replaceState(null, "", url);
    try { localStorage.setItem(key, mode.id); } catch { /* The URL still records the choice. */ }
  }

  function position() {
    if (!bar.classList.contains("contextual")) {
      bar.hidden = false;
      return;
    }
    const selection = editor.state.selection;
    const bubble = mode.id === "bubble";
    bar.hidden = dismissed || !editor.isFocused || !(selection instanceof TextSelection) ||
      (bubble && selection.empty) || editor.isActive("codeBlock") || editor.view.composing;
    if (bar.hidden) return;

    const anchor = bubble ? posToDOMRect(editor.view, selection.from, selection.to)
      : editor.view.coordsAtPos(selection.head);
    const ceiling = header.getBoundingClientRect().bottom + 6;
    if (anchor.bottom < ceiling || anchor.top > innerHeight) {
      bar.hidden = true;
      return;
    }
    const x = bubble ? (anchor.left + anchor.right - bar.offsetWidth) / 2 : anchor.left - 28;
    const above = anchor.top - bar.offsetHeight - 10;
    const y = above >= ceiling ? above : anchor.bottom + 10;
    bar.style.left = Math.max(8, Math.min(x, document.documentElement.clientWidth - bar.offsetWidth - 8)) + "px";
    bar.style.top = Math.max(ceiling, Math.min(y, innerHeight - bar.offsetHeight - 8)) + "px";
  }

  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Use the default. */ }
  const initial = new URLSearchParams(location.search).get("toolbar") ?? saved;
  choose(modes.find(m => m.id === initial) ?? modes[0]);
  editor.on("transaction", ({ transaction }) => {
    if (transaction.selectionSet || transaction.docChanged) dismissed = false;
    position();
  });
  editor.on("focus", position);
  editor.on("blur", position);
  new ResizeObserver(position).observe(editor.view.dom);
  window.addEventListener("scroll", position);
  window.addEventListener("resize", position);
  editor.view.dom.addEventListener("pointerup", () => { dismissed = false; position(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { dismissed = true; position(); }
  });
}
