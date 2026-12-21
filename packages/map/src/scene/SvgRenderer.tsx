import { useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import type { FillLayer } from './compile.ts';
import type { PickInfo, RendererProps } from './renderer.ts';
import { borderPath, featurePaths } from './svgPaths.ts';

function color(buffer: ArrayLike<number>, i = 0) {
  return `rgba(${buffer[i]},${buffer[i+1]},${buffer[i+2]},${buffer[i+3] / 255})`;
}

function drawFills(fills: FillLayer[]) {
  const paths: ReactNode[] = [];
  const patterns = new Map<string, { id: string; fg: string; bg: string }>();
  for (const { id, mesh, colors, backgrounds } of fills) {
    const g = mesh.geometry;
    const shapes = featurePaths(g);
    let previous = -1;
    for (let i = 0; i < mesh.parts.length; i++) {
      const f = g.polygonFeature[mesh.parts[i]];
      // Parts are contiguous and all parts of a feature have the same paint.
      if (f === previous) continue;
      previous = f;
      const offset = 4 * i;
      if (!colors[offset + 3] && !backgrounds?.[offset + 3]) continue;
      let fill = color(colors, offset);
      if (backgrounds) {
        const bg = color(backgrounds, offset);
        const key = fill + bg;
        if (!patterns.has(key)) patterns.set(key, { id: `${id}-p${patterns.size}`, fg: fill, bg });
        fill = `url(#${patterns.get(key)!.id})`;
      }
      paths.push(<path key={`${id}-${f}`} d={shapes[f]} fill={fill} cursor="pointer"
        data-layer={id} data-index={i} data-level={g.level} data-id={g.ids[f]} />);
    }
  }
  return { paths, patterns: [...patterns.values()] };
}

function pick(event: MouseEvent<SVGSVGElement>): PickInfo {
  const { layer, index } = (event.target as SVGElement).dataset;
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    layer: layer ? { id: layer } : null, index: index === undefined ? -1 : Number(index),
    x: event.clientX - rect.left, y: event.clientY - rect.top,
  };
}

export function SvgRenderer({ size, camera, zoom, fills, borders, water, onHover, onClick, onFirstDraw }: RendererProps) {
  const { paths, patterns } = useMemo(() => drawFills(fills), [fills]);
  const waterPaths = useMemo(() => (water ?? []).flatMap(({ id, mesh, colors }) => {
    const g = mesh.geometry;
    const shapes = featurePaths(g);
    const features = [...new Set(Array.from(mesh.parts, p => g.polygonFeature[p]))];
    return features.map(f => <path key={`${id}-${f}`} d={shapes[f]} fill={color(colors)} pointerEvents="none" data-water={id} />);
  }), [water]);
  const line = ({ id, reg, lines }: RendererProps['borders'][number]) => zoom >= reg.minZoom && lines.length > 0 && (
    <path key={id} d={borderPath(lines)} pointerEvents="none" fill="none" vectorEffect="non-scaling-stroke"
      stroke={color(reg.color)} strokeWidth={reg.width} strokeLinejoin="round" />
  );
  const scale = 2 ** camera.zoom;
  const [x, y] = camera.target;
  const drawn = useRef(false);
  const visible = paths.length > 0 || borders.some(b => b.lines.length && zoom >= b.reg.minZoom);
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
      <g transform={`translate(${size.width/2} ${size.height/2}) scale(${scale} ${-scale}) translate(${-x} ${-y})`}>
        {paths}
        {borders.filter(b => b.reg.level !== 'state').map(line)}
        {waterPaths}
        {/* State lines go over water, so a border down a river stays visible. */}
        {borders.filter(b => b.reg.level === 'state').map(line)}
      </g>
    </svg>
  );
}
