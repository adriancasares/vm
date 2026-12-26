import { stripVTControlCharacters } from "node:util";
import type { CliReview } from "@models/protocol";
import { homeFolder } from "./settings.ts";
import type { Listing, SessionEvent } from "./daemon.ts";
import type { Output, Progress } from "./runner/index.ts";

/** How to draw text for one stream. Every look shows the same facts. */
export interface Look { pretty: boolean; color: boolean; width: number }

const terminal = (stream: NodeJS.WriteStream): Look => {
  const pretty = !!stream.isTTY && process.env.TERM !== "dumb";
  return { pretty, color: pretty && !process.env.NO_COLOR, width: stream.columns || 80 };
};
export const plain: Look = { pretty: false, color: false, width: 80 };

/** Titles, code and errors come from notebooks. They never control the terminal. */
export const clean = (text: string) => stripVTControlCharacters(text).replace(/\t/g, "  ").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
const line = (text: string) => clean(text).replace(/\s+/g, " ").trim();

const codes = { bold: [1, 22], dim: [2, 22], red: [31, 39], green: [32, 39], yellow: [33, 39], cyan: [36, 39] } as const;
type Paint = Record<keyof typeof codes, (text: string) => string> & { link(text: string, url: string): string };
export function paint({ color }: Look): Paint {
  const styles = Object.fromEntries(Object.entries(codes).map(([name, [on, off]]) =>
    [name, (text: string) => color ? `\x1b[${on}m${text}\x1b[${off}m` : text]));
  return { ...styles, link: (text: string, url: string) => color ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : text } as Paint;
}

/** Shorten the home folder the way a shell does. */
export const tilde = (path: string) => clean(path === homeFolder() || path.startsWith(homeFolder() + "/") ? "~" + path.slice(homeFolder().length) : path);
export const plural = (count: number, noun: string) => count.toLocaleString("en-US") + " " + noun + (count === 1 ? "" : "s");
export const duration = (ms: number) => ms < 59_950 ? (ms / 1000).toFixed(1) + "s"
  : Math.floor(Math.round(ms / 1000) / 60) + "m " + Math.round(ms / 1000) % 60 + "s";
export const size = (bytes: number) => bytes < 1024 ? bytes + " B" : bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + " KiB"
  : (bytes / 1024 ** 2).toFixed(1) + " MiB";
const host = (origin: string) => origin.replace(/^https?:\/\//, "");
const pad = (names: string[]) => Math.min(28, Math.max(0, ...names.map(n => n.length)));

export function errorText(message: string, look: Look) {
  const c = paint(look);
  return look.pretty ? "\n  " + c.red("✗") + " " + clean(message).trim().replace(/\n/g, "\n    ") + "\n" : clean(message);
}

/** Outputs a run left behind, such as other blocks after --target. */
export function outputLines(outputs: Record<string, Output>, look: Look) {
  if (!look.pretty) return Object.entries(outputs).map(([name, o]) =>
    name + "  " + o.status + (o.rows == null ? "" : " · " + o.rows + " rows") + (o.cached ? " · cached" : ""));
  const c = paint(look), width = pad(Object.keys(outputs));
  const mark = { current: c.green("✓"), failed: c.red("✗") } as Record<string, string>;
  return Object.entries(outputs).map(([name, o]) => "  " + (mark[o.status] ?? c.dim("○")) + " " + name.padEnd(width) + "  " +
    c.dim([o.status === "current" ? "" : o.status === "uncomputed" ? "not run yet" : o.status, o.rows == null ? "" : plural(o.rows, "row"), o.cached ? "cached" : ""].filter(Boolean).join(" · ")));
}

export function reviewLines(review: CliReview, origin: string, look: Look) {
  const files = Object.entries(review.source.files).map(([path, code]) => [path, Buffer.byteLength(code)] as const);
  const tables = review.tables.map(t => [t.name + ".arrow", t.bytes] as const);
  if (!look.pretty) return [
    "Publication host  " + origin,
    line([review.kind, review.title, review.mode, review.visibility].join(" · ")),
    ...[...files, ...tables].map(([path, bytes]) => "  + " + path + "  " + bytes + " bytes"),
    ...review.excluded.map(item => "  - " + line(item)), ...review.warnings.map(item => "  ! " + line(item)),
    "Arrow upload " + review.totalBytes + " bytes.",
  ];
  const c = paint(look), width = pad([...files, ...tables].map(([path]) => path));
  return [
    "", "  " + c.bold(line(review.title)), "  " + c.dim([review.kind, review.mode, review.visibility, host(origin)].join(" · ")), "",
    "  Included", ...[...files, ...tables].map(([path, bytes]) => "    " + c.green("+") + " " + path.padEnd(width) + "  " + c.dim(size(bytes))),
    ...(review.excluded.length ? ["", "  Left out", ...review.excluded.map(item => "    " + c.dim("- " + line(item)))] : []),
    "", ...review.warnings.map(item => "  " + c.yellow("!") + " " + line(item)),
    ...(review.totalBytes ? ["  " + c.dim(size(review.totalBytes) + " of tables to upload")] : []),
  ];
}

const permissions = ({ edit, run, publish }: { edit: boolean; run: boolean; publish: boolean }) =>
  [edit && "edit", run && "run", publish && "publish"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");

export function listingLines({ host: origin, notebooks }: Listing, look: Look) {
  const allowed = permissions(notebooks[0]);
  const access = allowed ? "Paired browsers can " + allowed + "." : "Read-only. Paired browsers can't change or run anything.";
  if (!look.pretty) {
    const lines = ["Models open", "", "Preview and publication host  " + origin];
    for (const book of notebooks) {
      lines.push("", "Notebook  " + line(book.title) + "  (" + line(book.file) + ")", "  " + book.url, "", "Resources (" + book.blocks.length + ")");
      for (const b of book.blocks) lines.push("  " + b.kind + "." + b.id + "  [" + b.status + "]  " + line(b.label) +
        (b.inputs.length ? "  ← " + b.inputs.join(", ") : ""), "    " + b.url);
    }
    return [...lines, "", access, "Private pairing links. Do not share. No files uploaded. Press Ctrl+C to stop."];
  }
  const c = paint(look), lines = ["", "  " + c.bold("votermodels open") + "  " + c.dim(host(origin))];
  for (const book of notebooks) {
    lines.push("", "  " + c.bold(line(book.title)) + "  " + c.dim(line(book.file)), "  " + c.green("➜") + "  " + c.cyan(c.link(book.url, book.url)));
    // A folder of notebooks gets one link each. Its blocks are on the page.
    if (notebooks.length > 1) { lines.push("     " + c.dim(plural(book.blocks.length, "block"))); continue; }
    const kind = pad(book.blocks.map(b => b.kind)), id = pad(book.blocks.map(b => b.id));
    if (book.blocks.length) lines.push("");
    for (const b of book.blocks) lines.push("     " + c.dim(b.kind.padEnd(kind)) + "  " + c.link(b.id, b.url) + " ".repeat(Math.max(0, id - b.id.length)) + "  " +
      c.dim([b.inputs.length ? "← " + b.inputs.join(", ") : line(b.label), b.status === "declaration only" ? b.status : ""].filter(Boolean).join(" · ")));
  }
  return [...lines, "", "  " + access, "  " + c.dim("Links are private and work once. Press Ctrl+C to stop."), ""];
}

export function eventText(event: SessionEvent, look: Look) {
  const c = paint(look);
  const ok = look.pretty ? c.green("✓") + " " : "", bad = look.pretty ? c.red("✗") + " " : "";
  switch (event.event) {
    case "paired": return ok + "Browser connected";
    case "saved": return ok + "Saved " + event.files.map(line).join(", ");
    case "published": return ok + "Published " + c.cyan(event.url);
    case "run": {
      const name = event.target ?? "all blocks";
      if (event.status === "started") return (look.pretty ? c.dim("▸") + " " : "") + "Running " + name + " from the browser";
      if (event.status === "completed") return ok + "Finished " + name;
      return bad + "Run failed. " + clean(event.error ?? "");
    }
  }
}

const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
/** One line that redraws in place. Without a terminal it prints once. */
class Live {
  private timer?: ReturnType<typeof setInterval>;
  constructor(private stream: NodeJS.WriteStream, private look: Look) {}
  start(text: string, note = "") {
    this.stop();
    if (!this.look.pretty) return void this.stream.write(clean(text + (note && " " + note)) + "\n");
    const started = performance.now(), c = paint(this.look);
    let frame = 0;
    const draw = () => {
      const elapsed = performance.now() - started;
      const tail = note || (elapsed > 1000 ? Math.floor(elapsed / 1000) + "s" : "");
      // Never wrap, because only one line can be cleared.
      const room = Math.max(10, (this.stream.columns || 80) - 5), body = line(text).slice(0, room);
      this.stream.write("\r\x1b[2K  " + c.cyan(frames[frame++ % frames.length]) + " " + body + "  " + c.dim(tail.slice(0, Math.max(0, room - body.length - 2))));
    };
    draw();
    this.timer = setInterval(draw, 90);
  }
  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
    this.stream.write("\r\x1b[2K");
  }
}

/** Results go to stdout. Progress, questions and activity go to stderr. */
export class Screen {
  readonly out: Look;
  readonly err: Look;
  readonly live: Live;
  constructor(readonly json: boolean) {
    this.out = json ? plain : terminal(process.stdout);
    this.err = json ? plain : terminal(process.stderr);
    this.live = new Live(process.stderr, this.err);
  }
  /** Both streams are the same terminal, so progress already showed the results. */
  get together() { return this.out.pretty && this.err.pretty; }
  /** Machine output. One JSON value per line. */
  data(value: unknown) { if (this.json) process.stdout.write(JSON.stringify(value) + "\n"); }
  print(lines: string | string[]) {
    if (this.json) return;
    this.live.stop();
    process.stdout.write([lines].flat().join("\n") + "\n");
  }
  note(lines: string | string[]) {
    this.live.stop();
    process.stderr.write([lines].flat().join("\n") + "\n");
  }
}

/** Show a run as it happens, one line for each finished block. */
export function runProgress(screen: Screen, names: string[]) {
  const look = screen.err, c = paint(look), width = pad(names);
  const counts = { completed: 0, cached: 0 };
  const show = (progress: Progress) => {
    if ("note" in progress) {
      screen.live.stop();
      return look.pretty ? screen.live.start(progress.note) : screen.note(clean(progress.note));
    }
    const { block, status, durationMs, outputs = {} } = progress;
    if (status !== "running" && status !== "failed") counts[status]++;
    if (!look.pretty) return screen.note(block + "  " + status);
    if (status === "running") return screen.live.start(block.padEnd(width));
    const named = Object.entries(outputs);
    const rows = named.map(([name, count]) => count === undefined ? "" : (named.length > 1 ? name.slice(block.length + 1) + " " : "") + plural(count, "row")).filter(Boolean).join(", ");
    const detail = [rows, status === "cached" ? "cached" : !durationMs || durationMs < 50 ? "" : duration(durationMs)].filter(Boolean).join(" · ");
    screen.note("  " + (status === "failed" ? c.red("✗") : c.green("✓")) + " " + block.padEnd(width) + "  " + c.dim(status === "failed" ? "failed" : detail));
  };
  return { show, counts };
}
