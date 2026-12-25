import type { Camera } from '../camera.ts';
import type { LabelFrame } from './LabelOverlay.tsx';

/** What one display frame shows. */
export interface Frame {
  camera: Camera;
  /** Where the current transition is going; the same as `camera` when there is none. */
  end: Camera;
  /** Of the transition, from 0 to 1. */
  progress: number;
  /** Labels to fade out during a transition. */
  outgoing?: LabelFrame;
}

const REST = 110;

/**
 * The camera, outside React state. Only the drawing surface renders on every
 * frame. The rest of the map and the page around it hear when the camera rests.
 */
export class FrameStore {
  private frame: Frame | undefined;
  private listeners = new Set<() => void>();
  private resting = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts rests, for work that waits until the camera stops. */
  rests = 0;

  get = () => this.frame;

  set(frame: Frame | undefined) {
    this.frame = frame;
    clearTimeout(this.timer);
    if (frame) this.timer = setTimeout(this.rest, REST);
    for (const l of this.listeners) l();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Called once the camera has stopped for a moment. */
  onRest = (listener: () => void) => {
    this.resting.add(listener);
    return () => { this.resting.delete(listener); };
  };

  /** Cancels a pending rest when the map unmounts. */
  dispose() { clearTimeout(this.timer); }

  private rest = () => {
    this.rests++;
    for (const l of this.resting) l();
  };
}
