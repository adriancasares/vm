import { useState } from "react";
import type { WorkerInfo } from "@models/protocol";
import { api } from "./client";

function Secret({ token }: { token: string }) {
  return <label>Copy this token now. It won’t be shown again.
    <input aria-label="Access token" readOnly value={token} onFocus={e => e.target.select()} />
  </label>;
}

export function Access({ id, host, workerId, onWorker }: {
  id: string; host: string; workerId: string; onWorker: (worker?: WorkerInfo) => void;
}) {
  const [device, setDevice] = useState("");
  const [agent, setAgent] = useState("");
  const [error, setError] = useState("");
  const endpoint = "notebooks/" + id + "/access";
  async function submit(task: () => Promise<void>) {
    setError("");
    try { await task(); } catch (e) { setError((e as Error).message); }
  }
  return <>
    <details className="nb-worker"><summary>Worker setup</summary>
      <p>SQL and Python run on your computer. You can edit, inspect saved results and open standalone views without a worker. Start the worker from the Models repository.</p>
      <form className="row" onSubmit={e => {
        e.preventDefault();
        const name = new FormData(e.currentTarget).get("name");
        void submit(async () => {
          const result = await api<{ token: string; worker: WorkerInfo }>("workers", "POST", { name });
          setDevice(result.token);
          onWorker(result.worker);
        });
      }}>
        <input name="name" aria-label="Worker name" defaultValue="My computer" maxLength={100} required />
        <button>Register worker</button>
      </form>
      {device && <Secret token={device} />}
      <p>Run in a terminal and enter the worker token when prompted. Leave it running. It reconnects on its own after an interruption.</p>
      <p><strong>Docker</strong> runs offline. Build the image once.</p>
      <pre>docker build -t models-notebook:local workers/local{"\n"}uv run --python 3.12 workers/local/worker.py --host {host}</pre>
      <details><summary>Native Python with network access</summary>
        <p>Only run trusted notebooks. Code runs as your user and can access your files, credentials and network.
          This command limits execution to this notebook, including runs requested by authorized agents.</p>
        <pre>uv run --python 3.12 --with-requirements workers/local/requirements.txt workers/local/worker.py --native --host {host} --notebook {id}</pre>
      </details>
      {workerId && <button onClick={() => {
        if (confirm("Revoke the selected worker and cancel its active runs?")) void submit(async () => {
          await api("workers?id=" + workerId, "DELETE");
          setDevice(""); onWorker();
        });
      }}>Revoke selected worker</button>}
    </details>
    <details><summary>Agent access</summary>
      <p>Give an MCP client access to this notebook for one hour. Connect to <code>{host}/mcp</code> with a bearer token.</p>
      <form onSubmit={e => {
        e.preventDefault();
        const scopes = ["notebook:read", ...new FormData(e.currentTarget).getAll("scope")];
        void submit(async () => {
          const result = await api<{token: string}>(endpoint, "POST", { scopes, workerId: workerId || undefined });
          setAgent(result.token);
        });
      }}>
        <label><input type="checkbox" checked disabled readOnly /> Read notebook</label>
        <label><input type="checkbox" name="scope" value="notebook:edit" /> Edit files</label>
        <label><input type="checkbox" name="scope" value="run:read" /> Read runs and results</label>
        <label><input type="checkbox" name="scope" value="run:request" disabled={!workerId} /> Request runs on the selected worker</label>
        <div className="row"><button>Issue token</button>
          <button type="button" onClick={() => void submit(async () => {
            await api(endpoint, "DELETE"); setAgent("");
          })}>Revoke all notebook tokens</button>
        </div>
      </form>
      {agent && <Secret token={agent} />}
    </details>
    {error && <p role="alert">{error}</p>}
  </>;
}
