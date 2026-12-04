import type { GlobalProvider } from '@ladle/react';
import { createShapeSource, ShapeSourceContext } from '@models/map';

// Shapes are a local copy of nov25's files in public/, until the data CDN exists.
// One source for every story, so they share its cache and worker.
const shapes = createShapeSource({ baseUrl: './' });

export const Provider: GlobalProvider = ({ children }) => (
  <ShapeSourceContext.Provider value={shapes}>
    <div style={{ font: '13px system-ui, sans-serif', color: '#2b2a27', maxWidth: 980 }}>{children}</div>
  </ShapeSourceContext.Provider>
);
