import { paint, type Look } from "./output.ts";

interface Command {
  summary: string;
  usage: string;
  options?: [flag: string, description: string][];
  notes?: string;
}

const shared: Command["options"] = [
  ["--env local|production", "Use this site for one command"],
  ["--json", "Print JSON for scripts and agents"],
];
const trustOnce: [string, string] = ["--trust", "Trust this project for one command, without asking"];

/** The one list of commands and flags. Parsing and help both read it. */
export const commands: Record<string, Command> = {
  open: {
    summary: "Work on a notebook, or a folder of them, in your browser",
    usage: "votermodels open [folder|file.notebook.md]",
    options: [["--read-only", "Don't let the browser edit, run or publish"], ["--no-open", "Print the link without opening it"], trustOnce, ...shared],
    notes: "Paired browsers can edit, run and publish. The first time in a project, it asks whether you trust it.\nA folder with several notebooks prints a link for each. So does piped output.\nStays open until you press Ctrl+C. With --json, prints one event per line.",
  },
  run: {
    summary: "Run a notebook on this computer",
    usage: "votermodels run [file.notebook.md]",
    options: [
      ["--target block", "Run only this block and what it needs"],
      ["--input alias=file", "Supply a table yourself. Repeat for each one"],
      ["--force", "Run again even if nothing changed"],
      ["--verify", "Run again in a clean folder and compare the results"],
      trustOnce, ...shared,
    ],
  },
  publish: {
    summary: "Choose what to share in your browser, then publish it",
    usage: "votermodels publish [file.notebook.md]",
    options: [
      ["--target block", "Publish just this table, chart or map"],
      ["--mode presentation|full|reproducible", "Start with the results, everything, or a verified copy"],
      ["--visibility private|unlisted|public", "Start with this audience. Private by default"],
      ["--dry-run", "List what these options would share, without opening a browser"],
      ["--no-open", "Print the review link without opening it"],
      ...shared,
    ],
    notes: "You make the final choices in the browser, and nothing is uploaded until you confirm there.\nThe command waits for that, then prints the page link.\nWith --json, prints one event per line.",
  },
  screenshot: {
    summary: "Save a picture of a chart or map (experimental)",
    usage: "votermodels screenshot [file.notebook.md]",
    options: [
      ["--target artifact", "Which chart or map, if there are several"],
      ["--out file.png", "Where to save it"],
      ["--size 900x700", "Picture size"],
      ["--param name=value", "Set one of its controls. Repeat for each one"],
      ["--wait seconds", "Wait longer before the capture"],
      ["--browser webkit|chrome", "Which browser draws it"],
      ...shared,
    ],
  },
  stop: {
    summary: "Close every open notebook, including ones in lost terminals",
    usage: "votermodels stop",
    options: [["--json", "Print JSON for scripts and agents"]],
    notes: "Also ends runs started from the browser. Browsers stay paired.",
  },
  config: {
    summary: "Show or change your default settings",
    usage: "votermodels config [set env local|production] [unset env]",
    options: [["--json", "Print JSON for scripts and agents"]],
  },
  trust: {
    summary: "Let a project's notebooks run on this computer",
    usage: "votermodels trust [folder]",
    options: [["--list", "Show every trusted project"], ["--json", "Print JSON for scripts and agents"]],
    notes: "Covers the whole Git repository and its worktrees, or the folder outside Git.\nLater changes to a trusted project are trusted too. It doesn't limit what code can do.",
  },
  untrust: {
    summary: "Ask again before running a project",
    usage: "votermodels untrust [folder]",
    options: [["--json", "Print JSON for scripts and agents"]],
  },
};

export const flagsFor = (command: string) => (commands[command].options ?? []).map(([flag]) => flag.slice(2).split(" ")[0]);

export function helpLines(version: string, look: Look, command?: string) {
  const c = paint(look);
  const rows = (items: [string, string][]) => {
    const width = Math.max(...items.map(([name]) => name.length));
    return items.map(([name, text]) => "  " + c.cyan(name.padEnd(width)) + "  " + text);
  };
  if (command) {
    const { summary, usage, options = [], notes } = commands[command];
    return [summary + ".", "", c.bold("Usage") + "  " + usage + (options.length ? " [options]" : ""),
      ...(options.length ? ["", c.bold("Options"), ...rows(options)] : []), ...(notes ? ["", notes] : [])];
  }
  return [c.bold("votermodels") + " " + c.dim(version), "Run notebooks on your computer, preview them in your browser and publish them.", "",
    c.bold("Usage") + "  votermodels <command> [options]", "", c.bold("Commands"),
    ...rows(Object.entries(commands).map(([name, { summary }]) => [name, summary])), "",
    "Run votermodels <command> --help for its options.",
    "Notebook code can use your files and network. Only run projects you trust."];
}
