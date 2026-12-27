import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NotebookFiles, NotebookRevision } from "@models/protocol";

const pause = 1200; // after the last edit
const longest = 10_000; // while typing without a pause
const retry = 5000;

const changed = (saved: NotebookRevision, source: NotebookFiles) =>
  saved.files !== source.files || saved.entry !== source.entry;

type Write = (base: NotebookRevision, next: NotebookFiles) => Promise<{ revision: string }>;

/** Save edits in order, one request at a time. Revisions are content hashes. */
export function useDraft(initial: NotebookRevision, source: NotebookFiles, title: string, disk: string, write: Write) {
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ saved: initial, source, title, write });
  useLayoutEffect(() => { Object.assign(latest.current, { source, title, write }); });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const since = useRef<number>(undefined);
  const dirty = changed(saved, source);
  // A poll can see our own save before its response arrives.
  const conflict = !saving && disk !== saved.revision;

  const load = useCallback((next: NotebookRevision) => {
    latest.current.saved = next;
    setSaved(next);
    setError("");
  }, []);

  const save = useCallback(() => {
    const task = queue.current.then(async () => {
      const { saved, source, title, write } = latest.current;
      if (!changed(saved, source)) return saved;
      setSaving(true);
      try {
        const { revision } = await write(saved, source);
        // Compare with what was sent, so edits made while saving stay unsaved.
        const next = { id: saved.id, entry: source.entry, files: source.files,
          title: title.trim() ? title : saved.title, revision };
        latest.current.saved = next;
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
      save().catch(() => {});
    }, delay);
    return () => clearTimeout(timer);
  }, [source, title, dirty, saving, conflict, error, save]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const hide = () => { if (document.hidden && !conflict) save().catch(() => {}); };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [dirty, conflict, save]);

  return { saved, dirty, saving, conflict, error, save, load };
}
