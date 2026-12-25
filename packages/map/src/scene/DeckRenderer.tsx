import { OrthographicView } from '@deck.gl/core';
import DeckGL from '@deck.gl/react';
import { useMemo, useRef } from 'react';
import { turned } from '../camera.ts';
import { deckLayers, metroLayers } from './layers.ts';
import type { RendererProps } from './renderer.ts';

export function DeckRenderer({ id, size, camera, fills, borders, water, metros, onHover, onClick, onFirstDraw, onError }: RendererProps) {
  const { camera: view, matrix } = turned(camera);
  // The matrix is rebuilt every frame. It only changes with the tilt.
  const turn = useRef(matrix);
  if (turn.current?.join() !== matrix?.join()) turn.current = matrix;
  const base = useMemo(() => deckLayers(fills, borders, water, turn.current), [fills, borders, water, turn.current]);
  const layers = useMemo(() => (metros ? [...base, ...metroLayers(metros, turn.current)] : base), [base, metros, turn.current]);
  const views = useMemo(() => new OrthographicView({ id, flipY: false }), [id]);
  const drawn = useRef(false);
  return (
    <DeckGL
      views={views}
      viewState={view}
      controller={false}
      layers={layers}
      onHover={onHover}
      onClick={onClick}
      onAfterRender={({ device }) => {
        if (drawn.current || !onFirstDraw || !layers.length) return;
        // The first draw can use the default canvas viewport before resize.
        const [width, height] = device.getDefaultCanvasContext().getCSSSize();
        if (Math.abs(width - size.width) > 1 || Math.abs(height - size.height) > 1) return;
        drawn.current = true;
        onFirstDraw();
      }}
      getCursor={({ isHovering }) => (isHovering ? 'pointer' : 'default')}
      onError={onError}
    />
  );
}
