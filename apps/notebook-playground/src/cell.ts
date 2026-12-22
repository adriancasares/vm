import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { createLowlight } from "lowlight";
import sql from "highlight.js/lib/languages/sql";
import python from "highlight.js/lib/languages/python";
import tsx from "highlight.js/lib/languages/typescript";
import { Check, CodeXml, Copy, Database, Play } from "lucide";
import { comparison, daily } from "./example";
import { renderOutput, type Result } from "./output";
import { button, element, icon } from "./ui";

const lowlight = createLowlight({ sql, python, tsx });
// A move reuses the immutable ProseMirror node even if it recreates the view.
// Editing the code creates a new node, so it never inherits stale results.
const results = new WeakMap<ProseMirrorNode, Result>();

export const Cell = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node }) => {
      const language = node.attrs.language;
      const runnable = language === "sql";
      const dom = element("section", "cell");
      const bar = element("div", "cell-bar");
      const pre = element("pre");
      const contentDOM = element("code");
      const output = element("div", "output");
      const lines = element("span", "lines");
      lines.setAttribute("aria-hidden", "true");
      for (const el of [bar, output, lines]) el.contentEditable = "false";
      pre.spellcheck = false;
      pre.append(lines, contentDOM);
      dom.append(bar, pre, output);
      let code = node.textContent;
      let worker: Worker | undefined;
      let timer: number;
      const copy = button(Copy, "Copy code", async () => {
        await navigator.clipboard.writeText(code);
        copy.replaceChildren(icon(Check));
        setTimeout(() => copy.replaceChildren(icon(Copy)), 1200);
      });
      const execute = button(Play, "Run SQL", run, "Run");
      execute.className = "run";
      bar.append(icon(runnable ? Database : CodeXml), element("strong", "",
        language === "python" ? "Python" : language === "tsx" ? "Artifact · TSX" : (language || "Code").toUpperCase()));
      if (!runnable) bar.append(element("small", "", "Edit only"));
      bar.append(copy);
      if (runnable) bar.append(execute);

      function stop() {
        worker?.terminate();
        clearTimeout(timer);
        execute.disabled = false;
        execute.lastChild!.textContent = "Run";
      }
      function run() {
        stop();
        execute.disabled = true;
        execute.lastChild!.textContent = "Running…";
        worker = new Worker(new URL("./query.worker.ts", import.meta.url), { type: "module" });
        function error(message: string) {
          stop();
          output.replaceChildren(element("p", "error", message));
        }
        timer = window.setTimeout(() => error("Query timed out after 5 seconds."), 5000);
        worker.onerror = () => error("Could not start SQLite.");
        worker.onmessage = ({ data }) => {
          if (data.error) return error(data.error);
          stop();
          results.set(node, data);
          renderOutput(output, data);
        };
        worker.postMessage(code);
      }
      function refresh() {
        lines.textContent = code.split("\n").map((_, i) => i + 1).join("\n");
        output.replaceChildren();
        if (!runnable) return;
        const cached = results.get(node);
        if (cached) renderOutput(output, cached);
        else if (code === daily || code === comparison) run();
      }
      refresh();
      return {
        dom, contentDOM,
        update(next) {
          if (next.type !== node.type || next.attrs.language !== language) return false;
          if (next !== node) {
            stop();
            node = next;
            code = next.textContent;
            refresh();
          }
          return true;
        },
        ignoreMutation(m) {
          return m.type !== "selection" && !contentDOM.contains(m.target);
        },
        stopEvent(e) { return bar.contains(e.target as Node) || output.contains(e.target as Node); },
        destroy: stop,
      };
    };
  },
}).configure({ lowlight, enableTabIndentation: true, tabSize: 2 });
