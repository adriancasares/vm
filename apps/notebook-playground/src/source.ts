import { Check, Copy } from "lucide";
import { button, dialog, element, icon } from "./ui";

// Only the playground's own UI and example files are bundled as references.
// The viewer is loaded on demand, and source is always rendered as plain text.
const files = import.meta.glob<string>(["./*.ts", "./style.css", "../../../packages/notebook-editor/src/*.{ts,css}"], {
  query: "?raw", import: "default", eager: true,
});

export function showSource(notebook: string) {
  const tools = element("div", "source-tools");
  const select = element("select");
  select.setAttribute("aria-label", "Source file");
  select.add(new Option("Notebook · .notebook.md", ""));
  const group = element("optgroup");
  group.label = "Playground code";
  for (const path of Object.keys(files)) group.append(new Option(path.replace("../../../packages/notebook-editor/src/", "editor/").replace(/^\.\//, ""), path));
  select.append(group);
  const code = element("pre", "source-code", notebook);
  code.tabIndex = 0;
  const copy = button(Copy, "Copy source", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.replaceChildren(icon(Check), "Copied");
    } catch {
      window.getSelection()?.selectAllChildren(code);
      copy.textContent = "Press ⌘/Ctrl + C";
    }
  }, "Copy");
  select.onchange = () => {
    code.textContent = select.value ? files[select.value] : notebook;
    code.scrollTo(0, 0);
    copy.replaceChildren(icon(Copy), "Copy");
  };
  tools.append(select, copy);
  dialog("Source", tools, code);
}
