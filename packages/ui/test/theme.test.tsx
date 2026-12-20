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
  expect(slider).toContain(typography.value.fontFamily);
  expect(render(<Tooltip x={0} y={0}>Arizona</Tooltip>)).toContain(typography.caption.fontFamily);
});

it('keeps explicit font overrides and tabular figures in legends', () => {
  const html = render(<Legend scale={{ domain: [1], colors: ['red'] }} style={{ fontFamily: 'Georgia' }} />);
  expect(html).toContain('font-family:Georgia');
  expect(html).toContain('font-variant-numeric:tabular-nums');
});
