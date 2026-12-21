import { useEffect, useMemo, useState } from 'react';
import type { Camera } from '../camera.ts';
import { stateFips, stateName, statePostal } from '../ids.ts';
import { stateLabel } from '../labels.ts';
import { layerSources, type FillLayer, type SceneCache, type SceneInput } from './compile.ts';
import { compareOrder, inScope, specificity, type CitiesRegistration, type LabelsRegistration } from './registry.ts';

interface Label {
  key: string;
  state: string;
  x: number;
  y: number;
  width: number;
  postal?: string;
  text?: string | null;
  reg: LabelsRegistration | CitiesRegistration;
}

/** Resolve text once per geometry/registration change, independent of the camera. */
export function compileLabels(input: SceneInput, cache: SceneCache): Label[] {
  const labels: Label[] = [];
  const regs = input.regs.filter((r): r is LabelsRegistration | CitiesRegistration => r.kind === 'labels' || r.kind === 'cities')
    .sort((a, b) => specificity(b.scope) - specificity(a.scope) || compareOrder(b.order, a.order));
  for (const reg of regs) {
    if (reg.kind === 'cities') {
      if (!input.focus && !reg.national) continue;
      for (const city of reg.cities) {
        const state = stateFips(city.state);
        if (!state || (input.focus ? state !== input.focus : !city.national)) continue;
        if (!inScope(reg.scope, 'state', state, state)) continue;
        labels.push({ reg, state, key: `city/${state}/${city.name}`, text: city.name, x: city.x, y: city.y, width: 0 });
      }
      continue;
    }
    const { level, scope, text } = reg;
    for (const src of layerSources(level, [reg], !scope.length, input)) {
      const g = src.geometry;
      const entries = cache.memo(`labels:${reg.key}:${src.name}`, [reg, g, input.focus, src.hide], () => {
        const result: Label[] = [];
        for (let i = 0; i < g.ids.length; i++) {
          const id = g.ids[i], state = g.states[i];
          if (state === src.hide || (input.focus && state !== input.focus) || !inScope(scope, level, id, state)) continue;
          const postal = level === 'state' ? statePostal(id) : undefined;
          const name = postal ? stateName(id)! : g.names[i];
          result.push({
            reg, state, key: `${level}/${id}`, postal: input.focus ? undefined : postal,
            x: g.anchors[2*i], y: g.anchors[2*i+1], width: g.featureBounds[4*i+2] - g.featureBounds[4*i],
            text: typeof text === 'function' ? text(id, name) ?? null : text ?? (postal && !input.focus ? undefined : name),
          });
        }
        return result;
      });
      labels.push(...entries);
    }
  }
  return labels;
}

interface View {
  camera: Camera;
  size: { width: number; height: number };
  zoom: number;
  labels: Label[];
}

interface Box { left: number; right: number; top: number; bottom: number }
interface Placed {
  label: Label;
  text: string;
  x: number;
  y: number;
  font: number;
  dot?: { x: number; y: number };
  leader?: { x: number; y: number; end: number };
}

// East coast callouts, north to south, in the ocean on the US Albers map.
const CALLOUTS = ['MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC'];

export function placeLabels({ camera, zoom, size, labels }: View, measure: (text: string, size: number) => number) {
  const scale = 2 ** camera.zoom;
  const projectX = (x: number) => size.width / 2 + (x - camera.target[0]) * scale;
  const projectY = (y: number) => size.height / 2 - (y - camera.target[1]) * scale;
  const placed: Placed[] = [], boxes: Box[] = [];
  const fits = ({ left, right, top, bottom }: Box) =>
    left >= 0 && right <= size.width && top >= 0 && bottom <= size.height &&
    !boxes.some(b => left < b.right && right > b.left && top < b.bottom && bottom > b.top);
  const seen = new Set<string>();
  for (const label of labels) {
    const { reg, key, postal } = label;
    if (zoom < reg.minZoom || seen.has(key)) continue;
    seen.add(key);
    const x = projectX(label.x), y = projectY(label.y);
    if (!(x >= 0 && y >= 0 && x <= size.width && y <= size.height)) continue;
    const compact = postal && scale * 4600000 < 600;
    const font = compact ? Math.min(reg.fontSize, 10) : reg.fontSize;
    const slot = postal ? CALLOUTS.indexOf(postal) : -1;
    const text = label.text === undefined && postal
      ? slot >= 0 || compact ? postal : stateLabel(postal, label.width * scale * 7 / font)
      : label.text;
    if (!text) continue;
    const half = measure(text, font) / 2;
    const height = font * 0.65;
    const box = (cx: number, cy: number): Box => ({
      left: cx - half - 2, right: cx + half + 2, top: cy - height, bottom: cy + height,
    });
    if (reg.kind === 'cities') {
      const marker = { left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 };
      if (!fits(marker)) continue;
      // Near viewport edges prefer the inside, to keep coastal names over land.
      const dx = (x > size.width * 0.72 ? -1 : 1) * (half + 7);
      const dy = (y > size.height / 2 ? -1 : 1) * (height + 5);
      const horizontal = [[x + dx, y], [x - dx, y]];
      const vertical = [[x, y + dy], [x, y - dy]];
      const nearEdge = y < size.height * 0.1 || y > size.height * 0.78;
      for (const [cx, cy] of nearEdge ? vertical.concat(horizontal) : horizontal.concat(vertical)) {
        const bounds = box(cx, cy);
        if (!fits(bounds)) continue;
        boxes.push(marker, bounds);
        placed.push({ label, font, text, x: cx, y: cy, dot: { x, y } });
        break;
      }
      continue;
    }
    let cx = x, cy = y;
    let leader: Placed['leader'];
    if (slot >= 0) {
      cx = Math.min(size.width - half - 4, projectX(2180000));
      const gap = Math.max(font * 1.45, scale * 121000);
      cy = projectY(820000) + slot * gap;
      if (cx - half > x + 5) leader = { x, y, end: cx - half - 3 };
      else { cx = x; cy = y; }
    } else if (postal === 'VT' || postal === 'NH') {
      cx += (postal === 'VT' ? -1 : 1) * Math.max(0, font - 44000 * scale);
    }
    if (postal === 'FL') cx += 67000 * scale;
    if (postal === 'LA') { cx -= 40000 * scale; cy -= 50000 * scale; }
    const bounds = box(cx, cy);
    if (!fits(bounds)) continue;
    boxes.push(bounds);
    placed.push({ label, font, text, x: cx, y: cy, leader });
  }
  return placed;
}

// Use the actual painted unit, including scoped overrides. A city can use
// its state's color without loading another geography or reading the canvas.
export function darkFills(fills: readonly FillLayer[]) {
  const dark = new Set<string>();
  for (const { level, mesh, colors, backgrounds } of fills) {
    const g = mesh.geometry;
    const paint = backgrounds ?? colors;
    let previous = -1;
    for (let i = 0; i < mesh.parts.length; i++) {
      const f = g.polygonFeature[mesh.parts[i]];
      if (f === previous) continue;
      previous = f;
      const offset = i * 4, alpha = paint[offset + 3] / 255;
      if (!alpha) continue;
      const key = level + '/' + g.ids[f];
      const brightness = 0.299 * paint[offset] + 0.587 * paint[offset + 1] + 0.114 * paint[offset + 2];
      if (brightness * alpha + 255 * (1 - alpha) < 155) dark.add(key);
      else dark.delete(key);
    }
  }
  return dark;
}

type Layout = View & { fills: FillLayer[] };
export type LabelFrame = Layout & { opacity: number };

// Fade over the first and last 100ms of a 600ms focus transition. In
// between, neither layout is legible at the current map scale.
export function labelFrame(progress: number, outgoing: LabelFrame | undefined, destination: Layout): LabelFrame | undefined {
  if (progress < 1 / 6 && outgoing) return { ...outgoing, opacity: outgoing.opacity * (1 - 6 * progress) };
  if (progress <= 5 / 6 || !destination.labels.length) return undefined;
  return { ...destination, opacity: Math.min(1, 6 * progress - 5) };
}

/** Transform a whole layout from its fitted camera into the moving viewport. */
export function labelTransform(layout: Camera, current: Camera, size: View['size']) {
  const scale = 2 ** current.zoom;
  const ratio = 2 ** (current.zoom - layout.zoom);
  const x = (1 - ratio) * size.width / 2 + (layout.target[0] - current.target[0]) * scale;
  const y = (1 - ratio) * size.height / 2 + (current.target[1] - layout.target[1]) * scale;
  return { x, y, ratio };
}

const FAMILY = '"Manrope Variable", Manrope, system-ui, sans-serif';
const WEIGHT = 600;

/** One non-interactive surface shared by SVG, WebGL and the progressive handoff. */
export function LabelOverlay({ fills, camera, zoom, labels, size, current, opacity }: LabelFrame & { current: Camera }) {
  const { x, y, ratio } = labelTransform(camera, current, size);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // Remeasure once if the host's optional font sheet was still loading.
    const font = `${WEIGHT} 12px ${FAMILY}`;
    if (document.fonts && !document.fonts.check(font)) {
      document.fonts.load(font).then(() => setLoaded(true), () => {});
    }
  }, []);
  const dark = useMemo(() => darkFills(fills), [fills]);
  const ctx = useMemo(() => document.createElement('canvas').getContext('2d'), []);
  const placed = useMemo(() => {
    return placeLabels({ camera, zoom, size, labels }, (text, size) => {
      if (!ctx) return text.length * size * 0.7;
      ctx.font = `${WEIGHT} ${size}px ${FAMILY}`;
      return ctx.measureText(text).width;
    });
  }, [camera, zoom, size, labels, loaded, ctx]);
  return (
    <svg width="100%" height="100%" style={{
      position: 'absolute', inset: 0, pointerEvents: 'none', opacity,
      transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${ratio})`,
    }}
      fontFamily={FAMILY} fontWeight={WEIGHT} textAnchor="middle">
      {placed.map(({ label, leader, y }) => leader && (
        <line key={label.key} x1={leader.x} y1={leader.y} x2={leader.end} y2={y} stroke="#333944" strokeOpacity={0.55} />
      ))}
      {placed.map(({ label: { key, reg }, dot }) => dot && (
        <circle key={key} cx={dot.x} cy={dot.y} r={3} fill={reg.color ?? '#202534'} stroke={reg.halo ?? '#fff'} strokeWidth={1.4} />
      ))}
      {placed.map(({ label: { key, reg, state }, leader, font, text, x, y }) => {
        const light = !reg.color && !leader && dark.has(reg.kind === 'cities' ? 'state/' + state : key);
        const color = reg.color ?? (light ? '#fff' : '#182031');
        const halo = reg.halo ?? (light ? '#10182980' : '#ffffffc9');
        return (
          <text key={key} x={x} y={y} dominantBaseline="central" fontSize={font}
            fill={color} stroke={halo} strokeWidth={1.5} strokeLinejoin="round" paintOrder="stroke"
            style={{ textShadow: `0 1px 2px ${halo}` }}>{text}</text>
        );
      })}
    </svg>
  );
}
