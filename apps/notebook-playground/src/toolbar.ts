import type { Editor } from "@tiptap/core";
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
  let selecting: number | undefined;
  let frame = 0;
  function choose(next: Mode) {
    mode = next;
    dismissed = false;
    const contextual = mode.id === "bubble" || mode.id === "floating";
    document.body.dataset.toolbar = mode.id;
    bar.classList.toggle("contextual", contextual);
    bar.style.removeProperty("max-width");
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
    bar.hidden = contextual;
    schedule();
    const url = new URL(location.href);
    url.searchParams.set("toolbar", mode.id);
    history.replaceState(null, "", url);
    try { localStorage.setItem(key, mode.id); } catch { /* The URL still records the choice. */ }
  }

  // Wait for ProseMirror and the native selection to agree before measuring.
  // A wrapped selection includes the full lines between its two endpoints.
  function anchor() {
    const { selection, doc } = editor.state;
    if (!editor.view.hasFocus() || editor.view.composing || !(selection instanceof TextSelection)) return;
    if (mode.id === "floating") {
      if (!selection.$head.parent.type.spec.code) return editor.view.coordsAtPos(selection.head);
      return;
    }

    const native = window.getSelection();
    if (selection.empty || !native?.rangeCount || native.isCollapsed ||
        !editor.view.dom.contains(native.anchorNode) || !editor.view.dom.contains(native.focusNode)) return;
    let code = false;
    doc.nodesBetween(selection.from, selection.to, node => {
      if (node.type.spec.code) code = true;
      return !code && !node.isTextblock;
    });
    if (code || !native.toString().trim()) return;
    return native.getRangeAt(0).getBoundingClientRect();
  }

  function schedule() {
    if (bar.classList.contains("contextual") && !frame) frame = requestAnimationFrame(position);
  }

  function position() {
    frame = 0;
    if (!bar.classList.contains("contextual")) return;
    const rect = !dismissed && selecting === undefined && anchor();
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft ?? 0) + 8;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? innerHeight) - 8;
    const ceiling = Math.max(top, header.getBoundingClientRect().bottom) + 6;
    if (!rect || rect.bottom <= ceiling || rect.top >= bottom) {
      bar.hidden = true;
      return;
    }

    bar.hidden = false;
    const width = (viewport?.width ?? document.documentElement.clientWidth) - 16;
    bar.style.maxWidth = width + "px";
    let x = mode.id === "bubble" ? (rect.left + rect.right - bar.offsetWidth) / 2 : rect.left - 28;
    // Keep the same button under the pointer when bold or list indentation
    // changes the width of the selected words.
    if (mode.id === "bubble" && bar.matches(":hover") && Math.abs(bar.offsetLeft - x) < 32) {
      x = bar.offsetLeft;
    }
    const above = rect.top - bar.offsetHeight - 10;
    const y = above >= ceiling ? above : rect.bottom + 10;
    // Never cover a tall selection when neither side has room.
    if (y + bar.offsetHeight > bottom) {
      bar.hidden = true;
      return;
    }
    bar.style.left = Math.round(Math.max(left, Math.min(x, left + width - bar.offsetWidth))) + "px";
    bar.style.top = Math.round(y) + "px";
  }

  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Use the default. */ }
  const initial = new URLSearchParams(location.search).get("toolbar") ?? saved;
  choose(modes.find(m => m.id === initial) ?? modes[0]);
  editor.on("selectionUpdate", () => { dismissed = false; schedule(); });
  editor.on("update", schedule);
  editor.on("focus", schedule);
  editor.on("blur", schedule);
  new ResizeObserver(schedule).observe(editor.view.dom);
  document.addEventListener("selectionchange", schedule);
  window.addEventListener("scroll", schedule);
  window.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  editor.view.dom.addEventListener("compositionstart", schedule);
  editor.view.dom.addEventListener("compositionend", schedule);

  // Don't chase the pointer or intercept the end of a drag. Listen on the
  // document since the user can finish a selection outside the editor.
  bar.addEventListener("mousedown", e => e.preventDefault());
  document.addEventListener("pointerdown", e => {
    if (!e.isPrimary || !(e.target instanceof Element) || e.target.closest("#toolbar, #menu, .picker")) return;
    selecting = e.pointerId;
    dismissed = !editor.view.dom.contains(e.target) || !!e.target.closest(".cell");
    if (bar.classList.contains("contextual")) bar.hidden = true;
  }, true);
  function release(e: PointerEvent) {
    if (e.pointerId !== selecting) return;
    selecting = undefined;
    schedule();
  }
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);
  window.addEventListener("blur", () => { selecting = undefined; dismissed = true; schedule(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { dismissed = true; schedule(); }
  });
}
