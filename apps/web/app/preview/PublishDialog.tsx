import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Globe, Link2, LockKeyhole, Plus, Upload, X } from "lucide";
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
type Step = "Destination" | "Settings" | "Review";
const steps: Step[] = ["Destination", "Settings", "Review"];
const modes = {
  presentation: ["Presentation", "Notes, views, their data and final tables."],
  full: ["Full notebook", "All code, inputs and intermediate tables."],
  reproducible: ["Reproducible", "Full notebook with a verified replay."],
};
const audience = {
  private: { icon: LockKeyhole, label: "Private", note: "Only you can open this publication." },
  unlisted: { icon: Link2, label: "Unlisted", note: "Anyone with the link can view and download the included files and data." },
  public: { icon: Globe, label: "Public", note: "Anyone can find this publication and download the included files and data." },
};
const labels = { notebook: "Notebook", artifact: "Artifact", dataset: "Dataset" };
type Target = { path: string; kind: Kind; name: string };
type Result = Awaited<ReturnType<typeof publish>> & { plan: CliReview };

function Success({ result }: { result: Result }) {
  const { plan, receipt, saved } = result;
  const { title, kind, visibility, source } = plan;
  const path = viewerPath({ title, id: receipt.id });
  const items = kind === "notebook"
    ? notebookItems(parseNotebook(source.files[source.entry]), plan.tables.map(t => t.name)) : [];
  return <div className="pub-success">
    <span className="pub-seal"><Icon shape={Check} /></span>
    <h2 tabIndex={-1}>Version {receipt.version} is ready.</h2>
    <p>{audience[visibility].note}</p>
    <div className="pub-link">
      <div><strong>{title}</strong><small>{path}</small></div>
      <CopyLink path={path} label={labels[kind].toLowerCase() + " " + title} />
    </div>
    <a className="pub-action" href={path} target="_blank" rel="noopener">View publication <Icon shape={ArrowRight} /></a>
    {!!items.length && <details className="pub-list"><summary>Share individual results ({items.length})</summary>
      <ReleaseLinks release={{ id: receipt.id, kind, title }} items={items} />
    </details>}
    {!saved && <p role="alert">Published successfully, but the CLI couldn’t save this destination in models.toml. Keep the publication link.</p>}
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
      for (const name of r.outputs.length > 1 ? r.outputs.map(o => o.name) : [r.id])
        targets.push({ path: project + "/" + name, kind: "dataset", name });
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("Destination");
  const [backwards, setBackwards] = useState(false);
  const [list, setList] = useState<Destination[]>();
  const [base, setBase] = useState<Destination>();
  const [path, setPath] = useState(initialPath);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<Mode>("presentation");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [value, setValue] = useState<Reviewed>();
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<Result>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const target = targets.find(t => t.path === path);
  const access = audience[visibility];
  const cell = project !== initialPath;
  const busy = !!progress;
  const index = steps.indexOf(step);

  function go(next: Step) {
    setBackwards(steps.indexOf(next) < index);
    setStep(next);
    setError("");
    setConfirmed(false);
    setValue(undefined);
  }

  function choose(next: Target, existing?: Destination) {
    const requested = query.get("review");
    const visibility = query.get("visibility");
    setBase(existing);
    setPath(next.path);
    setName(existing?.title ?? (next.kind === "notebook" ? title : title + " · " + next.name));
    setMode(next.kind === "notebook" ? existing?.mode ?? (requested === "full" || requested === "reproducible" ? requested : "presentation") : "presentation");
    setVisibility(existing?.visibility ?? (visibility === "public" || visibility === "unlisted" ? visibility : "private"));
    go("Settings");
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
  // from Settings through a pending local review to the finished file list.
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
      if (cell && initial && (matches.length === 0 || (matches.length === 1 && matches[0].kind === initial.kind)))
        choose(initial, matches[0]);
    }
    load().catch(e => {
      if (!signal.aborted) setError(e instanceof TypeError
        ? "Couldn’t check publications. Check your connection and restart models dev or models publish with the latest CLI."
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
    prepare().catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [step, path, mode, visibility, name, base, target?.kind]);

  async function submit() {
    if (!account || !value || busy || !confirmed || result || error) return;
    try {
      const response = await publish(account, path, value.plan, base, setProgress);
      setResult({ ...response, plan: value.plan });
    } catch (e) {
      setError((e as Error).message);
      setConfirmed(false);
      setValue(undefined);
    } finally { setProgress(""); }
  }

  function restart() {
    setList(undefined);
    go("Destination");
    setRetry(n => n + 1);
  }

  const options = cell ? targets.filter(t => t.path === initialPath) : targets;
  const updating = !!list?.length;
  return <dialog className="pub" ref={dialog} aria-label="Publish and share"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header>
      <span><Icon shape={Upload} />{result ? "Published" : "Publish"}</span>
      {accountName && <small>{accountName}</small>}
      <button type="button" className="pub-icon" aria-label="Close" disabled={busy} onClick={close}><Icon shape={X} /></button>
    </header>
    {!result && <ol className="pub-steps" aria-label="Publishing steps">
      {steps.map((s, i) => <li key={s} aria-current={s === step ? "step" : undefined} data-done={i < index || undefined}>
        <span>{i < index ? <Icon shape={Check} /> : i + 1}</span>{s}
      </li>)}
    </ol>}
    <div ref={body} className="pub-body">
      <section key={result ? "success" : step} data-back={backwards || undefined}>
        {result ? <Success result={result} /> : step === "Destination" ? <>
          <h2 tabIndex={-1}>{updating ? "Choose a destination" : "What are you publishing?"}</h2>
          {!list && !error && <p role="status">Checking your publications…</p>}
          {list && <>
            <p>{updating ? "Update an existing link or create a separate publication." : "Create a new link for your notebook or a single result."}</p>
            {updating && <div className="pub-choices">
              {list.map(item => {
                const t = targets.find(t => t.path === item.path && t.kind === item.kind);
                return <button key={item.id} type="button" disabled={!t} onClick={() => t && choose(t, item)}>
                  <span className="pub-symbol"><Icon shape={releaseIcons[item.kind]} /></span>
                  <span><strong>{item.title}</strong><small>{labels[item.kind]} · {audience[item.visibility].label} · v{item.version} · {item.id}</small></span>
                  <b>{t ? "Update" : "Missing target"}</b>{t && <Icon shape={ChevronRight} />}
                </button>;
              })}
            </div>}
            {updating ? <button type="button" className="pub-new" disabled={!options.length} onClick={() => choose(options[0])}>
              <Icon shape={Plus} />New publication</button> : <div className="pub-choices">
              {options.map(t => <button key={t.path} className={t.kind === "notebook" ? "pub-whole" : "pub-result"} type="button" onClick={() => choose(t)}>
                <span className="pub-symbol"><Icon shape={releaseIcons[t.kind]} /></span>
                <span><strong>{t.kind === "notebook" ? "Entire notebook" : t.name}</strong>
                  <small>{t.kind === "notebook" ? title : t.kind === "artifact" ? "Interactive artifact" : "Dataset"}</small></span>
                <Icon shape={ChevronRight} />
              </button>)}
            </div>}
            {!options.length && <p role="alert">This result is unavailable. Run its inputs and try again.</p>}
          </>}
        </> : step === "Settings" ? <>
          <h2 tabIndex={-1}>{base ? "Update publication" : "New publication"}</h2>
          {base && <p>Keep the same link and publish version {base.version + 1}.</p>}
          <div className="pub-fields">
            <label>Publish as
              <select value={path} disabled={!!base || cell} onChange={e => choose(targets.find(t => t.path === e.target.value)!)}>
                {options.map(t => <option key={t.path} value={t.path}>{labels[t.kind]} · {t.name}</option>)}
              </select>
            </label>
            <label>Title<input value={name} onChange={e => setName(e.target.value)} maxLength={200} /></label>
            <fieldset><legend>Visibility</legend>
              <div className="pub-segments">{(Object.keys(audience) as Visibility[]).map(v =>
                <label key={v}><input type="radio" name="visibility" checked={visibility === v} onChange={() => setVisibility(v)} />
                  <Icon shape={audience[v].icon} />{audience[v].label}</label>)}</div>
              <p>{access.note}</p>
            </fieldset>
            {path === project && <fieldset><legend>Include</legend>
              {(Object.keys(modes) as Mode[]).map(m => <label key={m} className="pub-mode">
                <input type="radio" name="include" checked={mode === m} onChange={() => setMode(m)} />
                <span><strong>{modes[m][0]}</strong><small>{modes[m][1]}</small></span>
              </label>)}
            </fieldset>}
          </div>
        </> : <>
          <h2 tabIndex={-1}>Review publication</h2>
          {!error && !value && <p role="status">Preparing your local preview…</p>}
          {value && <div className="pub-review">
            <div className="pub-summary">
              <div><Icon shape={releaseIcons[value.plan.kind]} />{labels[value.plan.kind]} · {base ? "v" + base.version + " → " : ""}v{(base?.version ?? 0) + 1}
                {path === project && " · " + modes[mode][0]}</div>
              <strong>{value.plan.title}</strong>
              {base && <a href={viewerPath(base)} target="_blank" rel="noopener">{viewerPath(base)}</a>}
              <p><Icon shape={access.icon} /><span><b>{access.label}.</b> {access.note}</span></p>
            </div>
            {base && (base.title !== value.plan.title || base.visibility !== visibility || base.mode !== mode) &&
              <p className="pub-hint">Previously {base.title} · {audience[base.visibility].label}{path === project && " · " + modes[base.mode][0]}</p>}
            <ReviewContents value={value} version={base?.version} comparable={!!base?.manifest} />
          </div>}
        </>}
        {error && <div className="pub-error" role="alert"><Icon shape={CircleAlert} /><span>{error}</span>
          <button type="button" onClick={restart}>Start over</button></div>}
        {!account && <p className="pub-hint">Close this dialog and sign in to publish. You can review files locally first.</p>}
      </section>
    </div>
    {!result && <footer>
      {step === "Review" && value && account && <label className="pub-consent">
        <input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        I reviewed these files and data and can share them with this audience.
      </label>}
      {step !== "Destination" && <button type="button" className="pub-back" disabled={busy}
        onClick={() => go(step === "Review" ? "Settings" : "Destination")}><Icon shape={ArrowLeft} />Back</button>}
      <small role="status">{progress || (step === "Destination" ? "Files stay on this computer until you confirm." :
        step === "Settings" ? "No upload yet" : "")}</small>
      {step === "Settings" && <button type="button" className="pub-action" disabled={!name.trim() || name.trim().length > 200 || !target}
        onClick={() => go("Review")}>Review <Icon shape={ArrowRight} /></button>}
      {step === "Review" && <button type="button" className="pub-action" disabled={!account || !confirmed || busy || !value || !!error}
        onClick={submit}>{busy ? "Publishing…" : "Publish v" + ((base?.version ?? 0) + 1)}</button>}
    </footer>}
  </dialog>;
}
