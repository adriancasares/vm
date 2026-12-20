import type { FrameToHost, HostToFrame } from "@models/protocol";
import { type ReactNode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { bridge } from "./bridge.ts";

type Preview = Extract<HostToFrame, { type: "preview" }>;

/** A private port is transferred once per sandbox. The parent keeps the previous
 * frame on screen until the new tree has committed its layout effects. */
export function boot(wrap: (children: ReactNode) => ReactNode, parentOrigin = new URL(document.URL).origin) {
  if (window === parent) return;
  function connect(event: MessageEvent) {
    if (event.source !== parent || event.origin !== parentOrigin ||
        event.data !== "connect" || !event.ports[0]) return;
    window.removeEventListener("message", connect);
    const port = event.ports[0];
    const send = (message: FrameToHost) => port.postMessage(message);
    let model: ReturnType<typeof bridge> | undefined;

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
          useEffect(() => { if (!failed) session.mounted(); }, []);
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
      else model?.receive(data);
    };
    send({ v: 1, type: "booted" });
  }
  window.addEventListener("message", connect);
}
