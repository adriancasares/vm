/**
 * Turns registrations into what the map draws, independent of deck.gl: a fetch
 * plan, polygon layers with per-polygon colors, and border paths. Fills compile
 * per level, never per region: every fill at one level shares one layer per
 * shape file, and the most specific scope wins each unit.
 */
import type { Geometry, Level, Lines, ShapeKind } from '../geometry/types.ts';
import type { RGBA } from '../palette.ts';
import { normalizeValues } from '../values.ts';
import { featureRings, fullMesh, subsetMesh, type Mesh } from './mesh.ts';
import {
  compareOrder, inScope, scopeStates, specificity,
  type BordersRegistration, type FillRegistration, type Registration,
} from './registry.ts';

export interface SceneShapes {
  hasDetail(level: ShapeKind): boolean;
  peek(level: ShapeKind, state?: string): Geometry | undefined;
}

export interface SceneInput {
  /** Prefix for layer ids, unique per map, so several maps can share one deck. */
  id: string;
  regs: readonly Registration[];
  /** The map's own level; its national shapes fit the camera. */
  base: Level;
  /** Focused states' FIPS: one state, or every state a metro view overlaps. */
  focus?: ReadonlySet<string>;
  dimOthers: boolean;
  shapes: SceneShapes;
  /** Request keys that failed; detail falls back to national shapes. */
  failed: ReadonlySet<string>;
  /** Draw each focused state's water over the map in this color (the page background), when the shapes have water. */
  water?: RGBA;
}

export interface Request {
  key: string;
  level: ShapeKind;
  state?: string;
}

export const requestKey = (level: ShapeKind, state?: string) => (state ? `${level}/${state}` : level);

/** Shapes the registrations need. Doubles as the loading plan: a state's detail is only fetched when something draws there. */
export function planRequests({ regs, base, focus, shapes, failed, water }: Omit<SceneInput, 'id' | 'dimOthers'>): Request[] {
  const out = new Map<string, Request>();
  const add = (level: ShapeKind, state?: string) => out.set(requestKey(level, state), { key: requestKey(level, state), level, state });
  add(base);
  // Water only shows zoomed in, so it is loaded per focused state.
  if (water && focus && shapes.hasDetail('water')) for (const s of focus) add('water', s);
  for (const reg of regs) {
    if (reg.kind === 'region' || reg.kind === 'cities' || reg.kind === 'metros') continue;
    const states = scopeStates(reg.scope);
    if (!states) {
      add(reg.level);
      if (focus && shapes.hasDetail(reg.level)) for (const s of focus) add(reg.level, s);
    } else if (!shapes.hasDetail(reg.level)) {
      add(reg.level);
    } else {
      for (const s of states) {
        add(reg.level, s);
        if (failed.has(requestKey(reg.level, s))) add(reg.level);
      }
    }
  }
  return [...out.values()];
}

export interface FillLayer {
  id: string;
  level: Level;
  mesh: Mesh;
  /** RGBA per polygon in `mesh`. */
  colors: Uint8Array;
  /** Hatch pattern: `colors` draws the lines, `backgrounds` (RGBA per polygon) behind them. */
  backgrounds?: Uint8Array;
  /** Value drawn per feature of `mesh.geometry`, for events. */
  values: Float32Array;
}

/** Lines that load or change together. */
export interface BorderGroup {
  /** State FIPS, or a name for lines that belong to no single state. */
  key: string;
  lines: Lines;
}

export interface BorderLayer {
  id: string;
  /** The same array while states swap in and out, so renderers can keep what they built from it. */
  groups: readonly BorderGroup[];
  /** Groups not drawn because their state's detail is. */
  hidden: ReadonlySet<string>;
  detail: readonly BorderGroup[];
  reg: BordersRegistration;
}

const NONE: ReadonlySet<string> = new Set();

export const hasLines = ({ groups, detail, hidden }: BorderLayer) =>
  detail.some(g => g.lines.length) || groups.some(g => g.lines.length && !hidden.has(g.key));

/** Memoizes per key on shallow-equal deps, so unchanged layers keep their buffers' identity. */
export class SceneCache {
  private entries = new Map<string, { deps: readonly unknown[]; value: unknown }>();
  private used = new Set<string>();

  memo<T>(key: string, deps: readonly unknown[], compute: () => T): T {
    this.used.add(key);
    const hit = this.entries.get(key);
    if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value as T;
    const value = compute();
    this.entries.set(key, { deps, value });
    return value;
  }

  /** Drop entries not used since the last sweep. */
  sweep() {
    for (const key of this.entries.keys()) if (!this.used.has(key)) this.entries.delete(key);
    this.used.clear();
  }
}

const DIM = 0.28;

interface Source {
  name: string;
  geometry: Geometry;
  /** National shapes, for array values. */
  order?: Geometry;
  /** Features of these states are drawn by detail files on top. */
  hide?: ReadonlySet<string>;
  /** Only these states. */
  only?: ReadonlySet<string>;
}

export function layerSources(level: ShapeKind, layers: readonly Pick<Registration, 'scope'>[], national: boolean, { focus, shapes, failed }: SceneInput): Source[] {
  const nat = shapes.peek(level);
  const detail = shapes.hasDetail(level);
  if (national) {
    const dets: Source[] = [];
    if (focus && detail) for (const s of [...focus].sort()) {
      const det = shapes.peek(level, s);
      if (det) dets.push({ name: s, geometry: det, order: nat });
    }
    const hide = dets.length ? new Set(dets.map(d => d.name)) : undefined;
    return [...(nat ? [{ name: 'national', geometry: nat, hide }] : []), ...dets];
  }
  const states = new Set<string>();
  for (const layer of layers) for (const s of scopeStates(layer.scope) ?? []) states.add(s);
  if (!detail) return nat ? [{ name: 'national', geometry: nat, only: states }] : [];
  const out: Source[] = [], fallback = new Set<string>();
  for (const s of [...states].sort()) {
    const det = shapes.peek(level, s);
    // Until detail arrives (or if it fails), use national shapes when they're loaded anyway.
    if (det) out.push({ name: s, geometry: det, order: nat });
    else if (nat || failed.has(requestKey(level, s))) fallback.add(s);
  }
  if (fallback.size && nat) out.unshift({ name: 'national', geometry: nat, only: fallback });
  return out;
}

function compileSource(id: string, level: Level, fills: FillRegistration[], national: boolean, src: Source, input: SceneInput): FillLayer[] {
  const g = src.geometry;
  const n = g.ids.length;
  const ranked = fills.map(f => ({ f, s: specificity(f.scope) }));
  const featureColors = new Uint8Array(n * 4), backgrounds = new Uint8Array(n * 4);
  const values = new Float32Array(n).fill(NaN);
  const solid: number[] = [], hatched: number[] = [];
  const dim = input.focus && input.dimOthers ? input.focus : undefined;

  for (let i = 0; i < n; i++) {
    const [fid, state] = [g.ids[i], g.states[i]];
    if (src.hide?.has(state) || (src.only && !src.only.has(state))) continue;
    let best: FillRegistration | undefined, bestRank = -1;
    // Sorted by tree order, so `>=` lets later siblings win ties.
    for (const { f, s } of ranked) if (s >= bestRank && inScope(f.scope, level, fid, state)) { best = f; bestRank = s; }
    if (!best) continue;
    const v = best.values ? normalizeValues(best.values, g, src.order)[i] : NaN;
    values[i] = v;
    const alpha = dim && !dim.has(state) ? DIM : 1;
    const c = best.paint(v, fid);
    featureColors.set([c[0], c[1], c[2], Math.round(c[3] * alpha)], i * 4);
    if (best.pattern) {
      const b = best.patternBackground;
      backgrounds.set([b[0], b[1], b[2], Math.round(b[3] * alpha)], i * 4);
      hatched.push(i);
    } else {
      solid.push(i);
    }
  }

  const perPolygon = (mesh: Mesh, perFeature: Uint8Array, skip?: Set<number>) => {
    const out = new Uint8Array(mesh.parts.length * 4);
    for (let p = 0; p < mesh.parts.length; p++) {
      const f = g.polygonFeature[mesh.parts[p]];
      if (!skip?.has(f)) out.set(perFeature.subarray(f * 4, f * 4 + 4), p * 4);
    }
    return out;
  };
  const layers: FillLayer[] = [];
  const base = `${id}-fill-${level}-${src.name}`;
  // National fills draw the whole file, hiding what's drawn on top (hatched units,
  // the focused state's detail); regional fills draw only their units.
  if (national) {
    const mesh = fullMesh(g);
    layers.push({ id: base, level, mesh, colors: perPolygon(mesh, featureColors, new Set(hatched)), values });
  } else if (solid.length) {
    const mesh = subsetMesh(g, solid);
    layers.push({ id: base, level, mesh, colors: perPolygon(mesh, featureColors), values });
  }
  if (hatched.length) {
    const mesh = subsetMesh(g, hatched);
    layers.push({ id: `${base}-hatch`, level, mesh, colors: perPolygon(mesh, featureColors), backgrounds: perPolygon(mesh, backgrounds), values });
  }
  return layers;
}

/** Polygon layers, bottom to top. */
export function compileFills(input: SceneInput, cache: SceneCache): FillLayer[] {
  const byLevel = new Map<Level, FillRegistration[]>();
  for (const r of input.regs) if (r.kind === 'fill') (byLevel.get(r.level) ?? byLevel.set(r.level, []).get(r.level)!).push(r);
  // Levels with a national fill go under region-only levels; otherwise tree order.
  const groups = [...byLevel].map(([level, fills]) => ({ level, fills, national: fills.some(f => !f.scope.length) }))
    .sort((a, b) => a.national !== b.national ? (a.national ? -1 : 1) : compareOrder(a.fills[0].order, b.fills[0].order));

  return groups.flatMap(({ level, fills, national }) =>
    layerSources(level, fills, national, input).flatMap(src =>
      cache.memo(
        `fill:${level}:${src.name}`,
        [src.geometry, src.order, src.hide && [...src.hide].join(), src.only && [...src.only].join(), national, input.focus, input.dimOthers, ...fills],
        () => compileSource(input.id, level, fills, national, src, input),
      )));
}

/**
 * Each focused state's water over everything else, in one color. Every state's
 * water is clipped to its own land, so it never covers a neighbor. Never picked.
 */
export function compileWater({ id, base, focus, shapes, water: color }: SceneInput, cache: SceneCache): FillLayer[] {
  if (!color || !focus || !shapes.hasDetail('water')) return [];
  return [...focus].flatMap(state => {
    const g = shapes.peek('water', state);
    if (!g?.ids.length) return [];
    return cache.memo(`water:${state}`, [g, ...color], () => {
      const mesh = fullMesh(g);
      const colors = new Uint8Array(mesh.parts.length * 4);
      for (let p = 0; p < mesh.parts.length; p++) colors.set(color, p * 4);
      return [{ id: `${id}-water-${state}`, level: base, mesh, colors, values: new Float32Array(g.ids.length).fill(NaN) }];
    });
  });
}

type BorderLines = Pick<BorderLayer, 'groups' | 'hidden' | 'detail'>;

function borderLines(reg: BordersRegistration, { focus, shapes }: SceneInput, cache: SceneCache): BorderLines {
  const level = reg.level;
  const nat = shapes.peek(level);
  // A state's detail file when loaded, else national shapes if they're loaded anyway.
  const detailOf = (s: string) => (shapes.hasDetail(level) ? shapes.peek(level, s) : undefined) ?? nat;

  if (!reg.scope.length) {
    if (!nat) return { groups: [], hidden: NONE, detail: [] };
    const groups = cache.memo(`borders:${reg.key}`, [nat, reg.outline], (): BorderGroup[] => [
      { key: 'states', lines: nat.stateBorders },
      ...Object.entries(nat.innerBorders).map(([key, lines]) => ({ key, lines })),
      ...(reg.outline ? [{ key: 'outline', lines: nat.outline }] : []),
    ]);
    const detail: BorderGroup[] = [];
    if (focus && shapes.hasDetail(level)) for (const s of focus) {
      const det = shapes.peek(level, s);
      if (det) detail.push({ key: s, lines: det.innerBorders[s] ?? [] });
    }
    return { groups, hidden: detail.length ? new Set(detail.map(d => d.key)) : NONE, detail };
  }

  const inner = reg.scope[reg.scope.length - 1];
  const states = [...(scopeStates(reg.scope) ?? [])].sort();
  const sources = states.map(s => [s, detailOf(s)] as const);
  const groups = cache.memo(`borders:${reg.key}`, [reg.scope, ...sources.flat()], () => {
    const result: BorderGroup[] = [];
    for (const [s, g] of sources) {
      if (!g) continue;
      if (inner.level === level) {
        // Outline the region's own units.
        const features: number[] = [];
        for (let i = 0; i < g.ids.length; i++) if (g.states[i] === s && inScope(reg.scope, level, g.ids[i], s)) features.push(i);
        result.push({ key: s, lines: featureRings(g, features) });
      } else if (inner.level === 'state') {
        result.push({ key: s, lines: g.innerBorders[s] ?? [] });
      }
    }
    return result;
  });
  return { groups, hidden: NONE, detail: [] };
}

export function compileBorders(input: SceneInput, cache: SceneCache): BorderLayer[] {
  return input.regs
    .filter((r): r is BordersRegistration => r.kind === 'borders')
    .map(reg => ({ id: `${input.id}-borders-${reg.level}-${reg.key}`, reg, ...borderLines(reg, input, cache) }));
}
