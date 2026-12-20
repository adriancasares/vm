// Each sandbox mounts one model. Later map changes are already interactive.
let initialMaps: Promise<void>[] | undefined = [];

export function trackMap() {
  if (!initialMaps) return;
  let finish!: () => void;
  initialMaps.push(new Promise<void>(resolve => { finish = resolve; }));
  return finish;
}

export async function firstPaint() {
  const maps = initialMaps ?? [];
  initialMaps = undefined;
  // Let layout discover the faces actually used by the model. A map with
  // no visible layers or a stalled font must never block the viewer forever.
  const painted = async () => {
    await new Promise(requestAnimationFrame);
    await Promise.all([document.fonts.ready, ...maps]);
    await new Promise(requestAnimationFrame);
  };
  let timer: number | undefined;
  const limit = new Promise<void>(resolve => { timer = window.setTimeout(resolve, 3000); });
  await Promise.race([painted(), limit]);
  window.clearTimeout(timer);
}
