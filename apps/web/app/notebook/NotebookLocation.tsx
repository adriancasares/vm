import { useEffect, useState } from "react";
import { Link } from "react-router";
import { localNotebookPath } from "../lib/urls";
import { copies } from "../preview/receipts";

export function LocalOrigin({ account, releaseId }: { account: string; releaseId: string }) {
  const [project, setProject] = useState<string>();
  useEffect(() => { setProject(copies(account, { releaseId })[0]?.project); }, [account, releaseId]);
  return project && <Link to={localNotebookPath(project)}>Open local notebook</Link>;
}
