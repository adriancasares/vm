import { useEffect, useState } from "react";
import type { DatasetFile } from "../lib/datasets";

export function DatasetPicker({ onSelect }: { onSelect: (id?: string) => void }) {
  const [page, setPage] = useState(1);
  const [files, setFiles] = useState<DatasetFile[]>([]);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<DatasetFile>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/datasets?page=" + page, { signal: controller.signal }).then(async res => {
      if (!res.ok) throw Error();
      const next = await res.json() as { items: DatasetFile[]; more: boolean };
      if (!controller.signal.aborted) {
        setFiles(prev => [...prev, ...next.items]);
        setMore(next.more);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [page]);
  return <div className="dataset-picker row">
    <label>My input <select value={chosen?.id ?? ""} onChange={e => {
      const item = files.find(file => file.id === e.target.value);
      if (item && !confirm("Allow this model to read all rows in " + item.name + " for this session? Only choose files for models you trust.")) return;
      setChosen(item);
      onSelect(item?.id);
    }}>
      <option value="">No file selected</option>
      {files.map(file => <option key={file.id} value={file.id}>{file.name} · {file.rows} rows</option>)}
    </select></label>
    {more && <button type="button" onClick={() => { setMore(false); setPage(p => p + 1); }}>More files</button>}
    <a href="/datasets" target="_blank" rel="noopener">Manage files ↗</a>
    {failed && <span role="alert">Sign in and reload to see your files.</span>}
    {chosen && <span>Session only</span>}
  </div>;
}
