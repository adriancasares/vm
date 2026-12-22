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

export function toolbarModes(bar: HTMLElement, historyButtons: HTMLElement, add: HTMLElement, setMode: (mode: string) => void) {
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
  function choose(next: Mode) {
    mode = next;
    const contextual = mode.id === "bubble" || mode.id === "floating";
    document.body.dataset.toolbar = mode.id;
    if (contextual) quick.append(historyButtons, add);
    else {
      bar.prepend(historyButtons);
      bar.append(add);
    }
    picker.replaceChildren(icon(mode.shape), element("span", "", "Toolbar"), mode.name, icon(ChevronDown, 14));
    picker.title = mode.hint;
    hint.textContent = contextual ? mode.hint : "";
    setMode(mode.id);
    const url = new URL(location.href);
    url.searchParams.set("toolbar", mode.id);
    history.replaceState(null, "", url);
    try { localStorage.setItem(key, mode.id); } catch { /* The URL still records the choice. */ }
  }

  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Use the default. */ }
  const initial = new URLSearchParams(location.search).get("toolbar") ?? saved;
  choose(modes.find(m => m.id === initial) ?? modes[0]);
}
