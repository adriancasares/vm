import type { Camera } from '../camera.ts';
import type { BorderLayer, FillLayer } from './compile.ts';

/** Both renderers pick an index in a compiled fill layer, in map-local pixels. */
export interface PickInfo {
  layer?: { id: string } | null;
  index: number;
  x: number;
  y: number;
}

export interface RendererProps {
  id: string;
  size: { width: number; height: number };
  camera: Camera;
  fills: FillLayer[];
  /** Only those visible at this zoom. */
  borders: readonly BorderLayer[];
  /** Drawn over fills and borders; never picked. */
  water?: FillLayer[];
  onHover: (info: PickInfo) => void;
  onClick: (info: PickInfo) => void;
  onFirstDraw?: () => void;
  onError: (error: Error) => void;
}
