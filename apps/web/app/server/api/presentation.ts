import { STATES } from "@models/map/ids";
import type { ArtifactMeta, StateIcon } from "@models/protocol";
import { colors, coverHeight, coverWidth, descriptionLimit, faces, parts } from "../../publish/options";
import { badRequest } from "../http";
import type { Services } from "../services";
import { newId } from "../store/id";
import type { PublishChanges } from "../store/store";
import { LIMITS, optionalString, optionalVisibility } from "./validate";

function stateIcon(value: unknown): StateIcon {
  if (!value || typeof value !== "object") throw badRequest("Invalid icon");
  const input = value as Record<string, unknown>;
  const { state, face, color } = input;
  if (typeof state !== "string" || !STATES.some(([, code]) => code === state)
    || typeof color !== "string" || !Object.hasOwn(colors, color)
    || typeof face !== "string" || !faces.some(name => name === face)) {
    throw badRequest("Choose a valid state, color and expression.");
  }
  const icon: StateIcon = { state, face, color };
  for (const key of Object.keys(parts) as (keyof typeof parts)[]) {
    const choice = input[key];
    if (choice === undefined) continue;
    if (typeof choice !== "string" || !parts[key].some(name => name === choice)) {
      throw badRequest(`Invalid avatar option for ${key}.`);
    }
    icon[key] = choice;
  }
  return icon;
}

export const thumbnailKey = (id: string, image: string) => `thumbnails/${id}/${image}.png`;

// Accept only the bounded PNG format produced by the editor, never SVG or URLs.
function png(value: unknown) {
  const prefix = "data:image/png;base64,";
  const invalid = badRequest(`Use a ${coverWidth} × ${coverHeight} PNG thumbnail.`);
  if (typeof value !== "string" || !value.startsWith(prefix) || value.length > 2_100_000) throw invalid;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(value.slice(prefix.length)), c => c.charCodeAt(0));
  } catch {
    throw invalid;
  }
  const view = new DataView(bytes.buffer);
  if (bytes.length < 57 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
    || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452
    || view.getUint32(16) !== coverWidth || view.getUint32(20) !== coverHeight
    || view.getUint32(bytes.length - 8) !== 0x49454e44) throw invalid;
  return bytes.buffer;
}

export async function publication(s: Services, artifact: ArtifactMeta, hash: string,
                                  body: Record<string, unknown>): Promise<PublishChanges> {
  const title = optionalString(body.title, "title", LIMITS.maxTitleLength)?.trim();
  if (body.title !== undefined && !title) throw badRequest("Enter a title.");
  const visibility = optionalVisibility(body.visibility);
  if (body.visibility !== undefined && !visibility) throw badRequest("Choose a visibility.");
  const changes: PublishChanges = { title, visibility };
  if (body.description === undefined && body.icon === undefined && body.thumbnail === undefined) return changes;

  const card = { ...artifact.presentation };
  if (body.description !== undefined) {
    card.description = optionalString(body.description, "description", descriptionLimit)?.trim() || undefined;
  }
  if (body.icon !== undefined) card.icon = body.icon === null ? undefined : stateIcon(body.icon);
  if (body.thumbnail === null) delete card.thumbnail;
  else if (body.thumbnail !== undefined) {
    const bytes = png(body.thumbnail);
    // A new key even for a recrop of the same revision. Only the current
    // pointer is readable, and it changes after a successful upload.
    card.thumbnail = hash + "-" + newId();
    await s.artifacts.put(thumbnailKey(artifact.id, card.thumbnail), bytes, { httpMetadata: { contentType: "image/png" } });
  }
  return { ...changes, presentation: card };
}
