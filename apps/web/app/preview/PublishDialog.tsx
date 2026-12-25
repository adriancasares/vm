import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Globe, Link2, LockKeyhole, Upload, X } from "lucide";
import type { CliReview } from "@models/protocol";
import { parseNotebook } from "@models/notebook";
import { viewerPath } from "../lib/urls";
import { Icon } from "../notebook/Icon";
import { CopyLink, ReleaseLinks, releaseIcons } from "../notebook/ReleaseLinks";
import { notebookItems } from "../notebook/targets";
import { destinations, publish, review, type Destination, type Resource } from "./client";
import { inventory, type Reviewed } from "./inventory";
import { ReviewContents } from "./ReviewContents";
import "./publish.css";

type Mode = CliReview["mode"];
type Visibility = CliReview["visibility"];
type Kind = CliReview["kind"];
type Step = "Opening view" | "Access" | "Review";
const steps: Step[] = ["Opening view", "Access", "Review"];
const resultsOnly = {
  notebook: "Notes, visualizations, their source and data, and final tables. No SQL or Python.",
  artifact: "Just this visualization, its source code and the data it uses.",
  dataset: "Just this table, including every row and column.",
};
const audience = {
  private: { icon: LockKeyhole, label: "Private", note: "Only you can open this page.", action: "Publish privately" },
  unlisted: { icon: Link2, label: "Unlisted", note: "Anyone with the link can view this page and download its files and data.", action: "Publish unlisted" },
  public: { icon: Globe, label: "Public", note: "Anyone can find this page and download its files and data.", action: "Publish publicly" },
};
const labels = { notebook: "Notebook", artifact: "Interactive visualization", dataset: "Dataset" };

function opening(kind: Kind, name?: string) {
  if (kind === "notebook") return "Opens on the notebook";
  return "Opens on " + (kind === "artifact" ? "the visualization" : "the dataset") + (name ? " “" + name + "”" : "");
}

function accessLabel(mode: Mode) {
  return mode === "presentation" ? "Results only" : "Full notebook";
}

function pageDescription(page: Destination, target?: string) {
  const verified = page.mode === "reproducible" || page.manifest?.verified;
  const description = page.kind === "notebook"
    ? page.mode === "presentation" ? "Contains a notebook preview" : "Contains the full notebook"
    : opening(page.kind, target) + " · " + accessLabel(page.mode);
  return verified ? description + " · Verified locally" : description;
}

function VisibilityBadge({ visibility }: { visibility: Visibility }) {
  const access = audience[visibility];
  return <span className="pub-badge" data-access={visibility}><Icon shape={access.icon} />{access.label}</span>;
}

type Target = { path: string; kind: Kind; name: string };
function defaultTitle(title: string, target: Target) {
  return target.kind === "notebook" ? title : title + " · " + target.name;
}

type Result = Awaited<ReturnType<typeof publish>> & { plan: CliReview };

function Success({ result }: { result: Result }) {
  const { plan, receipt, saved } = result;
  const { title, kind, visibility, source } = plan;
  const path = viewerPath({ title, id: receipt.id });
  const items = kind === "notebook"
    ? notebookItems(parseNotebook(source.files[source.entry]), plan.tables.map(t => t.name)) : [];
  return <div className="pub-success">
    <span className="pub-seal"><Icon shape={Check} /></span>
    <h2 tabIndex={-1}>Your page is live.</h2>
    <p>{audience[visibility].note}</p>
    <div className="pub-link">
      <div><strong>{title}</strong><small>{location.origin}{path}</small></div>
      <CopyLink path={path} label={"page " + title} />
    </div>
    <a className="pub-action" href={path} target="_blank" rel="noopener">View page <Icon shape={ArrowRight} /></a>
    {!!items.length && <details className="pub-list"><summary>Share individual results ({items.length})</summary>
      <ReleaseLinks release={{ id: receipt.id, kind, title }} items={items} />
    </details>}
    {!saved && <p role="alert">Published successfully, but the CLI couldn’t save this destination in models.toml. Keep the page link.</p>}
  </div>;
}

export function PublishDialog({ initialPath, project, resources, title, account, accountName, query, close }: {
  initialPath: string; project: string; resources: Resource[]; title: string;
  account?: string; accountName?: string; query: URLSearchParams; close: () => void;
}) {
  const targets: Target[] = [{ path: project, kind: "notebook", name: title }];
  for (const r of resources) {
    if (r.mode === "preview") targets.push({ path: project + "/" + r.id, kind: "artifact", name: r.id });
    if (r.mode === "table") {
      const names = r.names ?? r.outputs.map(o => o.name);
      for (const name of names.length > 1 ? names : [r.id])
        targets.push({ path: project + "/" + name, kind: "dataset", name });
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("Opening view");
  const [backwards, setBackwards] = useState(false);
  const [list, setList] = useState<Destination[]>();
  const [base, setBase] = useState<Destination>();
  const [path, setPath] = useState(initialPath);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<Mode>("full");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [value, setValue] = useState<Reviewed>();
  const [result, setResult] = useState<Result>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const target = targets.find(t => t.path === path);
  const access = audience[visibility];
  const fullMode = query.get("review") === "reproducible" ? "reproducible" : "full";
  const cell = project !== initialPath;
  const busy = !!progress;
  const index = steps.indexOf(step);

  function go(next: Step) {
    setBackwards(steps.indexOf(next) < index);
    setStep(next);
    setError("");
    setValue(undefined);
  }

  function choose(next: Target, existing?: Destination) {
    const requested = query.get("review");
    const visibility = query.get("visibility");
    setBase(existing);
    setPath(next.path);
    setName(existing?.title ?? defaultTitle(title, next));
    // The CLI may have explicitly scoped a review. Otherwise new pages
    // default to full access, and updates keep the last published scope.
    setMode((existing?.mode ?? requested) === "presentation" ? "presentation" : fullMode);
    setVisibility(existing?.visibility ?? (visibility === "public" || visibility === "unlisted" ? visibility : "private"));
    go("Access");
  }

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(() => {
    body.current!.scrollTop = 0;
    body.current!.querySelector("h2")?.focus({ preventScroll: true });
  }, [step, result, list]);

  // Keep the modal centered as content loads, including rapid transitions
  // from Access through a pending local review to the finished file list.
  const lastHeight = useRef<number>(0);
  useLayoutEffect(() => {
    const node = dialog.current!;
    const height = node.offsetHeight;
    const from = lastHeight.current;
    lastHeight.current = height;
    if (!from || from === height || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = node.animate([{ height: from + "px" }, { height: height + "px" }],
      { duration: 230, easing: "cubic-bezier(.2,.75,.25,1)" });
    return () => {
      lastHeight.current = node.offsetHeight;
      animation.cancel();
    };
  }, [step, list, value, result, error, path]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const all = account ? await destinations(project, account, signal) : [];
      if (signal.aborted) return;
      const matches = cell ? all.filter(item => item.path === initialPath) : all;
      setList(matches);
      const initial = targets.find(t => t.path === initialPath);
      if (cell && initial && !matches.length) choose(initial);
    }
    load().catch(e => {
      if (!signal.aborted) setError(e instanceof TypeError
        ? "Couldn’t check your pages. Check your connection and restart models dev or models publish with the latest CLI."
        : e.message);
    });
    return () => controller.abort();
  }, [account, project, initialPath, retry]);

  useEffect(() => {
    if (step !== "Review") return;
    const controller = new AbortController();
    async function prepare() {
      const plan = await review(path, { mode, visibility }, controller.signal);
      if (plan.kind !== target?.kind) throw Error("This output changed. Reopen Publish to choose the current result.");
      const files = await inventory(plan, base?.manifest);
      if (!controller.signal.aborted) setValue({ ...files, plan: { ...plan, title: name.trim() } });
    }
    prepare().catch(e => {
      if (!controller.signal.aborted) setError(e.message === "Choose full or reproducible for an entire notebook."
        ? "Restart models dev with the updated CLI to include a full notebook behind a result." : e.message);
    });
    return () => controller.abort();
  }, [step, path, mode, visibility, name, base, target?.kind]);

  async function submit() {
    if (!account || !value || busy || result || error) return;
    try {
      const response = await publish(account, path, value.plan, base, setProgress);
      setResult({ ...response, plan: value.plan });
    } catch (e) {
      setError((e as Error).message);
      setValue(undefined);
    } finally { setProgress(""); }
  }

  function restart() {
    setList(undefined);
    go("Opening view");
    setRetry(n => n + 1);
  }

  const options = cell ? targets.filter(t => t.path === initialPath)
    : [...targets.filter(t => t.kind !== "dataset"), ...targets.filter(t => t.kind === "dataset")];
  const hasPages = !!list?.length;
  return <dialog className="pub" ref={dialog} aria-label="Publish to Models" data-review={step === "Review" && !result || undefined}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header>
      <span><Icon shape={Upload} />{result ? "Published" : step === "Review" ? "Review page" : "Publish to Models"}</span>
      {accountName && <small>{accountName}</small>}
      <button type="button" className="pub-icon" aria-label="Close" disabled={busy} onClick={close}><Icon shape={X} /></button>
    </header>
    {!result && <div className="pub-steps" role="progressbar" aria-label="Publishing progress"
      aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-valuetext={step}>
      {steps.map((s, i) => <span key={s} data-active={i <= index || undefined} />)}
    </div>}
    <div ref={body} className="pub-body">
      <section key={result ? "success" : step} data-back={backwards || undefined}>
        {result ? <Success result={result} /> : step === "Opening view" ? <>
          <h2 tabIndex={-1}>{!list ? "Your pages" : "Where should this page open?"}</h2>
          {!list && !error && <p role="status">Checking your pages…</p>}
          {list && <>
            <p>Choose what visitors see first. You’ll decide what they can access next.</p>
            {hasPages && <>
              <h3>Update an existing page</h3>
              <div className="pub-choices">
                {list.map(item => {
                  const t = targets.find(t => t.path === item.path && t.kind === item.kind);
                  return <button key={item.id} className="pub-page" type="button" disabled={!t} onClick={() => t && choose(t, item)}>
                    <strong>{item.title}</strong>
                    <VisibilityBadge visibility={item.visibility} />
                    <span>{pageDescription(item, t?.name)}{!t && " · Local result unavailable"}</span>
                    <small>{location.origin}{viewerPath(item)}</small>
                  </button>;
                })}
              </div>
              <h3>Create a new page</h3>
            </>}
            <div className="pub-choices">
              {options.map(t => <button key={t.path} className={t.kind === "notebook" ? "pub-whole" : "pub-result"} type="button" onClick={() => choose(t)}>
                <span className="pub-symbol"><Icon shape={releaseIcons[t.kind]} /></span>
                <span><strong>{t.kind === "notebook" ? "Notebook" : t.name}</strong>
                  <small>{t.kind === "notebook" ? title : labels[t.kind]}</small></span>
                <Icon shape={ChevronRight} />
              </button>)}
            </div>
            {!options.length && <p role="alert">This result is unavailable. Run its inputs and try again.</p>}
          </>}
        </> : step === "Access" ? <>
          <h2 tabIndex={-1}>What can visitors access?</h2>
          {target && <p className="pub-opening"><Icon shape={releaseIcons[target.kind]} />{opening(target.kind, target.name)}</p>}
          <div className="pub-fields">
            <fieldset aria-label="Visitor access" className="pub-access">
              <label className="pub-mode">
                <input type="radio" name="include" checked={mode !== "presentation"} onChange={() => setMode(fullMode)} />
                <span><strong>Full notebook</strong><em>Recommended</em>
                  <small>Visitors can use all the code, inputs and calculation steps to build on your work.</small>
                </span>
              </label>
              <label className="pub-mode">
                <input type="radio" name="include" checked={mode === "presentation"} onChange={() => setMode("presentation")} />
                <span><strong>Results only</strong><small>{target && resultsOnly[target.kind]}</small></span>
              </label>
            </fieldset>
            <label>Page title<input value={name} onChange={e => setName(e.target.value)} maxLength={200} /></label>
            <fieldset><legend>Visibility</legend>
              <div className="pub-segments">{(Object.keys(audience) as Visibility[]).map(v =>
                <label key={v}><input type="radio" name="visibility" checked={visibility === v} onChange={() => setVisibility(v)} />
                  <Icon shape={audience[v].icon} />{audience[v].label}</label>)}</div>
              <p>{access.note}</p>
            </fieldset>
          </div>
        </> : <>
          <div className="pub-summary">
            <div><h2 tabIndex={-1}>{name.trim()}</h2><VisibilityBadge visibility={visibility} /></div>
            {target && <span>{opening(target.kind, target.name)}</span>}
            <span className="pub-scope">
              <b>{mode === "presentation" ? "Results only" : "Includes the full notebook"}</b>
              {value?.plan.verified && <em><Icon shape={Check} />Verified locally</em>}
            </span>
            {base && <a className="pub-url" href={viewerPath(base)} target="_blank" rel="noopener">{location.origin}{viewerPath(base)}</a>}
            {base && accessLabel(base.mode) !== accessLabel(mode) &&
              <p><b>Access changes from {accessLabel(base.mode).toLowerCase()} to {accessLabel(mode).toLowerCase()}.</b></p>}
            <p>{base && base.visibility !== visibility && <b>{audience[base.visibility].label} → {access.label}. </b>}{access.note}</p>
          </div>
          {!error && !value && <p role="status">Preparing your local preview…</p>}
          {value && <ReviewContents value={value} updating={!!base} comparable={!!base?.manifest} />}
        </>}
        {error && <div className="pub-error" role="alert"><Icon shape={CircleAlert} /><span>{error}</span>
          <button type="button" onClick={restart}>Start over</button></div>}
        {!account && <p className="pub-hint">Close this dialog and sign in to publish. You can review files locally first.</p>}
      </section>
    </div>
    {!result && <footer>
      {step !== "Opening view" && <button type="button" className="pub-back" disabled={busy}
        onClick={() => go(step === "Review" ? "Access" : "Opening view")}><Icon shape={ArrowLeft} />Back</button>}
      <small role="status">{progress || (step === "Opening view" ? "Files stay on this computer until you publish." : "")}</small>
      {step === "Access" && <button type="button" className="pub-action" disabled={!name.trim() || name.trim().length > 200 || !target}
        onClick={() => go("Review")}>Review <Icon shape={ArrowRight} /></button>}
      {step === "Review" && <button type="button" className="pub-action" disabled={!account || busy || !value || !!error}
        onClick={submit}>{busy ? "Publishing…" : access.action}</button>}
    </footer>}
  </dialog>;
}
