import { api } from "../notebook/client";
import { ChatPrompt } from "../editor/ChatPrompt";
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useState } from "react";
import { data, Link, useBlocker, useNavigate } from "react-router";
import { PublishDialog, type Publication } from "../publish/PublishDialog";
import { previewFrameUrl, viewerPath } from "../lib/urls";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import type { ErrorBody } from "../server/http";
import { getCaller } from "../server/session";
import type { Route } from "./+types/edit";
import "../editor/editor.css";

const Editor = lazy(async () => ({ default: (await import("../editor/Editor")).Editor }));

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, params, context, url }: Route.LoaderArgs) {
  const lite = url.searchParams.has("lite");
  const services = getServices(context);
  const frameSrc = sandboxFrameUrl(services);
  const caller = await getCaller(request, services);
  if (!caller || !frameSrc) throw data("Not found", { status: 404 });
  const artifact = await services.store.getArtifact(params.id);
  if (!artifact || artifact.ownerId !== caller.user.id) throw data("Not found", { status: 404 });

  const { id, title, entry, visibility, draftHash, publishedHash } = artifact;
  const files = draftHash ? await services.store.getRevisionFiles(id, draftHash) : {};
  // PUT replaces the complete file set. Never discard supporting files.
  if (draftHash && (Object.keys(files).length !== 1 || !Object.hasOwn(files, entry))) {
    return { id, title, lite, unsupported: true as const };
  }
  return {
    unsupported: false as const, id, title, entry, visibility, lite, frameSrc: previewFrameUrl(frameSrc, lite),
    source: files[entry] ?? "", publishedHash, draftHash, presentation: artifact.presentation, author: caller.user.name,
  };
}

export default function Edit({ loaderData }: Route.ComponentProps) {
  if (loaderData.unsupported) {
    return <main>
      <h1>This editor supports single-file models</h1>
      <p>Use the files API to edit a model with multiple files.</p>
      <Link to={viewerPath(loaderData, loaderData.lite)}>Back to viewer</Link>
    </main>;
  }
  return <Suspense fallback={<div className="empty">Loading editor…</div>}>
    <Draft key={loaderData.id} {...loaderData} />
  </Suspense>;
}

function FollowDraft({ id, hash, paused, update }: {
  id: string;
  hash: string | null;
  paused: boolean;
  update: (source: string, draftHash: string) => void;
}) {
  const apply = useEffectEvent(update);
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    let pending = false;
    const timer = setInterval(async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(`/edit/${encodeURIComponent(id)}/draft?since=${hash ?? ""}`,
          { signal: controller.signal });
        if (response.status !== 200) return;
        const next = await response.json() as { source: string; draftHash: string };
        if (!controller.signal.aborted) apply(next.source, next.draftHash);
      } catch { /* Keep the live editor intact if the host is unavailable. */ }
      finally { pending = false; }
    }, 4000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [id, hash, paused]);
  return null;
}

function Draft({ entry, source, frameSrc, author, lite, ...initial }:
  Extract<Route.ComponentProps["loaderData"], { unsupported: false }>) {
  const [artifact, setArtifact] = useState<Publication>(initial);
  const { id, title, publishedHash } = artifact;
  const [panel, setPanel] = useState<{ capture: () => Promise<Blob> }>();
  const [text, setText] = useState(source);
  const [saved, setSaved] = useState(source);
  const navigate = useNavigate();
  const [copying, setCopying] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = text !== saved;
  const blocker = useBlocker(dirty || saving);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Leave the editor and discard your unsaved changes?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const save = useCallback(async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/artifacts/${encodeURIComponent(id)}/files`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseHash: artifact.draftHash, files: { [entry]: text } }),
      });
      if (!res.ok) {
        const body = await res.json() as ErrorBody;
        setError(body.error?.message || "Could not save the draft.");
        return;
      }
      // The editor stays live during a save. Later edits remain unsaved.
      const { hash } = await res.json() as { hash: string };
      setArtifact(prev => ({ ...prev, draftHash: hash }));
      setSaved(text);
    } catch {
      setError("Could not save the draft. Try again.");
    } finally {
      setSaving(false);
    }
  }, [id, entry, text, dirty, saving, artifact.draftHash]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    }
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("keydown", onKey);
    if (dirty || saving) window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", warn);
    };
  }, [save, dirty, saving]);

  return <>
    <title>{`Edit ${title} · models`}</title>
    <Editor allowInput={text.includes("selectedTable")} initialSource={source} entry={entry} frameSrc={frameSrc} onChange={setText}
      brand={logo => <Link className="brand" to="/" aria-label="My artifacts" title="My artifacts">{logo}</Link>}
      heading={<>
        <span className="page" title={title}>{title}</span>
        <a className="view" href={viewerPath(artifact, lite)} target="_blank" rel="noopener"
          aria-label={publishedHash ? "View published" : "View saved"} title={publishedHash ? "View published" : "View saved"}>
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
            <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M9 2h5v5M14 2 7 9M12 10v4H2V4h4"/>
          </svg>
        </a>
      </>}
      actions={pane => <>
        <FollowDraft id={id} hash={artifact.draftHash} paused={dirty || saving || !!panel || pane.attached}
          update={(source, draftHash) => {
            if (dirty || saving || panel || pane.attached) return;
            pane.replace(source);
            setSaved(source);
            setArtifact(prev => ({ ...prev, draftHash }));
          }} />
        <button className="to-notebook" disabled={!ready || copying || dirty || saving} title="Copy the saved TSX into a new private notebook"
          onClick={async () => {
            setCopying(true);
            try {
              const notebook = await api<{ id: string }>("notebooks", "POST", {
                entry: "index.notebook.md", title,
                files: { "index.notebook.md": '```tsx id="main" src="./model.tsx"\n```\n', "model.tsx": text },
              });
              await navigate("/notebooks/" + notebook.id);
            } catch (e) { setError((e as Error).message); }
            finally { setCopying(false); }
          }}>Copy to notebook</button>
        <ChatPrompt id={id} dirty={dirty} />
        <button onClick={save} disabled={!dirty || saving} title="Save draft (⌘/Ctrl + S)">
          {saving ? "Saving…" : "Save draft"}
        </button>
        <button className="primary" disabled={dirty || saving || !artifact.draftHash}
          title={dirty || !artifact.draftHash ? "Save your draft to publish" : "Publication settings"}
          onClick={() => setPanel({ capture: pane.capture })}>Publish</button>
      </>}
      sourceStatus={<span aria-live="polite">{saving ? "Saving…" : dirty ? "Unsaved changes" : "Draft saved"}</span>}
    />
    {panel && <PublishDialog artifact={artifact} author={author} capture={panel.capture}
      onClose={updated => {
        if (updated) setArtifact(prev => ({ ...prev, title: updated.title, visibility: updated.visibility,
          presentation: updated.presentation, publishedHash: updated.publishedHash }));
        setPanel(undefined);
      }} />}
    {error && <div className="save-error" role="alert">
      {error}
      <button onClick={() => setError("")}>Dismiss</button>
    </div>}
  </>;
}
