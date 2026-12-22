import { STATES } from "@models/map/ids";
import { lazy, Suspense, useState } from "react";
import type { StateIcon } from "@models/protocol";
import { avatarLabel, avatarPath, colors, faces, hats } from "../publish/options";

const AvatarDialog = lazy(() => import("./AvatarDialog"));

// Notebook IDs are random and stay the same across renames, imports and revisions.
export function notebookIcon(id: string): StateIcon {
  const pick = <T,>(choices: readonly T[], offset: number) =>
    choices[(id.charCodeAt(offset) * 128 + id.charCodeAt(offset + 1)) % choices.length];
  return {
    state: pick(STATES, 0)[1], color: pick(Object.keys(colors), 2),
    face: pick(faces.filter(face => face !== "None"), 4), hat: pick(hats, 6),
  };
}

export function NotebookAvatar({ icon, size }: { icon: StateIcon; size: number }) {
  return <img className="state-avatar" src={avatarPath(icon, "header")} alt={avatarLabel(icon)}
    width={size} height={size} />;
}

export function EditNotebookAvatar({ id, icon }: { id: string; icon: StateIcon }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="nb-avatar" aria-label="Change notebook avatar" title="Change avatar"
      aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <NotebookAvatar icon={icon} size={64} />
    </button>
    {open && <Suspense fallback={null}>
      <AvatarDialog id={id} icon={icon} original={notebookIcon(id)} onClose={() => setOpen(false)} />
    </Suspense>}
  </>;
}
