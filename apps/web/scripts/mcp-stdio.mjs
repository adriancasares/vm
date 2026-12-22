// Connect a desktop app that starts MCP servers over stdio to a Models host.
// The host keeps no session, so each message is one independent request.
import { createInterface } from "node:readline";

const { MODELS_URL, MODELS_TOKEN } = process.env;

export async function send(message, url = MODELS_URL, token = MODELS_TOKEN) {
  let response;
  try {
    response = await fetch(url, {
      method: "POST", body: message, redirect: "error", signal: AbortSignal.timeout(60_000),
      headers: {
        "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer " + token,
      },
    });
  } catch { throw Error(`Can't reach Models at ${url}. Check that the server is running.`); }
  if (response.status === 401) throw Error("The Models token has expired or was revoked. Create another in Agent access.");
  const text = await response.text();
  if (!response.ok) throw Error(`Models returned HTTP ${response.status}.`);
  return text.trim() ? JSON.parse(text) : undefined;
}

if (import.meta.main) {
  if (!MODELS_URL || !MODELS_TOKEN) {
    console.error("Set MODELS_URL and MODELS_TOKEN.");
    process.exit(1);
  }
  createInterface({ input: process.stdin }).on("line", async line => {
    if (!line.trim()) return;
    let id;
    try {
      id = JSON.parse(line).id;
      const reply = await send(line);
      if (reply) process.stdout.write(JSON.stringify(reply) + "\n");
    } catch (error) {
      console.error(error.message);
      // Notifications have no ID and get no reply.
      if (id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message: error.message } }) + "\n");
      }
    }
  });
}
