import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

export function bubble(editor: Editor, bar: HTMLElement, signal: AbortSignal, header?: HTMLElement) {
  let mode = "bubble";
  let dismissed = false;
  let selecting: number | undefined;
  let frame = 0;

  // Wait for ProseMirror and the native selection to agree before measuring.
  // A wrapped selection includes the full lines between its two endpoints.
  function anchor() {
    const { selection, doc } = editor.state;
    if (!editor.view.hasFocus() || editor.view.composing || !(selection instanceof TextSelection)) return;
    if (mode === "floating") {
      if (!selection.$head.parent.type.spec.code) return editor.view.coordsAtPos(selection.head);
      return;
    }

    const native = window.getSelection();
    if (selection.empty || !native?.rangeCount || native.isCollapsed ||
        !editor.view.dom.contains(native.anchorNode) || !editor.view.dom.contains(native.focusNode)) return;
    let code = false;
    doc.nodesBetween(selection.from, selection.to, node => {
      if (node.type.spec.code || (node.isBlock && node.isAtom)) code = true;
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
    const ceiling = Math.max(top, header?.getBoundingClientRect().bottom ?? 0) + 6;
    if (!rect || rect.bottom <= ceiling || rect.top >= bottom) {
      bar.hidden = true;
      return;
    }

    bar.hidden = false;
    const width = (viewport?.width ?? document.documentElement.clientWidth) - 16;
    bar.style.maxWidth = width + "px";
    let x = mode === "bubble" ? (rect.left + rect.right - bar.offsetWidth) / 2 : rect.left - 28;
    // Keep the same button under the pointer when bold or list indentation
    // changes the width of the selected words.
    if (mode === "bubble" && bar.matches(":hover") && Math.abs(bar.offsetLeft - x) < 32) {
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

  editor.on("selectionUpdate", () => { dismissed = false; schedule(); });
  editor.on("update", schedule);
  editor.on("focus", schedule);
  editor.on("blur", schedule);
  const observer = new ResizeObserver(schedule);
  observer.observe(editor.view.dom);
  signal.addEventListener("abort", () => { observer.disconnect(); cancelAnimationFrame(frame); });
  document.addEventListener("selectionchange", schedule, { signal });
  window.addEventListener("scroll", schedule, { capture: true, signal });
  window.addEventListener("resize", schedule, { signal });
  window.visualViewport?.addEventListener("scroll", schedule, { signal });
  window.visualViewport?.addEventListener("resize", schedule, { signal });
  editor.view.dom.addEventListener("compositionstart", schedule, { signal });
  editor.view.dom.addEventListener("compositionend", schedule, { signal });

  // Don't chase the pointer or intercept the end of a drag. Listen on the
  // document since the user can finish a selection outside the editor.
  bar.addEventListener("mousedown", e => e.preventDefault());
  document.addEventListener("pointerdown", e => {
    if (!e.isPrimary || !(e.target instanceof Element) || e.target.closest("#toolbar, #menu, .picker")) return;
    selecting = e.pointerId;
    dismissed = !editor.view.dom.contains(e.target) || !!e.target.closest(".cell");
    if (bar.classList.contains("contextual")) bar.hidden = true;
  }, { capture: true, signal });
  function release(e: PointerEvent) {
    if (e.pointerId !== selecting) return;
    selecting = undefined;
    schedule();
  }
  document.addEventListener("pointerup", release, { capture: true, signal });
  document.addEventListener("pointercancel", release, { capture: true, signal });
  window.addEventListener("blur", () => { selecting = undefined; dismissed = true; schedule(); }, { signal });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { dismissed = true; schedule(); }
  }, { signal });

  return (next: string) => {
    mode = next;
    dismissed = false;
    const contextual = mode === "bubble" || mode === "floating";
    bar.classList.toggle("contextual", contextual);
    bar.style.removeProperty("max-width");
    bar.style.removeProperty("left");
    bar.style.removeProperty("top");
    bar.hidden = contextual;
    schedule();
  };
}
