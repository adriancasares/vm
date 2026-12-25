import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore,
  type CSSProperties, type ReactNode, type Ref,
} from 'react';
import { fitBounds, focusFrame, prefersReducedMotion, type Camera } from './camera.ts';
import type { ShapeSource } from './geometry/source.ts';
import type { Bounds, Level } from './geometry/types.ts';
import { useShapeSource } from './geometry/useGeometry.ts';
import { stateFips, statePostal } from './ids.ts';
import { nearbyStates, useFreeNavigation, viewport, type MapNavigation, type MapView } from './navigation.ts';
import { useReveal } from './metros/reveal.ts';
import { metroById, metroStates, metroView } from './metros/views.ts';
import { partisan, type Palette, type RGBA } from './palette.ts';
import { compileBorders, compileFills, compileWater, planRequests, SceneCache, type FillLayer, type Request } from './scene/compile.ts';
import { MapContext, Ordered, type MapContextValue } from './scene/context.tsx';
import { createEvent, type MapEvent, type MapUnit } from './scene/events.ts';
import { FrameStore } from './scene/frames.ts';
import { compileLabels, stateBoxPaint, type LabelFrame } from './scene/LabelOverlay.tsx';
import { Stage } from './scene/Stage.tsx';
import { ProgressiveRenderer } from './scene/ProgressiveRenderer.tsx';
import type { PickInfo } from './scene/renderer.ts';
import { compareOrder, inScope, Registry, specificity, type MetroRegistration, type RegionRegistration } from './scene/registry.ts';

/** The embedding host chooses the renderer for every Map in the tree. */
export const MapRendererContext = createContext<'webgl' | 'svg' | 'progressive'>('webgl');

export interface MapProps {
  /** The level layers default to; its national shapes fit the camera. Default `'state'`. */
  geography?: Level;
  /** Where shapes come from; defaults to the nearest `ShapeSourceContext`. */
  shapes?: ShapeSource;
  /**
   * Focused state (FIPS or postal code) or metro (an id from `METROS`, e.g.
   * `'new-york'`); `null` for national. Controlled when set.
   */
  focus?: string | null;
  defaultFocus?: string | null;
  /** Free navigation follows the viewport and leaves geographic focus unchanged. */
  navigation?: 'fixed' | 'free';
  /** Initial projected box for free navigation. Defaults to the national view. */
  initialBounds?: Bounds;
  navigationRef?: Ref<MapNavigation>;
  /** Called when a freely navigated map comes to rest, not while it moves. */
  onViewChange?: (view: MapView) => void;
  /** Fit this box in projected meters instead of the preset while a metro is focused. */
  metroBounds?: Bounds;
  /**
   * Turn the map clockwise by this many degrees. The national map leans away
   * from the center of the country. `northTilt(place)` points north up somewhere else.
   */
  tilt?: number;
  /** The new focus as a postal code or metro id, or undefined for national. */
  onFocusChange?: (focus: string | undefined) => void;
  /** Fade states outside the focus. Default true. */
  dimOthers?: boolean;
  /**
   * Clicking a unit focuses its state; clicking empty space goes back to
   * national. A metro view stays put when a unit is clicked. Defaults off in free navigation.
   */
  clickToFocus?: boolean;
  onHover?: (event: MapEvent | undefined) => void;
  onClick?: (event: MapEvent) => void;
  /** For a progressive handoff, wait for layers drawn at the fitted size. */
  onFirstDraw?: () => void;
  onRenderError?: (error: Error) => void;
  /** Default palette for fills. */
  palette?: Palette;
  /** National callouts for small East Coast states. Defaults to leader lines. */
  northeastLabels?: 'lines' | 'boxes';
  /** Pixels kept clear around the fitted shapes. */
  padding?: number;
  /**
   * When zoomed to a state or metro, draw coastal water over the
   * map in the page's background color. Default true.
   */
  water?: boolean;
  /** Non-interactive SVG in projected meters, above the base map and below labels. */
  svgOverlay?: ReactNode;
  className?: string;
  /** Without a height, the map keeps the national aspect ratio. */
  style?: CSSProperties;
  'aria-label'?: string;
  children?: ReactNode;
}

const TRANSITION_MS = 600;
const WHITE: RGBA = [255, 255, 255, 255];

/** The first opaque background behind an element, white if none. */
function pageBackground(el: Element | null): RGBA {
  for (let e = el; e && typeof getComputedStyle === 'function'; e = e.parentElement) {
    const m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number);
    if (m && (m.length < 4 || m[3] > 0)) return [m[0], m[1], m[2], 255];
  }
  return [255, 255, 255, 255];
}

/** A metro id as given, otherwise state FIPS from FIPS or a postal code. */
const resolveFocus = (value?: string | null) => (!value ? undefined : metroById(value)?.id ?? stateFips(value));
const PREFETCH_DELAY = 150;

/**
 * Loads and retains every requested shape file while the map shows it. Failures
 * are reported per request key; `retry` clears them and loads again.
 */
function useShapes(source: ShapeSource, requests: readonly Request[]) {
  const [loaded, bump] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<ReadonlyMap<string, Error>>(() => new Map());
  const [attempt, setAttempt] = useState(0);
  const held = useRef({ source, releases: new Map<string, () => void>() });
  const mounted = useRef(true);
  const key = requests.map(r => r.key).join('|');

  useEffect(() => {
    mounted.current = true;
    const h = held.current;
    if (h.source !== source) {
      for (const release of h.releases.values()) release();
      held.current = { source, releases: new Map() };
    }
    const { releases } = held.current;
    const wanted = new Set(requests.map(r => r.key));
    for (const r of requests) {
      if (!releases.has(r.key)) releases.set(r.key, source.retain(r.level, r.state));
      if (source.peek(r.level, r.state)) continue;
      source.load(r.level, r.state).then(
        () => { if (mounted.current) bump(); },
        (e: unknown) => {
          if (mounted.current) setFailed(m => new Map(m).set(r.key, e instanceof Error ? e : new Error(String(e))));
        },
      );
    }
    // Retain new files before releasing old ones, so shared files aren't evicted in between.
    for (const [k, release] of releases) if (!wanted.has(k)) { release(); releases.delete(k); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key, attempt]);

  useEffect(() => () => {
    mounted.current = false;
    for (const release of held.current.releases.values()) release();
    held.current.releases.clear();
  }, []);

  const retry = useCallback(() => { setFailed(new Map()); setAttempt(n => n + 1); }, []);
  return { loaded, failed, retry };
}

function MapRoot({
  geography = 'state', shapes, focus: focusProp, defaultFocus, metroBounds, tilt = 0, onFocusChange, dimOthers = true,
  navigation = 'fixed', initialBounds, navigationRef, onViewChange, clickToFocus = navigation !== 'free',
  onHover, onClick, onFirstDraw, onRenderError, palette = partisan, northeastLabels = 'lines', padding = 24, water = true, svgOverlay, className, style, 'aria-label': label, children,
}: MapProps) {
  const source = useShapeSource(shapes);
  const rawId = useId();
  const id = `map${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const [registry] = useState(() => new Registry());
  const version = useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const regs = useMemo(() => registry.list(), [registry, version]);

  // Focus, controlled or not. Internally FIPS or a metro id; reported as postal codes or metro ids.
  const [ownFocus, setOwnFocus] = useState(() => resolveFocus(defaultFocus));
  const controlled = focusProp !== undefined;
  const focus = controlled ? resolveFocus(focusProp) : ownFocus;
  // Recreating an inline bounds array shouldn't restart the camera on every hover.
  const metro = useMemo(() => metroView(focus, metroBounds),
    [focus, metroBounds?.[0], metroBounds?.[1], metroBounds?.[2], metroBounds?.[3]]);
  const latest = useRef({ onFocusChange, onHover, onClick, focus });
  latest.current = { onFocusChange, onHover, onClick, focus };
  const setFocus = useCallback((next: string | undefined) => {
    const key = resolveFocus(next);
    if (key === latest.current.focus) return;
    if (!controlled) setOwnFocus(key);
    latest.current.onFocusChange?.(key && (metroById(key) ? key : statePostal(key)));
  }, [controlled]);

  // Shapes: the registrations are the fetch plan.
  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(() => new Set());
  // A metro's states come from the base shapes' state bounds, so its neighbors load detail too.
  const base = source.peek(geography);
  const stateBounds = base?.stateBounds;
  const focusStates = useMemo(() => !focus ? undefined
    : metro ? new Set(stateBounds ? metroStates(metro, stateBounds) : [])
    : new Set([focus]), [focus, metro, stateBounds]);
  const host = useRef<HTMLDivElement>(null);
  // Size and camera.
  const [size, setSize] = useState<{ width: number; height: number }>();
  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize(s => (s && s.width === width && s.height === height ? s : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const free = navigation === 'free';
  const [store] = useState(() => new FrameStore());
  useEffect(() => () => store.dispose(), [store]);
  const dragging = useFreeNavigation(host, store,
    { world: free ? base?.bounds : undefined, size, padding, initial: initialBounds, tilt }, navigationRef);
  const nationalZoom = base && size ? fitBounds(base.bounds, size.width, size.height, padding).zoom : 0;
  // Keep semantic focus separate from the states needed for the current viewport.
  const nearby = useSyncExternalStore(store.subscribe, () => {
    const camera = store.get()?.camera;
    return free && camera && size && stateBounds && camera.zoom - nationalZoom >= 3
      ? nearbyStates(viewport(camera, size), stateBounds) : '';
  }, () => '');
  const detail = useMemo(() => free ? (nearby ? new Set(nearby.split(',')) : undefined) : focusStates,
    [free, nearby, focusStates]);
  const notify = useRef(onViewChange);
  notify.current = onViewChange;
  useEffect(() => {
    if (!free || !size) return;
    let last: Camera | undefined;
    return store.onRest(() => {
      const camera = store.get()?.camera;
      if (!camera || camera === last) return;
      last = camera;
      notify.current?.({ bounds: viewport(camera, size), zoom: camera.zoom - nationalZoom });
    });
  }, [store, free, size, nationalZoom]);

  const [background, setBackground] = useState<RGBA>();
  useLayoutEffect(() => setBackground(pageBackground(host.current)), []);
  const waterColor = water ? background : undefined;
  const requests = useMemo(
    () => planRequests({ regs, base: geography, focus: detail, shapes: source, failed: failedKeys, water: waterColor }),
    [regs, geography, detail, source, failedKeys, waterColor],
  );
  const { loaded, failed, retry } = useShapes(source, requests);
  useEffect(() => {
    setFailedKeys(prev => (prev.size === failed.size && [...failed.keys()].every(k => prev.has(k)) ? prev : new Set(failed.keys())));
  }, [failed]);
  const baseError = failed.get(geography);

  const metroStyle = useMemo(() => regs.filter((r): r is MetroRegistration => r.kind === 'metros').at(-1), [regs]);
  const { metros, areas, active, hidden } = useReveal(host, source.metros, store, size, metroStyle);
  // With one area at a time, a credit that came and went would be a distraction.
  const credited = useRef(false);
  credited.current = metros.length > 0 || (credited.current && metroStyle?.show === 'hover');

  const cache = useRef<SceneCache>(null);
  cache.current ??= new SceneCache();
  const { fills, borders, water: waterLayers, labels } = useMemo(() => {
    const input = { id, regs, base: geography, focus: detail, dimOthers: !free && dimOthers, shapes: source, failed: failedKeys, water: waterColor };
    const scene = {
      fills: compileFills(input, cache.current!),
      borders: compileBorders(input, cache.current!),
      water: compileWater(input, cache.current!),
      labels: compileLabels(input, cache.current!, metros, areas),
    };
    cache.current!.sweep();
    return scene;
  }, [id, regs, geography, detail, free, dimOthers, source, failedKeys, loaded, waterColor, metros, areas]);

  const visibleLabels = useRef<LabelFrame | undefined>(undefined);
  const target = !free && base && (metro ? metro.bounds : focus ? base.stateBounds[focus] ?? base.bounds : base.bounds);
  const lastFrame = useRef<{ size: typeof size; camera: Camera } | null>(null);
  useLayoutEffect(() => {
    if (!target || !size || !size.width || !size.height) return;
    const previous = lastFrame.current;
    const end = fitBounds(target, size.width, size.height, padding, tilt);
    const outgoing = visibleLabels.current;
    const draw = (next: Camera, progress = 1) => {
      lastFrame.current = { size, camera: next };
      store.set({ camera: next, end, progress, outgoing: progress < 1 ? outgoing : undefined });
    };
    if (previous?.size !== size || prefersReducedMotion()) return draw(end);

    // Drive pan and scale together. Interrupted transitions pick up from the
    // current frame, and a resize cancels the animation and fits immediately.
    // Keep the previous labels through the first paint with the new focus.
    draw(previous.camera, 0);
    let start: number | undefined;
    let request: number;
    const tick = (now: number) => {
      start ??= now;
      const progress = (now - start) / TRANSITION_MS;
      draw(focusFrame(previous.camera, end, progress), progress);
      if (progress < 1) request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [store, target, size, padding, tilt]);
  const northeastBoxes = useMemo(() => !free && !focus && northeastLabels === 'boxes'
    ? stateBoxPaint(fills) : undefined, [free, focus, northeastLabels, fills]);

  // Events: region handlers first (most specific first), then the map's.
  const byLayer = useMemo(() => new Map<string, FillLayer>(fills.map(f => [f.id, f])), [fills]);
  const regions = useMemo(() => regs
    .filter((r): r is RegionRegistration => r.kind === 'region')
    .sort((a, b) => specificity(b.scope) - specificity(a.scope) || compareOrder(b.order, a.order)), [regs]);
  const unitAt = (info: PickInfo): MapUnit | undefined => {
    const layer = info.layer ? byLayer.get(info.layer.id) : undefined;
    if (!layer || info.index < 0) return undefined;
    const g = layer.mesh.geometry;
    const f = g.polygonFeature[layer.mesh.parts[info.index]];
    const value = layer.values[f];
    return { id: g.ids[f], level: layer.level, name: g.names[f], state: g.states[f], ...(Number.isNaN(value) ? {} : { value }) };
  };
  const hover = useRef<{ unit?: string; state?: string; inside: Set<string>; timer?: ReturnType<typeof setTimeout> }>({ inside: new Set() });
  useEffect(() => () => clearTimeout(hover.current.timer), []);

  const handleHover = (info: PickInfo) => {
    const unit = unitAt(info);
    const h = hover.current;
    const inside = new Set<string>();
    if (unit) {
      const { event, flags } = createEvent(unit, info.x, info.y);
      for (const r of regions) {
        if (!inScope(r.scope, unit.level, unit.id, unit.state)) continue;
        inside.add(r.key);
        if (!flags.stopped) r.onHover?.(event);
      }
      if (!flags.stopped) latest.current.onHover?.(event);
    } else if (h.unit) {
      latest.current.onHover?.(undefined);
    }
    for (const r of regions) if (h.inside.has(r.key) && !inside.has(r.key)) r.onHover?.(undefined);
    h.inside = inside;
    h.unit = unit && `${unit.level}/${unit.id}`;

    // Prefetch detail for a state the pointer rests on, so focusing it is instant.
    if (unit?.state !== h.state) {
      clearTimeout(h.timer);
      h.state = unit?.state;
      const state = unit?.state;
      if (!free && state && !focusStates?.has(state)) {
        h.timer = setTimeout(() => {
          for (const r of regs) if ('level' in r && !r.scope.length && source.hasDetail(r.level)) source.prefetch(r.level, state);
        }, PREFETCH_DELAY);
      }
    }
  };

  const handleClick = (info: PickInfo) => {
    if (dragging.current) return;
    const unit = unitAt(info);
    if (!unit) {
      if (clickToFocus) setFocus(undefined);
      return;
    }
    const { event, flags } = createEvent(unit, info.x, info.y);
    for (const r of regions) if (!flags.stopped && inScope(r.scope, unit.level, unit.id, unit.state)) r.onClick?.(event);
    if (!flags.stopped) latest.current.onClick?.(event);
    if (clickToFocus && !flags.prevented && !metro) setFocus(unit.state);
  };

  const ctx = useMemo<MapContextValue>(() => ({ registry, geography, palette, focus, focusStates, setFocus }), [registry, geography, palette, focus, focusStates, setFocus]);
  const [deckError, setDeckError] = useState<Error>();
  const renderer = useContext(MapRendererContext);
  const error = baseError ?? (renderer === 'webgl' ? deckError : undefined);
  const [Deck, setDeck] = useState<typeof import('./scene/DeckRenderer.tsx').DeckRenderer>();
  useEffect(() => {
    if (renderer !== 'webgl' || Deck || deckError) return;
    let active = true;
    import('./scene/DeckRenderer.tsx').then(
      module => { if (active) setDeck(() => module.DeckRenderer); },
      e => { if (active) setDeckError(e instanceof Error ? e : new Error(String(e))); },
    );
    return () => { active = false; };
  }, [renderer, Deck, deckError]);
  const Renderer = renderer === 'webgl' ? Deck : ProgressiveRenderer;
  useEffect(() => {
    if (error) onRenderError?.(error);
  }, [error, onRenderError]);

  return (
    <div
      ref={host}
      className={className}
      role="region"
      tabIndex={free ? 0 : undefined}
      aria-label={label ?? 'Map'}
      style={{ position: 'relative', width: '100%', overflow: 'hidden', ...(free && { touchAction: 'none', userSelect: 'none' }), ...(style?.height === undefined && { aspectRatio: '975 / 610' }), ...style }}
    >
      {Renderer && size && !error && (
        <Stage id={id} store={store} Renderer={Renderer} enhance={renderer === 'progressive'} size={size} free={free} nationalZoom={nationalZoom}
          fills={fills} borders={borders} water={waterLayers} labels={labels} northeastBoxes={northeastBoxes} visibleLabels={visibleLabels}
          metros={metros} metroStyle={metroStyle} revealing={active} onHidden={hidden} background={background ?? WHITE} svgOverlay={svgOverlay} onHover={handleHover} onClick={handleClick} onFirstDraw={onFirstDraw} onError={setDeckError} />
      )}
      {credited.current && metroStyle?.attribution && !error && (
        <div style={CREDIT}>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>© OpenStreetMap</a>
          {' · '}<a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Overture Maps</a> · U.S. Census
        </div>
      )}
      {(!base || !Renderer) && !error && <div role="status" style={STATUS}>Loading map…</div>}
      {error && (
        <div role="alert" style={STATUS}>
          The map couldn’t load: {error.message}{' '}
          <button type="button" onClick={() => { setDeckError(undefined); retry(); }}>Retry</button>
        </div>
      )}
      <MapContext.Provider value={ctx}>
        <Ordered>{children}</Ordered>
      </MapContext.Provider>
    </div>
  );
}

const STATUS: CSSProperties = { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', font: '13px system-ui, sans-serif', color: '#6b6962' };

const CREDIT: CSSProperties = {
  position: 'absolute', right: 0, bottom: 0, padding: '1px 6px', borderTopLeftRadius: 4, background: '#ffffffb8', font: '10px/1.5 system-ui, sans-serif', color: '#4b4f57',
};

export { MapRoot as Map };
