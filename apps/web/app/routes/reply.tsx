import { useEffect, useState, type FormEvent } from "react";
import { chatEndpoint, type ChatExchange } from "../lib/chat";
import "../editor/chat.css";

export const meta = () => [{ title: "Send a suggestion · Models" }, { name: "robots", content: "noindex" }];

export default function Reply() {
  const [file, setFile] = useState<ChatExchange>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => setBusy(false), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(chatEndpoint, {
        credentials: "omit", redirect: "error",
        ...(file ? {
          method: "PUT", headers: { "X-Reply-Token": file.replyToken }, body: String(form.get("source")),
        } : {
          method: "POST", headers: { "X-Reply-Code": String(form.get("code")).trim() },
        }),
      });
      if (!response.ok) setError((await response.json() as { error: { message: string } }).error.message);
      else if (!file) setFile(await response.json() as ChatExchange);
      else {
        setFile(undefined);
        setSent(true);
      }
    } catch {
      setError(file ? "Couldn’t confirm delivery. Return the complete file in the chat."
        : "Couldn’t load the file. If the code was used, ask for fresh instructions.");
    } finally { setBusy(false); }
  }

  return <main>
    <div className="chat-box">
      <h1>Send a model suggestion</h1>
      {sent ? <p role="status">Suggestion sent for review. The draft is unchanged.</p> : <>
        <p>{file ? "Edit " + file.entry + " here. Reloading loses your chance to reply."
          : "Use the code once to load the current file and suggest an edit. No sign-in required."}</p>
        {file && <>
          <small>Available until {new Date(file.expires).toLocaleTimeString()}</small>
          {file.tools.map(tool => <p key={tool.name}>{tool.description}</p>)}
        </>}
        <form method="post" autoComplete="off" onSubmit={submit}>
          {file ? <label>Proposed file
            <textarea disabled={busy} name="source" defaultValue={file.source} required spellCheck={false} rows={12} />
          </label> : <label>Reply code
            <input disabled={busy} name="code" required spellCheck={false} />
          </label>}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{file ? "Send suggestion" : "Load file"}</button>
        </form>
      </>}
    </div>
  </main>;
}
