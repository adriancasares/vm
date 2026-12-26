import type { CSSProperties } from 'react';

// A frame without the optional font sheet keeps the embedding document's UI font.
const sans = 'var(--models-font-sans, inherit)';
const body = 'var(--models-font-body, inherit)';
const display = `var(--models-font-display, ${body})`;
const mono = 'var(--models-font-mono, ui-monospace, monospace)';

export const typography = {
  display: { fontFamily: display, fontSize: 'clamp(2.5rem, 6vw, 4.5rem)', fontWeight: 500, lineHeight: 1.1, letterSpacing: '-0.03em' },
  heading: { fontFamily: display, fontSize: '1.375rem', fontWeight: 500, lineHeight: 1.25, letterSpacing: '-0.03em' },
  body: { fontFamily: body, fontSize: '1rem', lineHeight: 1.5 },
  control: { fontFamily: sans, fontSize: '0.875rem', lineHeight: 1.4 },
  caption: { fontFamily: sans, fontSize: '0.75rem', lineHeight: 1.45, fontVariantNumeric: 'tabular-nums' },
  label: { fontFamily: sans, fontSize: '0.6875rem', fontWeight: 500, lineHeight: 1.4, letterSpacing: '0.12em', textTransform: 'uppercase' },
  code: { fontFamily: mono, fontSize: '0.8125rem', lineHeight: 1.6 },
  value: { fontFamily: sans, fontVariantNumeric: 'tabular-nums' },
} as const satisfies Record<string, CSSProperties>;

export const colors = {
  ink: 'var(--models-ink, #222528)',
  muted: 'var(--models-muted, #626970)',
  line: 'var(--models-line, #e1e4e4)',
  accent: 'var(--models-accent, #735500)',
  highlight: 'var(--models-highlight, #ffdc56)',
  dem: 'var(--models-dem, #3562aa)',
  rep: 'var(--models-rep, #b83e37)',
} as const;
