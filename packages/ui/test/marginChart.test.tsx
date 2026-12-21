// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { MarginChart, type MarginChartProps } from '../src/index.ts';

const rows = (values: (number | null)[]) => values.map((margin, i) => ({ id: String(i), label: 'Area ' + i, margin }));

function mount(props: MarginChartProps) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const update = (next: MarginChartProps) => act(() => root.render(<MarginChart {...next} />));
  update(props);
  const list = container.querySelector<HTMLElement>('[role=region]')!;
  const items = () => [...list.querySelectorAll<HTMLElement>('[role=listitem]')];
  const bar = (i: number) => items()[i].querySelector<HTMLElement>('[data-margin]');
  return { list, items, bar, update, unmount: () => act(() => root.unmount()) };
}

afterEach(() => vi.unstubAllGlobals());

it('draws opposite bars on one scale and distinguishes zero from missing data', () => {
  const { bar, items, unmount } = mount({ rows: rows([-5, 10, 0, null, NaN, Infinity]) });
  expect(bar(0)?.style.right).toBe('50%');
  expect(bar(0)?.style.width).toBe('25%');
  expect(bar(1)?.style.left).toBe('50%');
  expect(bar(1)?.style.width).toBe('50%');
  expect(items()[1].textContent).toContain('+10');
  expect(items()[2].lastElementChild?.textContent).toBe('0');
  for (const i of [2, 3, 4, 5]) expect(bar(i)).toBeNull();
  for (const i of [3, 4, 5]) expect(items()[i].textContent).toContain('No data');
  unmount();
});

it('keeps the full scale while scrolling and clamps the window after filtering', () => {
  const data = rows(Array.from({ length: 10_000 }, (_, i) => i === 9999 ? 8 : -4));
  const format = vi.fn((n: number) => n + ' pp');
  const { bar, list, items, update, unmount } = mount({ rows: data, format });
  expect(format.mock.calls.length).toBeLessThan(25);
  expect(bar(0)?.style.width).toBe('25%');
  expect(list.textContent).toContain('8 pp');
  expect(list.tabIndex).toBe(0);
  act(() => {
    list.scrollTop = 36 * 9990;
    list.dispatchEvent(new Event('scroll'));
  });
  expect(items().length).toBeLessThan(20);
  expect(items().at(-1)?.getAttribute('aria-posinset')).toBe('10000');
  expect(items().at(-1)?.getAttribute('aria-setsize')).toBe('10000');
  expect(items().at(-1)?.lastElementChild?.textContent).toBe('8 pp');
  expect(bar(0)?.style.width).toBe('25%');
  update({ rows: data.slice(0, 2), minExtent: 16 });
  expect(items()).toHaveLength(2);
  expect(bar(0)?.style.width).toBe('12.5%');
  update({ rows: [] });
  expect(list.querySelector('[role=status]')?.textContent).toBe('No data');
  unmount();
});

it('limits rows in input order and fits the scale to the whole selected set on request', () => {
  const rowsInOrder = rows([-2, 0, null, 4, 8]);
  const props = { rows: rowsInOrder, topN: 4, visibleRows: 1 };
  const { bar, items, list, update, unmount } = mount(props);
  expect(items()).toHaveLength(4);
  expect(items()[0].getAttribute('aria-setsize')).toBe('4');
  expect(items()[0].textContent).toContain('Area 0');
  expect(list.textContent).not.toContain('Area 4');
  expect(bar(0)?.style.width).toBe('12.5%');
  update({ ...props, fitScale: true, minExtent: 10 });
  expect(bar(0)?.style.width).toBe('25%');
  expect(bar(3)?.style.width).toBe('50%');
  update({ ...props, fitScale: true, topN: 2, virtualize: false });
  expect(items()).toHaveLength(2);
  expect(bar(0)?.style.width).toBe('50%');
  update({ ...props, topN: 10, visibleRows: 10 });
  expect(items()).toHaveLength(5);
  expect(bar(0)?.style.width).toBe('12.5%');
  unmount();
});

it('supports static rendering with all rows and rejects invalid sizing', () => {
  const data = rows(Array(50).fill(0));
  const html = renderToStaticMarkup(<MarginChart rows={data} virtualize={false} />);
  expect(html).toContain('Area 49');
  expect(html).not.toContain('NaN');
  expect(() => renderToStaticMarkup(<MarginChart rows={data} topN={1.5} />)).toThrow(/topN/);
  expect(() => renderToStaticMarkup(<MarginChart rows={data} visibleRows={0} />)).toThrow(/visibleRows/);
  expect(() => renderToStaticMarkup(<MarginChart rows={data} minExtent={Infinity} />)).toThrow(/minExtent/);
});
