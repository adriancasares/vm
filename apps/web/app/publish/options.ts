import type { StateIcon } from "@models/protocol";

export const colors = {
  mint: "#68d5ac", honey: "#ffca5c", peach: "#ff936e", rose: "#ff91b8",
  iris: "#afa1ff", sky: "#72c4ff",
};
export const faces = ["Happy", "Side-eye", "Specs", "Laugh", "Wink", "Cool", "Surprised", "Sleepy", "Stars", "None"] as const;
export const parts = {
  mouth: ["Auto", "Smile", "Grin", "Smirk", "Ooh", "Flat", "None"],
  hat: ["None", "Cap", "Cowboy", "Crown", "Beanie"],
  arms: ["None", "Wave", "Relaxed", "Cheer", "Strut"],
  prop: ["None", "Pennant", "Flower", "Coffee", "Ice cream"],
  shoes: ["None", "Sneakers", "Boots", "Skates", "Loafers"],
} as const;
export const defaultIcon: StateIcon = { state: "TX", color: "honey", face: "Happy", arms: "Wave", shoes: "Sneakers", hat: "Cap" };

export const coverWidth = 800;
export const coverHeight = 450;
export const descriptionLimit = 240;
