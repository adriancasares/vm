import { STATES } from "@models/map/ids";
import type { StateIcon } from "@models/protocol";
import { colors, currentFace, descriptionLimit, faces, hats } from "../../publish/options";
import { badRequest } from "../http";
import { optionalString } from "./validate";

export function stateIcon(value: unknown): StateIcon {
  if (!value || typeof value !== "object") throw badRequest("Invalid icon");
  const { state, face, color, hat } = value as Record<string, unknown>;
  if (typeof state !== "string" || !STATES.some(([, code]) => code === state)
    || typeof color !== "string" || !Object.hasOwn(colors, color)
    || typeof face !== "string" || !faces.some(name => name === currentFace(face))) {
    throw badRequest("Choose a valid state, color and expression.");
  }
  if (hat !== undefined && (typeof hat !== "string" || !hats.some(name => name === hat))) {
    throw badRequest("Choose a valid hat.");
  }
  return { state, face: currentFace(face), color, hat };
}

export const thumbnailKey = (id: string, image: string) => `thumbnails/${id}/${image}.png`;

export function cardDescription(value: unknown) {
  return optionalString(value, "description", descriptionLimit)?.trim() || undefined;
}
