// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pane, type PaneLimits, type PanePosition } from '../src/index.ts';

const element = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const find = (query: string) => element.querySelector<HTMLElement>(query)!;
const tab = (name: string) => find('[role=tab][title="' + name + '"]');
const button = (name: string) => [...element.querySelectorAll('button')].find(b =>
  (b.getAttribute('aria-label') ?? b.textContent) === name)!;
const click = (name: string) => act(() => button(name).click());
const press = (el: HTMLElement, key: string) => act(() => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
});

function Example({ label = 'Notes', limits }: { label?: string; limits?: PaneLimits }) {
  return <Pane limits={limits}>
    <Pane.Item id="map" title="Map">Map content</Pane.Item>
    <Pane.Item id="notes" title={label}><textarea /></Pane.Item>
  </Pane>;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(810);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(510);
  document.body.appendChild(element);
  root = createRoot(element);
  act(() => root.render(<Example />));
});

afterEach(() => {
  act(() => root.unmount());
  element.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('retains the original view through grouping, tab navigation, splitting and reset', () => {
  const notes = element.querySelector('textarea')!;
  notes.value = 'Unsaved';
  click('Arrange Notes');
  click('Group as tabs');
  expect(find('[role=separator]')).toBeNull();
  expect(document.activeElement).toBe(tab('Notes'));
  press(tab('Notes'), 'ArrowUp');
  expect(notes.parentElement!.hidden).toBe(true);
  expect(tab('Map').getAttribute('aria-selected')).toBe('true');
  press(tab('Map'), 'End');
  expect(notes.parentElement!.hidden).toBe(false);
  act(() => root.render(<Example label="Draft" />));
  expect(find('[role=separator]')).toBeNull();
  click('Arrange Draft');
  click('Split above');
  expect(find('[role=separator]').getAttribute('aria-orientation')).toBe('horizontal');
  click('Arrange Map');
  click('Reset layout');
  expect(find('[role=separator]').getAttribute('aria-orientation')).toBe('vertical');
  expect(element.querySelector('textarea')).toBe(notes);
  expect(notes.value).toBe('Unsaved');
});

it('resizes and rotates nested views with keyboard-accessible controls', () => {
  const separator = find('[role=separator]');
  press(separator, 'ArrowRight');
  expect(separator.getAttribute('aria-valuenow')).toBe('51');
  click('Arrange Notes');
  press(find('select'), 'Escape');
  expect(document.activeElement).toBe(button('Arrange Notes'));
  expect(find('[role=dialog]')).toBeNull();
  click('Arrange Notes');
  click('Stack vertically');
  expect(separator.getAttribute('aria-orientation')).toBe('horizontal');
  press(separator, 'ArrowDown');
  expect(separator.getAttribute('aria-valuenow')).toBe('53');
});

it('bounds a floating view, fills the gap and docks it at the previous split', () => {
  const notes = element.querySelector('textarea')!.parentElement!;
  const map = document.getElementById(tab('Map').getAttribute('aria-controls')!)!;
  click('Picture in picture for Notes');
  expect(map.style.width).toBe('810px');
  expect(find('[role=separator]')).toBeNull();
  const width = parseFloat(notes.style.width);
  press(button('Resize picture in picture'), 'ArrowLeft');
  expect(parseFloat(notes.style.width)).toBeCloseTo(width - 10);
  for (let i = 0; i < 6; i++) press(tab('Notes'), 'ArrowRight');
  expect(parseFloat(notes.style.left) + parseFloat(notes.style.width)).toBeCloseTo(810);
  click('Dock Notes');
  expect(map.style.width).toBe('400px');
  expect(notes.style.left).toBe('410px');
});

it('previews pointer moves, cancels without a change, and commits drops on release', () => {
  function pointer(type: string, clientX: number, clientY: number) {
    act(() => {
      tab('Notes').dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, clientX, clientY }));
    });
  }
  pointer('pointerdown', 440, 20);
  pointer('pointermove', 200, 250);
  expect(element.textContent).toContain('Group as tabs');
  press(tab('Notes'), 'Escape');
  pointer('pointerup', 200, 250);
  expect(find('[role=separator]')).not.toBeNull();
  pointer('pointerdown', 440, 20);
  pointer('pointermove', 200, 250);
  pointer('pointerup', 200, 250);
  expect(find('[role=separator]')).toBeNull();
  pointer('pointerdown', 100, 20);
  pointer('pointermove', 400, 490);
  pointer('pointerup', 400, 490);
  expect(find('[role=separator]').getAttribute('aria-orientation')).toBe('horizontal');
});

it('switches tab direction without moving the divider or replacing content', () => {
  const notes = element.querySelector('textarea')!;
  click('Arrange Notes');
  click('Group as tabs');
  expect(tab('Map').parentElement!.getAttribute('aria-orientation')).toBe('vertical');
  click('Arrange Notes');
  click('Use horizontal tabs');
  expect(tab('Map').parentElement!.getAttribute('aria-orientation')).toBe('horizontal');
  press(tab('Notes'), 'ArrowLeft');
  expect(tab('Map').getAttribute('aria-selected')).toBe('true');
  expect(element.querySelector('textarea')).toBe(notes);
  expect(find('[role=separator]')).toBeNull();
});

it('removes forbidden actions and applies new limits without losing form state', () => {
  const notes = element.querySelector('textarea')!;
  notes.value = 'Saved locally';
  click('Picture in picture for Notes');
  const render = (maxPanes: number) => act(() => root.render(
    <Example limits={{ maxPanes, splits: ['vertical'], tabs: ['horizontal'], pictureInPicture: false }} />,
  ));
  render(1);
  expect(find('[role=separator]')).toBeNull();
  expect(button('Dock Notes')).toBeUndefined();
  expect(button('Picture in picture for Map')).toBeUndefined();
  click('Arrange Map');
  expect(button('Use vertical tabs')).toBeUndefined();
  expect(button('Picture in picture')).toBeUndefined();
  expect(button('Split left')).toBeUndefined();
  render(2);
  click('Arrange Map');
  expect(button('Stack vertically')).toBeUndefined();
  expect(button('Split above')).toBeUndefined();
  expect(button('Split right')).toBeDefined();
  expect(element.querySelector('textarea')).toBe(notes);
  expect(notes.value).toBe('Saved locally');
});

function Primary({ positions }: { positions?: readonly PanePosition[] }) {
  return <Pane primary="map" positions={positions}>
    <Pane.Item id="controls" title="Controls">Settings</Pane.Item>
    <Pane.Item id="map" title="Map"><canvas /></Pane.Item>
    <Pane.Item id="notes" title="Notes"><textarea /></Pane.Item>
  </Pane>;
}

it('keeps the primary visible and tabs only the left or right side panel', () => {
  act(() => root.render(<Primary />));
  const map = find('canvas');
  const notes = element.querySelector('textarea')!;
  expect(tab('Map')).toBeNull();
  expect(button('Arrange Map')).toBeUndefined();
  expect(button('Dock right').getAttribute('aria-pressed')).toBe('true');
  press(tab('Controls'), 'ArrowRight');
  notes.value = 'Retain this';
  click('Dock left');
  expect(find('[aria-label="Side panel"]').style.left).toBe('0px');
  expect(tab('Notes').getAttribute('aria-selected')).toBe('true');
  click('Use vertical tabs');
  expect(find('[role=tablist]').getAttribute('aria-orientation')).toBe('vertical');
  click('Dock below');
  expect(find('[role=separator]').getAttribute('aria-orientation')).toBe('horizontal');
  expect(find('[role=tablist]')).toBeNull();
  expect(element.querySelector('select')!.value).toBe('notes');
  click('Picture in picture');
  expect(find('[role=separator]')).toBeNull();
  expect(find('[role=tab]')).toBeNull();
  const picker = element.querySelector('select')!;
  act(() => {
    picker.value = 'controls';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(notes.parentElement!.hidden).toBe(true);
  click('Dock right');
  expect(tab('Controls').getAttribute('aria-selected')).toBe('true');
  press(tab('Controls'), 'ArrowDown');
  expect(notes.parentElement!.hidden).toBe(false);
  expect(element.querySelector('textarea')).toBe(notes);
  expect(notes.value).toBe('Retain this');
  expect(find('canvas')).toBe(map);
});

it('restricts primary placements and keeps the floating panel below the position controls', () => {
  act(() => root.render(<Primary positions={['pip', 'bottom']} />));
  expect(button('Dock left')).toBeUndefined();
  expect(button('Dock right')).toBeUndefined();
  const side = find('[aria-label="Side panel"]');
  const top = parseFloat(side.style.top);
  press(button('Move picture in picture'), 'ArrowUp');
  expect(parseFloat(side.style.top)).toBe(top - 10);
  for (let i = 0; i < 30; i++) press(button('Move picture in picture'), 'ArrowUp');
  expect(parseFloat(side.style.top)).toBeGreaterThan(0);
  const width = parseFloat(side.style.width);
  press(button('Resize picture in picture'), 'ArrowLeft');
  expect(parseFloat(side.style.width)).toBeCloseTo(width - 10);
  act(() => root.render(<Primary positions={['bottom']} />));
  expect(button('Move picture in picture')).toBeUndefined();
  expect(find('[role=separator]').getAttribute('aria-orientation')).toBe('horizontal');
});

it('shows a single side view without tabs or a redundant picker', () => {
  act(() => root.render(<Pane primary="main">
    <Pane.Item id="main" title="Main">Main</Pane.Item>
    <Pane.Item id="summary" title="Summary">Details</Pane.Item>
  </Pane>));
  expect(find('[role=tablist]')).toBeNull();
  expect(find('select')).toBeNull();
  click('Picture in picture');
  expect(find('[aria-label="Side panel"]').textContent).toContain('Details');
});
