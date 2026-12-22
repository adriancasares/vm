import { DurableObject } from "cloudflare:workers";
import { bearerToken } from "../app/server/auth";
import { servicesFromEnv } from "../app/server/context";
import type { RunEvent, RunEvents as Publisher } from "../app/server/events";
import { getCaller } from "../app/server/session";
import { executionStore } from "../app/server/store/execution";

/** Who holds a socket. Workers wait for runs; notebook tabs watch a notebook's runs. */
type Socket = { kind: "worker" | "notebook"; id: string };

/** Messages sent to sockets. Every one is a hint to re-read over HTTP. */
export type EventMessage =
  | { type: "wake" }
  | { type: "runs" }
  | { type: "presence"; workers: string[] };

export const EVENTS_PATH = "/api/v1/events";
const SOCKET_HEADER = "X-Run-Socket";

/**
 * One object per owner, holding hibernatable WebSockets for that owner's
 * personal workers and open notebook tabs. It keeps no state of its own:
 * sockets carry their identity as an attachment, and pings are answered by the
 * runtime without waking the object.
 */
export class RunEvents extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Accepts a socket that `connectEvents` already authenticated. */
  async fetch(request: Request): Promise<Response> {
    const socket = JSON.parse(request.headers.get(SOCKET_HEADER)!) as Socket;
    const [client, server] = Object.values(new WebSocketPair());
    server.serializeAttachment(socket);
    this.ctx.acceptWebSocket(server, [socket.kind, `${socket.kind}:${socket.id}`]);
    if (socket.kind === "worker") this.announce();
    else send(server, this.presence());
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Called over RPC after a run or worker changes in the database. */
  publish(event: RunEvent): void {
    if (event.wake) this.broadcast(`worker:${event.wake}`, { type: "wake" });
    if (event.notebook) this.broadcast(`notebook:${event.notebook}`, { type: "runs" });
    if (event.revoke) {
      for (const ws of this.ctx.getWebSockets(`worker:${event.revoke}`)) close(ws, 4001, "Worker revoked");
      this.announce();
    }
  }

  webSocketMessage(): void {
    // Clients only send pings, which the auto-response handles.
  }

  webSocketClose(ws: WebSocket): void {
    this.closed(ws);
  }

  webSocketError(ws: WebSocket): void {
    this.closed(ws);
  }

  private closed(ws: WebSocket) {
    if ((ws.deserializeAttachment() as Socket | null)?.kind === "worker") this.announce(ws);
  }

  /** The workers with an open socket, so tabs can tell offline from slow. */
  private presence(closing?: WebSocket): EventMessage {
    const workers = new Set<string>();
    for (const ws of this.ctx.getWebSockets("worker")) {
      if (ws !== closing && ws.readyState === WebSocket.OPEN) workers.add((ws.deserializeAttachment() as Socket).id);
    }
    return { type: "presence", workers: [...workers].sort() };
  }

  private announce(closing?: WebSocket) {
    this.broadcast("notebook", this.presence(closing));
  }

  private broadcast(tag: string, message: EventMessage) {
    for (const ws of this.ctx.getWebSockets(tag)) send(ws, message);
  }
}

function send(ws: WebSocket, message: EventMessage) {
  try { ws.send(JSON.stringify(message)); } catch { /* Closing; the client reconnects and re-reads. */ }
}

function close(ws: WebSocket, code: number, reason: string) {
  try { ws.close(code, reason); } catch { /* Already closed. */ }
}

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Authenticates a WebSocket upgrade, then hands it to the owner's object.
 * Personal workers send their bearer credential. Browsers use the session
 * cookie from the site's own origin; checking Origin blocks cross-site hijacking.
 */
export async function connectEvents(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return text("Expected a WebSocket upgrade.", 405);
  const s = servicesFromEnv(env);
  let owner: string;
  let socket: Socket;
  const token = bearerToken(request.headers);
  if (token) {
    const device = await executionStore(s.db).authenticate(token);
    if (!device) return text("Invalid worker credential.", 401);
    owner = device.owner_id;
    socket = { kind: "worker", id: device.id };
  } else {
    if (request.headers.get("Origin") !== new URL(env.BETTER_AUTH_URL).origin) {
      return text("Cross-origin request rejected.", 403);
    }
    const caller = await getCaller(request, s);
    if (!caller) return text("Sign in to follow notebook runs.", 401);
    const notebook = new URL(request.url).searchParams.get("notebook");
    if (!notebook || !/^[\w-]{1,64}$/.test(notebook)) return text("Choose a notebook.", 400);
    owner = caller.user.id;
    socket = { kind: "notebook", id: notebook };
  }
  // Checked after auth, so a plain GET reports the same 401 or 403 an upgrade would get.
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return text("Expected a WebSocket upgrade.", 426);
  // A fresh request, so no client header reaches the object.
  return env.RUN_EVENTS.getByName(owner).fetch("https://run-events/connect", {
    headers: { Upgrade: "websocket", [SOCKET_HEADER]: JSON.stringify(socket) },
  });
}

/** Publishes after the response, so a slow or failed notification never delays or breaks a request. */
export function runEvents(env: Env, ctx: ExecutionContext): Publisher {
  return {
    publish(owner, event) {
      ctx.waitUntil(env.RUN_EVENTS.getByName(owner).publish(event)
        .catch((error: unknown) => console.warn("Run event not delivered", error)));
    },
  };
}
