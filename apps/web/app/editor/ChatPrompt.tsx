import { useEffect, useRef, useState } from "react";
import { viewerPath } from "../lib/urls";
import chatgpt from "./openai.svg";
import claude from "./claude.svg";

const destinations = [
  { name: "ChatGPT", icon: chatgpt, web: "https://chatgpt.com/?q=", desktop: "codex://threads/new?prompt=" },
  { name: "Claude", icon: claude, web: "https://claude.ai/new?q=", desktop: "claude://claude.ai/new?q=" },
];

function useMcpProviders(open: boolean) {
  const [providers, setProviders] = useState<string[] | null>();
  useEffect(() => {
    if (!open) return;
    let controller: AbortController;
    async function refresh() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const res = await fetch("/api/v1/keys?view=mcp", { signal });
        if (!res.ok) throw Error();
        const names = await res.json() as string[];
        if (!signal.aborted) setProviders(names);
      } catch {
        if (!signal.aborted) setProviders(null);
      }
    }
    setProviders(undefined);
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [open]);
  return providers;
}

type Props = { id: string; dirty: boolean };

function PromptPanel({ id, dirty }: Props) {
  const [open, setOpen] = useState(false);
  const providers = useMcpProviders(open);
  const field = useRef<HTMLTextAreaElement>(null);
  const modelUrl = new URL(viewerPath(id), window.location.origin).href;
  const initial = `Use Models MCP to open this draft with start_edit and read_model. Ask what I’d like to change.\n\n${modelUrl}`;
  const [prompt, setPrompt] = useState(initial);
  const sensitive = /X-Reply-(Code|Token)\s*:|\bBearer\s+\S+|\bmdl_(agent|edit|refresh)_/i.test(prompt);
  const query = prompt.trim() && !sensitive ? encodeURIComponent(prompt) : "";
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState("copied");
    } catch {
      field.current?.select();
      setCopyState("manual");
    }
  }

  return <div id="chat-request" popover="auto" role="dialog" aria-label="Add agents"
    onToggle={event => {
      setOpen(event.newState === "open");
      if (event.newState === "closed") setCopyState("idle");
    }} className="agent-menu">
    <div className="agent-heading">
      <label htmlFor="chat-prompt">Prompt</label>
      <button type="button" disabled={!prompt.trim()} onClick={copy} aria-live="polite">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="5.5" y="5.5" width="8" height="9" rx="1.5"/>
          <path d="M3.5 10.5A1.5 1.5 0 0 1 2 9V3a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 10 3v.5"/>
        </svg>
        {copyState === "copied" ? "Copied" : "Copy prompt"}
      </button>
    </div>
    <textarea id="chat-prompt" ref={field} rows={5} value={prompt} spellCheck={false}
      onChange={e => { setPrompt(e.target.value); setCopyState("idle"); }} />
    {copyState === "manual" && <p role="alert">Copy the selected prompt manually.</p>}
    {sensitive ? <p role="alert">Remove credentials before opening a chat.</p>
      : prompt !== initial && prompt.trim() && <p>Launch links include your prompt. Leave out private details.</p>}
    {dirty && <p>Agents see the saved draft. Save to include your changes.</p>}
    <div className="agent-links" role="group" aria-label="Open in">
      {destinations.map(({ name, icon, web, desktop }) => <div className="agent-provider" key={name}>
        <img src={icon} width="18" height="18" alt="" />
        <span>{name}</span>
        <a href={query ? web + query : undefined} aria-disabled={!query} target="_blank" rel="noopener noreferrer"
          aria-label={`Open in ${name} Web`}>Web
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
            <path d="M3 9 9 3M3 3h6v6"/>
          </svg>
        </a>
        <a href={query ? desktop + query : undefined} aria-disabled={!query} rel="noreferrer"
          aria-label={`Open in ${name} Desktop`}>Desktop
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="9" rx="1.5"/>
            <path d="M8 12v2m-3 0h6"/>
          </svg>
        </a>
      </div>)}
    </div>
    <div className="agent-status">
      <span aria-live="polite" data-connected={!!providers?.length}>
        {providers === undefined ? "Checking MCP…" : providers === null ? "MCP status unavailable"
          : providers.length ? `${providers.join(" and ")} connected via MCP` : "MCP not connected"}
      </span>
      <a href="/agents" target="_blank" rel="noopener">{providers?.length === 0 ? "Set up" : "Manage"}</a>
    </div>
  </div>;
}

export function ChatPrompt(props: Props) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return <>
    <button type="button" disabled={!hydrated} popoverTarget="chat-request" aria-haspopup="dialog" className="chat-trigger">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
        strokeLinecap="round" aria-hidden="true">
        <circle cx="6" cy="5" r="2.7"/>
        <path d="M1.5 14a4.5 4.5 0 0 1 9 0M13 5v5m-2.5-2.5h5"/>
      </svg>
      Add agents
    </button>
    {hydrated && <PromptPanel {...props} />}
  </>;
}
