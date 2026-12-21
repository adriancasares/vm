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
  // Discover fonts during layout now. Chrome can suspend animation frames in
  // a hidden cross-origin iframe until the host has already revealed it.
  document.body.getBoundingClientRect();
  const ready = Promise.all([document.fonts.ready, ...maps]);
  let timer: number | undefined;
  const limit = new Promise<void>(resolve => { timer = window.setTimeout(resolve, 3000); });
  await Promise.race([ready, limit]);
  window.clearTimeout(timer);
}
