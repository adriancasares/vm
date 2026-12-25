// Drives the free navigation story in Chromium and reports what each gesture
// costs. See "Navigation performance" in ../README.md.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values: args } = parseArgs({ options: {
  // Only check amounts of work, which don't depend on the machine. For CI.
  counts: { type: 'boolean', default: false },
  // Measure without failing.
  report: { type: 'boolean', default: false },
  // Reuse the last gallery build.
  'no-build': { type: 'boolean', default: false },
  renderer: { type: 'string', multiple: true },
  // Slow the CPU down by this factor, as a stand-in for weaker hardware.
  cpu: { type: 'string', default: '1' },
  phone: { type: 'boolean', default: false },
  // Pan through regions with many metros, or few, at a scale that shows their detail.
  tour: { type: 'boolean', default: false },
  // Run one gesture, such as 'point at names'.
  gesture: { type: 'string' },
  // Extra story parameters, such as metros=off.
  query: { type: 'string', default: '' },
  json: { type: 'string' },
  url: { type: 'string' },
} });
const cpu = Number(args.cpu);
const renderers = args.renderer ?? (args.counts ? ['svg'] : ['svg', 'webgl']);

// Per gesture. A frame at 60 fps has 16.7 ms.
const LIMITS = {
  p95: 16.7, settle: 50,
  storyRenders: 6, measured: 260, nodes: 9000,
};

const root = join(import.meta.dirname, '..');
const dist = join(root, 'build');
if (!args.url && !args['no-build']) {
  const { status } = spawnSync('pnpm', ['build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  if (status) process.exit(status);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = join(dist, normalize(new URL(req.url, 'http://x').pathname));
  const file = path.startsWith(dist) && existsSync(path) && statSync(path).isFile() ? path : undefined;
  if (!file && extname(path)) return res.writeHead(404).end();
  const found = file ?? join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(found)] ?? 'application/octet-stream' });
  createReadStream(found).pipe(res);
});
if (!args.url) await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = args.url ?? `http://127.0.0.1:${server.address().port}`;

const screen = args.phone
  ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
  : { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 };
const flags = args.counts ? [] : [
  // Emulating a dense screen isn't enough: WebGL canvases would still draw at 1×.
  `--force-device-scale-factor=${screen.deviceScaleFactor}`,
  // Without the display's cap, the time between frames is what a frame costs.
  '--disable-frame-rate-limit', '--disable-gpu-vsync', '--enable-gpu', '--ignore-gpu-blocklist',
  ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
];
// Bundled Chromium runs headless without a GPU. Timings need the installed Chrome.
const browser = await chromium.launch({ headless: true, args: flags, ...(!args.counts && { channel: 'chrome' }) });
const scratch = mkdtempSync(join(tmpdir(), 'map-perf-'));

/** Runs in the page. Each step moves the camera once per frame. */
function install() {
  const measureText = CanvasRenderingContext2D.prototype.measureText;
  window.work = { storyRenders: 0, measured: 0, nodes: 0 };
  CanvasRenderingContext2D.prototype.measureText = function (text) { window.work.measured++; return measureText.call(this, text); };
  // The gestures below use a made-up pointer id, which can't be captured.
  Element.prototype.setPointerCapture = () => {};
  // Browsers slow down frames in which nothing changes. Keep something changing.
  const pulse = document.createElement('i');
  pulse.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;background:#000';
  addEventListener('DOMContentLoaded', () => document.body.append(pulse));
  const pause = ms => new Promise(done => setTimeout(done, ms));
  const frames = (n, step) => new Promise(done => {
    const times = [];
    let i = 0, last;
    const tick = () => {
      const now = performance.now();
      if (last) times.push(now - last);
      last = now;
      if (i >= n) return done(times);
      pulse.style.opacity = i % 2 ? '0.5' : '0.6';
      step(i++);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  /**
   * Takes real time, so that downloads arrive during the gesture as they do for a
   * person. Moves every 8 ms. Frames in between are mostly empty, so they count
   * only when something held them up. Never idles: see `pulse`.
   */
  const paced = (ms, step) => new Promise(done => {
    const times = [];
    let start, last, moved = 0, stepped = false, odd = false, warm = 0;
    const tick = () => {
      const now = performance.now();
      // The first frames after a pause arrive late whatever the page does.
      if (warm++ < 20) {
        start = last = now;
        pulse.style.opacity = (odd = !odd) ? '0.5' : '0.6';
        return requestAnimationFrame(tick);
      }
      if (stepped || now - last > 4) times.push(now - last);
      last = now;
      const t = Math.min(1, (now - start) / ms);
      pulse.style.opacity = (odd = !odd) ? '0.5' : '0.6';
      if (stepped && t === 1 && moved >= start + ms) return done(times);
      stepped = now - moved >= 8 || t === 1;
      if (stepped) { moved = now; step(t); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const map = () => document.querySelector('.free-stage [role=region]');
  const middle = () => { const r = map().getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const wheel = deltaY => { const [clientX, clientY] = middle(); map().dispatchEvent(new WheelEvent('wheel', { deltaY, clientX, clientY, bubbles: true, cancelable: true })); };
  const pointer = (type, x, y, pointerId = 1) => { const [cx, cy] = middle(); map().dispatchEvent(new PointerEvent(type, { pointerId, button: 0, buttons: 1, clientX: cx + x, clientY: cy + y, bubbles: true })); };
  const circle = async (n, rx, ry) => {
    pointer('pointerdown', 0, 0);
    const times = await frames(n, i => pointer('pointermove', rx * Math.sin(i / 8), ry * Math.sin(i / 11)));
    pointer('pointerup', 0, 0);
    return times;
  };
  const drags = async legs => {
    const times = [];
    for (const [dx, dy] of legs) {
      pointer('pointerdown', -dx / 2, -dy / 2);
      times.push(...await paced(500, t => pointer('pointermove', dx * (t - 0.5), dy * (t - 0.5))));
      pointer('pointerup', 0, 0);
    }
    return times;
  };
  const gestures = {
    tour: legs => drags(legs),
    'drag in metro': () => circle(90, 180, 120),
    // Shows and hides one area after another, as a pointer crossing names does.
    'point at names': async () => {
      const names = [...map().querySelectorAll('[data-metro]')].slice(0, 4), times = [];
      for (const name of [...names, ...names]) {
        const at = target => target.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'mouse', bubbles: true }));
        times.push(...await paced(350, () => at(name.isConnected ? name : map())));
        times.push(...await paced(450, () => at(map())));
      }
      return times;
    },
    // Atlanta stays on show, and everything around it dim, while the map moves.
    'drag held metro': async () => {
      map().querySelector('[aria-label="Show the Atlanta area"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await pause(400);
      const times = await circle(90, 180, 120);
      map().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return times;
    },
    'zoom out': () => frames(70, () => wheel(16)),
    'drag region': () => circle(90, 220, 140),
    // Crosses state lines, so shapes and metros load and unload on the way.
    'cross country': async () => {
      const times = [];
      for (let leg = 0; leg < 4; leg++) {
        pointer('pointerdown', -240, 0);
        times.push(...await frames(30, i => pointer('pointermove', 16 * i - 240, 0)));
        pointer('pointerup', 0, 0);
      }
      return times;
    },
    'zoom in': () => frames(70, () => wheel(-16)),
    pinch: async () => {
      pointer('pointerdown', -60, 0, 1);
      pointer('pointerdown', 60, 0, 2);
      const times = await frames(60, i => { const d = 60 + 50 * Math.sin(i / 10); pointer('pointermove', -d, 0, 1); pointer('pointermove', d, 0, 2); });
      pointer('pointerup', 0, 0, 1);
      pointer('pointerup', 0, 0, 2);
      return times;
    },
  };
  window.gesture = async (name, options) => {
    let nodes = 0;
    const observer = new MutationObserver(list => { for (const m of list) nodes += m.addedNodes.length + m.removedNodes.length; });
    observer.observe(map(), { childList: true, subtree: true });
    Object.assign(window.work, { storyRenders: 0, measured: 0 });
    const times = await gestures[name](options);
    // Include work deferred until the map comes to rest.
    await pause(300);
    observer.disconnect();
    return { times: times.slice(2), storyRenders: window.work.storyRenders, measured: window.work.measured, nodes };
  };
  /** Time from the last notch of a mouse wheel until places stop moving on screen. */
  window.settle = async () => {
    const place = () => [...map().querySelectorAll('text')].find(t => t.textContent === 'Atlanta')?.getBoundingClientRect();
    let last = 0, moved = 0, before, watching = true;
    const watch = () => {
      const now = place();
      if (now && before && Math.hypot(now.left - before.left, now.top - before.top) > 0.5) moved = performance.now();
      before = now;
      if (watching) requestAnimationFrame(watch);
    };
    watch();
    for (let i = 0; i < 6; i++) { wheel(i % 2 ? -100 : -160); last = performance.now(); await pause(40); }
    await pause(500);
    watching = false;
    return Math.max(0, moved - last);
  };
}

const THREADS = { CrRendererMain: 'main', CrGpuMain: 'gpu' };
function threads(file, frames) {
  const { traceEvents } = JSON.parse(readFileSync(file, 'utf8'));
  const name = new Map(traceEvents.filter(e => e.name === 'thread_name').map(e => [`${e.pid}/${e.tid}`, THREADS[e.args.name]]));
  const total = { main: 0, gpu: 0 }, until = {};
  let longest = 0;
  for (const e of traceEvents) {
    const key = `${e.pid}/${e.tid}`, thread = name.get(key);
    if (!thread || e.ph !== 'X' || !e.dur || !e.name.endsWith('RunTask') || (until[key] ?? 0) > e.ts) continue;
    until[key] = e.ts + e.dur;
    total[thread] += e.dur / 1000;
    if (thread === 'main') longest = Math.max(longest, e.dur / 1000);
  }
  return { main: total.main / frames, gpu: total.gpu / frames, longest };
}

const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(q * (list.length - 1))];
const results = [], failures = [];

// Where to start, and drags in pixels. Dragging right moves the map west.
const TOURS = [
  { place: 'Northeast corridor', from: 'New York–Jersey City', legs: [[350, -250], [350, -250], [350, -250]] },
  { place: 'Southern California', from: 'Los Angeles–Long Beach', legs: [[-300, -200], [-300, -100], [300, 300]] },
  { place: 'Hawaii', from: 'Honolulu', legs: [[-250, 0], [250, 100], [0, -200]] },
  { place: 'Great Plains', from: 'Omaha', legs: [[300, -250], [300, -250], [300, -150]] },
];
const scale = args.phone ? 0.5 : 1;
// Half the width in meters. Both sizes start at about 3 pixels per km, where detail is on.
const reach = args.phone ? 60_000 : 170_000;
const tours = args.tour ? await (async () => {
  const { metros } = await (await fetch(`${base}/geo/metros/index.json`)).json();
  return TOURS.map(({ place, from, legs }) => {
    const [, , x, y] = metros.find(m => m.name === from).center;
    const forward = legs.map(leg => leg.map(d => d * scale));
    return { place, bounds: [x - reach, y - reach * 0.7, x + reach, y + reach * 0.7], forward, back: [...forward].reverse().map(leg => leg.map(d => -d)) };
  });
})() : [];
const pointing = !/metros=(always|off)/.test(args.query);
const gestures = ['drag in metro', ...(pointing ? ['drag held metro'] : []), 'zoom out', 'drag region', 'cross country', 'zoom in', 'pinch', ...(pointing ? ['point at names'] : [])].filter(g => !args.gesture || g === args.gesture);
const NORTHEAST = [1680000, 400000, 2000000, 680000];
for (const renderer of renderers) {
  const context = await browser.newContext(screen);
  const page = await context.newPage();
  let areas = 0;
  page.on('requestfinished', req => { if (/\/metros\/\d+\.json/.test(req.url())) areas++; });
  page.on('pageerror', e => failures.push(`${renderer}: ${e.message}`));
  await page.addInitScript(install);
  const open = async bounds => {
    await page.goto(`${base}/?story=map--free-navigation&mode=preview&renderer=${renderer}&${args.tour && pointing ? 'metros=always&' : ''}${args.query}${bounds ? `&bounds=${bounds}` : ''}`);
    await page.waitForFunction(any => [...document.querySelectorAll('.free-stage text')].some(t => any || t.textContent === 'Atlanta'), Boolean(bounds));
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
  };
  await open();
  const client = await context.newCDPSession(page);
  if (cpu > 1) await client.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const measure = async (gesture, name = gesture, options) => {
    // A trace of real time is mostly idle and very large.
    const traced = !args.counts && !options && gesture !== 'point at names';
    const trace = join(scratch, 'trace.json');
    if (traced) await browser.startTracing(page, { path: trace, categories: ['toplevel'] });
    const before = areas;
    const { times, ...work } = await page.evaluate(([name, options]) => window.gesture(name, options), [name, options]);
    if (traced) await browser.stopTracing();
    const timing = args.counts ? {} : { median: quantile(times, 0.5), p95: quantile(times, 0.95), worst: Math.max(...times), ...(traced && threads(trace, times.length)) };
    results.push({ renderer, gesture, ...timing, ...work, areas: areas - before });
    const over = (key, value) => { if (value > LIMITS[key]) failures.push(`${renderer}, ${gesture}: ${key} ${Math.round(value * 10) / 10} (limit ${LIMITS[key]})`); };
    if (!args.counts) over('p95', timing.p95);
    for (const key of ['storyRenders', 'measured', 'nodes']) over(key, work[key]);
  };
  for (const { place, bounds, forward, back } of tours) {
    await open(bounds);
    await measure(place, 'tour', forward);
    await measure(`${place}, again`, 'tour', back);
  }
  if (!tours.length) for (const gesture of gestures) {
    // The largest areas, with many names in view.
    if (gesture === 'point at names') await open(NORTHEAST);
    await measure(gesture);
  }
  if (!args.counts && !tours.length && !args.gesture) {
    await open();
    const settle = await page.evaluate(() => window.settle());
    results.push({ renderer, gesture: 'wheel notches', settle });
    if (settle > LIMITS.settle) failures.push(`${renderer}: ${Math.round(settle)} ms to settle after the last wheel notch (limit ${LIMITS.settle})`);
  }
  await context.close();
}
await browser.close();
server.close();
rmSync(scratch, { recursive: true });

const round = value => (typeof value === 'number' ? Math.round(value * 10) / 10 : value);
console.log(`${args.phone ? 'Phone' : 'Desktop'} size${cpu > 1 ? `, CPU slowed ${cpu}×` : ''}. Times in ms.`);
console.table(results.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v)]))));
if (args.json) writeFileSync(args.json, JSON.stringify(results, null, 2) + '\n');
if (failures.length) {
  console.log(failures.map(f => '✗ ' + f).join('\n'));
  if (!args.report) process.exitCode = 1;
} else console.log('✓ Within limits');
