import { mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { compile } from "@models/compile";
import type { FrameToHost, HostToFrame, LocalPreviewTable, ParamSchema, ParamValue } from "@models/protocol";
import { describe, origin, resource, sandboxOrigin, type Project } from "./project.ts";

export interface ScreenshotOptions {
  target?: string;
  out?: string;
  size?: string;
  /** Extra seconds before the capture. */
  wait?: string;
  browser?: string;
  params?: string[];
}

export interface Screenshot {
  experimental: true;
  target: string;
  /** Null when the artifact failed. No file is written. */
  image: string | null;
  error?: string;
  /** False if the picture was still changing when it was captured. */
  settled: boolean;
  /** The saved input table is out of date. */
  stale: boolean;
  params: readonly ParamSchema[];
  console: string[];
  warnings: string[];
}

/** A host page and the sandbox that accepts it as a parent. */
interface Site { host: string; sandbox: string }
type Values = Record<string, ParamValue>;
type Mounted = { params?: ParamSchema[]; error?: string };

export function parseSize(text = "900x700") {
  const [, width, height] = /^(\d{2,4})x(\d{2,4})$/.exec(text)?.map(Number) ?? [];
  if (!(width >= 100 && width <= 4000 && height >= 100 && height <= 4000))
    throw Error("Expected --size WIDTHxHEIGHT between 100x100 and 4000x4000.");
  return { width, height };
}

export function parseParams(pairs: string[], schema: readonly ParamSchema[]): Values {
  return Object.fromEntries(pairs.map(pair => {
    const split = pair.indexOf("=");
    if (split < 1) throw Error("Expected --param name=value");
    const name = pair.slice(0, split), text = pair.slice(split + 1);
    const item = schema.find(s => s.name === name);
    if (!item) throw Error("No control named " + name + ". Available: " + (schema.map(s => s.name).join(", ") || "none") + ".");
    if (item.kind === "enum") {
      if (!item.options.includes(text)) throw Error(name + " accepts " + item.options.join(", ") + ".");
      return [name, text];
    }
    if (item.kind === "boolean") {
      if (text !== "true" && text !== "false") throw Error(name + " accepts true or false.");
      return [name, text === "true"];
    }
    const value = text.trim() ? Number(text) : NaN;
    const steps = (value - item.min) / item.step;
    if (!(value >= item.min && value <= item.max && Math.abs(steps - Math.round(steps)) < 1e-7))
      throw Error(name + " accepts " + item.min + " to " + item.max + " in steps of " + item.step + ".");
    return [name, value];
  }));
}

function choose(project: Project, target?: string) {
  const views = describe(project).summary.resources.filter(r => ["tsx", "artifact"].includes(r.kind));
  const item = target ? views.find(r => r.id === target) : views.length === 1 ? views[0] : undefined;
  if (!item) throw Error((target ? "No artifact named " + target + ". " : "") +
    (views.length ? "Choose --target " + views.map(r => r.id).join(" or ") + "." : "This notebook has no artifacts."));
  if (item.mode !== "preview")
    throw Error("Can't preview " + item.id + " locally. It needs its own TSX and at most one supported input.");
  return item;
}

// Runs inside the host page, so it can only use its arguments. The sandbox
// trusts this page's origin, and the artifact never leaves the browser.
function mount(frameUrl: string, preview: Extract<HostToFrame, { type: "preview" }>) {
  const { document, setTimeout } = globalThis as any;
  document.documentElement.innerHTML = '<body style="margin:0"></body>';
  const frame = document.createElement("iframe");
  frame.sandbox.add("allow-scripts");
  frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "border:0;width:100vw;height:100vh;display:block";
  const state: { error?: string; send?: (message: HostToFrame) => void } = (globalThis as any).__preview = {};
  return new Promise<Mounted>(done => {
    frame.onload = () => {
      const { port1, port2 } = new (globalThis as any).MessageChannel();
      state.send = message => port1.postMessage(message);
      port1.onmessage = ({ data }: { data: FrameToHost }) => {
        if (data?.v !== 1) return;
        if (data.type === "booted") state.send!(preview);
        else if (data.type === "ready") done({ params: [...data.paramsSchema] });
        else if (data.type === "error") done({ error: state.error ??= String(data.message) });
      };
      frame.contentWindow.postMessage("connect", "*", [port2]);
    };
    frame.src = frameUrl;
    document.body.append(frame);
    setTimeout(() => done({ error: "The artifact didn't load within 20 seconds." }), 20_000);
  });
}

// JSON.parse keeps keys such as __proto__ as data, unlike an object literal.
const literal = (value: unknown) => "JSON.parse(" + JSON.stringify(JSON.stringify(value)) + ")";

function browserFor(name?: string): Bun.WebView.ConstructorOptions["backend"] {
  if (name === undefined) return process.platform === "darwin" ? "webkit" : { type: "chrome", url: false };
  if (name === "webkit" && process.platform === "darwin") return "webkit";
  // Always start a separate browser. Never attach to one the person is using.
  if (name === "chrome") return { type: "chrome", url: false };
  throw Error(name === "webkit" ? "WebKit previews need macOS. Use --browser chrome." : "Choose --browser webkit or --browser chrome.");
}

/** Capture until three pictures in a row match, for up to eight seconds. */
export async function settle(capture: () => Promise<Buffer>, pause = () => Bun.sleep(250), limit = 32) {
  let image = await capture();
  for (let matches = 0, i = 0; i < limit; i++) {
    await pause();
    const next = await capture();
    matches = next.equals(image) ? matches + 1 : 0;
    image = next;
    if (matches === 2) return { image, settled: true };
  }
  return { image, settled: false };
}

async function render(source: string, table: LocalPreviewTable | undefined, options: ScreenshotOptions, site: Site) {
  const size = parseSize(options.size);
  const wait = Number(options.wait ?? 0);
  if (!(wait >= 0 && wait <= 60)) throw Error("Expected --wait between 0 and 60 seconds.");
  const backend = browserFor(options.browser);
  const lines: string[] = [], warnings: string[] = [];
  const failed = (error: string) => {
    // WebKit gives every blocked or failed request this same message.
    if (backend === "webkit" && error.includes("Load failed"))
      warnings.push("WebKit couldn't load a file. This may not be a problem in the artifact. Compare with --browser chrome.");
    return { error, image: null, settled: false, params: [], console: lines, warnings };
  };

  const built = await compile({ "model.tsx": source }, { entry: "model.tsx" });
  if (!built.ok) return failed(built.diagnostics.map(d => [d.file, d.line, d.message].filter(Boolean).join(" · ")).join("\n"));
  if (built.draft.market) warnings.push("Live market prices aren't available here. The artifact shows its unavailable state.");

  const view = new Bun.WebView({ ...size, backend, console: (type, ...args) => {
    // luma.gl logs its internals as debug messages.
    if (type !== "debug" && lines.length < 50) lines.push((type + " " + args.map(a =>
      typeof a === "string" ? a : JSON.stringify(a)).join(" ")).slice(0, 500));
  } });
  try {
    // Any page on the host works. This one runs none of its scripts.
    await view.navigate(site.host + "/api/health").catch(error => {
      throw Error("Couldn't open " + site.host + ". " + (site.host.startsWith("http:") ? "Start pnpm --filter web dev. " : "Check your connection. ") + (error as Error).message);
    });
    if (new URL(view.url).origin !== site.host) throw Error("Expected " + site.host + " but it redirected.");
    const requestId = 1;
    const mounted = await view.evaluate(`(${mount})(${literal(site.sandbox + "/frame")}, ${literal({
      v: 1, type: "preview", requestId, draft: built.draft, localTable: table, values: {}, mode: "light",
    } satisfies HostToFrame)})`) as Mounted;
    if (mounted.error) return failed(mounted.error);
    const params = mounted.params ?? [];
    const send = (message: HostToFrame) => view.evaluate(`void __preview.send(${literal(message)})`);
    if (options.params?.length) await send({ v: 1, type: "params", requestId, values: parseParams(options.params, params) });
    if (built.draft.market) await send({ v: 1, type: "market", requestId, name: built.draft.market.name,
      snapshot: { status: "unavailable", bid: null, ask: null, midpoint: null, checkedAt: null } });
    // Lets maps switch from their first SVG to WebGL, as they do on the site.
    await send({ v: 1, type: "shown", requestId });
    await Bun.sleep(wait * 1000);
    const { image, settled } = await settle(() => view.screenshot({ encoding: "buffer" }));
    const late = await view.evaluate("__preview.error") as string | undefined;
    if (late) return { ...failed(late), params };
    if (!settled) warnings.push("The picture was still changing after 8 seconds. It may be incomplete.");
    return { image, settled, params, console: lines, warnings };
  } finally {
    view.close();
  }
}

export async function screenshot(project: Project, options: ScreenshotOptions,
                                 site: Site = { host: origin, sandbox: sandboxOrigin() }): Promise<Screenshot> {
  const item = choose(project, options.target);
  const local = resource([project], item.path) as { source: string; table?: LocalPreviewTable; stale: boolean };
  const { image, ...result } = await render(local.source, local.table, options, site);
  if (local.stale) result.warnings.push("The input table is out of date. Run the notebook again to refresh it.");
  let file: string | null = null;
  if (image) {
    file = options.out ? resolve(options.out) : join(dirname(project.file), ".models", "screenshots",
      basename(project.file, ".notebook.md") + "-" + item.id + ".png");
    mkdirSync(dirname(file), { recursive: true });
    if (!options.out && realpathSync(dirname(file)) !== dirname(file)) throw Error("Expected a local .models directory.");
    const temp = file + "." + crypto.randomUUID();
    writeFileSync(temp, image, { flag: "wx" });
    renameSync(temp, file);
  }
  return { experimental: true, target: item.id, stale: local.stale, ...result, image: file };
}
