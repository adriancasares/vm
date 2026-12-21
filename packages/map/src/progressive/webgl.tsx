import { Component, type ReactNode } from 'react';

// Browsers can expose WebGL2RenderingContext even with hardware access
// disabled. Avoid downloading deck.gl if a context can't actually be made.
export function canDraw() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

// A failed WebGL mount must not take down the controls or the SVG.
export class Guard extends Component<{ children: ReactNode; onFailure: () => void }> {
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.props.children; }
}
