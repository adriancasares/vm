import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NotebookFiles, NotebookRevision } from "@models/protocol";
import { api } from "./client";

const pause = 1200; // after the last edit
const longest = 10_000; // while typing without a pause
const retry = 5000;
const grouped = 10 * 60_000; // autosaves within this window share a revision

// A cleared title is still being typed, so it never counts as a change.
const changed = (saved: NotebookRevision, source: NotebookFiles, title: string) =>
  saved.files !== source.files || saved.entry !== source.entry || (!!title.trim() && saved.title !== title);

type LocalSave = (base: NotebookRevision, next: NotebookFiles) => Promise<{ revision: string }>;

/** Save edits in order, one request at a time. Local revisions are content hashes. */
export function useDraft(initial: NotebookRevision, source: NotebookFiles, title: string, remote: string, local?: LocalSave) {
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ saved: initial, source, title, local });
  useLayoutEffect(() => { Object.assign(latest.current, { source, title, local }); });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const group = useRef<{ revision: string; started: number }>(undefined);
  const since = useRef<number>(undefined);
  const dirty = changed(saved, source, local ? saved.title : title);
  // A poll can see our own save before its response arrives.
  const conflict = !saving && (local ? remote !== saved.revision : Number(remote) > Number(saved.revision));

  const load = useCallback((next: NotebookRevision) => {
    latest.current.saved = next;
    group.current = undefined;
    setSaved(next);
    setError("");
  }, []);

  /** An explicit save keeps its revision. Later autosaves start a new one. */
  const save = useCallback((auto = false) => {
    const task = queue.current.then(async () => {
      const { saved, source, title, local } = latest.current;
      const previous = group.current;
      if (!auto) group.current = undefined;
      if (!changed(saved, source, local ? saved.title : title)) return saved;
      setSaving(true);
      try {
        const replace = previous?.revision === saved.revision && Date.now() - previous.started < grouped;
        const name = title.trim() ? title : saved.title;
        const { revision } = local ? await local(saved, source) : await api<NotebookRevision>("notebooks/" + saved.id, "PUT", {
          entry: source.entry, files: source.files, title: name, revision: saved.revision, replace,
        });
        // Compare with what was sent, so edits made while saving stay unsaved.
        const next = { id: saved.id, entry: source.entry, files: source.files, title: name, revision };
        latest.current.saved = next;
        if (auto) group.current = { revision, started: replace ? previous.started : Date.now() };
        setSaved(next);
        setError("");
        return next;
      } catch (e) {
        setError((e as Error).message);
        throw e;
      } finally { setSaving(false); }
    });
    queue.current = task.catch(() => {});
    return task;
  }, []);

  useEffect(() => {
    if (!dirty) { since.current = undefined; return; }
    if (saving || conflict) return;
    const now = Date.now();
    since.current ??= now;
    const delay = error ? retry : Math.max(0, Math.min(pause, since.current + longest - now));
    const timer = setTimeout(() => {
      since.current = undefined;
      save(true).catch(() => {});
    }, delay);
    return () => clearTimeout(timer);
  }, [source, title, dirty, saving, conflict, error, save]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const hide = () => { if (document.hidden && !conflict) save(true).catch(() => {}); };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [dirty, conflict, save]);

  return { saved, dirty, saving, conflict, error, save, load };
}
