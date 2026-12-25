import { useEffect, useState } from "react";
import { ArrowRight, Check, ChevronRight, CircleAlert, Globe, Heart, Link2, LockKeyhole, Plus, SlidersHorizontal, UserRound } from "lucide";
import { Select, Toggle } from "@models/ui";
import type { CliReview } from "@models/protocol";
import { parseNotebook } from "@models/notebook";
import { Modal } from "../Modal";
import { viewerPath } from "../lib/urls";
import { NotebookAvatar, notebookIcon } from "../notebook/NotebookAvatar";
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
const createSteps = ["Select a page", "Sharing settings", "Confirm creation"];
const updateSteps = ["Select a page", "Confirm update", "Receipt"];
type Settings = { path: string; name: string; mode: Mode; visibility: Visibility; base?: Destination };
const audience = {
  private: { icon: LockKeyhole, label: "Private", note: "Only you can open this page.", action: "Publish privately" },
  unlisted: { icon: Link2, label: "Unlisted", note: "Anyone with the link can view this page and download its files and data.", action: "Publish unlisted" },
  public: { icon: Globe, label: "Public", note: "Anyone can find this page and download its files and data.", action: "Publish publicly" },
};
const labels = { notebook: "Notebook", artifact: "Visualization", dataset: "Dataset" };

function accessLabel(mode: Mode) {
  return mode === "presentation" ? "Results only" : "Full notebook";
}

function PageCard({ page, kind, target, title, visibility, mode, verified }: {
  page?: Destination; kind: Kind; target?: Target; title: string; visibility: Visibility; mode: Mode; verified?: boolean;
}) {
  const access = audience[visibility];
  const previous = page && page.visibility !== visibility ? audience[page.visibility] : undefined;
  const previousScope = page && accessLabel(page.mode);
  const icon = page?.icon ?? (page ? notebookIcon(page.id) : undefined);
  return <>
    <span className="pub-art" aria-hidden="true">
      {icon ? <NotebookAvatar icon={icon} size={46} /> : <Icon shape={releaseIcons[kind]} />}
    </span>
    <span className="pub-description">
      <strong title={title}>{title}</strong>
      <span className="pub-meta">
        <span className="pub-badge">
          {previous && <><Icon shape={previous.icon} />{previous.label} → </>}
          <Icon shape={access.icon} />{access.label}
        </span>
        <span>{previousScope && previousScope !== accessLabel(mode) && previousScope + " → "}{accessLabel(mode)}</span>
        {page && title !== page.title && <span>Title changed</span>}
        {verified && <span className="pub-verified"><Icon shape={Check} />Verified locally</span>}
      </span>
      {!target ? <small>Local result unavailable</small> : kind !== "notebook" &&
        <small>{labels[kind]} · {target.name}</small>}
    </span>
  </>;
}

type Target = { path: string; kind: Kind; name: string };
function defaultTitle(title: string, target: Target) {
  return target.kind === "notebook" ? title : title + " · " + target.name;
}

type Result = Awaited<ReturnType<typeof publish>> & { plan: CliReview };

function Success({ result, page, target }: { result: Result; page?: Destination; target?: Target }) {
  const [ready, setReady] = useState(false);
  const { plan, receipt, saved } = result;
  const { title, kind, visibility, source } = plan;
  const path = viewerPath({ title, id: receipt.id });
  const items = kind === "notebook"
    ? notebookItems(parseNotebook(source.files[source.entry]), plan.tables.map(t => t.name)) : [];
  return <div className="pub-success">
    <p>{audience[visibility].note}</p>
    <div className="pub-celebrate" data-new={!page || undefined} data-ready={ready || undefined}
      onLoadCapture={() => setReady(true)} onErrorCapture={() => setReady(true)}>
      {!page && <span aria-hidden="true" className="pub-confetti">
        {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ rotate: i * 30 + "deg" }} />)}
      </span>}
      <NotebookAvatar icon={page?.icon ?? notebookIcon(receipt.id)} size={112} />
      <span className="pub-seal"><Icon shape={Check} /></span>
    </div>
    <div className="pub-page">
      <PageCard target={target} title={title} kind={kind} visibility={visibility}
        mode={plan.mode} verified={plan.verified} />
      <CopyLink path={path} label={"page " + title} />
    </div>
    <a className="pub-action" href={path} target="_blank" rel="noopener">View page <Icon shape={ArrowRight} /></a>
    {!!items.length && <details className="pub-list">
      <summary><Icon shape={ChevronRight} />Share individual results <span>{items.length}</span></summary>
      <ReleaseLinks release={{ id: receipt.id, kind, title }} items={items} includePage={false} />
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
  const [list, setList] = useState<Destination[]>();
  const [settings, setSettings] = useState<Settings>();
  const [draft, setDraft] = useState<Settings>();
  const [value, setValue] = useState<Reviewed>();
  const [result, setResult] = useState<Result>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const target = targets.find(t => t.path === settings?.path);
  const draftTarget = targets.find(t => t.path === draft?.path);
  const access = audience[settings?.visibility ?? "private"];
  const fullMode = query.get("review") === "reproducible" ? "reproducible" : "full";
  const cell = project !== initialPath;
  const busy = !!progress;
  const updating = !!settings?.base;
  const steps = updating ? updateSteps : createSteps;
  const step = result ? 3 : draft || updating ? 2 : settings ? 3 : 1;
  // Optional settings on updates slide in separately without advancing progress.
  const page = result ? 4 : draft && updating ? 3 : step;

  function selectPage(next?: Settings) {
    setSettings(next);
    setDraft(undefined);
    setError("");
    setValue(undefined);
  }

  function choose(next: Target, existing?: Destination) {
    const requested = query.get("review");
    const visibility = query.get("visibility");
    // Preserve the page’s current sharing scope or an explicit CLI review.
    const nextSettings = {
      base: existing, path: next.path, name: existing?.title ?? defaultTitle(title, next),
      mode: (existing?.mode ?? requested) === "presentation" ? "presentation" : fullMode,
      visibility: existing?.visibility ?? (visibility === "public" || visibility === "unlisted" ? visibility : "private"),
    } satisfies Settings;
    if (existing) selectPage(nextSettings);
    else setDraft(nextSettings);
  }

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
    if (!settings) return;
    const { path, mode, visibility, name, base } = settings;
    if (!name.trim() || name.trim().length > 200) {
      setError("Choose a page title of up to 200 characters in Sharing settings.");
      return;
    }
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
  }, [settings, target?.kind]);

  async function submit() {
    if (!account || !settings || draft || !value || busy || result || error) return;
    try {
      const response = await publish(account, settings.path, value.plan, settings.base, setProgress);
      setResult({ ...response, plan: value.plan });
    } catch (e) {
      setError((e as Error).message);
      setValue(undefined);
    } finally { setProgress(""); }
  }

  function restart() {
    setList(undefined);
    selectPage();
    setRetry(n => n + 1);
  }

  const options = cell ? targets.filter(t => t.path === initialPath)
    : [...targets.filter(t => t.kind !== "dataset"), ...targets.filter(t => t.kind === "dataset")];
  const choices = new Map(options.map(t => [t.path, t]));
  const hasPages = !!list?.length;
  const heading = result ? updating ? "Page updated." : "Your page is live."
    : draft ? "Choose how to share" : updating ? "Update this page?" : settings ? "Create this page?" : "Select a page";
  function back() {
    if (draft) setDraft(undefined);
    else {
      selectPage();
      if (!updating) setDraft(settings);
    }
  }
  return <Modal className="pub" title={heading} page={page} busy={busy} onClose={close}
    onBack={!result && (settings || draft) ? back : undefined}
    progress={(!result || updating) && <div className="pub-steps" role="progressbar" aria-label="Publishing progress"
      aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step} aria-valuetext={draft ? "Sharing settings" : steps[step - 1]}>
      {steps.map((s, i) => <span key={s} data-active={i < step || undefined} />)}
    </div>}
    footer={!result && (draft ?
      <button type="button" className="pub-action" disabled={!draft.name.trim() || draft.name.trim().length > 200 || !draftTarget}
        onClick={() => selectPage({ ...draft, name: draft.name.trim() })}>
        {updating ? "Apply changes" : <>Review <Icon shape={ArrowRight} /></>}
      </button>
      : settings && <>
        <small role="status">{progress || <><Icon shape={access.icon} />{access.note}</>}</small>
        {updating && <button type="button" className="pub-settings" disabled={busy} onClick={() => setDraft(settings)}>
          <Icon shape={SlidersHorizontal} />Sharing settings
        </button>}
        <button type="button" className="pub-action" disabled={!account || busy || !value || !!error}
          onClick={submit}>{busy ? "Publishing…" : access.action}</button>
      </>)}>
    {result ? <Success result={result} page={settings?.base} target={target} /> : !settings && !draft ? <>
      {!list && !error && <p role="status">Checking your pages…</p>}
      {list && <>
        <p>{hasPages ? "Select one of your pages to update or create a new one." : "Create a page to share your work."}</p>
        {hasPages && <div className="pub-choices">
          {list.map(item => {
            const t = targets.find(t => t.path === item.path && t.kind === item.kind);
            return <button key={item.id} className="pub-page" type="button" disabled={!t} onClick={() => t && choose(t, item)}>
              <PageCard page={item} kind={item.kind} target={t} title={item.title} visibility={item.visibility} mode={item.mode}
                verified={item.mode === "reproducible" || item.manifest?.verified} />
              <Icon shape={ChevronRight} />
            </button>;
          })}
        </div>}
        {options.length ? <button type="button" className="pub-action pub-create" onClick={() => choose(options[0])}>
          <Icon shape={Plus} />Create a new page
        </button> : <p role="alert">This result is unavailable. Run its inputs and try again.</p>}
      </>}
    </> : draft ? <>
      <div className="pub-fields">
        <div>
          <div className="pub-field-label">
            <label htmlFor="pub-title">Page title</label>
            {accountName && <small><Icon shape={UserRound} />{accountName}</small>}
          </div>
          <input id="pub-title" type="text" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} maxLength={200} />
        </div>
        {!draftTarget ? <p role="alert">This result is unavailable. Go back and choose another page.</p>
          : !draft.base && options.length > 1 ? <Select param={{
          value: draft.path,
          schema: { kind: "enum", name: "Show first", default: project, options: [...choices.keys()] },
          setValue: nextPath => {
            const next = choices.get(nextPath)!;
            const name = draft.name === defaultTitle(title, draftTarget) ? defaultTitle(title, next) : draft.name;
            setDraft({ ...draft, path: nextPath, name });
          },
        }} format={key => {
          const t = choices.get(key)!;
          return t.kind === "notebook" ? labels.notebook : labels[t.kind] + " · " + t.name;
        }} renderOption={(key, label) => <><Icon shape={releaseIcons[choices.get(key)!.kind]} />{label}</>} />
          : draftTarget.kind !== "notebook" &&
          <p className="pub-target"><Icon shape={releaseIcons[draftTarget.kind]} />{labels[draftTarget.kind]} · {draftTarget.name}</p>}
        <fieldset><legend>Visibility</legend>
          <div className="pub-segments">{(Object.keys(audience) as Visibility[]).map(v =>
            <label key={v}><input type="radio" name="visibility" checked={draft.visibility === v} onChange={() => setDraft({ ...draft, visibility: v })} />
              <Icon shape={audience[v].icon} />{audience[v].label}</label>)}</div>
          <p>{audience[draft.visibility].note}</p>
        </fieldset>
        <div className="pub-mode" role="group" aria-describedby="pub-scope">
          <div>
            <Toggle variant="checkbox" param={{
              value: draft.mode !== "presentation",
              setValue: checked => setDraft({ ...draft, mode: checked ? fullMode : "presentation" }),
              schema: { kind: "boolean", name: "Allow visitors to view the full notebook", default: true },
            }} />
            <Icon shape={Heart} />
          </div>
          <p id="pub-scope">Share all code, input data and calculation steps so others can build on your work.</p>
        </div>
      </div>
    </> : settings && <>
      <ReviewContents value={value} unavailable={!!settings.base && !settings.base.manifest}>
        {target && <div className="pub-page pub-summary" role="group" aria-label="Page preview">
          <PageCard page={settings.base} kind={target.kind} target={target} title={settings.name}
            visibility={settings.visibility} mode={settings.mode} verified={value?.plan.verified} />
        </div>}
      </ReviewContents>
      {!error && !value && <p role="status">Preparing your local preview…</p>}
    </>}
    {!draft && error && <div className="pub-error" role="alert"><Icon shape={CircleAlert} /><span>{error}</span>
      <button type="button" onClick={restart}>Start over</button></div>}
    {!account && <p className="pub-hint">Close this dialog and sign in to publish. You can review files locally first.</p>}
  </Modal>;
}
