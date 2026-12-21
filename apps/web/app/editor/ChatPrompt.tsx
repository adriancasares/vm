import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { viewerPath } from "../lib/urls";
import "./chat.css";

const destinations = [
  { provider: "ChatGPT", url: "https://chatgpt.com/" },
  { provider: "ChatGPT", url: "codex://threads/new", desktop: true },
  { provider: "Claude", url: "https://claude.ai/new" },
  { provider: "Claude", url: "claude://claude.ai/new", desktop: true },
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
  const [prompt, setPrompt] = useState(() =>
    `Help me edit ${new URL(viewerPath(id), window.location.origin).href}

Use Models MCP to call start_edit with this URL, then read_model. Ask what I want to change before editing. If Models is unavailable, help me connect it.`);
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
    }} className="chat-box chat-popover">
    <div className="chat-line">
      <label htmlFor="chat-prompt">Prompt</label>
      <button className="primary" disabled={!prompt.trim()} onClick={copy} aria-live="polite">
        {copyState === "copied" ? "Copied" : "Copy prompt"}
      </button>
    </div>
    <textarea id="chat-prompt" ref={field} rows={7} value={prompt}
      onChange={e => { setPrompt(e.target.value); setCopyState("idle"); }} />
    {dirty && <small>Agents see the saved draft. Save your changes to include them.</small>}
    <div className="chat-destinations" role="group" aria-labelledby="chat-open">
      <div className="chat-line">
        <strong id="chat-open">Open in</strong>
        <small aria-live="polite">
          {providers === undefined ? "Checking MCP…" : providers === null ? "MCP status unavailable"
            : providers.length ? `${providers.join(" and ")} connected via MCP` : "MCP not connected"}
          {" · "}<a href="/agents" target="_blank" rel="noopener">{providers?.length === 0 ? "Set up" : "Manage"}</a>
        </small>
      </div>
      {destinations.map(({ provider, url, desktop }) => {
        const name = desktop ? provider + " Desktop" : provider;
        return <button key={name} type="button" disabled={!prompt.trim()}
          data-connected={providers?.includes(provider) || undefined}
          aria-label={`Open in ${name}`} onClick={() => {
            // Keep prompt text out of URLs and start both actions during the click.
            void copy();
            window.open(url, desktop ? "_self" : "_blank", "noopener,noreferrer");
          }}>{name}</button>;
      })}
    </div>
    {copyState === "manual" ? <p role="alert">Copy the selected prompt manually and paste it in your chat.</p>
      : <small>Each button copies the prompt. Paste it in the new chat.</small>}
  </div>;
}

export function ChatPrompt(props: Props) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return <>
    <button type="button" disabled={!hydrated} popoverTarget="chat-request" className="chat-trigger">
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path fill="currentColor" d="M8 0l1.7 4.6L14.5 6 9.7 7.6 8 12.5 6.3 7.6 1.5 6l4.8-1.4zM13 10.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>
      </svg>
      Add agents
    </button>
    {hydrated && createPortal(<PromptPanel {...props} />, document.body)}
  </>;
}
