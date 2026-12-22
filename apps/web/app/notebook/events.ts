import { useEffect, useRef, useState } from "react";

/** Mirrors `EventMessage` in workers/run-events.ts. */
type Message = { type: "runs" } | { type: "presence"; workers: string[] } | { type: "wake" };

export interface RunSocket {
  /** The socket is open, so run changes arrive as they happen. */
  live: boolean;
  /** Workers holding a socket, or null until known. Older workers that only poll never appear. */
  online: string[] | null;
}

/**
 * Follows a notebook's runs over the account's WebSocket. `onRuns` fires when
 * the server says they changed; callers re-read them over HTTP. Reconnects with
 * backoff, and reports `live: false` meanwhile so callers can poll instead.
 */
export function useRunSocket(notebookId: string, onRuns: () => void): RunSocket {
  const [state, setState] = useState<RunSocket>({ live: false, online: null });
  const callback = useRef(onRuns);
  callback.current = onRuns;

  useEffect(() => {
    let socket: WebSocket | undefined;
    let ping: number | undefined;
    let retry: number | undefined;
    let delay = 1000;
    let stopped = false;

    function connect() {
      const url = new URL("/api/v1/events", location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("notebook", notebookId);
      const ws = socket = new WebSocket(url);
      ws.onopen = () => {
        delay = 1000;
        setState(s => ({ ...s, live: true }));
        // Catch up on anything missed while disconnected.
        callback.current();
        ping = window.setInterval(() => ws.send("ping"), 30_000);
      };
      ws.onmessage = event => {
        if (event.data === "pong") return;
        let message: Message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === "runs") callback.current();
        else if (message.type === "presence") setState(s => ({ ...s, online: message.workers }));
      };
      ws.onclose = () => {
        clearInterval(ping);
        if (stopped) return;
        setState({ live: false, online: null });
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30_000);
      };
    }

    connect();
    return () => {
      stopped = true;
      clearInterval(ping);
      clearTimeout(retry);
      socket?.close();
    };
  }, [notebookId]);

  return state;
}
