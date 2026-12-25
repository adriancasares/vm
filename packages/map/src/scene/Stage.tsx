import { useMemo, useRef, useSyncExternalStore, type ComponentType, type ReactNode, type RefObject } from 'react';
import { projectedTransform, type Size } from '../camera.ts';
import type { BorderLayer, FillLayer } from './compile.ts';
import type { FrameStore } from './frames.ts';
import { FreeLabels, LabelOverlay, labelFrame, type Label, type LabelFrame, type View } from './LabelOverlay.tsx';
import { metroOpacity, type Metro } from '../metros/detail.ts';
import { useFade } from '../metros/reveal.ts';
import type { RGBA } from '../palette.ts';
import type { MetroRegistration } from './registry.ts';
import type { RendererProps } from './renderer.ts';

export interface StageProps extends Pick<RendererProps, 'id' | 'fills' | 'water' | 'onHover' | 'onClick' | 'onFirstDraw' | 'onError'> {
  store: FrameStore;
  Renderer: ComponentType<RendererProps & { enhance: boolean }>;
  enhance: boolean;
  size: Size;
  free: boolean;
  /** Zoom of the national view. */
  nationalZoom: number;
  borders: BorderLayer[];
  labels: Label[];
  northeastBoxes: View['northeastBoxes'];
  /** Labels on screen, which the next fixed transition fades out. */
  visibleLabels: RefObject<LabelFrame | undefined>;
  metros: readonly Metro[];
  metroStyle: MetroRegistration | undefined;
  /** Whether revealed detail should be showing. If not, it fades and then `onHidden` is called. */
  revealing: boolean;
  onHidden: () => void;
  /** The page's color. */
  background: RGBA;
  svgOverlay?: ReactNode;
}

/** Everything that follows the camera. Renders on every frame, so what it draws is built elsewhere. */
export function Stage({ store, Renderer, enhance, size, free, nationalZoom, fills, borders, water, labels, northeastBoxes, visibleLabels,
  metros, metroStyle, revealing, onHidden, background, svgOverlay, id, onHover, onClick, onFirstDraw, onError }: StageProps) {
  const frame = useSyncExternalStore(store.subscribe, store.get, store.get);
  const rests = useSyncExternalStore(store.onRest, () => store.rests, () => 0);
  const zoom = frame ? frame.camera.zoom - nationalZoom : 0;
  const shown = borders.map(b => zoom >= b.reg.minZoom);
  const visible = useMemo(() => borders.filter((_, i) => shown[i]), [borders, shown.join()]);
  const hover = metroStyle?.show === 'hover';
  const amount = useFade(hover && revealing && metros.length > 0, onHidden);
  const opacity = frame && metroStyle ? metroOpacity(frame.camera, metroStyle.show) * (hover ? amount : 1) : 0;
  const local = useMemo(() => metroStyle && opacity > 0 && metros.length
    ? { id: `${id}-metro`, metros, reg: metroStyle, opacity, dim: hover ? background : undefined } : undefined, [id, metros, metroStyle, opacity, hover, background]);
  const reveal = hover && local ? { metro: metros[0], opacity } : undefined;
  const view = useRef<View>(undefined);
  if (!frame) return null;
  const { camera, end, progress, outgoing } = frame;

  let overlay: LabelFrame | undefined;
  if (free) {
    const next = { camera, zoom, size, labels };
    const last = view.current;
    if (last?.camera !== camera || last.size !== size || last.labels !== labels) view.current = next;
  } else {
    // Resolve collisions and abbreviations only at a fitted camera. The drawn
    // frame can interrupt an earlier fade, so retain its opacity as well.
    overlay = labelFrame(progress, outgoing, { camera: end, zoom: end.zoom - nationalZoom, size, labels, northeastBoxes });
  }
  visibleLabels.current = overlay;
  return <>
    <Renderer id={id} size={size} camera={camera} fills={fills} borders={visible} water={water} metros={local}
      onHover={onHover} onClick={onClick} enhance={enhance} onFirstDraw={onFirstDraw} onError={onError} />
    {svgOverlay && (
      <svg aria-hidden="true" width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <g transform={projectedTransform(camera, size)}>{svgOverlay}</g>
      </svg>
    )}
    {free ? labels.length > 0 && <FreeLabels view={view.current!} rests={rests} reveal={reveal} />
      : overlay && <LabelOverlay {...overlay} current={camera} reveal={reveal} onHover={onHover} onClick={onClick} />}
  </>;
}
