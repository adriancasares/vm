// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Segmented, Select, Slider, Toggle, useParam } from '../src/index.ts';

function Controls() {
  const level = useParam('level', 'state', { options: ['state', 'cd'] });
  const swing = useParam('swing', 0, { min: -5, max: 5, step: 0.5, label: 'Swing' });
  const enabled = useParam('enabled', true);
  return (
    <>
      <Slider param={swing} disabled={!enabled.value} format={v => v + ' pp'} />
      <Toggle param={enabled} />
      <Select param={level} />
      <Segmented param={level} />
    </>
  );
}

afterEach(() => vi.unstubAllGlobals());

it('propagates changes across controls sharing a parameter', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const element = document.createElement('div');
  const root = createRoot(element);
  act(() => root.render(<Controls />));
  const select = element.querySelector('select')!;
  const radios = element.querySelectorAll<HTMLInputElement>('input[type=radio]');
  act(() => radios[1].click());
  expect(select.value).toEqual('cd');
  act(() => {
    select.value = 'state';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(radios[0].checked).toBe(true);

  const slider = element.querySelector<HTMLInputElement>('input[type=range]')!;
  expect(element.querySelector('label')?.htmlFor).toBe(slider.id);
  expect(slider.step).toBe('0.5');
  act(() => {
    // Simulate browser input without React's programmatic value tracker.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '2.5');
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(slider.getAttribute('aria-valuetext')).toBe('2.5 pp');
  const toggle = element.querySelector<HTMLButtonElement>('[role=switch]')!;
  expect(toggle.textContent).toBe('enabled');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  act(() => toggle.click());
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(slider.disabled).toBe(true);
  act(() => toggle.click());
  expect(slider.disabled).toBe(false);
  act(() => root.unmount());
});

it('shares a boolean across toggle variants and respects disabled controls', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  function Variants() {
    const visible = useParam('visible', false, { label: 'Show borders' });
    return <>
      <Toggle param={visible} disabled />
      <Toggle param={visible} variant="checkbox" />
      <Toggle param={visible} variant="button" />
    </>;
  }
  const element = document.createElement('div');
  const root = createRoot(element);
  act(() => root.render(<Variants />));
  const [toggle, checkbox, button] = element.querySelectorAll('button');
  expect(checkbox.getAttribute('role')).toBe('checkbox');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  act(() => toggle.click());
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  act(() => checkbox.click());
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  expect(button.getAttribute('aria-pressed')).toBe('true');
  act(() => button.click());
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  act(() => root.unmount());
});
