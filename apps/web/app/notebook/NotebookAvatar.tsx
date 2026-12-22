import { STATES } from "@models/map/ids";
import type { StateIcon } from "@models/protocol";
import { avatarLabel, avatarPath, colors, faces, hats } from "../publish/options";

// Notebook IDs are random and stay the same across renames, imports and revisions.
export function notebookIcon(id: string): StateIcon {
  const pick = <T,>(choices: readonly T[], offset: number) =>
    choices[(id.charCodeAt(offset) * 128 + id.charCodeAt(offset + 1)) % choices.length];
  return {
    state: pick(STATES, 0)[1], color: pick(Object.keys(colors), 2),
    face: pick(faces.filter(face => face !== "None"), 4), hat: pick(hats, 6),
  };
}

export function NotebookAvatar({ id, size }: { id: string; size: number }) {
  const icon = notebookIcon(id);
  return <img className="state-avatar" src={avatarPath(icon, "header")} alt={avatarLabel(icon)}
    width={size} height={size} />;
}
