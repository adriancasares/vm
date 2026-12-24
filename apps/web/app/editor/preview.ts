import { watchMarket } from "./market";
import type { CompileResult } from "@models/compile";
import type { FrameToHost, HostToFrame, LocalPreviewTable, ParamSchema, ParamValue } from "@models/protocol";

export type Status = "Editing" | "Compiling" | "Loading" | "Live" | "Error";
type Values = Record<string, ParamValue>;

export function accepts(schema: ParamSchema, value: unknown): value is ParamValue {
  switch (schema.kind) {
    case "boolean": return typeof value === "boolean";
    case "enum": return typeof value === "string" && schema.options.includes(value);
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value) || value < schema.min || value > schema.max) return false;
      const steps = (value - schema.min) / schema.step;
      return Math.abs(steps - Math.round(steps)) < 1e-7;
    }
  }
}

function validSchema(item: ParamSchema) {
  if (!item || typeof item.name !== "string" || !item.name || item.name.length > 100 ||
      (item.label !== undefined && typeof item.label !== "string")) return false;
  if (item.kind === "enum" && (!Array.isArray(item.options) || item.options.length > 500 ||
      !item.options.every(x => typeof x === "string"))) return false;
  if (item.kind === "number" && (![item.min, item.max, item.step].every(Number.isFinite) ||
      item.step <= 0 || item.max <= item.min)) return false;
  return accepts(item, item.default);
}

type InitialFrame = { element: HTMLIFrameElement; remove: () => void };

function frame(container: HTMLElement, src: string, onMessage: (message: FrameToHost) => void, initial?: InitialFrame) {
  const element = initial?.element ?? document.createElement("iframe");
  const attempts = new Set<MessagePort>();
  let port: MessagePort | undefined;

  // The server-rendered frame may already have fired load before hydration.
  // Try immediately and again on load. The runtime accepts only one port.
  function connect() {
    if (port || !element.contentWindow) return;
    const { port1, port2 } = new MessageChannel();
    attempts.add(port1);
    port1.onmessage = ({ data }: MessageEvent<FrameToHost>) => {
      if (!port && data?.v === 1 && data.type === "booted") {
        port = port1;
        for (const other of attempts) if (other !== port) other.close();
      }
      if (port === port1) onMessage(data);
    };
    // Only the empty port crosses the opaque-origin window boundary.
    element.contentWindow.postMessage("connect", "*", [port2]);
  }

  element.addEventListener("load", connect, { once: true });
  if (initial) {
    connect();
  } else {
    element.title = "Model preview";
    element.sandbox.add("allow-scripts");
    element.style.visibility = "hidden";
    element.src = src;
    element.referrerPolicy = "no-referrer";
    container.appendChild(element);
  }
  return {
    send(message: HostToFrame) { port?.postMessage(message); },
    show() { if (!initial) element.style.visibility = "visible"; },
    close() {
      element.removeEventListener("load", connect);
      for (const attempt of attempts) attempt.close();
      if (initial) initial.remove();
      else element.remove();
    },
  };
}

export type PreviewInput = { localTable: LocalPreviewTable } | { id: string; output: string } | { publication: string; version: number; table?: string };

export function playground(container: HTMLElement, status: (value: Status, error?: string) => void,
                           controls: (schema: ParamSchema[], values: Values) => void, frameSrc = "/frame", entry = "model.tsx",
                           initialValues: Values = {}, runInput?: PreviewInput) {
  let stopMarket: (() => void) | undefined;
  let inputId: string | undefined;
  let revision = 0;
  let pending: ReturnType<typeof frame> | undefined;
  let current: ReturnType<typeof frame> | undefined;
  let active = 0;
  let schema: ParamSchema[] = [];
  let values = initialValues;
  let timer: number;

  let captureId = 0;
  let finish: ((image: ArrayBuffer | null) => void) | undefined;

  function capture() {
    return new Promise<Blob>((resolve, reject) => {
      if (stopMarket) return reject(Error("Use a custom thumbnail for models with a market input."));
      if (inputId) return reject(Error("Disconnect your personal dataset before capturing a thumbnail."));
      if (!current || active !== revision || finish) return reject(Error("Wait for a live preview before capturing."));
      const timeout = window.setTimeout(() => finish?.(null), 10000);
      finish = image => {
        window.clearTimeout(timeout);
        finish = undefined;
        if (image instanceof ArrayBuffer && image.byteLength > 0 && image.byteLength <= 16_000_000) {
          resolve(new Blob([image], { type: "image/png" }));
        } else reject(Error("Couldn’t capture this preview. Try uploading a screenshot."));
      };
      current.send({ v: 1, type: "capture", requestId: active, captureId: ++captureId });
    });
  }

  function closeCurrent() {
    stopMarket?.();
    stopMarket = undefined;
    current?.close();
    current = undefined;
  }

  function cancel() {
    finish?.(null);
    revision++;
    window.clearTimeout(timer);
    pending?.close();
    pending = undefined;
  }

  function set(name: string, value: ParamValue, fromFrame = false) {
    const item = schema.find(s => s.name === name);
    if (!item || !accepts(item, value)) return;
    values = { ...values, [name]: value };
    controls(schema, values);
    if (!fromFrame) current?.send({ v: 1, type: "params", requestId: active, values: { [name]: value } });
  }

  async function run(source: string | CompileResult, initial?: InitialFrame) {
    cancel();
    const requestId = revision;
    let result: CompileResult;
    if (typeof source === "string") {
      status("Compiling");
      try {
        const { compile } = await import("@models/compile");
        result = await compile({ [entry]: source }, { entry });
      } catch {
        if (revision === requestId) status("Error", "Could not load or run the compiler. Try again.");
        return;
      }
      if (revision !== requestId) return;
    } else {
      result = source;
    }
    if (!result.ok) {
      const { file, line, message } = result.diagnostics[0];
      status("Error", [file, line, message].filter(Boolean).join(" · "));
      return;
    }
    status("Loading");
    const fail = (message: string) => {
      if (revision !== requestId) return;
      cancel();
      status("Error", message.slice(0, 1200));
    };
    timer = window.setTimeout(() => fail("Preview timed out. Check your code and run again."), 20000);
    let src = frameSrc;
    const wantsTable = result.usedExports.includes("@models/data/selectedTable");
    const localTable = wantsTable && !inputId && runInput && "localTable" in runInput
      ? runInput.localTable : undefined;
    if (wantsTable && (inputId || runInput) && !localTable) {
      try {
        // A personal selection temporarily overrides the frozen publication input.
        const urlPath = inputId ? "/api/v1/datasets/" + inputId + "/input"
          : runInput && "publication" in runInput
            ? "/api/v1/publications/" + runInput.publication + "/input?version=" + runInput.version
              + (runInput.table ? "&table=" + encodeURIComponent(runInput.table) : "")
            : "/api/v1/runs?" + new URLSearchParams(runInput && "id" in runInput ? runInput : undefined);
        const response = await fetch(urlPath, { method: "POST" });
        if (!response.ok) throw Error();
        const url = new URL(frameSrc);
        const options = new URLSearchParams(url.hash.slice(1));
        options.set("input", await response.text());
        url.hash = options.toString();
        src = url.href;
      } catch {
        return fail("Couldn’t open your dataset. Check access and select it again.");
      }
      if (revision !== requestId) return;
    }
    // A frame with a one-use input ticket needs the new fragment before it boots.
    if (initial && src !== frameSrc) {
      initial.remove();
      initial = undefined;
    }
    const candidate = frame(container, src, message => {
      if (!message || message.v !== 1 || (candidate !== current && candidate !== pending)) return;
      if (message.type === "booted") {
        if (candidate === pending) candidate.send({ v: 1, type: "preview", requestId, draft: result.draft, values, mode: "light", localTable });
        return;
      }
      if (message.requestId !== requestId) return;
      if (message.type === "captured" && current === candidate && message.captureId === captureId) {
        return finish?.(message.image);
      }
      if (message.type === "error" && typeof message.message === "string") return fail(message.message);
      if (message.type === "paramChange" && current === candidate) return set(message.name, message.value, true);
      if (message.type !== "ready") return;
      const params = message.paramsSchema;
      if (!Array.isArray(params) || params.length > 50 || !params.every(validSchema)) return fail("Invalid control declaration.");
      if (candidate === pending) {
        window.clearTimeout(timer);
        closeCurrent();
        current = candidate;
        pending = undefined;
        active = requestId;
        current.show();
        const market = result.draft.market;
        // The standalone playground has no authenticated host or market API.
        if (market && !frameSrc.startsWith("/")) {
          stopMarket = watchMarket(market.tokenId, snapshot => {
            candidate.send({ v: 1, type: "market", requestId, name: market.name, snapshot });
          });
        }
        status("Live");
      }
      schema = params;
      values = Object.fromEntries(schema.filter(s => accepts(s, values[s.name])).map(s => [s.name, values[s.name]]));
      current?.send({ v: 1, type: "params", requestId, values });
      controls(schema, values);
    }, initial);
    pending = candidate;
  }

  return {
    set, run, capture,
    // React has committed the visible iframe and controls. Give the browser
    // a paint before the sandbox starts any optional GPU work.
    shown() {
      const frame = current;
      let tick = requestAnimationFrame(() => {
        tick = requestAnimationFrame(() => {
          if (frame === current) frame?.send({ v: 1, type: "shown", requestId: active });
        });
      });
      return () => cancelAnimationFrame(tick);
    },
    selectInput(id: string | undefined, source: string | CompileResult) {
      // Detaching must remove the old view even when the next compile fails.
      closeCurrent();
      inputId = id;
      void run(source);
    },
    edit(source: string, auto: boolean) {
      cancel();
      status("Editing");
      if (auto) timer = window.setTimeout(() => void run(source), 450);
    },
    reset(source: string) { values = {}; void run(source); },
    destroy() { cancel(); closeCurrent(); },
  };
}
