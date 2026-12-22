import { createElement, type IconNode } from "lucide";

export const icon = (shape: IconNode, size = 17) =>
  createElement(shape, { width: size, height: size, "stroke-width": 1.8, "aria-hidden": "true" });

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}

export function button(shape: IconNode, label: string, action: () => void, text = "") {
  const el = element("button");
  el.type = "button";
  el.title = label;
  el.setAttribute("aria-label", label);
  el.replaceChildren(icon(shape), text);
  el.onmousedown = e => e.preventDefault();
  el.onclick = action;
  return el;
}

export type Item = [name: string, shape: IconNode, action: () => void, hint?: string];
export type Menu = ReturnType<typeof createMenu>;

export function createMenu(menu: HTMLElement, signal: AbortSignal) {
  let index = 0;
  let origin = 0;

  function closeMenu() {
    menu.hidden = true;
    menu.replaceChildren();
  }

  function openMenu(anchor: Pick<DOMRect, "left" | "top" | "bottom">, items: Item[], keyboard = false, current = -1) {
    closeMenu();
    menu.hidden = false;
    origin = window.scrollY;
    index = Math.max(0, current);
    for (const [name, shape, action, hint] of items) {
      const option = button(shape, name, () => { closeMenu(); action(); }, name);
      option.setAttribute("role", "menuitem");
      if (hint) {
        const title = element("span", "", name);
        title.appendChild(element("small", "", hint));
        option.replaceChildren(icon(shape), title);
      }
      if (menu.childElementCount === current) option.setAttribute("aria-current", "true");
      menu.appendChild(option);
    }
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, anchor.left)) + "px";
    const below = anchor.bottom + 6;
    menu.style.top = (below + menu.offsetHeight <= innerHeight ? below : Math.max(6, anchor.top - menu.offsetHeight - 6)) + "px";
    if (keyboard) menu.children[index].classList.add("selected");
  }

  document.addEventListener("pointerdown", e => { if (!menu.contains(e.target as Node)) closeMenu(); }, { signal });
  // A pending scroll event may have brought the trigger into view before the click.
  window.addEventListener("scroll", () => { if (window.scrollY !== origin) closeMenu(); }, { signal });
  menu.closest("[data-notebook-scroll]")?.addEventListener("scroll", closeMenu, { signal });
  window.addEventListener("resize", closeMenu, { signal });
  document.addEventListener("keydown", event => {
    if (menu.hidden) return;
    const choices = menu.querySelectorAll("button");
    switch (event.key) {
      case "Escape": closeMenu(); break;
      case "ArrowDown": case "ArrowUp":
        choices[index].classList.remove("selected");
        index = (index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        choices[index].classList.add("selected");
        choices[index].scrollIntoView({ block: "nearest" });
        break;
      case "Enter": choices[index].click(); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });
  return { openMenu, closeMenu };
}
