import type { Camera } from '../camera.ts';
import type { Metro } from '../metros/detail.ts';
import type { RGBA } from '../palette.ts';
import type { BorderLayer, FillLayer } from './compile.ts';
import type { MetroRegistration } from './registry.ts';

/** Both renderers pick an index in a compiled fill layer, in map-local pixels. */
export interface PickInfo {
  layer?: { id: string } | null;
  index: number;
  x: number;
  y: number;
}

export interface MetroLayers {
  id: string;
  metros: readonly Metro[];
  reg: MetroRegistration;
  opacity: number;
  /** Fade everything outside the area toward this color. */
  dim?: RGBA;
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
  /** Local detail, drawn over every border and never picked. */
  metros?: MetroLayers;
  onHover: (info: PickInfo) => void;
  onClick: (info: PickInfo) => void;
  onFirstDraw?: () => void;
  onError: (error: Error) => void;
}
