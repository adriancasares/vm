import type { FrameToHost, HostToFrame } from "@models/protocol";
import { type ReactNode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { bridge } from "./bridge.ts";

type Preview = Extract<HostToFrame, { type: "preview" }>;

// Inline only the shell fonts actually loaded. Resolving relative CSS URLs
// through a temporary <base> (the library default) violates our frame CSP.
async function loadedFonts() {
  const sheet = document.querySelector<HTMLLinkElement>('link[href="/fonts.css"]')?.sheet;
  if (!sheet?.href) return "";
  const loaded: FontFace[] = [];
  document.fonts.forEach(font => { if (font.status === "loaded") loaded.push(font); });
  const rules = Array.from(sheet.cssRules).filter(rule => rule instanceof CSSFontFaceRule);
  const css = await Promise.all(rules.map(async rule => {
    const style = rule.style;
    if (!loaded.some(font => font.family === style.fontFamily.replace(/["']/g, "") &&
        font.weight === style.fontWeight && font.style === style.fontStyle &&
        font.unicodeRange === style.getPropertyValue("unicode-range"))) return "";
    const path = /url\("([^"]+)"\)/.exec(rule.cssText)?.[1];
    if (!path) return "";
    const response = await fetch(new URL(path, sheet.href!));
    const reader = new FileReader();
    const data = new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
    });
    reader.readAsDataURL(await response.blob());
    return rule.cssText.replace(path, await data);
  }));
  return css.join("\n");
}

async function snapshot() {
  try {
    const { toBlob } = await import("html-to-image");
    await document.fonts.ready;
    const root = document.getElementById("root")!;
    const blob = await toBlob(root, {
      backgroundColor: "#fff",
      pixelRatio: Math.min(2, 2048 / Math.max(root.scrollWidth, root.scrollHeight)),
      fontEmbedCSS: await loadedFonts(),
      filter: node => node.getAttribute?.("role") !== "tooltip",
    });
    return blob ? await blob.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** A private port is transferred once per sandbox. The parent keeps the previous
 * frame on screen until the new tree mounts and the shell is ready to show it. */
export function boot(wrap: (children: ReactNode) => ReactNode, parentOrigin = new URL(document.URL).origin,
                     beforeReady?: () => Promise<void>, onShown?: () => void) {
  if (window === parent) return;
  function connect(event: MessageEvent) {
    if (event.source !== parent || event.origin !== parentOrigin ||
        event.data !== "connect" || !event.ports[0]) return;
    window.removeEventListener("message", connect);
    const port = event.ports[0];
    const send = (message: FrameToHost) => port.postMessage(message);
    let model: ReturnType<typeof bridge> | undefined;

    let mountedId: number | undefined;
    async function preview(input: Preview) {
      const { draft, requestId } = input;
      const session = bridge(input, send);
      model = session;
      globalThis.__models = session.host;
      let failed = false;
      function report(error: unknown) {
        failed = true;
        send({ v: 1, type: "error", requestId, message: error instanceof Error ? error.message : String(error) });
      }
      window.addEventListener("unhandledrejection", event => report(event.reason));
      window.addEventListener("error", event => report(event.error ?? event.message));
      const url = URL.createObjectURL(new Blob([draft.files[draft.entry]], { type: "text/javascript" }));
      try {
        const { default: Model } = await import(/* @vite-ignore */ url);
        if (typeof Model !== "function") throw Error("Export a React component as the default export.");
        const content = await wrap(<Model />);
        function Mounted() {
          useEffect(() => {
            async function ready() {
              if (beforeReady) await beforeReady();
              if (failed) return;
              mountedId = requestId;
              session.mounted();
            }
            void ready().catch(report);
          }, []);
          return content;
        }
        createRoot(document.getElementById("root")!, { onUncaughtError: report }).render(<Mounted />);
      } catch (error) {
        report(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    port.onmessage = ({ data }: MessageEvent<HostToFrame>) => {
      if (data?.v !== 1) return;
      if (data.type === "preview" && !model) void preview(data);
      else if (data.type === "shown" && mountedId !== undefined && data.requestId === mountedId) {
        onShown?.();
        onShown = undefined;
      } else if (data.type === "capture") {
        const { requestId, captureId } = data;
        if (mountedId === requestId && Number.isSafeInteger(captureId)) {
          void snapshot().then(image => send({ v: 1, type: "captured", requestId, captureId, image }));
        }
      } else model?.receive(data);
    };
    send({ v: 1, type: "booted" });
  }
  window.addEventListener("message", connect);
}
