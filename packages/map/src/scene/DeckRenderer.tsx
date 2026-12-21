import { OrthographicView } from '@deck.gl/core';
import DeckGL from '@deck.gl/react';
import { useMemo, useRef } from 'react';
import { deckLayers } from './layers.ts';
import type { RendererProps } from './renderer.ts';

export function DeckRenderer({ id, size, camera, zoom, fills, borders, water, onHover, onClick, onFirstDraw, onError }: RendererProps) {
  const layers = useMemo(() => deckLayers(fills, borders, zoom, water), [fills, borders, zoom, water]);
  const view = useMemo(() => new OrthographicView({ id, flipY: false }), [id]);
  const drawn = useRef(false);
  return (
    <DeckGL
      views={view}
      viewState={camera}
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
