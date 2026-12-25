// Runs in the page. A 5 × 5 median removes hairlines, such as county borders,
// that would turn to speckle in a tiny image. Lines of 2 CSS pixels or more survive
// at the 1.5 scale of a capture. An area average then shrinks the center square.
async function reduce({ source, size, radius }) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d");
  context.drawImage(image, (side - image.width) / 2, (side - image.height) / 2);
  const { data } = context.getImageData(0, 0, side, side);
  const clean = new Uint8Array(side * side * 3);
  const near = new Uint8Array((2 * radius + 1) ** 2);
  const clamp = v => Math.max(0, Math.min(side - 1, v));
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let c = 0; c < 3; c++) {
    let n = 0;
    for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
      near[n++] = data[(clamp(y + j) * side + clamp(x + i)) * 4 + c];
    }
    clean[(y * side + x) * 3 + c] = near.sort()[n >> 1];
  }
  const output = new ImageData(size, size);
  const step = side / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const total = [0, 0, 0];
    for (let j = Math.floor(y * step); j < (y + 1) * step && j < side; j++) {
      const high = Math.min(j + 1, (y + 1) * step) - Math.max(j, y * step);
      for (let i = Math.floor(x * step); i < (x + 1) * step && i < side; i++) {
        const weight = high * (Math.min(i + 1, (x + 1) * step) - Math.max(i, x * step));
        for (let c = 0; c < 3; c++) total[c] += weight * clean[(j * side + i) * 3 + c];
      }
    }
    for (let c = 0; c < 3; c++) output.data[(y * size + x) * 4 + c] = total[c] / step ** 2;
    output.data[(y * size + x) * 4 + 3] = 255;
  }
  canvas.width = canvas.height = size;
  context.putImageData(output, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

/** A square PNG for list rows, sharp up to 3x at 50 CSS pixels. */
export async function smallPreview(page, png, { size = 150, radius = 2 } = {}) {
  const source = "data:image/png;base64," + png.toString("base64");
  return Buffer.from(await page.evaluate(reduce, { source, size, radius }), "base64");
}
