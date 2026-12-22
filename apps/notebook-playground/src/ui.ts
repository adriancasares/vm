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
  el.append(icon(shape), text);
  el.onmousedown = e => e.preventDefault();
  el.onclick = action;
  return el;
}

export function dialog(title: string, ...content: HTMLElement[]) {
  const box = document.querySelector("dialog")!;
  box.querySelector("#dialog-body")!.replaceChildren(element("h2", "", title), ...content);
  box.showModal();
}

export type Item = [name: string, shape: IconNode, action: () => void, hint?: string];
const menu = document.querySelector<HTMLElement>("#menu")!;
let index = 0;

export function closeMenu() {
  menu.hidden = true;
  menu.replaceChildren();
}

export function openMenu(anchor: Pick<DOMRect, "left" | "top" | "bottom">, items: Item[], keyboard = false, current = -1) {
  closeMenu();
  menu.hidden = false;
  index = Math.max(0, current);
  for (const [name, shape, action, hint] of items) {
    const option = button(shape, name, () => { closeMenu(); action(); }, name);
    option.setAttribute("role", "menuitem");
    if (hint) {
      const title = element("span", "", name);
      title.append(element("small", "", hint));
      option.replaceChildren(icon(shape), title);
    }
    if (menu.childElementCount === current) option.setAttribute("aria-current", "true");
    menu.append(option);
  }
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, anchor.left)) + "px";
  const below = anchor.bottom + 6;
  menu.style.top = (below + menu.offsetHeight <= innerHeight ? below : Math.max(6, anchor.top - menu.offsetHeight - 6)) + "px";
  if (keyboard) menu.children[index].classList.add("selected");
}

document.addEventListener("pointerdown", e => { if (!menu.contains(e.target as Node)) closeMenu(); });
window.addEventListener("scroll", closeMenu);
window.addEventListener("resize", closeMenu);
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
}, true);
