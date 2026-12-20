import '@models/ui/fonts.css';
import { colors, typography } from '@models/ui';
import type { GlobalProvider } from '@ladle/react';
import { createShapeSource, ShapeSourceContext } from '@models/map';

// Shapes are a local copy of nov25's files in public/, until the data CDN exists.
// One source for every story, so they share its cache and worker.
const shapes = createShapeSource({ baseUrl: './' });

export const Provider: GlobalProvider = ({ children }) => (
  <ShapeSourceContext.Provider value={shapes}>
    <div style={{ ...typography.control, color: colors.ink, maxWidth: 980 }}>{children}</div>
  </ShapeSourceContext.Provider>
);
