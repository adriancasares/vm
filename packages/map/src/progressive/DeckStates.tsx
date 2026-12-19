import { Component, useMemo, type ReactNode } from 'react';
import { Map } from '../Map.tsx';
import { Borders, Fill } from '../components.tsx';
import { createShapeSource, DEFAULT_SHAPE_FILES, type ShapeFile } from '../geometry/source.ts';
import type { StateLayerProps } from './StateMap.tsx';

// A failed WebGL mount must not take down the controls or the SVG.
class Guard extends Component<{ children: ReactNode; onFailure: () => void }> {
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.props.children; }
}

export function DeckStates({ shape, values, borders, focus, onFocusChange, onHover, onReady, onFailure }:
  StateLayerProps & { shape: ShapeFile; onReady: () => void; onFailure: () => void }) {
  const shapes = useMemo(() => createShapeSource({
    baseUrl: document.URL, worker: false,
    files: { national: { ...DEFAULT_SHAPE_FILES.national, state: shape }, detail: {} },
  }), [shape.file, shape.object]);
  return (
    <Guard onFailure={onFailure}>
      <Map shapes={shapes} style={{ height: '100%' }} padding={0}
        focus={focus ?? null} onFocusChange={onFocusChange} onHover={onHover}
        onFirstDraw={onReady} onRenderError={onFailure}>
        <Fill values={values} />
        {borders && <Borders width={1.25} outline />}
      </Map>
    </Guard>
  );
}
