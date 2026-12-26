import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Legend, Slider, Tooltip, typography, useParam } from '../src/index.ts';

function Scenario() {
  const swing = useParam('swing', 2, { min: -5, max: 5 });
  return <Slider param={swing} />;
}

it('renders scoped font roles without loading CSS or requiring a browser', () => {
  const slider = render(<Scenario />);
  expect(slider).toContain(typography.control.fontFamily);
  expect(slider).toContain('font-variant-numeric:tabular-nums');
  expect(slider).not.toContain(typography.code.fontFamily);
  expect(render(<Tooltip x={0} y={0}>Arizona</Tooltip>)).toContain(typography.caption.fontFamily);
});

it('pairs headings with display type and values with controls', () => {
  expect(typography.display.fontFamily).toContain(typography.body.fontFamily);
  expect(typography.heading.fontFamily).toBe(typography.display.fontFamily);
  expect(typography.heading.fontWeight).toBe(500);
  expect(typography.control.fontFamily).toContain('--models-font-sans');
  expect(typography.value.fontFamily).toBe(typography.control.fontFamily);
  expect(typography.body.fontFamily).toContain('--models-font-body');
  expect(typography.code.fontFamily).toContain('--models-font-mono');
});

it('keeps explicit font overrides and tabular figures in legends', () => {
  const html = render(<Legend scale={{ domain: [1], colors: ['red'] }} style={{ fontFamily: 'Georgia' }} />);
  expect(html).toContain('font-family:Georgia');
  expect(html).toContain('font-variant-numeric:tabular-nums');
});
