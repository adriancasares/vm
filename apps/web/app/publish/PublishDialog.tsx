import type { ArtifactMeta, Visibility } from "@models/protocol";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { editorPath, notebookPath, thumbnailPath, viewerPath } from "../lib/urls";
import type { ErrorBody } from "../server/http";
import { ArtifactCard } from "./ArtifactCard";
import { AvatarPicker } from "./AvatarPicker";
import { defaultIcon, descriptionLimit } from "./options";
import { useCover } from "./useCover";
import "./publish.css";

export type Publication = Pick<ArtifactMeta, "id" | "title" | "draftHash" | "publishedHash" | "visibility" | "presentation">;
interface Release {
  notebookId: string;
  version: number;
  sharing: "final" | "full";
  hasInput: boolean;
}

interface Props {
  artifact: Publication;
  author: string;
  editor?: boolean;
  capture?: () => Promise<Blob>;
  onClose: (updated?: ArtifactMeta) => void;
}

const access = {
  private: "Only you can view this artifact.",
  unlisted: "Anyone with the link can view it. It stays out of the public gallery.",
  public: "Anyone can view it in the public gallery and copy its published source, including comments.",
};

export function PublishDialog({ artifact, author, editor, capture, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const { id, presentation, publishedHash, draftHash } = artifact;
  const [hash, setHash] = useState(publishedHash ?? draftHash);
  const [title, setTitle] = useState(artifact.title);
  const [description, setDescription] = useState(presentation?.description ?? "");
  const [visibility, setVisibility] = useState(artifact.visibility);
  const [icon, setIcon] = useState(presentation?.icon ?? defaultIcon);
  const [active, toggle] = useState(!!presentation?.icon || !publishedHash);
  const [busy, setBusy] = useState<"image" | "publish">();
  const [error, setError] = useState("");
  const [done, setDone] = useState<ArtifactMeta>();
  const [copied, setCopied] = useState(false);
  const [release, setRelease] = useState<Release | null>();
  const [approved, setApproved] = useState(false);
  const cover = useCover();
  const stored = presentation?.thumbnail && thumbnailPath(id, presentation.thumbnail);
  const image = cover.thumbnail === undefined ? stored : cover.thumbnail ?? undefined;
  const path = viewerPath(done ?? artifact);
  const revisions = publishedHash && draftHash && publishedHash !== draftHash;

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/v1/artifacts/" + id, { signal: controller.signal });
      if (!response.ok) throw Error();
      const body = await response.json() as { release?: Release };
      if (!controller.signal.aborted) setRelease(body.release ?? null);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t check the publication. Reopen the dialog to try again.");
    });
    return () => controller.abort();
  }, [id]);

  const withdraw = visibility === "private" && hash === publishedHash;
  const reviewNotebook = release?.sharing === "full" && !withdraw;
  const reviewInput = release?.hasInput && !withdraw && !reviewNotebook;

  async function receive(source: () => Promise<Blob>) {
    if (busy || done) return;
    setBusy("image");
    setError("");
    try {
      await cover.load(await source());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t load the image.");
    } finally {
      setBusy(undefined);
    }
  }

  async function publish() {
    if (!hash || !title.trim() || busy || done) return;
    setBusy("publish");
    setError("");
    try {
      const res = await fetch(`/api/v1/artifacts/${encodeURIComponent(id)}/publish`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hash, title: title.trim(), visibility, description: description.trim(),
          reviewedVersion: reviewInput && approved ? release?.version : undefined,
          icon: active ? icon : null, thumbnail: cover.thumbnail }),
      });
      if (!res.ok) {
        const body = await res.json() as ErrorBody;
        setError(body.error?.message || "Couldn’t publish. Try again.");
        return;
      }
      setDone(await res.json() as ArtifactMeta);
    } catch {
      setError("Couldn’t confirm publication. Check your connection and try again.");
    } finally {
      setBusy(undefined);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(path, location.origin).href);
      setCopied(true);
    } catch {
      setError("Copy the link from Open artifact.");
    }
  }

  return createPortal(<dialog className="publisher" ref={dialog} aria-labelledby="publish-heading"
      onCancel={e => { e.preventDefault(); if (!busy) onClose(done); }}
      onPaste={e => {
        const image = e.clipboardData.files[0];
        if (image?.type.startsWith("image/")) {
          e.preventDefault();
          void receive(async () => image);
        }
      }}>
    <header className="publisher-row">
      <h1 id="publish-heading">{done ? "Artifact published" : publishedHash ? "Publication settings" : "Publish artifact"}</h1>
      <button type="button" className="plain close" aria-label="Close" disabled={!!busy} onClick={() => onClose(done)}>×</button>
    </header>
    {done ? <div className="published">
      <ArtifactCard title={done.title} icon={done.presentation?.icon} image={image} author={author}
        description={done.presentation?.description} />
      <p>{access[done.visibility]}</p>
      <div className="row">
        <a target="_blank" rel="noopener" href={path}>Open artifact ↗</a>
        {visibility !== "private" && <button onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>}
      </div>
    </div> :
    <fieldset disabled={!!busy} className="publisher-body">
      <div className="publish-details">
        {revisions && <label>Version
          <select value={hash!} onChange={e => { setHash(e.target.value); cover.restore(); }}>
            <option value={publishedHash}>Keep published version</option>
            <option value={draftHash}>Publish saved draft</option>
          </select>
        </label>}
        <label>Name
          <input value={title} required maxLength={200} onChange={e => setTitle(e.target.value)} />
        </label>
        <label>
          <span className="publisher-row">Description <small>{description.length} / {descriptionLimit}</small></span>
          <textarea rows={2} value={description} maxLength={descriptionLimit} placeholder="What can people explore?"
            onChange={e => setDescription(e.target.value)} />
        </label>
        <label>Visibility
          <select value={visibility} onChange={e => setVisibility(e.target.value as Visibility)}>
            <option value="private">Private</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
          </select>
          <small>{access[visibility]}</small>
        </label>
        {reviewNotebook && release && <p>This publication includes the entire notebook.
          {" "}<Link to={notebookPath(release.notebookId)}>Review and publish from the notebook</Link>.
        </p>}
        {reviewInput && release && <label>
          <span><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />
            {" "}Include every row and column of the frozen table from version {release.version}.</span>
          <small>Viewers can download the table. <Link to={"/p/" + id} target="_blank">Review the released data ↗</Link></small>
        </label>}
        <AvatarPicker icon={icon} active={active} toggle={toggle} change={setIcon} />
      </div>
      <div className="publish-preview">
        <h2 className="eyebrow">Card preview</h2>
        <ArtifactCard title={title.trim()} description={description.trim()} icon={active ? icon : undefined}
          image={image} author={author} />
        <div className="publisher-row">
          <strong>Thumbnail</strong>
          {image && <button type="button" className="plain" onClick={cover.clear}>Remove</button>}
        </div>
        <div className="row">
          {capture && hash === draftHash &&
            <button type="button" onClick={() => receive(capture)}>
              {cover.thumbnail ? "Retake" : "Capture thumbnail"}
            </button>}
          <input hidden ref={file} type="file" aria-label="Thumbnail file" accept="image/png,image/jpeg,image/webp"
            onChange={e => {
              const blob = e.target.files?.[0];
              if (blob) void receive(async () => blob);
              e.target.value = "";
            }} />
          <button type="button" onClick={() => file.current?.click()}>Upload image</button>
          {stored && cover.thumbnail === undefined &&
            <button type="button" onClick={() => receive(async () => (await fetch(stored)).blob())}>Crop</button>}
          {stored && cover.thumbnail !== undefined && <button type="button" className="plain" onClick={cover.restore}>Restore</button>}
        </div>
        {busy === "image" ? <small role="status">Preparing thumbnail…</small> : cover.thumbnail ?
          <div className="crop">
            {(["zoom", "x", "y"] as const).map(axis => <label key={axis}>
              {{ zoom: "Zoom", x: "Horizontal", y: "Vertical" }[axis]}
              <input type="range" min={axis === "zoom" ? 1 : -1} max={axis === "zoom" ? 4 : 1} step=".01"
                value={cover.position[axis]} onChange={e => cover.setPosition({ ...cover.position, [axis]: e.target.valueAsNumber })} />
            </label>)}
            <button type="button" className="plain" onClick={cover.reset}>Reset crop</button>
          </div> :
          <small>Paste or upload a PNG, JPEG or WebP up to 16 MB.
            {editor && <> <Link to={editorPath(id)}>Capture in the editor ↗</Link></>}
            {capture && hash !== draftHash && " Select the saved draft to capture its preview."}
          </small>}
      </div>
    </fieldset>}
    <footer className="publisher-row">
      <div>{error && <span className="error" role="alert">{error}</span>}</div>
      {done ? <button className="commit" onClick={() => onClose(done)}>Done</button> : <>
        <button className="plain" disabled={!!busy} onClick={() => onClose()}>Cancel</button>
        <button className="commit" disabled={!!busy || !title.trim() || !hash || release === undefined || reviewNotebook || (reviewInput && !approved)} onClick={publish}>
          {busy === "publish" ? "Publishing…" : hash === publishedHash ? "Update publication" : "Publish"}
        </button>
      </>}
    </footer>
  </dialog>, document.body);
}
