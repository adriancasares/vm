import { createMenu, element } from "@models/notebook-editor";
export { button, element, icon } from "@models/notebook-editor";

export const menu = createMenu(document.querySelector("#menu")!, new AbortController().signal);
export const { openMenu } = menu;

export function dialog(title: string, ...content: HTMLElement[]) {
  const box = document.querySelector("dialog")!;
  box.querySelector("#dialog-body")!.replaceChildren(element("h2", "", title), ...content);
  box.showModal();
}
