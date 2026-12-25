import { memo, useEffect, useMemo, useRef, type MouseEvent, type ReactElement } from 'react';
import { projectedTransform } from '../camera.ts';
import { hasLines, type BorderLayer, type FillLayer } from './compile.ts';
import type { Mesh } from './mesh.ts';
import type { Lines } from '../geometry/types.ts';
import type { Metro } from '../metros/detail.ts';
import { surroundings } from '../metros/reveal.ts';
import type { MetroRegistration } from './registry.ts';
import type { PickInfo, RendererProps } from './renderer.ts';
import { METRO } from '../metros/style.ts';
import type { RGBA } from '../palette.ts';
import { borderPath, featurePaths } from './svgPaths.ts';

function color(buffer: ArrayLike<number>, i = 0) {
  return `rgba(${buffer[i]},${buffer[i+1]},${buffer[i+2]},${buffer[i+3] / 255})`;
}

/** Each feature's first part in a mesh, by state. All parts of a feature have the same paint. */
const byState = new WeakMap<Mesh, Map<string, number[]>>();
function stateParts(mesh: Mesh) {
  let groups = byState.get(mesh);
  if (!groups) {
    groups = new Map();
    const g = mesh.geometry;
    let previous = -1;
    for (let i = 0; i < mesh.parts.length; i++) {
      const f = g.polygonFeature[mesh.parts[i]];
      if (f === previous) continue;
      previous = f;
      const state = g.states[f];
      (groups.get(state) ?? groups.set(state, []).get(state)!).push(i);
    }
    byState.set(mesh, groups);
  }
  return groups;
}

interface Pattern { id: string; fg: string; bg: string }
interface Group { parts: number[]; paint: string; element: ReactElement | null; patterns: Pattern[] }

/**
 * One group of paths per state. A group with the same paint keeps its element, so
 * React skips it. Loading detail for one state leaves the other 3,000 counties alone.
 */
export function drawFills(fills: FillLayer[], previous: Map<string, Group>) {
  const groups = new Map<string, Group>();
  for (const { id, mesh, colors, backgrounds } of fills) {
    const g = mesh.geometry;
    for (const [state, parts] of stateParts(mesh)) {
      const key = `${id}/${state}`;
      let paint = '', visible = false;
      for (const i of parts) {
        const o = 4 * i;
        if (colors[o + 3] || backgrounds?.[o + 3]) visible = true;
        paint += ',' + (colors[o] << 16 | colors[o + 1] << 8 | colors[o + 2]) + '.' + colors[o + 3];
        if (backgrounds) paint += '/' + backgrounds.subarray(o, o + 4).join('.');
      }
      const before = previous.get(key);
      if (before?.parts === parts && before.paint === paint) {
        groups.set(key, before);
        continue;
      }
      if (!visible) {
        // Replaced by its detail. Hidden copies would give each unit two paths with one data-id.
        groups.set(key, { parts, paint, patterns: [], element: null });
        continue;
      }
      const shapes = featurePaths(g), patterns = new Map<string, Pattern>();
      const paths = parts.flatMap(i => {
        const f = g.polygonFeature[mesh.parts[i]], o = 4 * i;
        if (!colors[o + 3] && !backgrounds?.[o + 3]) return [];
        let fill = color(colors, o);
        if (backgrounds) {
          const pattern = { id: `${id}-p${[...colors.subarray(o, o + 4), ...backgrounds.subarray(o, o + 4)].join('-')}`, fg: fill, bg: color(backgrounds, o) };
          patterns.set(pattern.id, pattern);
          fill = `url(#${pattern.id})`;
        }
        return [<path key={f} d={shapes[f]} fill={fill} cursor="pointer"
          data-layer={id} data-index={i} data-level={g.level} data-id={g.ids[f]} />];
      });
      groups.set(key, { parts, paint, patterns: [...patterns.values()], element: <g key={key}>{paths}</g> });
    }
  }
  return groups;
}

function pick(event: MouseEvent<SVGSVGElement>): PickInfo {
  const { layer, index } = (event.target as SVGElement).dataset;
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    layer: layer ? { id: layer } : null, index: index === undefined ? -1 : Number(index),
    x: event.clientX - rect.left, y: event.clientY - rect.top,
  };
}

function drawBorders(layers: readonly BorderLayer[]) {
  return layers.map(({ id, reg, groups, hidden, detail }) => (
    <g key={id} pointerEvents="none" fill="none" stroke={color(reg.color)} strokeWidth={reg.width} strokeLinejoin="round">
      {groups.map(({ key, lines }) => lines.length > 0 && (
        <path key={key} d={borderPath(lines)} vectorEffect="non-scaling-stroke" display={hidden.has(key) ? 'none' : undefined} />
      ))}
      {detail.map(({ key, lines }) => lines.length > 0 && (
        <path key={`detail-${key}`} d={borderPath(lines)} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  ));
}

/** Memoized per area, so loading one leaves the others alone. With `dim`, highways fade with the surroundings. */
const MetroPaths = memo(function MetroPaths({ metro: { shapes }, reg, dim }: { metro: Metro; reg: MetroRegistration; dim?: RGBA }) {
  const line = (lines: Lines, stroke: RGBA, width: number) => lines.length > 0
    && <path d={borderPath(lines)} stroke={color(stroke)} strokeWidth={width} vectorEffect="non-scaling-stroke" />;
  const { urbanColor, highwayColor } = reg;
  const highways = reg.highways && <>{line(shapes.roads, highwayColor, METRO.road)}{line(shapes.loops, highwayColor, METRO.loop)}</>;
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      {dim && highways}
      {dim && <path d={borderPath(surroundings(shapes))} fill={color([...dim.slice(0, 3), 255 * METRO.dim])} />}
      {reg.urban === 'fill' && <path d={borderPath(shapes.rings)} fill={color([...urbanColor.slice(0, 3), urbanColor[3] * METRO.fill])} />}
      {reg.urban === 'outline' && !dim && line(shapes.outline, METRO.casing.color, METRO.casing.width)}
      {reg.urban === 'outline' && line(shapes.outline, urbanColor, METRO.outline)}
      {!dim && highways}
    </g>
  );
});

export function SvgRenderer({ size, camera, fills, borders, water, metros, onHover, onClick, onFirstDraw }: RendererProps) {
  const last = useRef<Map<string, Group>>(new Map());
  const { paths, patterns } = useMemo(() => {
    const groups = [...(last.current = drawFills(fills, last.current)).values()];
    const patterns = new Map(groups.flatMap(g => g.patterns.map(p => [p.id, p])));
    return { paths: <>{groups.map(g => g.element)}</>, patterns: [...patterns.values()] };
  }, [fills]);
  const waterPaths = useMemo(() => <>{(water ?? []).flatMap(({ id, mesh, colors }) => {
    const g = mesh.geometry;
    const shapes = featurePaths(g);
    const features = [...new Set(Array.from(mesh.parts, p => g.polygonFeature[p]))];
    return features.map(f => <path key={`${id}-${f}`} d={shapes[f]} fill={color(colors)} pointerEvents="none" data-water={id} />);
  })}</>, [water]);
  const [localLines, stateLines] = useMemo(() => [
    <>{drawBorders(borders.filter(b => b.reg.level !== 'state'))}</>,
    // State lines go over water, so a border down a river stays visible.
    <>{drawBorders(borders.filter(b => b.reg.level === 'state'))}</>,
  ], [borders]);
  const scale = 2 ** camera.zoom;
  const drawn = useRef(false);
  const visible = fills.some(f => f.mesh.parts.length) || borders.some(hasLines);
  useEffect(() => {
    if (drawn.current || !visible || !onFirstDraw) return;
    drawn.current = true;
    onFirstDraw();
  }, [visible, onFirstDraw]);

  return (
    <svg width="100%" height="100%" style={{ display: 'block' }} fillRule="evenodd"
      onMouseMove={event => onHover(pick(event))}
      onMouseLeave={() => onHover({ index: -1, x: 0, y: 0 })}
      onClick={event => onClick(pick(event))}>
      <defs>
        {patterns.map(({ id, fg, bg }) => (
          <pattern key={id} id={id} patternUnits="userSpaceOnUse" width="5.5" height="5.5"
            patternTransform={`scale(${1/scale}) rotate(45)`}>
            <rect width="5.5" height="5.5" fill={bg} />
            <rect width="2.5" height="5.5" fill={fg} />
          </pattern>
        ))}
      </defs>
      <g transform={projectedTransform(camera, size)}>
        {paths}
        {localLines}
        {waterPaths}
        {stateLines}
        {metros && <g opacity={metros.opacity} pointerEvents="none">
          {metros.metros.map(m => <MetroPaths key={m.area.id} metro={m} reg={metros.reg} dim={metros.dim} />)}
        </g>}
      </g>
    </svg>
  );
}
