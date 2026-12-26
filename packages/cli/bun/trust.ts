import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { homeFolder, readUser, userFile, writeUser } from "./settings.ts";

export interface Trusted { path: string; trustedAt: string }
const store = "trusted.json";

const within = (path: string, folder: string) => path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
/** The home folder or one above it. Too broad to vouch for what's inside. */
function broad(path: string) {
  const home = realpathSync(homeFolder());
  return path === home || within(home, path);
}

// A linked worktree shares its main repository's trust. A download could ship
// a .git file that points anywhere, so accept it only when the repository's own
// records list this worktree.
function mainRepository(link: string) {
  try {
    const target = /^gitdir: (.+)$/m.exec(readFileSync(link, "utf8"))![1];
    const record = realpathSync(resolve(dirname(link), target));
    const common = realpathSync(resolve(record, readFileSync(join(record, "commondir"), "utf8").trim()));
    const listed = resolve(record, readFileSync(join(record, "gitdir"), "utf8").trim());
    if (dirname(record) !== join(common, "worktrees") || realpathSync(listed) !== realpathSync(link)) return;
    return basename(common) === ".git" ? dirname(common) : common;
  } catch { /* A submodule or a broken link is its own project. */ }
}

/** What a trust decision covers: the Git repository, or this folder outside Git. */
export function projectRoot(folder: string) {
  const start = realpathSync(folder);
  for (let at = start; !broad(at); at = dirname(at)) {
    const git = join(at, ".git");
    const stat = lstatSync(git, { throwIfNoEntry: false });
    if (stat?.isDirectory()) return { path: at, git: true };
    if (stat?.isFile()) return { path: mainRepository(git) ?? at, git: true };
    if (at === dirname(at)) break;
  }
  return { path: start, git: false };
}

export function trustedProjects(): Trusted[] {
  const text = readUser(store);
  if (!text) return [];
  try {
    const { projects } = JSON.parse(text) as { projects: Trusted[] };
    if (projects.every(p => typeof p.path === "string")) return projects;
  } catch { /* Reported below. */ }
  throw Error("Can't read " + userFile(store) + ". Fix or delete it, then trust your projects again.");
}

const save = (projects: Trusted[]) => writeUser(store, JSON.stringify({ projects }, null, 2) + "\n");

/** The saved decision covering this folder, if there is one. */
export function trustFor(folder: string) {
  const { path, git } = projectRoot(folder);
  // A repository inside a trusted folder still needs its own decision.
  return trustedProjects().find(p => p.path === path || (!git && !broad(p.path) && within(path, p.path)));
}

export function trust(folder: string) {
  const { path } = projectRoot(folder);
  if (!trustFor(folder)) save([...trustedProjects(), { path, trustedAt: new Date().toISOString() }]);
  return path;
}

export function untrust(folder: string) {
  // A project may have been deleted since it was trusted.
  const path = existsSync(folder) ? projectRoot(folder).path : resolve(folder);
  const projects = trustedProjects();
  const rest = projects.filter(p => p.path !== path);
  if (rest.length === projects.length) {
    const parent = existsSync(folder) && trustFor(folder);
    if (parent) throw Error(path + " is trusted through " + parent.path + ". Run votermodels untrust " + parent.path + " to remove both.");
    return { path, removed: false };
  }
  save(rest);
  return { path, removed: true };
}
