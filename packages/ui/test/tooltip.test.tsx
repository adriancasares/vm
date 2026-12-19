// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Tooltip } from '../src/index.ts';

afterEach(() => vi.unstubAllGlobals());

it('flips at the bottom right and clamps to a narrow container', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const parent = document.createElement('div');
  const root = createRoot(parent);
  act(() => root.render(<Tooltip x={10} y={10}>Ohio</Tooltip>));
  const tooltip = parent.querySelector<HTMLElement>('[role=tooltip]')!;
  Object.defineProperties(parent, { clientWidth: { value: 300 }, clientHeight: { value: 200 } });
  Object.defineProperties(tooltip, {
    offsetParent: { value: parent }, offsetWidth: { value: 100, configurable: true }, offsetHeight: { value: 50 },
  });
  act(() => root.render(<Tooltip x={290} y={195}>Ohio</Tooltip>));
  expect(tooltip.style.left).toBe('178px');
  expect(tooltip.style.top).toBe('133px');
  Object.defineProperty(tooltip, 'offsetWidth', { value: 290 });
  act(() => root.render(<Tooltip x={150} y={10}>Ohio</Tooltip>));
  expect(tooltip.style.left).toBe('0px');
  expect(tooltip.style.top).toBe('22px');
  act(() => root.unmount());
});
