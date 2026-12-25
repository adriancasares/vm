import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { projector, type Camera } from '../camera.ts';
import { stateFips, stateName, statePostal } from '../ids.ts';
import { stateLabel } from '../labels.ts';
import type { MetroArea } from '../metros/data.ts';
import { metroLabels, type Metro } from '../metros/detail.ts';
import { contains } from '../metros/reveal.ts';
import { METRO } from '../metros/style.ts';
import { canonicalId } from '../values.ts';
import { layerSources, type FillLayer, type SceneCache, type SceneInput } from './compile.ts';
import type { RendererProps } from './renderer.ts';
import { compareOrder, inScope, specificity, type CitiesRegistration, type LabelsRegistration, type MetroRegistration } from './registry.ts';

export interface Label {
  key: string;
  x: number;
  y: number;
  width: number;
  postal?: string;
  text?: string | null;
  subtitle?: string;
  /** Pixels per meter it needs, besides the layer's own minimum zoom. */
  minScale?: number;
  /** Urban area whose detail this name reveals. */
  metro?: string;
  /** Only there while its area is revealed, so it fades with it. */
  revealed?: boolean;
  reg: LabelsRegistration | CitiesRegistration;
}

function subtitleText(value: string | number | null | undefined) {
  if (value == null || (typeof value === 'number' && !Number.isFinite(value))) return undefined;
  return String(value).trim() || undefined;
}

/** Resolve text once per geometry/registration change, independent of the camera. */
export function compileLabels(input: SceneInput, cache: SceneCache, metros: readonly Metro[] = [], areas?: readonly MetroArea[]): Label[] {
  const labels: Label[] = [];
  const regs = input.regs.filter((r): r is LabelsRegistration | CitiesRegistration | MetroRegistration => r.kind === 'labels' || r.kind === 'cities' || r.kind === 'metros')
    .sort((a, b) => specificity(b.scope) - specificity(a.scope) || compareOrder(b.order, a.order));
  for (const reg of regs) {
    if (reg.kind === 'metros') {
      labels.push(...cache.memo(`metros:${reg.key}`, [reg, metros, areas], () => metroLabels(metros, reg, areas)));
      continue;
    }
    if (reg.kind === 'cities') {
      if (!input.focus && !reg.national) continue;
      for (const city of reg.cities) {
        const state = stateFips(city.state);
        if (!state || (input.focus ? !input.focus.has(state) : !city.national)) continue;
        if (!inScope(reg.scope, 'state', state, state)) continue;
        labels.push({
          reg, key: `city/${state}/${city.name}`, text: city.name, x: city.x, y: city.y, width: 0,
          subtitle: subtitleText(typeof reg.subtitle === 'function' ? reg.subtitle(city) : reg.subtitle),
        });
      }
      continue;
    }
    const { level, scope, text, subtitle } = reg;
    const byId = subtitle && typeof subtitle === 'object'
      ? cache.memo(`subtitles:${reg.key}`, [level, subtitle], () =>
          new Map(Object.entries(subtitle).map(([id, value]) => [canonicalId(level, id), value])))
      : undefined;
    for (const src of layerSources(level, [reg], !scope.length, input)) {
      const g = src.geometry;
      const entries = cache.memo(`labels:${reg.key}:${src.name}`, [reg, g, input.focus, src.hide && [...src.hide].join()], () => {
        const result: Label[] = [];
        for (let i = 0; i < g.ids.length; i++) {
          const id = g.ids[i], state = g.states[i];
          if (src.hide?.has(state) || (input.focus && !input.focus.has(state)) || !inScope(scope, level, id, state)) continue;
          const postal = level === 'state' ? statePostal(id) : undefined;
          const name = postal ? stateName(id)! : g.names[i];
          result.push({
            reg, key: `${level}/${id}`, postal: input.focus ? undefined : postal,
            x: g.anchors[2*i], y: g.anchors[2*i+1], width: g.featureBounds[4*i+2] - g.featureBounds[4*i],
            subtitle: subtitleText(typeof subtitle === 'function' ? subtitle(id, name)
              : typeof subtitle === 'object' ? byId?.get(id) : subtitle),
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

export interface View {
  camera: Camera;
  size: { width: number; height: number };
  zoom: number;
  labels: Label[];
  northeastBoxes?: ReadonlyMap<string, BoxPaint>;
}

interface Box { left: number; right: number; top: number; bottom: number }
export interface Placed {
  label: Label;
  /** Which side of its dot a city's name is on, or undefined for other labels. */
  side?: number;
  text: string;
  x: number;
  y: number;
  font: number;
  dot?: { x: number; y: number };
  tile?: { width: number; height: number; paint?: BoxPaint };
  leader?: { x: number; y: number; end: number };
}

// East coast callouts, north to south, in the ocean on the US Albers map.
const CALLOUTS = ['MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC'];

// Nudge national labels toward the broad part of irregular states. Distances
// are in projected kilometers (right, down), so they scale with the map.
const STATE_OFFSETS: Record<string, [number, number]> = {
  CA: [-50, -40], FL: [115, 65], GA: [15, 0],
  ID: [0, 65], IL: [-20, -15], KY: [20, -5], LA: [-55, -80],
  ME: [5, -35], MI: [-10, 25], MN: [-15, 15], MO: [0, -15],
  MS: [-5, -20], NV: [-10, -25], OH: [5, 15], OK: [25, 0],
  TN: [-25, 0], TX: [20, -25], VA: [25, 0], WV: [-35, 15],
};

const SUBTITLE_SIZE = 0.86;
const [RIGHT, LEFT, BELOW, ABOVE] = [0, 1, 2, 3];

interface BoxPaint {
  fill: string;
  name: string;
  layer: { id: string };
  index: number;
}

/** Reuse the state fill's color and pick index, including regional overrides. */
export function stateBoxPaint(fills: readonly FillLayer[]) {
  const paint = new Map<string, BoxPaint>();
  for (const { level, mesh, colors, id } of fills) {
    if (level !== 'state') continue;
    const g = mesh.geometry;
    for (let index = 0; index < mesh.parts.length; index++) {
      const offset = 4 * index;
      if (!colors[offset + 3]) continue;
      const state = g.ids[g.polygonFeature[mesh.parts[index]]];
      const postal = statePostal(state);
      if (!postal || !CALLOUTS.includes(postal)) continue;
      const fill = `rgba(${colors[offset]},${colors[offset+1]},${colors[offset+2]},${colors[offset+3] / 255})`;
      paint.set(postal, { fill, name: stateName(state) ?? postal, layer: { id }, index });
    }
  }
  return paint;
}

export interface Placement {
  /** Pixels beyond each edge to fill, so names are ready when they pan into view. */
  overscan?: number;
  /** Sides chosen by an earlier layout, kept where they still fit. */
  sides?: ReadonlyMap<string, number>;
}

/**
 * Earlier labels win. A label keeps `key`, so the same place from two lists is
 * drawn once.
 */
export function placeLabels({ camera, zoom, size, labels, northeastBoxes }: View, measure: (text: string, size: number) => number,
  { overscan = 0, sides }: Placement = {}) {
  const scale = 2 ** camera.zoom;
  const project = projector(camera, size);
  // National callouts sit at fixed places on an upright map.
  const projectX = (x: number) => size.width / 2 + (x - camera.target[0]) * scale;
  const projectY = (y: number) => size.height / 2 - (y - camera.target[1]) * scale;
  const [minX, minY, maxX, maxY] = [-overscan, -overscan, size.width + overscan, size.height + overscan];
  const placed: Placed[] = [], boxes: Box[] = [];
  const fits = ({ left, right, top, bottom }: Box) =>
    left >= minX && right <= maxX && top >= minY && bottom <= maxY &&
    !boxes.some(b => left < b.right && right > b.left && top < b.bottom && bottom > b.top);
  const compactMap = scale * 4600000 < 600;
  const stateFont = (size: number) => compactMap ? Math.min(size, 10) : size;
  // All callouts share one row spacing, including those without a value.
  const calloutGap = labels.reduce((gap, { postal, subtitle, reg }) =>
    postal && CALLOUTS.includes(postal) && zoom >= reg.minZoom
      ? Math.max(gap, stateFont(reg.fontSize) * (subtitle ? 2.45 : 1.45)) : gap, scale * 121000);
  const seen = new Set<string>();
  if (northeastBoxes) {
    // Reserve the inset before placing nearby names. Keep the winning scoped
    // label for each state, including a deliberate omission from a formatter.
    const rows: { label: Label; text: string; paint?: BoxPaint }[] = [];
    for (const postal of CALLOUTS) {
      const label = labels.find(l => l.postal === postal && l.reg.minZoom <= zoom);
      if (!label) continue;
      seen.add(label.key);
      const text = label.text === undefined ? postal : label.text;
      if (text) rows.push({ label, text, paint: northeastBoxes.get(postal) });
    }
    if (rows.length) {
      const gap = compactMap ? 1 : 4;
      const width = Math.min(size.width - 2 * gap, compactMap ? 38 : 54);
      const withValues = rows.some(row => row.label.subtitle);
      // On phones the right margin is narrow. Start below Long Island and
      // fit the rows into the remaining height instead of covering the coast.
      const left = Math.min(projectX(2180000) - width / 2, size.width - width - gap);
      const top = projectY(compactMap ? 420000 : 620000);
      const height = Math.min((size.height - top) / rows.length - gap, compactMap ? 23 : withValues ? 38 : 31);
      const total = rows.length * (height + gap) - gap;
      if (height >= 12 && width >= 16 && left >= 0 && top >= 0) {
        boxes.push({ left: left - gap, right: left + width + gap, top: top - gap, bottom: top + total + gap });
        rows.forEach(({ label, text, paint }, i) => {
          const font = Math.min(stateFont(label.reg.fontSize), height / (label.subtitle ? 2.25 : 1.5));
          const length = Math.max(measure(text, font), label.subtitle ? measure(label.subtitle, font * SUBTITLE_SIZE) : 0);
          placed.push({ label, text, x: left + width / 2, y: top + i * (height + gap) + height / 2,
            font: font * Math.min(1, (width - 5) / length), tile: { width, height, paint } });
        });
      }
    }
  }
  for (const label of labels) {
    const { reg, key, postal } = label;
    if (zoom < reg.minZoom || (label.minScale && scale < label.minScale) || seen.has(key)) continue;
    seen.add(key);
    const [x, y] = project(label.x, label.y);
    if (!(x >= minX && y >= minY && x <= maxX && y <= maxY)) continue;
    const font = postal ? stateFont(reg.fontSize) : reg.fontSize;
    const slot = postal ? CALLOUTS.indexOf(postal) : -1;
    const text = label.text === undefined && postal
      ? slot >= 0 || compactMap ? postal : stateLabel(postal, label.width * scale * 7 / font)
      : label.text;
    if (!text) continue;
    const second = label.subtitle;
    const half = Math.max(measure(text, font), second ? measure(second, font * SUBTITLE_SIZE) : 0) / 2;
    const height = font * (second ? 1.15 : 0.65);
    const box = (cx: number, cy: number): Box => ({
      left: cx - half - 2, right: cx + half + 2, top: cy - height, bottom: cy + height,
    });
    if (reg.kind === 'cities') {
      const marker = { left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 };
      if (!fits(marker)) continue;
      // Near viewport edges prefer the inside, to keep coastal names over land.
      const dx = (x > size.width * 0.72 ? -1 : 1) * (half + 7);
      const dy = (y > size.height / 2 ? -1 : 1) * (height + 5);
      const horizontal = [dx > 0 ? RIGHT : LEFT, dx > 0 ? LEFT : RIGHT];
      const vertical = [dy > 0 ? BELOW : ABOVE, dy > 0 ? ABOVE : BELOW];
      const nearEdge = y < size.height * 0.1 || y > size.height * 0.78;
      const order = nearEdge ? vertical.concat(horizontal) : horizontal.concat(vertical);
      const kept = sides?.get(key);
      if (kept !== undefined) order.unshift(kept);
      for (const side of order) {
        const cx = x + (side === RIGHT ? half + 7 : side === LEFT ? -half - 7 : 0);
        const cy = y + (side === BELOW ? height + 5 : side === ABOVE ? -height - 5 : 0);
        const bounds = box(cx, cy);
        if (!fits(bounds)) continue;
        boxes.push(marker, bounds);
        placed.push({ label, font, text, x: cx, y: cy, dot: { x, y }, side });
        break;
      }
      continue;
    }
    let cx = x, cy = y;
    let leader: Placed['leader'];
    if (slot >= 0) {
      cx = Math.min(size.width - half - 4, projectX(2180000));
      cy = projectY(820000) + slot * calloutGap;
      if (cx - half > x + 5) leader = { x, y, end: cx - half - 3 };
      else { cx = x; cy = y; }
    } else if (postal === 'VT' || postal === 'NH') {
      cx += (postal === 'VT' ? -1 : 1) * Math.max(0, Math.max(font, half + 2) - 44000 * scale);
    }
    const offset = postal && STATE_OFFSETS[postal];
    if (offset) {
      cx += offset[0] * 1000 * scale;
      cy += offset[1] * 1000 * scale;
    }
    const bounds = box(cx, cy);
    if (!fits(bounds)) continue;
    boxes.push(bounds);
    placed.push({ label, font, text, x: cx, y: cy, leader });
  }
  return placed;
}

export type LabelFrame = View & { opacity: number };

// Fade over the first and last 100ms of a 600ms focus transition. In
// between, neither layout is legible at the current map scale.
export function labelFrame(progress: number, outgoing: LabelFrame | undefined, destination: View): LabelFrame | undefined {
  if (progress < 1 / 6 && outgoing) return { ...outgoing, opacity: outgoing.opacity * (1 - 6 * progress) };
  if (progress <= 5 / 6 || !destination.labels.length) return undefined;
  return { ...destination, opacity: Math.min(1, 6 * progress - 5) };
}

/** Transform a whole layout from its fitted camera into the moving viewport. */
export function labelTransform(layout: Camera, current: Camera, size: View['size']) {
  const ratio = 2 ** (current.zoom - layout.zoom);
  const turn = (current.tilt ?? 0) - (layout.tilt ?? 0);
  // Where the layout's center is now, less where turning and scaling put it.
  const [cx, cy] = projector(current, size)(layout.target[0], layout.target[1]);
  const cos = Math.cos(turn * Math.PI / 180) * ratio, sin = Math.sin(turn * Math.PI / 180) * ratio;
  const w = size.width / 2, h = size.height / 2;
  return { x: cx - (w * cos - h * sin), y: cy - (w * sin + h * cos), ratio, turn };
}

const FAMILY = '"Manrope Variable", Manrope, system-ui, sans-serif';
const WEIGHT = 500;

// Align the visible capitals and figures, excluding the font's descender
// space. Lift a pair slightly to balance the wider line of numbers.
export function labelBaselines(y: number, font: number, capHeight: number, subtitle?: string) {
  const cap = font * capHeight;
  if (!subtitle) return { title: y + cap / 2 };
  const spacing = font * 1.06;
  const title = y + (cap - spacing) / 2 - font * 0.02;
  return { title, value: title + spacing };
}

function pointer(event: MouseEvent<SVGRectElement>) {
  const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

type Interaction = Pick<RendererProps, 'onHover' | 'onClick'>;

// Widths scale with font size, so each name is measured once.
const widths = new Map<string, number>();
let context: CanvasRenderingContext2D | null | undefined;

export function measureText(text: string, size: number) {
  context ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!context) return text.length * size * 0.7;
  let width = widths.get(text);
  if (width === undefined) {
    if (widths.size > 5000) widths.clear();
    context.font = `${WEIGHT} 100px ${FAMILY}`;
    widths.set(text, (width = context.measureText(text).width / 100));
  }
  return width * size;
}

/** Changes once the host's optional font sheet has loaded, when text needs measuring again. */
function useFont() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const font = `${WEIGHT} 12px ${FAMILY}`;
    if (document.fonts && !document.fonts.check(font)) {
      document.fonts.load(font).then(() => { widths.clear(); setLoaded(true); }, () => {});
    }
  }, []);
  const capHeight = useMemo(() => {
    measureText('H', 1);
    if (!context) return 0.72;
    context.font = `${WEIGHT} 100px ${FAMILY}`;
    return context.measureText('H').actualBoundingBoxAscent / 100 || 0.72;
  }, [loaded]);
  return { loaded, capHeight };
}

const TEXT = { fontFamily: FAMILY, fontWeight: WEIGHT, textAnchor: 'middle', fill: '#fff', stroke: '#162035e0' } as const;

/** A name with its dot or leader. `x` and `y` are the pixel that `placed` is relative to. */
function drawLabel({ label: { key, reg, subtitle }, tile, font, text, x, y, dot }: Placed, capHeight: number, ox = 0, oy = 0) {
  const baseline = labelBaselines(y - oy, font, capHeight, subtitle);
  return (
    <text key={key} aria-hidden={tile?.paint ? true : undefined} aria-label={subtitle ? `${text} ${subtitle}` : undefined}
      x={x - ox} y={baseline.title} dominantBaseline="alphabetic" fontSize={font}
      fill={reg.color} stroke={reg.halo} strokeWidth={2} strokeLinejoin="round" paintOrder="stroke">
      {text}
      {subtitle && <tspan x={x - ox} y={baseline.value} fontSize={font * SUBTITLE_SIZE}>{subtitle}</tspan>}
    </text>
  );
}

/** The area on show, and how far it has faded in. */
export interface Revealed { metro: Metro; opacity: number }

/** Names elsewhere step back with the map under them. */
function labelOpacity(label: Label, reveal: Revealed | undefined) {
  if (!reveal) return label.revealed ? 0 : undefined;
  if (label.revealed) return reveal.opacity;
  return label.metro === reveal.metro.area.id || contains(reveal.metro.shapes, label) ? undefined : 1 - METRO.dimNames * reveal.opacity;
}

/** Covers a metro's name and dot for the pointer and keyboard. `useReveal` listens for it. */
function drawTarget({ label: { metro, subtitle }, font, text, x, y, dot }: Placed, ox = 0, oy = 0) {
  if (!metro) return null;
  const half = measureText(text, font) / 2 + 5, height = font * (subtitle ? 1.15 : 0.65) + 3;
  const left = Math.min(x - half, dot ? dot.x - 7 : Infinity), right = Math.max(x + half, dot ? dot.x + 7 : -Infinity);
  const top = Math.min(y - height, dot ? dot.y - 7 : Infinity), bottom = Math.max(y + height, dot ? dot.y + 7 : -Infinity);
  return <rect key={metro} x={left - ox} y={top - oy} width={right - left} height={bottom - top} rx={4} fill="transparent" stroke="none"
    pointerEvents="all" cursor="pointer" role="button" tabIndex={0} aria-label={`Show the ${text} area`} data-metro={metro} />;
}

interface Layout { view: View; placed: Placed[]; rests: number; loaded: boolean; content: ReactNode[] }

/**
 * Labels for a map that moves freely. Each keeps its size and its place beside
 * its point on every frame. Choosing which ones fit waits until the camera rests
 * or has moved far enough to uncover new ground.
 */
export function FreeLabels({ view, rests, reveal }: { view: View; rests: number; reveal?: Revealed }) {
  const { loaded, capHeight } = useFont();
  const kept = useRef<Layout>(undefined);
  const { camera, size, labels } = view;
  const last = kept.current;
  const from = last?.view;
  const overscan = Math.min(240, size.width * 0.25);
  const [px, py] = from ? projector(camera, size)(from.camera.target[0], from.camera.target[1]) : [0, 0];
  if (!last || !from || last.loaded !== loaded || from.size !== size || from.labels !== labels
    || (last.rests !== rests && from.camera !== camera)
    || Math.abs(from.camera.zoom - camera.zoom) > 0.3 || Math.abs((from.camera.tilt ?? 0) - (camera.tilt ?? 0)) > 3
    || Math.hypot(px - size.width / 2, py - size.height / 2) > overscan * 0.8) {
    const sides = new Map(last?.placed.flatMap(p => p.side === undefined ? [] : [[p.label.key, p.side]]));
    const placed = placeLabels(view, measureText, { overscan, sides });
    const project = projector(camera, size);
    kept.current = {
      view, placed, rests, loaded,
      content: placed.map(p => {
        const [x, y] = project(p.label.x, p.label.y);
        return <>
          {p.leader && <line x1={p.leader.x - x} y1={p.leader.y - y} x2={p.leader.end - x} y2={p.y - y} strokeOpacity={0.55} />}
          {p.dot && <circle r={3} fill={p.label.reg.color} stroke={p.label.reg.halo} strokeWidth={1.4} />}
          {drawLabel(p, capHeight, x, y)}
          {drawTarget(p, x, y)}
        </>;
      }),
    };
  }
  const { placed, content } = kept.current!;
  const project = projector(camera, size);
  return (
    <svg width="100%" height="100%" {...TEXT} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', textShadow: 'none' }}>
      {placed.map(({ label }, i) => {
        const [x, y] = project(label.x, label.y);
        return <g key={label.key} opacity={labelOpacity(label, reveal)} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>{content[i]}</g>;
      })}
    </svg>
  );
}

/** Labels for fixed views, which fade between layouts. Only state boxes with a corresponding fill intercept pointer events. */
export function LabelOverlay({ camera, zoom, labels, size, current, opacity, northeastBoxes, reveal, onHover, onClick }:
  LabelFrame & Interaction & { current: Camera; reveal?: Revealed }) {
  const { x, y, ratio, turn } = labelTransform(camera, current, size);
  const { loaded, capHeight } = useFont();
  const placed = useMemo(() => placeLabels({ camera, zoom, size, labels, northeastBoxes }, measureText),
    [camera, zoom, size, labels, northeastBoxes, loaded]);
  return (
    <svg width="100%" height="100%" {...TEXT} style={{
      position: 'absolute', inset: 0, pointerEvents: 'none', textShadow: 'none', opacity,
      transformOrigin: '0 0', transform: `translate(${x}px, ${y}px)${turn ? ` rotate(${turn}deg)` : ''} scale(${ratio})`,
    }}>
      {placed.map(({ label: { key }, leader, y }) => leader && (
        <line key={key} x1={leader.x} y1={leader.y} x2={leader.end} y2={y} strokeOpacity={0.55} />
      ))}
      {placed.map(({ label, tile, x, y, text }) => {
        if (!tile) return null;
        const { width, height, paint } = tile;
        const pick = paint && opacity === 1 ? { layer: paint.layer, index: paint.index, x, y } : undefined;
        return (
          <rect key={label.key} x={x - width / 2} y={y - height / 2} width={width} height={height}
            rx={3} fill={paint?.fill ?? '#526071'} stroke="#fff" data-state={label.postal}
            role={pick ? 'button' : undefined} tabIndex={pick ? 0 : undefined}
            aria-label={[paint?.name ?? text, label.subtitle].filter(Boolean).join(' ')}
            pointerEvents={pick ? 'all' : 'none'} cursor={pick ? 'pointer' : undefined}
            onMouseMove={e => pick && onHover({ ...pick, ...pointer(e) })}
            onMouseLeave={() => onHover({ index: -1, x, y })}
            onClick={e => pick && onClick({ ...pick, ...pointer(e) })}
            onKeyDown={e => {
              if (pick && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onClick(pick);
              }
            }} />
        );
      })}
      {placed.map(({ label, dot }) => dot && (
        <circle key={label.key} cx={dot.x} cy={dot.y} r={3} opacity={labelOpacity(label, reveal)} fill={label.reg.color} stroke={label.reg.halo} strokeWidth={1.4} />
      ))}
      {placed.map(p => {
        const fade = labelOpacity(p.label, reveal);
        return fade === undefined ? drawLabel(p, capHeight) : <g key={p.label.key} opacity={fade}>{drawLabel(p, capHeight)}</g>;
      })}
      {opacity === 1 && placed.map(p => drawTarget(p))}
    </svg>
  );
}
