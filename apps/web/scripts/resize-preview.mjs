// Runs in the page. Browsers shrink large images quickly but unevenly, which drops
// some thin lines and keeps others. Averaging every source pixel treats them all alike.
async function reduce({ source, width, square, radius }) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const side = Math.min(image.width, image.height);
  const w = square ? side : image.width;
  const h = square ? side : image.height;
  const height = Math.round(width * h / w);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d");
  context.drawImage(image, (w - image.width) / 2, (h - image.height) / 2);
  let { data } = context.getImageData(0, 0, w, h);

  // A median removes lines narrower than about half its window and keeps edges sharp.
  if (radius) {
    const clean = new Uint8Array(data.length);
    const near = new Uint8Array((2 * radius + 1) ** 2);
    const clamp = (v, end) => Math.max(0, Math.min(end - 1, v));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let n = 0;
      for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
        near[n++] = data[(clamp(y + j, h) * w + clamp(x + i, w)) * 4 + c];
      }
      clean[(y * w + x) * 4 + c] = near.sort()[n >> 1];
    }
    data = clean;
  }

  const output = new ImageData(width, height);
  const dx = w / width, dy = h / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const total = [0, 0, 0];
    for (let j = Math.floor(y * dy); j < (y + 1) * dy && j < h; j++) {
      const part = Math.min(j + 1, (y + 1) * dy) - Math.max(j, y * dy);
      for (let i = Math.floor(x * dx); i < (x + 1) * dx && i < w; i++) {
        const weight = part * (Math.min(i + 1, (x + 1) * dx) - Math.max(i, x * dx));
        for (let c = 0; c < 3; c++) total[c] += weight * data[(j * w + i) * 4 + c];
      }
    }
    for (let c = 0; c < 3; c++) output.data[(y * width + x) * 4 + c] = total[c] / (dx * dy);
    output.data[(y * width + x) * 4 + 3] = 255;
  }
  canvas.width = width;
  canvas.height = height;
  context.putImageData(output, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

async function resize(page, png, options) {
  const source = "data:image/png;base64," + png.toString("base64");
  return Buffer.from(await page.evaluate(reduce, { source, square: false, radius: 0, ...options }), "base64");
}

/** The whole capture at a card's size. */
export const cardPreview = (page, png, width) => resize(page, png, { width });

/**
 * A square for list rows, sharp up to 3x at 50 CSS pixels. Hairlines such as county
 * borders are unreadable there, so drop them. At the 1.5 scale of a capture, lines of
 * 2 CSS pixels or more survive.
 */
export const smallPreview = (page, png) => resize(page, png, { width: 150, square: true, radius: 2 });
