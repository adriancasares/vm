import { basename, dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { describe, discover, hosted, notebookUrl, origin, selectEnvironment, type Project } from "./project.ts";
import { register, stopService, type SessionEvent } from "./daemon.ts";
import { execute, verify } from "./execution.ts";
import { commands, flagsFor, helpLines } from "./help.ts";
import { clean, duration, errorText, eventText, listingLines, outputLines, paint, plural, reviewLines, runProgress, tilde, type Screen } from "./output.ts";
import { prepare, type Options } from "./publish.ts";
import { screenshot } from "./screenshot.ts";
import { isEnvironment, saveEnvironment, userFile } from "./settings.ts";
import { projectRoot, trust, trustedProjects, trustFor, untrust } from "./trust.ts";
import { checkForUpdate } from "./update.ts";
import { version } from "../package.json";

/** An error a script can recognize without reading the sentence. */
export class CommandError extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}

function openInBrowser(url:string) {
  const opener = Bun.which(process.platform === "darwin" ? "open" : "xdg-open");
  if (!opener) return;
  try {
    Bun.spawn([opener,url], { stdin:"ignore", stdout:"ignore", stderr:"ignore" }).unref();
  } catch { /* The link is also printed for headless terminals. */ }
}

function parse(argv:string[]) {
  const removed = argv.find(arg => /^--allow-(edit|run|publish)$/.test(arg));
  if (removed) throw Error(removed + " is no longer needed. votermodels open allows it by default, and --read-only turns it off.");
  return parseArgs({args:argv,allowPositionals:true,options:{
    "read-only":{type:"boolean"}, "dry-run":{type:"boolean"}, "no-open":{type:"boolean"},
    force:{type:"boolean"},json:{type:"boolean"},verify:{type:"boolean"},trust:{type:"boolean"},list:{type:"boolean"},
    env:{type:"string"},target:{type:"string"},mode:{type:"string"},visibility:{type:"string"},
    out:{type:"string"},size:{type:"string"},wait:{type:"string"},browser:{type:"string"},param:{type:"string",multiple:true},
    input:{type:"string",multiple:true},help:{type:"boolean",short:"h"},version:{type:"boolean",short:"v"},
  }});
}
type Flags = ReturnType<typeof parse>["values"];

async function ask(question:string) {
  const reader = createInterface({ input:process.stdin, output:process.stderr });
  try {
    return await new Promise<string>(done => {
      reader.once("close", () => done(""));
      reader.once("SIGINT", () => { process.stderr.write("\n"); process.exit(130); });
      reader.question(question, done);
    });
  } finally { reader.close(); }
}

// Nothing in a project runs until the person has vouched for it once.
async function allowed(project:Project, screen:Screen, once?:boolean) {
  const folder = dirname(project.file);
  if (once || trustFor(folder)) return true;
  const { path, git } = projectRoot(folder), unit = git ? "repository" : "folder";
  if (screen.json || !process.stdin.isTTY || !screen.err.pretty) throw new CommandError("This " + unit + " isn't trusted yet: " + clean(path) + ". " +
    "Its notebooks can run code with access to your files and network. If you trust it, run votermodels trust " + JSON.stringify(clean(path)) + ".", "untrusted");
  const c = paint(screen.err);
  screen.note(["", "  First time using votermodels in " + c.bold(tilde(path)), "",
    "  Notebooks here can run code on your computer, with access to your files", "  and network. Only continue if you trust where this " + unit + " came from.", ""]);
  if (!/^y(es)?$/i.test((await ask("  Trust this " + unit + "? " + c.dim("(y/N)") + " ")).trim())) return false;
  trust(folder);
  return true;
}

async function openNotebooks(entry:string|undefined, v:Flags, screen:Screen) {
  const projects = discover(entry);
  let readOnly = !!v["read-only"];
  if (!readOnly && !await allowed(projects[0],screen,v.trust)) {
    readOnly = true;
    screen.note("  Opening read-only.");
  }
  const c = paint(screen.err);
  let last = "", shown = 0;
  const log = (text:string) => {
    // Autosave fires every few seconds while someone types. Show it once a minute.
    if (text === last && Date.now() - shown < 60_000) return;
    last = text; shown = Date.now();
    screen.note(screen.err.pretty ? "  " + c.dim(new Date().toTimeString().slice(0,5)) + "  " + text : text);
  };
  const result = await register({ entry:resolve(entry ?? "."), canEdit:!readOnly, canRun:!readOnly, canPublish:!readOnly }, message => {
    if (message.event === "ready") {
      const { listing } = message;
      screen.data({ event:"ready", ...listing });
      screen.print(listingLines(listing,screen.out));
      // Agents and scripts get the link. A person expects the page.
      if (screen.together && !v["no-open"] && listing.notebooks.length === 1) openInBrowser(listing.notebooks[0].url);
      if (readOnly && listing.notebooks.some(n => n.edit || n.run || n.publish))
        screen.note((screen.err.pretty ? "  " : "") + "Another terminal still allows browser changes to this notebook. Run votermodels stop to end every preview.");
    } else if (message.event === "pairing") {
      screen.data({ ...message, expiresInSeconds:120 });
      if (!screen.json) showCode(message.code,message.url,screen);
    } else {
      screen.data(message);
      if (!screen.json) log(eventText(message,screen.err));
    }
  });
  if (result === "stopped") {
    screen.data({ event:"stopped" });
    if (!screen.json) screen.note((screen.err.pretty ? "\n  " : "") + "Stopped by votermodels stop.");
  }
}

function showCode(code:string, url:string, screen:Screen) {
  const c = paint(screen.err);
  screen.note(screen.err.pretty ? ["", "  A browser wants to connect to " + c.cyan(url), "",
    "    Pairing code  " + c.bold(code), "", "  " + c.dim("Expires in 2 minutes. Only enter it on " + origin + " if you asked for it."), ""]
    : ["", "Pairing requested for " + url, "Pairing code  " + code,
      "Expires in 2 minutes. Only enter it on " + origin + " if you requested it.", ""]);
}

async function run(project:Project, v:Flags, screen:Screen) {
  if (v.verify && v.target) throw Error("Verification requires the whole notebook.");
  const inputs = Object.fromEntries((v.input ?? []).map(pair => {
    const i = pair.indexOf("=");
    if (i < 1 || i === pair.length-1) throw Error("Expected --input alias=file");
    return [pair.slice(0,i),resolve(pair.slice(i+1))];
  }));
  if (!await allowed(project,screen,v.trust)) throw new CommandError("Nothing ran. This project isn't trusted.", "untrusted");
  const { summary, doc } = describe(project);
  const c = paint(screen.err), started = performance.now();
  if (screen.err.pretty) screen.note(["", "  " + c.bold(clean(summary.title)), "  " + c.dim(basename(project.file) + " · data from " + origin.replace(/^https?:\/\//,"")), ""]);
  else screen.note("Dataset host  " + origin);
  const ids = doc.blocks.flatMap(b => "id" in b ? [b.id] : []);
  const progress = runProgress(screen,ids);
  let checked:number|undefined;
  try {
    const result = await execute(project,{target:v.target,force:v.force,inputs,onProgress:progress.show});
    const { completed, cached } = progress.counts;
    if (v.verify && screen.err.pretty) screen.note(["", "  " + c.dim("Again in a clean folder"), ""]);
    if (v.verify) checked = await verify(project,runProgress(screen,ids).show);
    screen.data(result);
    // The progress lines already listed finished blocks in this terminal.
    const rest = Object.fromEntries(Object.entries(result.outputs).filter(([,o]) => !screen.together || o.status !== "current"));
    if (Object.keys(rest).length) screen.print(outputLines(rest,screen.out));
    if (screen.err.pretty) screen.note(["", "  " + c.green("✓") + " " + [completed && "Ran " + plural(completed,"block"),
      cached && (completed ? "reused " : "Reused ") + plural(cached,"result")].filter(Boolean).join(", ") + c.dim(!completed ? "" : " in " + duration(performance.now() - started)),
      ...(checked === undefined ? [] : ["  " + c.green("✓") + " Verified. " + plural(checked,"result") + " matched a clean run"]), ""]);
    else if (checked !== undefined) screen.note("Verified " + checked + " outputs against a fresh replay");
  } finally { screen.live.stop(); }
}

/** Let the person read first. Resolves false if publishing ended or input closed before Enter. */
async function pressEnter(screen:Screen, signal:AbortSignal) {
  if (!screen.err.pretty || !process.stdin.isTTY) return true;
  const c = paint(screen.err), reader = createInterface({ input:process.stdin });
  process.stderr.write("  Press " + c.bold("Enter") + " to open your browser  " + c.dim("Ctrl+C to cancel"));
  try {
    const pressed = await new Promise<boolean>(done => {
      reader.once("line", () => done(true));
      reader.once("close", () => done(false));
      signal.addEventListener("abort", () => done(false), { once:true });
    });
    // Enter moved the cursor down a line. Replace the question with what follows.
    process.stderr.write((pressed ? "\x1b[1A" : "") + "\r\x1b[2K");
    return pressed;
  } finally { reader.close(); }
}

async function publish(project:Project, v:Flags, screen:Screen) {
  const { target, mode = "presentation", visibility = "private" } = v;
  const c = paint(screen.out);
  // The person chooses the page, contents and audience in the browser. Only a
  // dry run, or a choice made with flags, is worth checking here.
  if (v["dry-run"] || target || v.mode || v.visibility) {
    const {review} = await prepare(project,{target,mode,visibility} as Options);
    if (v["dry-run"]) {
      screen.data(review);
      screen.print(reviewLines(review,origin,screen.out));
      return screen.print(screen.out.pretty ? ["", "  Dry run. Nothing was shared.", ""] : "Dry run. Nothing was shared.");
    }
  }
  const { summary } = describe(project);
  const chosen = [target, v.mode, v.visibility].filter(Boolean).join(" · ");
  const waiting = () => screen.live.start("Waiting for you to publish in the browser", "Ctrl+C to cancel");
  const ended = new AbortController();
  let published:Extract<SessionEvent,{event:"published"}>|undefined;
  let asked = false, opened = false;
  async function invite(url:string) {
    screen.data({ event:"awaiting_review", url, title:summary.title, target, mode, visibility });
    const intro = [(v["no-open"] ? "Open the link below" : "Continue in your browser") + " to choose what to share and who can see it.",
      "Nothing is uploaded until you confirm there."];
    screen.print(screen.out.pretty ? ["", "  " + c.bold("Publish " + clean(summary.title).replace(/\s+/g," ")),
      "  " + c.dim(basename(project.file) + " · " + origin.replace(/^https?:\/\//,"")), "", ...intro.map(text => "  " + text),
      ...(chosen ? ["  " + c.dim("Starting with " + chosen)] : []), ""]
      : ["Publish  " + clean(summary.title).replace(/\s+/g," "), "Publication host  " + origin, ...intro, ...(chosen ? ["Starting with " + chosen] : [])]);
    if (!v["no-open"]) {
      opened = await pressEnter(screen,ended.signal);
      if (ended.signal.aborted) return;
      if (opened) openInBrowser(url);
    }
    asked = true;
    screen.print(screen.out.pretty ? [...(!opened ? [] : ["  " + c.dim("If it didn't open, use this link")]),
      "  " + c.green("➜") + "  " + c.cyan(c.link(url,url)), ""] : url);
    waiting();
  }
  const result = await register({ entry:project.file, canPublish:true }, (message,finish) => {
    if (message.event === "ready") {
      const url = new URL(notebookUrl(message.path) + (target ? "/" + target : ""));
      url.hash = message.fragment;
      url.searchParams.set("review", mode);
      url.searchParams.set("visibility", visibility);
      void invite(url.href);
    } else if (message.event === "pairing") {
      screen.data({ ...message, expiresInSeconds:120 });
      if (!screen.json) {
        showCode(message.code,message.url,screen);
        if (asked) waiting();
      }
    } else if (message.event === "published") {
      published = message;
      ended.abort();
      screen.live.stop();
      // Let the browser hear back before this terminal's access ends.
      setTimeout(finish,500);
    }
  }).finally(() => { ended.abort(); screen.live.stop(); });
  if (result === "stopped" || !published) throw new CommandError("Stopped by votermodels stop. Nothing was published.", "stopped");
  screen.data(published);
  screen.print(screen.out.pretty ? ["  " + c.green("✓") + " Published", "  " + c.green("➜") + "  " + c.cyan(c.link(published.url,published.url)), ""] : "Published  " + published.url);
}

async function picture(project:Project, v:Flags, screen:Screen) {
  if (!screen.json) screen.note((screen.err.pretty ? "  " : "") + "votermodels screenshot is experimental. Its options and output may change.");
  if (screen.err.pretty) screen.live.start("Drawing");
  const result = await screenshot(project,{target:v.target,out:v.out,size:v.size,wait:v.wait,browser:v.browser,params:v.param})
    .finally(() => screen.live.stop());
  if (screen.json) screen.data(result);
  else {
    const c = paint(screen.err);
    for (const line of result.console) screen.note("  " + c.dim(clean(line)));
    for (const line of result.warnings) screen.note("  " + c.yellow("!") + " " + clean(line));
    if (result.error) screen.note(errorText(result.target + " failed. No picture was saved.\n" + result.error,screen.err));
    else screen.print(screen.out.pretty ? "  " + paint(screen.out).green("✓") + " Saved " + result.image : result.image!);
  }
  if (result.error) process.exitCode = 1;
}

function config([action,key,value,...extra]:string[], screen:Screen) {
  const usage = "Use votermodels config, votermodels config set env local, or votermodels config unset env.";
  if (action !== undefined) {
    if (!["set","unset"].includes(action) || key !== "env" || extra.length || (action === "unset") !== (value === undefined)) throw Error(usage);
    if (value !== undefined && !isEnvironment(value)) throw Error("env can be local or production.");
    saveEnvironment(value as "local"|"production"|undefined);
  }
  const source = selectEnvironment();
  const env = origin.startsWith("http://localhost") ? "local" : "production";
  const from = { config:"from " + userFile("config.toml"), MODELS_ORIGIN:"from MODELS_ORIGIN, which overrides your config", default:"default", "--env":"" }[source];
  screen.data({ env:{ value:env, origin, source }, file:userFile("config.toml") });
  const c = paint(screen.out);
  screen.print(screen.out.pretty ? "  " + c.bold("env") + "  " + env + "  " + c.dim(origin + " · " + from) : "env  " + env + "  " + origin + "  (" + from + ")");
}

async function stop(screen:Screen) {
  const status = await stopService();
  screen.data({ status });
  const c = paint(screen.out), text = status === "idle" ? "No previews are running." : status === "stopped" ? "Stopped all previews."
    : "Stopped all previews. The service wasn't answering, so it was forced to close.";
  screen.print(screen.out.pretty ? "  " + (status === "idle" ? c.dim("○") : c.green("✓")) + " " + text : text);
}

function manageTrust(op:string, folder:string, v:Flags, screen:Screen) {
  const c = paint(screen.out), mark = screen.out.pretty ? "  " + c.green("✓") + " " : "";
  if (v.list) {
    const projects = trustedProjects();
    screen.data({ projects });
    return screen.print(projects.length ? projects.map(p => (screen.out.pretty ? "  " : "") + (screen.out.pretty ? tilde(p.path) : clean(p.path))) : (screen.out.pretty ? "  " : "") + "No trusted projects yet.");
  }
  if (op === "trust") {
    const path = trust(folder);
    screen.data({ path, trusted:true });
    return screen.print(mark + "Trusted " + clean(path));
  }
  const { path, removed } = untrust(folder);
  screen.data({ path, trusted:false, removed });
  screen.print(removed ? mark + "No longer trusted: " + clean(path) + "\n" + (screen.out.pretty ? "  " : "") + "Previews already open keep their access until you run votermodels stop."
    : (screen.out.pretty ? "  " : "") + clean(path) + " wasn't trusted.");
}

export async function command(argv:string[], screen:Screen) {
  let parsed;
  try { parsed = parse(argv); }
  catch (error) { throw Error((error as Error).message.split(". To specify")[0].replace(/\.$/, "") + ". Run votermodels --help for usage."); }
  const {positionals:[op,...args],values:v} = parsed;
  const arg = args[0];
  if (v.version || op === "version") return console.log(version);
  const topic = op === "help" ? arg : op;
  // Names used up to version 0.0.3, and still shown by older copies of the site.
  const renamed = { dev:"open", preview:"screenshot" }[topic ?? ""];
  if (renamed) throw Error("votermodels " + topic + " is now votermodels " + renamed + ".");
  if (topic !== undefined && !Object.hasOwn(commands,topic)) throw Error("Unknown command " + clean(topic) + ". Run votermodels --help for usage.");
  if (v.help || op === "help" || !op) return console.log(helpLines(version,screen.out,topic).join("\n"));
  if (args.length > 1 && op !== "config") throw Error("votermodels " + op + " takes one path. Run votermodels " + op + " --help for usage.");
  const accepted = flagsFor(op), unused = Object.keys(v).find(key => !accepted.includes(key));
  if (unused) throw Error("votermodels " + op + " doesn't accept --" + unused + ". Run votermodels " + op + " --help for usage.");
  if (op === "config") return config(args,screen);
  if (op === "stop") {
    if (arg) throw Error("votermodels stop ends every preview and takes no path.");
    return stop(screen);
  }
  if (op === "trust" || op === "untrust") return manageTrust(op,arg ?? ".",v,screen);
  selectEnvironment(v.env);
  // Only released builds check. Running from source always uses the checkout.
  // Settings and stop never wait for the site or refuse an old version.
  if (Bun.main.startsWith("/$bunfs/")) {
    const exitCode = await checkForUpdate({ version, url:hosted + "/cli.json", argv, json:screen.json })
      .catch(error => { throw new CommandError(error.message,"unsupported"); });
    if (exitCode !== undefined) process.exit(exitCode);
  }
  if (op === "open") return openNotebooks(arg,v,screen);
  const projects = discover(arg);
  if (projects.length !== 1) throw Error("Choose one notebook to " + op + ": " + projects.map(p => basename(p.file)).join(", "));
  return (op === "run" ? run : op === "publish" ? publish : picture)(projects[0],v,screen);
}
