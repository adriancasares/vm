// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pane } from '../src/index.ts';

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

function Example({ label = 'Notes' }) {
  return <Pane defaultLayout={{ direction: 'row', first: 'map', second: 'notes' }}>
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
  press(tab('Notes'), 'ArrowLeft');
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
