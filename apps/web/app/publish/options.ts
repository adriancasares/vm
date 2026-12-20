import type { StateIcon } from "@models/protocol";

export const colors = {
  mint: "#8ec9ac", honey: "#edbf67", peach: "#ef9879", rose: "#df99ac",
  iris: "#b3a7df", sky: "#8ebfdf",
};
export const faces = ["Happy", "Side-eye", "Laugh", "Wink", "Worried", "Surprised", "Sleepy", "None"] as const;
export const hats = ["None", "Cap", "Cowboy", "Crown", "Beanie"] as const;
export const defaultIcon: StateIcon = { state: "TX", color: "honey", face: "Happy" };

// Older cards and clients can still send the original expression names.
export function currentFace(face: string) {
  switch (face) {
    case "Cool": return "Side-eye";
    case "Specs": return "Happy";
    case "Stars": return "Laugh";
    default: return face;
  }
}

export const coverWidth = 800;
export const coverHeight = 450;
export const descriptionLimit = 240;
