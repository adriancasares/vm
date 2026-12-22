import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from "lucide";
import { button, element, type Item, type Menu } from "./ui";

export function blocks(editor: Editor) {
  const items: { from: number; to: number; el: HTMLElement }[] = [];
  editor.state.doc.forEach((node, from) => {
    items.push({ from, to: from + node.nodeSize, el: editor.view.nodeDOM(from) as HTMLElement });
  });
  return items;
}

export function setupBlocks(editor: Editor, insert: (index: number) => Item[],
  root: HTMLElement, { openMenu }: Menu, signal: AbortSignal, copy?: (node: ProseMirrorNode) => ProseMirrorNode, header?: HTMLElement) {
  const gutter = root.querySelector<HTMLElement>("#gutter")!;
  const canvas = root.querySelector<HTMLElement>("#canvas")!;
  const announce = root.querySelector("#announce")!;
  const marker = element("div", "marker");
  const ghost = element("div", "ghost");
  const handles: HTMLElement[] = [];
  let cancel: (() => void) | undefined;
  let visible: HTMLElement | undefined;
  let pendingClick: HTMLElement | undefined;
  const shifts = new Set<Animation>();

  function reveal(row?: HTMLElement) {
    if (row === visible) return;
    visible?.classList.remove("visible");
    visible = row;
    visible?.classList.add("visible");
  }
  // The gutter spans the gap between the block and its grip. Keep the same
  // controls visible while crossing that gap or moving up a tall result.
  canvas.addEventListener("pointerover", e => {
    if (cancel || !(e.target instanceof Element)) return;
    const row = e.target.closest<HTMLElement>(".handle");
    const block = e.target.closest(".tiptap > *");
    if (row) reveal(row);
    else if (block) reveal(handles[Array.from(editor.view.dom.children).indexOf(block)]);
  }, { signal });
  canvas.addEventListener("pointerleave", e => {
    if (!cancel && e.pointerType !== "touch") reveal();
  }, { signal });
  document.addEventListener("pointerdown", e => {
    if (!canvas.contains(e.target as Node)) reveal();
  }, { signal });

  function change(index: number, action: "move" | "copy" | "delete", destination = index + 1) {
    const { state, view } = editor;
    const { from, to } = blocks(editor)[index];
    const node = state.doc.child(index);
    const animate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const before = animate && action === "move"
      ? blocks(editor).map(({ el }) => el.getBoundingClientRect().top) : [];
    const tr = closeHistory(state.tr);
    const clearHeading = action === "delete" && node.type === state.schema.nodes.heading;
    if (clearHeading) tr.replaceWith(from, to, state.schema.nodes.paragraph.create());
    else if (action !== "copy") tr.delete(from, to);
    let pos = from;
    if (action !== "delete") {
      pos = tr.doc.content.size;
      tr.doc.forEach((_, offset, i) => { if (i === destination) pos = offset; });
      tr.insert(pos, action === "copy" ? copy?.(node) ?? state.schema.nodeFromJSON(node.toJSON()) : node);
    }
    const selection = state.selection;
    if (action === "move" && selection instanceof TextSelection && selection.from > from && selection.to < to) {
      tr.setSelection(TextSelection.create(tr.doc, pos + selection.anchor - from, pos + selection.head - from));
    } else {
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
    }
    view.dispatch(tr);
    if (view.state.doc === state.doc) return;
    view.focus();
    const after = blocks(editor);
    const target = after[action === "delete" ? index : destination]?.el;
    target?.scrollIntoView({ block: "nearest" });
    if (before.length) {
      before.splice(destination, 0, ...before.splice(index, 1));
      const offsets = after.map(({ el }, i) => before[i] - el.getBoundingClientRect().top);
      after.forEach(({ el }, i) => {
        if (i === destination || !offsets[i]) return;
        const shift = el.animate([{ translate: "0 " + offsets[i] + "px" }, { translate: "0 0" }],
          { duration: 165, easing: "ease-out" });
        shifts.add(shift);
        shift.onfinish = () => shifts.delete(shift);
      });
    }
    if (animate) target?.animate({ opacity: [.55, 1] }, 200);
    announce.textContent = clearHeading ? "Cleared heading" : action === "delete" ? "Deleted block" :
      (action === "move" ? "Moved" : "Copied") + " block to position " + (destination + 1);
  }

  function actions(index: number) {
    const items: Item[] = [["Duplicate", Copy, () => change(index, "copy")]];
    if (index) items.push(["Move up", ArrowUp, () => change(index, "move", index - 1)]);
    if (index < editor.state.doc.childCount - 1) items.push(["Move down", ArrowDown, () => change(index, "move", index + 1)]);
    const heading = editor.state.doc.child(index).type === editor.schema.nodes.heading;
    items.push([heading ? "Delete heading" : "Delete", Trash2, () => change(index, "delete")]);
    return items;
  }

  function showActions(handle: HTMLElement, index: number, keyboard = false) {
    // A host can include the shared actions in its own cell popover.
    const trigger = blocks(editor)[index].el.querySelector<HTMLButtonElement>("[data-block-menu]");
    if (trigger) {
      trigger.focus({ preventScroll: true });
      trigger.click();
    } else openMenu(handle.getBoundingClientRect(), actions(index), keyboard);
  }

  function start(event: PointerEvent, index: number, handle: HTMLElement) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    cancel?.();
    pendingClick = undefined;
    handle.setPointerCapture(event.pointerId);
    const items = blocks(editor);
    const origin = items[index].el;
    const pane = root.closest<HTMLElement>("[data-notebook-scroll]");
    let x = event.clientX, y = event.clientY;
    let slot = index;
    let frame: number;
    let fade: Animation | undefined;

    function draw() {
      const rects = items.map(item => item.el.getBoundingClientRect());
      slot = rects.findIndex(r => y < r.top + r.height / 2);
      if (slot === -1) slot = rects.length;
      const above = rects[slot - 1], below = rects[slot];
      const top = !above ? below.top - 7 : !below ? above.bottom + 7 : (above.bottom + below.top) / 2;
      marker.style.transform = `translateY(${top}px)`;
      marker.style.width = rects[0].width + "px";
      marker.style.left = rects[0].left + "px";
      ghost.style.transform = `translate(${Math.min(x + 14, innerWidth - ghost.offsetWidth - 6)}px, ${y + 12}px)`;
    }
    function scroll() {
      const edge = 65;
      const bounds = pane?.getBoundingClientRect();
      const top = bounds?.top ?? header?.getBoundingClientRect().bottom ?? 0;
      const bottom = bounds?.bottom ?? innerHeight;
      const delta = y < top + edge ? y - top - edge : Math.max(0, y - bottom + edge);
      if (delta) (pane ?? window).scrollBy(0, Math.max(-20, Math.min(20, delta / 4)));
      draw();
      frame = requestAnimationFrame(scroll);
    }
    handle.onpointermove = e => {
      x = e.clientX;
      y = e.clientY;
      if (!ghost.isConnected) {
        if (Math.hypot(x - event.clientX, y - event.clientY) < 5) return;
        root.classList.add("dragging");
        // Avoid an attribute mutation that would make ProseMirror redraw the block mid-drag.
        fade = origin.animate({ opacity: [.35, .35] }, { duration: 1, fill: "forwards" });
        const preview = origin.querySelector("[data-drag-label]")?.getAttribute("data-drag-label")
          || origin.querySelector("code")?.textContent || origin.textContent || "Empty block";
        ghost.textContent = preview.slice(0, 120);
        root.appendChild(marker);
        root.appendChild(ghost);
        frame = requestAnimationFrame(scroll);
      }
    };
    cancel = () => {
      cancelAnimationFrame(frame);
      handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
      handle.releasePointerCapture(event.pointerId);
      root.classList.remove("dragging");
      fade?.cancel();
      marker.remove();
      ghost.remove();
      cancel = undefined;
    };
    handle.onlostpointercapture = cancel;
    handle.onpointerup = () => {
      const dragged = ghost.isConnected;
      if (dragged) draw();
      cancel?.();
      // Let the browser finish light dismissal before opening a native popover.
      if (!dragged) pendingClick = handle;
      else {
        reveal();
        if (slot !== index && slot !== index + 1) change(index, "move", slot > index ? slot - 1 : slot);
      }
    };
  }

  function layout() {
    const items = blocks(editor);
    const top = gutter.getBoundingClientRect().top;
    while (handles.length > items.length) handles.pop()!.remove();
    items.forEach(({ el }, i) => {
      if (!handles[i]) {
        const row = element("div", "handle");
        const add = button(Plus, "Insert after block " + (i + 1), () => openMenu(add.getBoundingClientRect(), insert(i)));
        const grip = button(GripVertical, "Drag or open block " + (i + 1) + " menu", () => {});
        grip.onpointerdown = event => start(event, i, grip);
        grip.onclick = e => {
          if (!e.detail || pendingClick === grip) showActions(grip, i, !e.detail);
          pendingClick = undefined;
        };
        row.replaceChildren(add, grip);
        handles.push(row);
        gutter.appendChild(row);
      }
      const rect = el.getBoundingClientRect();
      const shift = shifts.size ? parseFloat(getComputedStyle(el).translate.split(" ")[1]) || 0 : 0;
      handles[i].style.top = rect.top - shift - top + Math.min(9, (rect.height - 26) / 2) + "px";
    });
  }
  const observer = new ResizeObserver(layout);
  observer.observe(editor.view.dom);
  signal.addEventListener("abort", () => { cancel?.(); observer.disconnect(); });
  editor.on("transaction", ({ transaction }) => {
    if (transaction.docChanged) {
      cancel?.();
      // Undo can reuse a moving DOM node. Measure its settled position.
      for (const shift of shifts) shift.cancel();
      shifts.clear();
    }
    if (transaction.docChanged || transaction.selectionSet) layout();
  });
  window.addEventListener("blur", () => cancel?.(), { signal });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") cancel?.();
    if (!e.altKey || !e.shiftKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
    if (!editor.isFocused && !gutter.contains(e.target as Node)) return;
    e.preventDefault();
    const index = handles.findIndex(h => h.contains(e.target as Node));
    const from = index >= 0 ? index : editor.state.selection.$head.index(0);
    const to = from + (e.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < handles.length) change(from, "move", to);
  }, { signal });
  layout();
  return actions;
}
