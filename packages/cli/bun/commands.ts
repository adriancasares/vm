import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { discover, hosted, notebookUrl, origin, selectEnvironment } from "./project.ts";
import { register } from "./daemon.ts";
import { execute, verify } from "./execution.ts";
import { prepare, type Options } from "./publish.ts";
import { screenshot } from "./screenshot.ts";
import { checkForUpdate } from "./update.ts";
import { version } from "../package.json";

const usage = `votermodels dev [directory|file.notebook.md] [--allow-edit] [--allow-run] [--allow-publish]
votermodels run [file.notebook.md] [--input alias=file] [--target block] [--force] [--verify] [--json]
votermodels publish [file.notebook.md] [--target block] [--mode presentation|full|reproducible]
  [--visibility unlisted|private|public] [--dry-run] [--json]
votermodels preview [file.notebook.md] [--target artifact] [--out file.png] [--size 900x700]
  [--param name=value] [--wait seconds] [--browser webkit|chrome] [--json]
  Experimental. Save a picture of an artifact with your latest local results.
votermodels --version

All commands accept --env local or --env production (default).
An explicit --env overrides MODELS_ORIGIN. There is no staging host.
Only run trusted code. Dev is read-only unless you explicitly enable local actions.
Publish opens a browser review and waits for you to confirm there. Ctrl+C disconnects.`;

function openReview(url:string) {
  const opener = Bun.which(process.platform === "darwin" ? "open" : "xdg-open");
  if (!opener) return;
  try {
    Bun.spawn([opener,url], { stdin:"ignore", stdout:"ignore", stderr:"ignore" }).unref();
  } catch { /* The link is also printed for headless terminals. */ }
}

function parse(argv:string[]) {
  return parseArgs({args:argv,allowPositionals:true,options:{
    "allow-edit":{type:"boolean"}, "allow-run":{type:"boolean"}, "allow-publish":{type:"boolean"}, "dry-run":{type:"boolean"},
    force:{type:"boolean"},json:{type:"boolean"},verify:{type:"boolean"},
    env:{type:"string"},target:{type:"string"},mode:{type:"string"},visibility:{type:"string"},
    out:{type:"string"},size:{type:"string"},wait:{type:"string"},browser:{type:"string"},param:{type:"string",multiple:true},
    input:{type:"string",multiple:true},help:{type:"boolean",short:"h"},version:{type:"boolean",short:"v"},
  }});
}

export async function command(argv:string[]) {
  let parsed;
  try { parsed = parse(argv); }
  catch (error) { throw Error((error as Error).message.split(". ")[0] + ". Run votermodels --help for usage."); }
  const {positionals:[op,arg,...extra],values:v} = parsed;
  if (v.version || op === "version") return console.log(version);
  if (v.help || op === "help" || !op) return console.log(usage);
  const flags: Record<string,string[]> = {
    dev:["allow-edit","allow-run","allow-publish"],
    run:["input","target","force","verify","json"],
    publish:["target","mode","visibility","dry-run","json"],
    preview:["target","out","size","param","wait","browser","json"],
  };
  if (!Object.hasOwn(flags,op)) throw Error("Unknown command " + op + ". Run votermodels --help for usage.");
  if (extra.length) throw Error("votermodels " + op + " takes one path. Run votermodels --help for usage.");
  const unused = Object.keys(v).find(key => key !== "env" && !flags[op].includes(key));
  if (unused) throw Error("votermodels " + op + " doesn't accept --" + unused + ". Run votermodels --help for usage.");
  selectEnvironment(v.env);
  // Only released builds check. Running from source always uses the checkout.
  if (Bun.main.startsWith("/$bunfs/")) {
    const exitCode = await checkForUpdate({ version, url: hosted + "/cli.json", argv, json: v.json });
    if (exitCode !== undefined) process.exit(exitCode);
  }
  if (op === "dev") {
    return register({ entry:resolve(arg ?? "."), canEdit:v["allow-edit"], canRun:v["allow-run"], canPublish:v["allow-publish"] },
      report => console.log(report));
  }
  const projects = discover(arg);
  if (projects.length !== 1) throw Error("Choose one notebook to " + op + ": " + projects.map(p => basename(p.file)).join(", "));
  const project = projects[0];
  const log = (line:string) => { if (!v.json) console.log(line); };
  if (op === "preview") {
    if (!v.json) console.error("votermodels preview is experimental. Its options and output may change.");
    const result = await screenshot(project,{target:v.target,out:v.out,size:v.size,wait:v.wait,browser:v.browser,params:v.param});
    if (v.json) console.log(JSON.stringify(result));
    else {
      for (const line of result.console) console.error("  " + line);
      for (const line of result.warnings) console.error("  ! " + line);
      if (result.error) console.error(result.target + " failed. No picture was saved.\n" + result.error);
      else console.log(result.image);
    }
    if (result.error) process.exitCode = 1;
    return;
  }
  log((op === "run" ? "Dataset host  " : "Publication host  ") + origin);
  if (op === "run") {
    if (v.verify && v.target) throw Error("Verification requires the whole notebook.");
    const inputs = Object.fromEntries((v.input ?? []).map(pair => {
      const i = pair.indexOf("=");
      if (i < 1 || i === pair.length-1) throw Error("Expected --input alias=file");
      return [pair.slice(0,i),resolve(pair.slice(i+1))];
    }));
    const result = await execute(project,{target:v.target,force:v.force,inputs,onProgress:log});
    if (v.verify) await verify(project,log);
    if (v.json) console.log(JSON.stringify(result));
    else for (const [name,output] of Object.entries(result.outputs)) {
      const count = output.rows == null ? "" : " · " + output.rows + " rows";
      log(name + "  " + output.status + count + (output.cached ? " · cached" : ""));
    }
    return;
  }
  const options = {target:v.target,mode:v.mode,visibility:v.visibility} as Options;
  const {review} = await prepare(project,options);
  log(review.kind + " · " + review.title + " · " + review.mode + " · " + review.visibility);
  for (const [path,code] of Object.entries(review.source.files)) log("  + " + path + "  " + Buffer.byteLength(code) + " bytes");
  for (const table of review.tables) log("  + " + table.name + ".arrow  " + table.bytes + " bytes");
  for (const item of review.excluded) log("  - " + item);
  for (const warning of review.warnings) log("  ! " + warning);
  log("Arrow upload " + review.totalBytes + " bytes.");
  if (v["dry-run"]) {
    if (v.json) console.log(JSON.stringify(review));
    return;
  }
  return register({ entry:project.file, canPublish:true }, (_,path,fragment) => {
    const url = new URL(notebookUrl(path) + (v.target ? "/" + v.target : ""));
    url.hash = fragment;
    url.searchParams.set("review", review.mode);
    url.searchParams.set("visibility", review.visibility);
    console.log(v.json ? JSON.stringify({review,url:url.href}) : "Review in your browser. Press Ctrl+C to stop.\n" + url.href);
    openReview(url.href);
  });
}
