import { ChevronDown, Cloud, Laptop } from "lucide";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { localNotebookPath, notebookPath, viewerPath } from "../lib/urls";
import { copies, type Copy } from "../preview/receipts";
import { Icon } from "./Icon";

const labels = { presentation: "Presentation", full: "Full notebook", reproducible: "Reproducible" };
type Props = { account?: string } & (
  | { project: string; editable: boolean; canPublish: boolean }
  | { notebookId: string }
);

export function NotebookLocation(props: Props) {
  const local = "project" in props;
  const [links, setLinks] = useState<Copy[]>([]);
  const label = local ? "Local" : "Hosted";
  return <>
    <button type="button" className="nb-location" popoverTarget="nb-copies" title="Switch notebook copies">
      <Icon shape={local ? Laptop : Cloud} />{label}<Icon shape={ChevronDown} />
    </button>
    <div className="nb-options nb-copies" id="nb-copies" popover="auto"
      onBeforeToggle={e => {
        if (e.newState === "open") setLinks(props.account ? copies(props.account, props) : []);
      }}>
      <strong>{local ? "Local notebook" : "Private hosted draft"}</strong>
      {local ? <>
        {props.editable ? <p>Edits save directly to files on this computer.</p> : <p>This preview is read-only. To edit text and code inline, add <code>--allow-edit</code> to your <code>models dev</code> command and reopen the printed link.</p>}
        {!links.length && <p>{!props.account && "Sign in to see hosted copies. "}Publish to save a private hosted draft and a release. You choose who can see the release.</p>}
        {!props.canPublish && <p>To publish, add <code>--allow-publish</code> to your command.</p>}
      </> : <>
        <p>Edits save to your account. Readers see the last version you published.</p>
        {!links.length && <p>To work locally, choose Files → Download source. Unzip the files and run <code>models dev --allow-edit</code> in the notebook folder.</p>}
      </>}
      {links.map(link => <div className="nb-copy" key={link.notebookId}>
        {local && <strong>{link.target ?? labels[link.mode]}</strong>}
        <Link to={local ? notebookPath(link.notebookId) : localNotebookPath(link.project)}>
          <Icon shape={local ? Cloud : Laptop} />{local ? "Edit hosted copy" : "Open local notebook"}
        </Link>
        <Link to={viewerPath(link.releaseId)}>View release</Link>
      </div>)}
      {!!links.length && !local && <p>Start <code>models dev</code> on this computer to open the local files. Add <code>--allow-edit</code> to edit them.</p>}
      <p className="muted">Local and hosted edits don’t sync automatically.</p>
    </div>
  </>;
}

export function LocalOrigin({ account, notebookId }: { account: string; notebookId: string }) {
  const [project, setProject] = useState<string>();
  useEffect(() => { setProject(copies(account, { notebookId })[0]?.project); }, [account, notebookId]);
  return project && <Link to={localNotebookPath(project)}>Open local notebook</Link>;
}
