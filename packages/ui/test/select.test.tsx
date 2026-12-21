// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Select, type SelectProps, useParam } from '../src/index.ts';

function mount(options: string[], props: Omit<SelectProps, 'param'> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  function Menu() {
    const param = useParam('area', options[0], { options });
    return <>
      <Select param={param} {...props} />
      <output>{param.value}</output>
    </>;
  }
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  act(() => root.render(<Menu />));
  const combo = element.querySelector<HTMLInputElement>('[role=combobox]')!;
  return {
    combo, element,
    press: (key: string) => act(() => {
      combo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }),
    search: (text: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(combo, text);
      combo.dispatchEvent(new Event('input', { bubbles: true }));
    }),
    unmount: () => {
      act(() => root.unmount());
      element.remove();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it('filters rich labels and codes, keeping queries separate from the committed value', () => {
  const labels: Record<string, string> = { '01': 'Alabama', '35': 'New Mexico', '36': 'New York' };
  const { combo, element, press, search, unmount } = mount(Object.keys(labels).sort(), {
    searchable: true, format: option => labels[option],
    renderOption: (option, label) => <><img alt="" src={option + '.png'} />{label}</>,
  });
  expect(combo.value).toBe('Alabama');
  act(() => combo.focus());
  search('NEW ');
  expect(element.querySelectorAll('[role=option]')).toHaveLength(2);
  press('ArrowDown');
  press('Enter');
  expect(combo.value).toBe('New York');
  expect(element.querySelector('output')?.value).toBe('36');
  expect(element.querySelector('img')?.getAttribute('src')).toBe('36.png');
  search('unknown');
  expect(element.querySelector('[role=status]')?.textContent).toBe('No matches');
  expect(combo.hasAttribute('aria-activedescendant')).toBe(false);
  press('Enter');
  expect(element.querySelector('output')?.value).toBe('36');
  press('Escape');
  expect(combo.value).toBe('New York');
  search('35');
  act(() => combo.blur());
  expect(combo.value).toBe('New York');
  search('35');
  press('Enter');
  expect(combo.value).toBe('New Mexico');
  unmount();
});

it('offers search automatically on longer lists unless explicitly turned off', () => {
  const options = Array.from({ length: 12 }, (_, i) => String(i));
  const auto = mount(options);
  expect(auto.combo.getAttribute('aria-autocomplete')).toBe('list');
  auto.unmount();
  const manual = mount(options, { searchable: false });
  expect(manual.combo.tagName).toBe('BUTTON');
  manual.unmount();
});
