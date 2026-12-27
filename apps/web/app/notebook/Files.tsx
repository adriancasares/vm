import { lazy, Suspense, useRef, useState } from "react";
import { FileCode, FolderOpen, Network } from "lucide";
import type { ExecutableBlock, NotebookFiles } from "@models/protocol";
import { PlayButton } from "./PlayButton";
import { Icon } from "./Icon";
import { sourceArchive } from "./archive";
import type { Viewer } from "./useViewer";

const CodeSurface = lazy(() => import("./CodeSurface"));

interface FileTools {
  source: NotebookFiles;
  viewer: Viewer;
  parentPopover: string;
}

export function NotebookTools(props: FileTools) {
  const { parentPopover, viewer } = props;
  return <>
    {Object.keys(props.source.files).length > 0 && <Files {...props} />}
    <button type="button" onClick={() => viewer.open("graph", "Graph")} title="Execution graph" aria-label="Execution graph"
      popoverTarget={parentPopover} popoverTargetAction="hide">
      <Icon shape={Network} />Execution graph
    </button>
  </>;
}

function Files({ source, viewer, parentPopover }: FileTools) {
  const menu = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const current = viewer.active?.kind === "file" ? viewer.active : undefined;
  function select(file: string) {
    viewer.openFile(file);
    menu.current?.hidePopover();
  }

  return <>
    <button type="button" className="nb-files-toggle" popoverTarget="nb-files" title="Notebook files" aria-label="Notebook files">
      <Icon shape={FolderOpen} /><span>Files</span>
    </button>
    <div id="nb-files" popover="auto" className="nb-files" ref={menu}>
      <strong>Notebook files</strong>
      {Object.keys(source.files).map(file => <button type="button" key={file} onClick={() => select(file)}
        popoverTarget={parentPopover} popoverTargetAction="hide"
        aria-current={current?.value === file || undefined}><Icon shape={FileCode} />{file}</button>)}
      {source.entry && <div className="nd-bar">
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
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </>;
}

function languageOf(file: string) {
  return file.endsWith(".py") ? "python" : file.endsWith(".sql") ? "sql" : /\.[jt]sx?$/.test(file) ? "tsx" : "text";
}

export function ReadFile({ file, source }: { file: string; source: NotebookFiles }) {
  if (!Object.hasOwn(source.files, file)) return <p role="alert">File no longer available.</p>;
  if (file === source.entry) return <textarea aria-label={file} readOnly value={source.files[file]} />;
  return <Suspense fallback={null}>
    <CodeSurface file label={file} language={languageOf(file)} code={source.files[file]} />
  </Suspense>;
}

export function FileEditor({ file, source, block, change, onRun, running, inspect }: {
  file: string;
  source: NotebookFiles;
  block?: ExecutableBlock;
  change: (code: string) => void;
  onRun?: (id: string) => void;
  running: boolean;
  inspect: (id: string) => void;
}) {
  if (file === source.entry) return <textarea aria-label={file} spellCheck={false} value={source.files[file]}
    onChange={e => change(e.target.value)} />;

  const run = block && onRun && (block.language === "sql" || block.language === "python") ? () => onRun(block.id) : undefined;
  const play = run ?? (block && (block.language === "tsx" || block.language === "artifact") ? () => inspect(block.id) : undefined);
  return <>
    <Suspense fallback={null}>
      <CodeSurface file label={file} language={block?.language ?? languageOf(file)} code={source.files[file]}
        change={change} run={play} running={running} />
    </Suspense>
    {block && play && <div className="nb-footer">
      <PlayButton disabled={running} onClick={play} action={run ? "Run" : "Show"} name={run ? block.id + " from file" : "artifact"} />
      {run && <button onClick={() => inspect(block.id)}>View results</button>}
    </div>}
  </>;
}
