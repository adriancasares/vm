import type { StateIcon } from "@models/protocol";
import { useLayoutEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { AvatarPicker } from "../publish/AvatarPicker";
import "../publish/publish.css";
import { api } from "./client";

interface Props {
  id: string;
  icon: StateIcon;
  original: StateIcon;
  onClose: () => void;
}

export default function AvatarDialog({ id, icon, original, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(icon);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { revalidate } = useRevalidator();
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api("notebooks/" + id, "PATCH", { icon: draft });
      await revalidate();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return <dialog className="publisher nb-avatar-picker" aria-label="Notebook avatar" ref={dialog}
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <header className="publisher-row">
      <strong>Notebook avatar</strong>
      <button className="plain" type="button" disabled={saving} onClick={() => setDraft(original)}>Reset</button>
    </header>
    <fieldset disabled={saving}>
      <AvatarPicker icon={draft} active change={setDraft} />
      {error && <p role="alert">{error}</p>}
    </fieldset>
    <footer className="publisher-row">
      <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
      <button className="commit" type="button" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save avatar"}</button>
    </footer>
  </dialog>;
}
