import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { userFile } from "./settings.ts";
import { projectRoot, trust, trustedProjects, trustFor, untrust } from "./trust.ts";

const original = process.env.HOME;
let home: string;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "models-trust-")));
  process.env.HOME = home;
  // Never write to the real settings if this override stops working.
  if (!userFile("x").startsWith(home)) throw Error("Expected an isolated home folder.");
});
afterEach(() => {
  process.env.HOME = original;
  rmSync(home, { recursive: true, force: true });
});
const folder = (...parts: string[]) => {
  const path = join(home, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
};
const git = (cwd: string, ...args: string[]) => {
  const { exitCode, stderr } = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd });
  if (exitCode) throw Error(stderr.toString());
};

test("a repository's trust covers its folders and real worktrees, and nothing that only claims to be one", () => {
  const repo = folder("repo"), inner = folder("repo", "a", "b");
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  expect(trustFor(inner)).toBeUndefined();
  expect(trust(inner)).toBe(repo);
  trust(repo);
  expect(trustedProjects()).toHaveLength(1);
  expect(trustFor(join(home, "tree"))?.path).toBe(repo);

  // A download inside the trusted repository that is its own repository.
  git(folder("repo", "download"), "init", "-q");
  expect(trustFor(join(repo, "download"))).toBeUndefined();
  // Points at the real worktree record, which lists another folder.
  const fake = folder("fake");
  writeFileSync(join(fake, ".git"), "gitdir: " + join(repo, ".git", "worktrees", "tree") + "\n");
  expect(trustFor(fake)).toBeUndefined();
  // Brings its own record that names the trusted repository.
  const record = folder("fake", "record");
  writeFileSync(join(fake, ".git"), "gitdir: record\n");
  writeFileSync(join(record, "gitdir"), join(fake, ".git") + "\n");
  writeFileSync(join(record, "commondir"), join(repo, ".git") + "\n");
  expect(projectRoot(fake).path).toBe(fake);
  expect(trustFor(fake)).toBeUndefined();

  expect(untrust(join(home, "tree"))).toEqual({ path: repo, removed: true });
  expect(trustFor(inner)).toBeUndefined();
});

test("outside Git trust covers subfolders, except from the home folder", () => {
  const work = folder("work"), inner = folder("work", "study");
  trust(work);
  expect(trustFor(inner)?.path).toBe(work);
  expect(trustFor(folder("workshop"))).toBeUndefined();
  expect(() => untrust(inner)).toThrow("trusted through " + work);
  rmSync(work, { recursive: true });
  expect(untrust(work).removed).toBe(true);
  // Dotfiles kept in Git shouldn't make everything one project.
  mkdirSync(join(home, ".git"));
  trust(home);
  expect(trustFor(home)?.path).toBe(home);
  expect(trustFor(folder("elsewhere"))).toBeUndefined();
});

test("an unreadable trust file is reported instead of trusting or forgetting anything", () => {
  trust(folder("work"));
  writeFileSync(join(home, ".models", "trusted.json"), "{");
  expect(() => trustFor(home)).toThrow("Can't read");
  expect(() => trust(home)).toThrow("Can't read");
});
