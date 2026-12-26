import { useRef, useState } from "react";
import { SquareTerminal } from "lucide";
import { Icon } from "../notebook/Icon";
import { enterPairingCode, requestPairingCode } from "./client";

export function PairingPrompt({ project, connected }: { project: string; connected: () => void }) {
  const [requested, setRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);
  async function request() {
    setBusy(true);
    setError("");
    setCode("");
    try {
      await requestPairingCode(project);
      setRequested(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); field.current?.focus(); }
  }
  async function connect() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await enterPairingCode(project, code);
      connected();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      field.current?.select();
    }
  }

  return <section className="local-pair">
    <title>Pair this browser · Models</title>
    <div className="row"><Icon shape={SquareTerminal} />Local notebook</div>
    <h1>Pair this browser</h1>
    <p>Request a code from the terminal running <code>votermodels open</code> for this notebook on this computer.</p>
    <code className="pair-project">{project.slice("/preview/".length)}</code>
    <button type="button" className={requested ? "" : "primary"} disabled={busy} onClick={request}>
      {requested ? "Request another code" : "Request pairing code"}
    </button>
    {requested && <p role="status">Check your terminal. The code expires in two minutes.</p>}
    <form onSubmit={event => { event.preventDefault(); void connect(); }}>
      <label htmlFor="pair-code">Pairing code</label>
      <div className="row">
        <input id="pair-code" ref={field} autoComplete="one-time-code" inputMode="numeric" placeholder="00000000"
          required pattern="[0-9]{8}" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))} />
        <button type="submit" className="primary" disabled={busy || code.length !== 8}>Connect</button>
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    <p className="muted">This browser will remember the notebook. Keep the code private.</p>
  </section>;
}
