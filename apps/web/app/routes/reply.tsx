import { useEffect, useState, type FormEvent } from "react";
import "../editor/chat.css";

export const meta = () => [{ title: "Send a suggestion · Models" }, { name: "robots", content: "noindex" }];

export default function Reply() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(true);
  useEffect(() => setBusy(false), []);
  const [error, setError] = useState("");
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await fetch("/api/v1/chat", {
        method: "PUT", credentials: "omit", headers: { "X-Reply-Code": String(form.get("code")).trim() },
        body: String(form.get("source")),
      });
      if (response.ok) setSent(true);
      else setError((await response.json() as { error: { message: string } }).error.message);
    } catch { setError("Couldn’t confirm delivery. Return the complete file in the chat."); }
    finally { setBusy(false); }
  }
  return <main>
    <div className="chat-box">
      <h1>Send a model suggestion</h1>
      {sent ? <p role="status">Suggestion sent for review. The draft is unchanged.</p> : <>
        <p>Send one complete source file to the owner’s open editor. No sign-in required.</p>
        <form method="post" onSubmit={send}>
          <label>Reply code<input disabled={busy} name="code" required autoComplete="off" spellCheck={false} /></label>
          <label>Proposed file<textarea disabled={busy} name="source" required spellCheck={false} rows={12} /></label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>Send suggestion</button>
        </form>
      </>}
    </div>
  </main>;
}
