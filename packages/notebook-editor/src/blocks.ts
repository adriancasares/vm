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

  function change(index: number, action: "move" | "copy" | "delete", destination = index + 1, dropped = false) {
    const { state, view } = editor;
    const { from, to } = blocks(editor)[index];
    const node = state.doc.child(index);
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
    // A pointer drop is already at the chosen viewport position. Scrolling
    // again here can jump a full cell height before its output remounts.
    if (!dropped) {
      const target = blocks(editor)[action === "delete" ? index : destination];
      target?.el.scrollIntoView({ block: "nearest" });
    }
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
    const scroller = pane ?? window;
    let y = event.clientY;
    let slot = index;
    let frame: number;
    let lastFrame = 0;
    let ghostWidth = 0, ghostHeight = 0;
    let fade: Animation | undefined;

    function placeMarker() {
      const rects = items.map(item => item.el.getBoundingClientRect());
      slot = rects.findIndex(r => y < r.top + r.height / 2);
      if (slot === -1) slot = rects.length;
      const above = rects[slot - 1], below = rects[slot];
      const top = !above ? below.top - 7 : !below ? above.bottom + 7 : (above.bottom + below.top) / 2;
      marker.hidden = slot === index || slot === index + 1;
      marker.style.transform = `translateY(${Math.round(top - canvas.getBoundingClientRect().top)}px)`;
    }

    function scroll(now: number) {
      const elapsed = Math.max(0, Math.min(32, now - lastFrame));
      lastFrame = now;
      const bounds = pane?.getBoundingClientRect();
      const top = bounds?.top ?? header?.getBoundingClientRect().bottom ?? 0;
      const bottom = bounds?.bottom ?? innerHeight;
      const edge = Math.min(56, (bottom - top) / 4);
      const delta = y < top + edge ? y - top - edge : Math.max(0, y - bottom + edge);
      if (delta) {
        // Scale by elapsed time so high refresh rate displays don't scroll faster.
        const speed = Math.max(-1, Math.min(1, delta / edge));
        scroller.scrollBy(0, speed * elapsed * .8);
      }
      frame = requestAnimationFrame(scroll);
    }
    handle.onpointermove = e => {
      const x = e.clientX;
      y = e.clientY;
      if (!ghost.isConnected) {
        if (Math.hypot(x - event.clientX, y - event.clientY) < 5) return;
        root.classList.add("dragging");
        // Avoid an attribute mutation that would make ProseMirror redraw the block mid-drag.
        fade = origin.animate({ opacity: [.35, .35] }, { duration: 1, fill: "forwards" });
        const preview = origin.querySelector("[data-drag-label]")?.getAttribute("data-drag-label")
          || origin.querySelector("code")?.textContent || origin.textContent || "Empty block";
        ghost.textContent = preview.slice(0, 120);
        canvas.appendChild(marker);
        root.appendChild(ghost);
        ghostWidth = ghost.offsetWidth;
        ghostHeight = ghost.offsetHeight;
        // Track wheel and trackpad scrolling even when the pointer stays still.
        scroller.addEventListener("scroll", placeMarker);
        lastFrame = performance.now();
        frame = requestAnimationFrame(scroll);
      }
      // Position both elements before their first paint, including on a quick drop.
      const left = Math.max(6, Math.min(x + 14, innerWidth - ghostWidth - 6));
      const top = Math.max(6, Math.min(y + 12, innerHeight - ghostHeight - 6));
      ghost.style.transform = `translate(${left}px, ${top}px)`;
      placeMarker();
    };
    cancel = () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", placeMarker);
      handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
      handle.releasePointerCapture(event.pointerId);
      root.classList.remove("dragging");
      fade?.cancel();
      marker.remove();
      ghost.remove();
      cancel = undefined;
    };
    handle.onlostpointercapture = cancel;
    handle.onpointerup = e => {
      const dragged = ghost.isConnected;
      if (dragged) {
        y = e.clientY;
        placeMarker();
      }
      cancel?.();
      // Let the browser finish light dismissal before opening a native popover.
      if (!dragged) pendingClick = handle;
      else {
        reveal();
        if (slot !== index && slot !== index + 1) change(index, "move", slot > index ? slot - 1 : slot, true);
      }
    };
  }

  // Cells can remount after a move, once the transaction has already laid
  // out empty shells. The whole editor can end up exactly the same height.
  const observer = new ResizeObserver(layout);
  let observed = new Set<HTMLElement>();
  function layout() {
    const items = blocks(editor);
    const current = new Set(items.map(item => item.el));
    for (const el of observed) if (!current.has(el)) observer.unobserve(el);
    for (const el of current) if (!observed.has(el)) observer.observe(el);
    observed = current;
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
      handles[i].style.top = rect.top - top + Math.min(9, (rect.height - 26) / 2) + "px";
    });
  }
  observer.observe(editor.view.dom);
  signal.addEventListener("abort", () => { cancel?.(); observer.disconnect(); });
  editor.on("transaction", ({ transaction }) => {
    if (transaction.docChanged) cancel?.();
    if (transaction.docChanged || transaction.selectionSet) layout();
  });
  window.addEventListener("blur", () => cancel?.(), { signal });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && cancel) { e.preventDefault(); cancel(); }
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
