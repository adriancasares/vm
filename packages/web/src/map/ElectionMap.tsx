import { useEffect, useMemo, useRef, useState } from 'react';
import DeckGL from '@deck.gl/react';
import { COORDINATE_SYSTEM, LinearInterpolator, OrthographicView, type OrthographicViewState, type PickingInfo } from '@deck.gl/core';
import { CollisionFilterExtension } from '@deck.gl/extensions';
import { PathLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer } from '@deck.gl/layers';
import { model, useData } from '../data/model';
import { useControls } from '../store';
import { colorAt, DEM, REP } from './colors';
import { fitBounds } from './camera';
import { stateLabel } from './stateLabels';
import { nationalGeometry, pinState, stateGeometry } from './geometry';
import type { Bounds, GeometryData, MapUnit } from './types';
import { marginLabel, number, shiftLabel } from '../ui/format';

// Shapes are pre-projected Albers USA in meters, y pointing north.
const view = new OrthographicView({ id: 'atlas', flipY: false });
const binaryCache = new WeakMap<GeometryData, ReturnType<typeof makeBinary>>();
function makeBinary(g: GeometryData) {
  return {
    length: g.units.length,
    startIndices: g.startIndices,
    attributes: {
      getPolygon: { value: g.positions, size: 2 },
      indices: { value: g.triangles, size: 1 },
      // No vertexValid: it only marks ring ends for extruded/wireframe outlines, and
      // deck.gl 9.4 fails on it in binary data. Borders are drawn as separate paths.
    },
  };
}
function binary(g: GeometryData) {
  let value = binaryCache.get(g);
  if (!value) { value = makeBinary(g); binaryCache.set(g, value); }
  return value;
}
const common = { coordinateSystem: COORDINATE_SYSTEM.CARTESIAN, parameters: { depthCompare: 'always' as const } };
const comparisonLabel = (label: string) => label.charAt(0).toUpperCase() + label.slice(1);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const collision = new CollisionFilterExtension();
// The camera only moves between national and state views; a controller with every gesture off still runs transitions.
const LOCKED = { scrollZoom: false, dragPan: false, dragRotate: false, doubleClickZoom: false, touchZoom: false, touchRotate: false, keyboard: false };
const shortName = (name: string) => name.replace(/ (County|Parish|Borough|Planning Region)$/, '').replace(/^State House District /, 'HD ');

/** Shoelace area of a ring in projected meters². */
function ringArea(ring: number[][]) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

/**
 * Label anchor per state: the area-weighted centroid of its counties, snapped to the nearest
 * county center so concave or split states (Fla., Mich., Md.) never put the label in water.
 */
const anchorCache = new WeakMap<GeometryData, Record<string, [number, number]>>();
function stateAnchors(g: GeometryData) {
  let anchors = anchorCache.get(g);
  if (anchors) return anchors;
  const sums: Record<string, { x: number; y: number; w: number; units: MapUnit[] }> = {};
  for (const u of g.units) {
    const w = ringArea(u.rings[0] ?? []);
    const s = (sums[u.state] ??= { x: 0, y: 0, w: 0, units: [] });
    s.x += u.center[0] * w; s.y += u.center[1] * w; s.w += w; s.units.push(u);
  }
  anchors = {};
  for (const [state, { x, y, w, units }] of Object.entries(sums)) {
    const [cx, cy] = w > 0 ? [x / w, y / w] : units[0].center;
    let best = units[0].center, bestDist = Infinity;
    for (const u of units) {
      const d = (u.center[0] - cx) ** 2 + (u.center[1] - cy) ** 2;
      if (d < bestDist) { bestDist = d; best = u.center; }
    }
    // Pull halfway back toward the true centroid so the label isn't pinned to one county.
    anchors[state] = [(best[0] + cx) / 2, (best[1] + cy) / 2];
  }
  anchorCache.set(g, anchors);
  return anchors;
}

export function ElectionMap() {
  const version = useData(s => s.version);
  const selected = useControls(s => s.selectedState);
  const select = useControls(s => s.selectState);
  const display = useControls(s => s.display);
  const stateLevel = display.level === 'state';
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 900, height: 580 });
  const [national, setNational] = useState<GeometryData>();
  const [detail, setDetail] = useState<{ state: string; data: GeometryData }>();
  const [error, setError] = useState<string>();
  const [detailError, setDetailError] = useState<string>();
  const [attempt, retry] = useState(0);
  const [hover, setHover] = useState<{ unit: MapUnit; x: number; y: number }>();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoveredState = useRef<string | null>(null);
  const [camera, setCamera] = useState<OrthographicViewState>();

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let active = true;
    setError(undefined);
    nationalGeometry().then(g => { if (active) setNational(g); }).catch(e => { if (active) setError(String(e.message)); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    let active = true;
    pinState(selected); setDetail(undefined); setHover(undefined); setDetailError(undefined);
    if (selected) stateGeometry(selected).then(data => { if (active) setDetail({ state: selected, data }); }).catch(e => { if (active) setDetailError(e.message); });
    return () => { active = false; };
  }, [selected, attempt]);

  const nationalFit = useMemo(() => national && fitBounds(national.bounds, size.width, size.height), [national, size]);
  const fitTo = (bounds: Bounds | undefined, animate: boolean) => {
    if (!bounds) return;
    setCamera({
      ...fitBounds(bounds, size.width, size.height),
      ...(animate && !reducedMotion() ? { transitionDuration: 550, transitionInterpolator: new LinearInterpolator(['target', 'zoom']) } : {}),
    });
  };
  useEffect(() => {
    if (!national) return;
    fitTo(selected ? national.stateBounds[selected] : national.bounds, camera !== undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, national, size]);
  useEffect(() => () => { clearTimeout(hoverTimer.current); pinState(null); }, []);

  function onHover(info: PickingInfo, g: GeometryData) {
    const unit = info.index >= 0 ? g.units[info.index] : undefined;
    setHover(unit ? { unit, x: info.x, y: info.y } : undefined);
    const nextState = unit?.state ?? null;
    if (nextState !== hoveredState.current) {
      clearTimeout(hoverTimer.current);
      hoveredState.current = nextState;
      if (nextState && nextState !== selected) hoverTimer.current = setTimeout(() => { void stateGeometry(nextState).catch(() => {}); }, 150);
    }
  }

  const labels = useMemo(() => {
    if (!national || !nationalFit) return [];
    const states = model.states!.geography;
    if (!selected) {
      // Bigger states get longer shorthands ("Tenn.", "Wis."); small ones fall back to postal codes.
      const pxPerMeter = 2 ** nationalFit.zoom;
      const anchors = stateAnchors(national);
      return Object.entries(national.stateBounds).map(([id, b]) => ({
        text: stateLabel(String(states.attrs.abbr[states.indexOf(id)] ?? ''), (b[2] - b[0]) * pxPerMeter),
        position: anchors[id] ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as [number, number],
        priority: 0,
      }));
    }
    const g = detail?.state === selected ? detail.data : national;
    const seen = new Set<string>();
    return g.units
      .filter(u => {
        if (u.state !== selected || seen.has(u.id) || u.index < 0) return false;
        seen.add(u.id);
        return true;
      })
      .sort((a, b) => model.counties!.total[b.index] - model.counties!.total[a.index])
      .slice(0, 40)
      // Higher priority wins when labels collide, so big counties keep their labels.
      .map((u, rank) => ({ text: shortName(u.name), position: u.center, priority: 1000 - rank }));
  }, [national, nationalFit, selected, detail]);

  const detailData = detail?.state === selected ? detail.data : undefined;
  const volume = display.color === 'volume';
  const swing = display.color === 'swing';
  // One anchor per visible unit at the current level: a state's label anchor, or a county's biggest polygon.
  const points = useMemo(() => {
    if ((!volume && !swing) || !national) return [];
    const out: { position: [number, number]; index: number }[] = [];
    if (stateLevel) {
      const anchors = stateAnchors(national);
      model.states!.geography.ids.forEach((id, index) => {
        if (anchors[id] && (!selected || id === selected)) out.push({ position: anchors[id], index });
      });
    } else {
      const biggest = new Map<number, { unit: MapUnit; area: number }>();
      for (const u of (detailData ?? national).units) {
        if (u.index < 0 || (selected && u.state !== selected)) continue;
        const area = ringArea(u.rings[0] ?? []);
        if ((biggest.get(u.index)?.area ?? -1) < area) biggest.set(u.index, { unit: u, area });
      }
      for (const [index, { unit }] of biggest) out.push({ position: unit.center, index });
    }
    return out;
  }, [volume, swing, national, detailData, selected, stateLevel]);
  // Vote-lead circles, largest drawn first so small ones stay on top.
  const bubbles = useMemo(() => {
    if (!volume) return [];
    const source = stateLevel ? model.states! : model.counties!;
    const out = points.filter(p => source.has(p.index)).map(p => ({ position: p.position, lead: source.dem[p.index] - source.rep[p.index] }));
    const maxLead = Math.max(1, ...out.map(b => Math.abs(b.lead)));
    const maxRadius = selected ? 34 : stateLevel ? 28 : 20;
    return out
      .map(b => ({ ...b, radius: Math.max(1.5, maxRadius * Math.sqrt(Math.abs(b.lead) / maxLead)) }))
      .sort((a, b) => b.radius - a.radius);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, points, selected, stateLevel, version]);
  // Swing arrows: tilted 45° right for a shift toward Democrats, left toward Republicans; length ∝ margin shift.
  // Sized in pixels at the camera's resting zoom, so they scale with the map during the zoom animation.
  const arrows = useMemo(() => {
    const comparison = model.comparison;
    if (!swing || !comparison || !national || !nationalFit) return [];
    const now = stateLevel ? model.states! : model.counties!;
    const before = stateLevel ? comparison.states : comparison.counties;
    const fit = selected && national.stateBounds[selected] ? fitBounds(national.stateBounds[selected], size.width, size.height) : nationalFit;
    const m = 2 ** -fit.zoom; // meters per pixel
    const [perPoint, maxLength, head] = selected ? [3, 60, 6] : stateLevel ? [2.5, 45, 5] : [1.2, 28, 3.5];
    const out: { path: [number, number][]; dem: boolean }[] = [];
    for (const p of points) {
      if (!now.has(p.index) || !before.has(p.index)) continue;
      const shift = now.margin[p.index] - before.margin[p.index];
      if (!Number.isFinite(shift) || shift === 0) continue;
      const length = Math.min(maxLength, Math.abs(shift) * 100 * perPoint) * m;
      const dx = Math.SQRT1_2 * (shift > 0 ? 1 : -1), dy = Math.SQRT1_2;
      const [x, y] = p.position;
      const tip: [number, number] = [x + dx * length, y + dy * length];
      const h = Math.min(head * m, length * 0.5);
      // Arrowhead barbs: the shaft direction rotated ±150°.
      const barb = (angle: number): [number, number] => {
        const c = Math.cos(angle), s = Math.sin(angle);
        return [tip[0] + (dx * c - dy * s) * h, tip[1] + (dx * s + dy * c) * h];
      };
      out.push({ path: [[x, y], tip], dem: shift > 0 }, { path: [barb(Math.PI * 5 / 6), tip, barb(-Math.PI * 5 / 6)], dem: shift > 0 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swing, points, national, nationalFit, size, selected, stateLevel, version]);
  const layers = [];
  const fill = (g: GeometryData, id: string, isDetail = false) => new SolidPolygonLayer({
    ...common, id, data: binary(g), positionFormat: 'XY', _normalize: false,
    getFillColor: (_: unknown, { index }: { index: number }) => {
      const unit = g.units[index];
      const alpha = !isDetail && detailData && unit.state === selected ? 0 : selected && unit.state !== selected ? 45 : 255;
      return stateLevel
        ? colorAt(model.stateColors, stateIndex(unit), alpha)
        : colorAt(model.countyColors, unit.index, alpha);
    },
    updateTriggers: { getFillColor: [version, selected, Boolean(detailData), stateLevel] },
    pickable: true,
    onHover: (info: PickingInfo) => onHover(info, g),
    onClick: (info: PickingInfo) => { const unit = g.units[info.index]; if (unit) select(unit.state); },
  });
  const paths = (id: string, data: number[][][], color: [number, number, number, number], width: number) =>
    new PathLayer({ ...common, id, data, getPath: d => d, getColor: color, getWidth: width, widthUnits: 'pixels', pickable: false });
  const stateIndex = (unit: MapUnit) => model.states!.geography.indexOf(unit.state);
  if (national && camera) {
    layers.push(fill(national, 'counties-national'));
    if (detailData) layers.push(fill(detailData, `counties-detail-${selected}`, true));
    if (!stateLevel && selected) {
      layers.push(paths(`county-borders-${selected ?? 'national'}`, (detailData ?? national).countyBorders, [255, 255, 255, 110], .45));
    }
    layers.push(paths('state-borders', national.stateBorders, [250, 249, 245, 255], 1.25));
    layers.push(paths('national-outline', national.outline, [105, 102, 95, 150], .65));
    if (hover && !stateLevel) layers.push(paths('hover-outline', hover.unit.rings, [24, 36, 44, 255], 2));
    if (swing) layers.push(new PathLayer({
      ...common, id: `swing-arrows-${selected ?? 'national'}-${display.level}`, data: arrows, getPath: d => d.path,
      getColor: d => [...(d.dem ? DEM : REP), 230], getWidth: selected || stateLevel ? 2 : 1.25, widthUnits: 'pixels',
      jointRounded: true, capRounded: true, pickable: false,
    }));
    if (volume) layers.push(new ScatterplotLayer({
      ...common, id: `lead-bubbles-${selected ?? 'national'}-${display.level}`, data: bubbles, getPosition: d => d.position,
      getRadius: d => d.radius, radiusUnits: 'pixels', getFillColor: d => [...(d.lead >= 0 ? DEM : REP), 200],
      stroked: true, getLineColor: [255, 255, 255, 220], getLineWidth: 0.75, lineWidthUnits: 'pixels', pickable: false,
    }));
    layers.push(new TextLayer({
      ...common, id: `labels-${selected ?? 'national'}`, data: labels, getPosition: d => d.position, getText: d => d.text,
      getSize: selected ? 11 : 10, getColor: [255, 255, 255, 255], fontFamily: 'Arial, sans-serif', fontWeight: 'normal',
      outlineWidth: 2, outlineColor: [0, 0, 0, 120], fontSettings: { sdf: true }, pickable: false,
      extensions: [collision], getCollisionPriority: (d: { priority: number }) => d.priority, collisionTestProps: { sizeScale: 2 },
    }));
  }
  // At state level the tooltip describes the hovered unit's whole state.
  const hoverIndex = hover ? (stateLevel ? stateIndex(hover.unit) : hover.unit.index) : -1;
  const hoverSource = stateLevel ? model.states : model.counties;
  const hoveredResult = hover && hoverIndex >= 0 && hoverSource?.has(hoverIndex) ? hoverSource.at(hoverIndex) : undefined;
  const comparison = model.comparison;
  const before = comparison && hoverIndex >= 0 ? (stateLevel ? comparison.states : comparison.counties) : undefined;
  const beforeMargin = before && before.has(hoverIndex) ? before.margin[hoverIndex] : undefined;
  const flipped = comparison && hoverIndex >= 0 ? (stateLevel ? comparison.stateFlips : comparison.countyFlips)[hoverIndex] : 0;

  return <div className="map-shell" ref={host} aria-label="Interactive election map">
    {national && camera && !error && <DeckGL views={view} viewState={camera} onViewStateChange={({ viewState }) => setCamera(viewState as OrthographicViewState)} controller={LOCKED} layers={layers} getCursor={({ isHovering }) => isHovering ? 'pointer' : 'default'} onError={e => setError(e.message)} />}
    {!national && !error && <div className="map-message" role="status">Drawing the country…</div>}
    {error && <div className="map-message" role="alert"><strong>The map couldn’t load</strong><p>{error}</p><p>State and county results remain available below.</p><button onClick={() => retry(n => n + 1)}>Retry map</button></div>}
    <div className="map-tools">
      <button onClick={() => { select(null); fitTo(national?.bounds, true); }} aria-label="Reset map to national view">⌂ <span>National view</span></button>
    </div>
    {selected && !detailData && !detailError && <span className="detail-status" role="status">Loading state detail…</span>}
    {detailError && <span className="detail-status" role="status">Using national boundaries. <button onClick={() => retry(n => n + 1)}>Retry detail</button></span>}
    {hover && <div className="map-tooltip" style={{ left: Math.max(8, Math.min(hover.x + 14, size.width - 244)), top: Math.max(8, Math.min(hover.y + 14, size.height - 180)) }}>
      <strong>{hoveredResult?.name ?? hover.unit.name}</strong>
      {display.flips && flipped !== 0 && <em className={`flip-badge ${flipped > 0 ? 'dem' : 'rep'}`}>Flipped {flipped > 0 ? 'Democratic' : 'Republican'}</em>}
      {hoveredResult ? <>
        <span className={hoveredResult.margin >= 0 ? 'dem' : 'rep'}>{marginLabel(hoveredResult.margin)}</span>
        <div>Democratic <b>{number(hoveredResult.dem)}</b></div>
        <div>Republican <b>{number(hoveredResult.rep)}</b></div>
        <div>Other <b>{number(hoveredResult.other)}</b></div>
        {(display.flips || swing) && comparison && <div className="tip-compare">{comparisonLabel(comparison.label)} <b>{beforeMargin === undefined ? 'No comparable data' : marginLabel(beforeMargin)}</b></div>}
        {swing && beforeMargin !== undefined && <div>Shift <b className={hoveredResult.margin - beforeMargin >= 0 ? 'dem' : 'rep'}>{shiftLabel(hoveredResult.margin - beforeMargin)}</b></div>}
      </> : <p>No results here for this election.</p>}
      {!selected && <small>Click to explore state</small>}
    </div>}
    <div className="map-caption">Albers USA · Alaska & Hawaii inset <span>Click a state to explore</span></div>
  </div>;
}
