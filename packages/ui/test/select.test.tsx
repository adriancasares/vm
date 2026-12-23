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

it('uses host-filtered results and keeps the selection when search is dismissed', () => {
  const onSearch = vi.fn();
  const { combo, element, search, press, unmount } = mount(['County totals', 'Population'], { onSearch });
  act(() => combo.focus());
  expect(onSearch).toHaveBeenLastCalledWith('');
  search('/p/Abcdef123456');
  expect(onSearch).toHaveBeenLastCalledWith('/p/Abcdef123456');
  expect(element.querySelectorAll('[role=option]')).toHaveLength(2);
  press('Escape');
  expect(onSearch).toHaveBeenLastCalledWith(null);
  expect(combo.value).toBe('County totals');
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

it('bounds rendering while scrolling, jumping and filtering a large list', () => {
  const options = Array.from({ length: 10000 }, (_, i) => `Area ${i}`);
  const renderOption = vi.fn((option: string) => <strong>{option}</strong>);
  const { combo, element, press, search, unmount } = mount(options, { renderOption });
  act(() => combo.focus());
  const list = element.querySelector<HTMLElement>('[role=listbox]')!;
  const active = () => document.getElementById(combo.getAttribute('aria-activedescendant')!);
  expect(renderOption.mock.calls.length).toBeLessThan(40);
  expect(active()?.getAttribute('aria-setsize')).toBe('10000');
  act(() => {
    list.scrollTop = 44000;
    list.dispatchEvent(new Event('scroll'));
  });
  expect(list.textContent).toContain('Area 1000');
  expect(active()?.getAttribute('aria-posinset')).toBe('1');
  press('End');
  expect(active()?.textContent).toBe('Area 9999');
  expect(active()?.getAttribute('aria-posinset')).toBe('10000');
  expect(list.querySelectorAll('[role=option]').length).toBeLessThan(20);
  press('PageUp');
  expect(active()?.textContent).toBe('Area 9993');
  search('Area 2000');
  expect(active()?.getAttribute('aria-setsize')).toBe('1');
  press('Enter');
  expect(combo.value).toBe('Area 2000');
  act(() => combo.click());
  expect(active()?.getAttribute('aria-posinset')).toBe('2001');
  unmount();
});

it('allows tall custom rows to opt out of virtualization independently of search', () => {
  const options = Array.from({ length: 100 }, (_, i) => String(i));
  const { combo, element, unmount } = mount(options, { virtualize: false });
  act(() => combo.focus());
  expect(element.querySelectorAll('[role=option]')).toHaveLength(options.length);
  unmount();
});
