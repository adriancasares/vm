import { lazy, Suspense, useRef, useState } from "react";
import { FileCode, FolderOpen } from "lucide";
import { resolveFile } from "@models/notebook";
import type { ExecutableBlock, NotebookFiles } from "@models/protocol";
import { changeFile } from "./document-edit";
import { Icon } from "./Icon";
import { sourceArchive } from "./repository";
import type { useTabs } from "./Tabs";

const CodeSurface = lazy(() => import("./CodeSurface"));

export function Files({ source, onChange, tabs }: {
  source: NotebookFiles;
  onChange: (next: NotebookFiles) => void;
  tabs: ReturnType<typeof useTabs>;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const path = tabs.active;
  function select(file: string) {
    tabs.open(file);
    menu.current?.hidePopover();
  }

  function add(path: string) {
    try {
      const file = resolveFile(source.entry, path);
      if (file === "__proto__" || !/^[\w./@+-]{1,200}$/.test(file)) throw Error("Check the filename and remove spaces.");
      if (Object.hasOwn(source.files, file)) throw Error("This file already exists.");
      onChange(changeFile(source, file, ""));
      select(file);
      setError("");
    } catch (e) { setError((e as Error).message); }
  }

  return <>
    <button type="button" popoverTarget="nb-files" title="Notebook files" aria-label="Notebook files">
      <Icon shape={FolderOpen} /><span>Files</span>
    </button>
    <div id="nb-files" popover="auto" className="nb-files" ref={menu}>
      <strong>Notebook files</strong>
      {Object.keys(source.files).map(file => <button type="button" key={file} onClick={() => select(file)}
        aria-current={path === file || undefined}><Icon shape={FileCode} />{file}</button>)}
      <div className="nd-bar">
        <button type="button" onClick={async () => {
          try {
            const link = document.createElement("a");
            link.download = source.entry.split("/").at(-1)!.replace(/\.md$/, ".zip");
            link.href = URL.createObjectURL(await sourceArchive(source));
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            setError("");
          } catch (e) { setError((e as Error).message); }
        }}>Download source</button>
        {path && path !== source.entry && <button type="button" onClick={() => {
          if (!confirm("Delete " + path + " from this notebook?")) return;
          const files = { ...source.files };
          delete files[path];
          onChange({ ...source, files });
          tabs.close(path);
          menu.current?.hidePopover();
          setError("");
        }}>Delete file</button>}
        <form onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget;
          add(String(new FormData(form).get("file")).trim());
          form.reset();
        }}>
          <input name="file" placeholder="./analysis.py" aria-label="New file path relative to notebook" required />
          <button>Add file</button>
        </form>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </>;
}

function languageOf(file: string) {
  return file.endsWith(".py") ? "python" : file.endsWith(".sql") ? "sql" : /\.[jt]sx?$/.test(file) ? "tsx" : "text";
}

export function FileEditor({ file, source, block, change, onRun, running, inspect }: {
  file: string;
  source: NotebookFiles;
  block?: ExecutableBlock;
  change: (code: string) => void;
  onRun: (id: string) => void;
  running: boolean;
  inspect: (id: string) => void;
}) {
  if (file === source.entry) return <textarea aria-label={file} spellCheck={false} value={source.files[file]}
    onChange={e => change(e.target.value)} />;

  const run = block && (block.language === "sql" || block.language === "python") ? () => onRun(block.id) : undefined;
  return <>
    <Suspense fallback={null}>
      <CodeSurface file label={file} language={block?.language ?? languageOf(file)} code={source.files[file]}
        change={change} run={run} running={running} />
    </Suspense>
    {block && <div className="nb-footer">
      {run && <button disabled={running} onClick={run}>Run {block.id}</button>}
      <button onClick={() => inspect(block.id)}>Open {block.id} in side panel</button>
    </div>}
  </>;
}
