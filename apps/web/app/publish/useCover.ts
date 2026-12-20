import { useEffect, useMemo, useState } from "react";
import { coverHeight as height, coverWidth as width } from "./options";

const initial = { zoom: 1, x: 0, y: 0 };

function crop(bitmap: ImageBitmap, { zoom, x, y }: typeof initial) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  const scale = Math.min(width / bitmap.width, height / bitmap.height) * zoom;
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.imageSmoothingQuality = "high";
  const left = (width - w + x * Math.abs(width - w)) / 2;
  const top = (height - h + y * Math.abs(height - h)) / 2;
  ctx.drawImage(bitmap, left, top, w, h);
  return canvas.toDataURL("image/png");
}

// Undefined keeps the stored thumbnail. Null removes it. A new bitmap stays
// local until the author explicitly submits the cropped card.
export function useCover() {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>();
  const [position, setPosition] = useState(initial);
  useEffect(() => () => bitmap?.close(), [bitmap]);
  const thumbnail = useMemo(() => bitmap ? crop(bitmap, position) : bitmap, [bitmap, position]);

  async function load(blob: Blob) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type) || blob.size > 16_000_000) {
      throw Error("Choose a PNG, JPEG or WebP up to 16 MB.");
    }
    const next = await createImageBitmap(blob).catch(() => { throw Error("Couldn’t read this image. Try a different file."); });
    setPosition(initial);
    setBitmap(next);
  }

  return {
    thumbnail, position, setPosition, load,
    reset: () => setPosition(initial),
    clear: () => setBitmap(null),
    restore: () => setBitmap(undefined),
  };
}
