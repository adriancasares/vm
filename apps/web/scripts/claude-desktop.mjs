// Add this checkout's Models server to the Claude desktop app.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { send } from "./mcp-stdio.mjs";

const folders = {
  darwin: join(homedir(), "Library/Application Support/Claude"),
  win32: join(process.env.APPDATA ?? homedir(), "Claude"),
};
const { values } = parseArgs({ options: {
  host: { type: "string", default: "http://localhost:2700" },
  config: { type: "string", default: join(folders[process.platform] ?? join(homedir(), ".config/Claude"), "claude_desktop_config.json") },
} });

function hidden(question) {
  return new Promise(resolve => {
    const input = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    input.question(question, answer => { input.close(); console.log(); resolve(answer.trim()); });
    input._writeToOutput = () => {};
  });
}

async function setup() {
  const url = new URL("/mcp", values.host).href;
  const token = process.env.MODELS_TOKEN || await hidden("Models token: ");
  if (!token.startsWith("mdl_agent_mcp_")) throw Error("Use a token with access to all models and notebooks.");
  await send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }), url, token);

  const path = values.config;
  const exists = existsSync(path);
  // Stop on invalid JSON rather than replacing the app's settings.
  const config = exists ? JSON.parse(readFileSync(path, "utf8")) : {};
  if (exists) {
    copyFileSync(path, path + ".models-backup");
    chmodSync(path + ".models-backup", 0o600);
  }
  config.mcpServers = { ...config.mcpServers, "models-local": {
    command: process.execPath, args: [join(dirname(fileURLToPath(import.meta.url)), "mcp-stdio.mjs")],
    env: { MODELS_URL: url, MODELS_TOKEN: token },
  } };
  mkdirSync(dirname(path), { recursive: true });
  const next = path + ".models-new";
  writeFileSync(next, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  renameSync(next, path);
  console.log("Added models-local to Claude. Reopen the app to connect.");
}

setup().catch(error => { console.error(error.message); process.exitCode = 1; });
