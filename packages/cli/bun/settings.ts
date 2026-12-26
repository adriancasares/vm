import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { message } from "./runner/plan.ts";

// Personal settings never live in a project. A downloaded notebook must not
// be able to choose its own host or mark itself as trusted.
// Bun's homedir() keeps the value from startup, so read HOME for tests that change it.
export const homeFolder = () => process.env.HOME || homedir();
export const userFile = (name: string) => join(homeFolder(), ".models", name);

export function readUser(name: string) {
  const file = userFile(name);
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

export function writeUser(name: string, text: string) {
  const file = userFile(name);
  mkdirSync(join(homeFolder(), ".models"), { recursive: true, mode: 0o700 });
  const temp = file + "." + crypto.randomUUID();
  writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
  renameSync(temp, file);
}

const config = "config.toml";
export type Environment = "local" | "production";
export const isEnvironment = (value: unknown): value is Environment => value === "local" || value === "production";

function parse(text: string): Environment | undefined {
  let env: unknown;
  try { env = (Bun.TOML.parse(text) as { env?: unknown }).env; }
  catch (error) { throw Error("Can't read " + userFile(config) + ". " + message(error)); }
  if (env !== undefined && !isEnvironment(env)) throw Error("Set env to \"local\" or \"production\" in " + userFile(config) + ".");
  return env;
}

export const savedEnvironment = () => parse(readUser(config) ?? "");

/** Change only the env line, keeping anything else the person wrote. */
export function saveEnvironment(env?: Environment) {
  const rest = (readUser(config) ?? "").replace(/^[ \t]*env[ \t]*=.*(\n|$)/gm, "");
  const next = (env ? "env = " + JSON.stringify(env) + "\n" : "") + rest;
  parse(next);
  writeUser(config, next);
}
