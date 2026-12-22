import { useState, type FormEvent } from "react";
import { Link, redirect, useRevalidator } from "react-router";
import { mcpEndpoint } from "../lib/agent";
import { GrantFormFields, GrantFields, labels } from "../GrantFields";
import { oauthConfig } from "../server/api/oauth";
import { LibraryHeader } from "../LibraryHeader";
import { listKeys } from "../server/api/keys";
import { getServices } from "../server/context";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/agents";
import "./agents.css";

export const headers = () => ({ "Cache-Control": "private, no-store", "X-Frame-Options": "DENY" });

export async function loader({ request, context }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  if (caller?.via !== "cookie") throw redirect("/");
  const [models, keys] = await Promise.all([
    s.store.modelChoices(caller.user.id), listKeys(request, s),
  ]);
  return { account: libraryAccount(s.env, caller), models, keys, oauth: !!oauthConfig(s.env), origin: new URL(s.env.BETTER_AUTH_URL).origin };
}

function Copy({ value }: { value: string }) {
  const [status, setStatus] = useState("Copy");
  return <button type="button" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setStatus("Copied"); }
    catch { setStatus("Select and copy manually"); }
    setTimeout(() => setStatus("Copy"), 2000);
  }}>{status}</button>;
}

function Setup({ origin, oauth }: { origin: string; oauth: boolean }) {
  const url = mcpEndpoint(origin);
  const hosted = "Use a public HTTPS deployment to connect a hosted agent. This server is local.";
  const clients = {
    ChatGPT: [oauth
      ? "Add Models as a custom MCP app in ChatGPT. Use the server URL below, choose OAuth with client metadata (CIMD), then connect and approve your Models account."
      : hosted, url],
    Claude: [oauth
      ? "Add a custom connector in Claude with this server URL. Choose OAuth and Claude’s OAuth client (CIMD), then connect and approve your Models account."
      : hosted, url],
    "Claude desktop (local)": ["Create a token for all models and notebooks. Quit Claude, run this in the Models repository and paste the token when asked, then reopen Claude.",
      `pnpm --filter web claude:local --host ${origin}`],
    Codex: ["Set MODELS_TOKEN in the environment that launches Codex. Add this to ~/.codex/config.toml.",
      `[mcp_servers.models]
url = "${url}"
bearer_token_env_var = "MODELS_TOKEN"`],
    "Claude Code": ["Set MODELS_TOKEN before starting Claude Code. Merge this into your project’s .mcp.json.",
      JSON.stringify({ mcpServers: { models: { type: "http", url, headers: { Authorization: "Bearer ${MODELS_TOKEN}" } } } }, null, 2)],
    HTTP: ["Set MODELS_TOKEN and read the draft. POST creates a model with title and files. PATCH saves changed files with baseHash set to the draftHash you read.",
      `curl -H "Authorization: Bearer $MODELS_TOKEN" ${origin}/api/v1/model`],
  };
  const [client, setClient] = useState<keyof typeof clients>("ChatGPT");
  const [help, snippet] = clients[client];
  return <section>
    <h2>Connect your agent</h2>
    <label>Client
      <select value={client} onChange={e => setClient(e.target.value as keyof typeof clients)}>
        {Object.keys(clients).map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <p>{help}</p>
    <pre key={client}><code>{snippet}</code></pre>
    <div className="row"><Copy key={client} value={snippet} /></div>
    <p className="muted">{client === "ChatGPT" || client === "Claude"
      ? "OAuth covers all saved drafts, including private models. No manual token is needed. Try “List my models.”"
      : "Keep tokens out of chat and source control."}</p>
  </section>;
}

export default function Agents({ loaderData: { account, models, keys, origin, oauth } }: Route.ComponentProps) {
  const { revalidate } = useRevalidator();
  const [secret, setSecret] = useState<{ id: string; key: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function change(body: object, revoke?: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/v1/keys", {
        method: revoke ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError((await res.json() as { error: { message: string } }).error.message);
        return;
      }
      if (!revoke) setSecret(await res.json() as { id: string; key: string });
      else if (secret?.id === revoke) setSecret(undefined);
      await revalidate();
    } catch { setError("Could not confirm the change. Refresh to check your tokens."); }
    finally { setBusy(false); }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void change(Object.fromEntries(new FormData(e.currentTarget)));
  }
  return <main className="library">
    <title>Agent access · Models</title>
    <LibraryHeader {...account} />
    <div className="agents">
      <h1>Agent access</h1>
      <p>Once connected, <Link to="/">open a model</Link> and choose <strong>Add agents</strong> in the editor
        to copy a prompt for its saved draft.</p>
      {error && <p role="alert">{error}</p>}
      <div className="agent-grid">
        <Setup origin={origin} oauth={oauth} />
        <section>
          {secret ? <>
            <h2>Copy your token</h2>
            <p>This is the only time you’ll see it. Anyone with this token has the access you chose.</p>
            <code className="secret">{secret.key}</code>
            <div className="row"><Copy value={secret.key} /><button onClick={() => setSecret(undefined)}>Done</button></div>
          </> : <form onSubmit={submit}>
            <h2>Access token</h2>
            <GrantFormFields>
              <label>Token name<input name="name" placeholder="e.g. Codex on my laptop" maxLength={32} required /></label>
              <GrantFields models={models} />
              <div><button className="primary" disabled={busy}>Create token</button></div>
            </GrantFormFields>
          </form>}
        </section>
      </div>
      <h2>Manage access</h2>
      {!keys.length && <p className="muted">No connections yet.</p>}
      {keys.map(k => <div className="agent-key" key={k.id}>
        <div><strong>{k.name || "Unnamed"}</strong>
          <p>{k.scope === "legacy" ? "Legacy key · Full account access" : k.scope === "account" ? k.notebooks ? "MCP · All model drafts and notebooks" : "MCP · All model drafts" : labels[k.scope]}
            {k.artifactId && <> · {models.find(m => m.id === k.artifactId)?.title ?? "New model"} · {k.artifactId}</>}</p>
          {k.expiresAt && <small className="muted">Expires {new Date(k.expiresAt).toISOString().slice(0, 16).replace("T", " ")} UTC</small>}
        </div>
        <button disabled={busy} onClick={() => {
          if (confirm("Revoke this connection immediately?")) void change({ id: k.id }, k.id);
        }}>Revoke</button>
      </div>)}
    </div>
  </main>;
}
