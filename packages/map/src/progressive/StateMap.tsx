import { memo, useEffect, useState, type MouseEvent } from 'react';
import { marginColor } from '../color.ts';
import type { ShapeFile } from '../geometry/source.ts';
import { stateFips, stateName, statePostal } from '../ids.ts';
import { partisan } from '../palette.ts';
import { createEvent, type MapEvent } from '../scene/events.ts';
import type { StateSnapshot } from './snapshot.ts';

export { marginLegend } from '../color.ts';
export { stateName, stateFips } from '../ids.ts';
export type { MapEvent, StateSnapshot };

/** Reuse the rendered paths during hydration instead of embedding geometry twice. */
export function readStateSnapshot(svg: SVGSVGElement): StateSnapshot {
  return {
    viewBox: svg.getAttribute('viewBox')!,
    paths: Array.from(svg.querySelectorAll<SVGPathElement>('path[data-state]'), path => ({
      id: path.dataset.state!, d: path.getAttribute('d')!, viewBox: path.dataset.box!,
    })),
  };
}

export interface StateLayerProps {
  /** Fractional margins by state FIPS. */
  values: Readonly<Record<string, number>>;
  borders: boolean;
  /** Controlled focus, as a postal code. */
  focus?: string;
  onFocusChange: (postal?: string) => void;
  onHover?: (event?: MapEvent) => void;
}

export interface StateMapProps extends StateLayerProps {
  snapshot: StateSnapshot;
  /** Omit for an SVG-only artifact. File URLs resolve against the document. */
  enhance?: ShapeFile;
  onRendererChange?: (renderer: 'svg' | 'deck') => void;
}

const paint = marginColor({ palette: partisan });

const StateSvg = memo(function StateSvg({ snapshot, values, borders, focus, onFocusChange, onHover }: StateMapProps) {
  const selected = focus && stateFips(focus);
  const box = snapshot.paths.find(p => p.id === selected)?.viewBox ?? snapshot.viewBox;
  function hover(e: MouseEvent<SVGSVGElement>) {
    const id = (e.target as SVGElement).dataset.state;
    if (!id) return onHover?.();
    const rect = e.currentTarget.getBoundingClientRect();
    const unit = { id, state: id, name: stateName(id) ?? id, level: 'state' as const, value: values[id] };
    onHover?.(createEvent(unit, e.clientX - rect.left, e.clientY - rect.top).event);
  }
  return (
    <svg width="100%" height="100%" viewBox={box} fillRule="evenodd" aria-label="State map"
      onMouseMove={hover} onMouseLeave={() => onHover?.()}
      onClick={e => {
        const id = (e.target as SVGElement).dataset.state;
        onHover?.();
        onFocusChange(id ? statePostal(id) : undefined);
      }}>
      {snapshot.paths.map(({ id, d, viewBox }) => {
        // Match the Float32 values used to classify colors in the full renderer.
        const [r, g, b] = paint(Math.fround(values[id] ?? NaN));
        return <path key={id} d={d} data-state={id} data-box={viewBox}
          fill={`rgb(${r},${g},${b})`} opacity={selected && id !== selected ? 0.28 : 1}
          stroke={borders ? '#fff' : 'none'} strokeWidth={1.25} vectorEffect="non-scaling-stroke"
          style={{ cursor: 'pointer' }}><title>{stateName(id)}</title></path>;
      })}
    </svg>
  );
});

type DeckComponent = typeof import('./DeckStates.tsx').DeckStates;

// Browsers can expose WebGL2RenderingContext even with hardware access
// disabled. Avoid downloading deck.gl if a context can't actually be made.
function canDraw() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export function ProgressiveStateMap(props: StateMapProps) {
  const { enhance } = props;
  // Each new geometry needs its own first draw, even if deck.gl is cached.
  return <Surface key={JSON.stringify([enhance?.file, enhance?.object])} {...props} />;
}

function Surface({ enhance, onRendererChange, ...props }: StateMapProps) {
  const [Deck, setDeck] = useState<DeckComponent>();
  const [ready, setReady] = useState(false);
  const file = enhance?.file;
  useEffect(() => {
    if (!file || !canDraw()) return;
    let active = true;
    import('./DeckStates.tsx').then(
      module => { if (active) setDeck(() => module.DeckStates); },
      () => { /* The existing interactive SVG remains usable offline. */ },
    );
    return () => { active = false; };
  }, [file]);
  const live = !!enhance && ready;
  useEffect(() => { onRendererChange?.(live ? 'deck' : 'svg'); }, [live, onRendererChange]);
  return (
    <div data-renderer={live ? 'deck' : 'svg'} style={{ position: 'relative', width: '100%', height: '100%' }}>
      {!live && <StateSvg {...props} />}
      {Deck && enhance && <div key="deck" aria-hidden={!live} style={{
        position: 'absolute', inset: 0, visibility: live ? 'visible' : 'hidden',
      }}>
        <Deck {...props} shape={enhance} onReady={() => setReady(true)}
          onFailure={() => { setReady(false); setDeck(undefined); }} />
      </div>}
    </div>
  );
}
