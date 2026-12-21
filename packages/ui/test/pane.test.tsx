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
  return <Pane limits={limits ?? {}}>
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
  const map = find('[role=region][aria-label="Map"]');
  expect(find('[role=tablist]')).toBeNull();
  expect(map.style.height).toBe('510px');
  click('Picture in picture for Notes');
  expect(map.style.width).toBe('810px');
  expect(find('[role=separator]')).toBeNull();
  const width = parseFloat(notes.style.width);
  press(button('Resize picture in picture'), 'ArrowLeft');
  expect(parseFloat(notes.style.width)).toBeCloseTo(width - 10);
  for (let i = 0; i < 6; i++) press(button('Drag Notes'), 'ArrowRight');
  expect(parseFloat(notes.style.left) + parseFloat(notes.style.width)).toBeCloseTo(810);
  click('Dock Notes');
  expect(map.style.width).toBe('400px');
  expect(notes.style.left).toBe('410px');
});

it('previews pointer moves, cancels without a change, and commits drops on release', () => {
  function pointer(type: string, clientX: number, clientY: number) {
    act(() => {
      (tab('Notes') ?? button('Drag Notes')).dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, clientX, clientY }));
    });
  }
  pointer('pointerdown', 440, 20);
  pointer('pointermove', 200, 250);
  expect(find('[role=status]').textContent).toBe('Group as tabs');
  expect(find('[role=status]').style.width).toBe('810px');
  press(button('Drag Notes'), 'Escape');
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

it('cancels a floating move on Escape without losing form state', () => {
  click('Picture in picture for Notes');
  const grip = button('Drag Notes');
  const panel = find('textarea').parentElement!;
  const before = panel.style.left;
  point(grip, 'pointerdown', 600, 280);
  point(grip, 'pointermove', 410, 110);
  expect(panel.style.left).not.toBe(before);
  press(grip, 'Escape');
  point(grip, 'pointerup', 410, 110);
  expect(panel.style.left).toBe(before);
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

function point(target: HTMLElement, type: string, clientX: number, clientY: number) {
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, clientX, clientY }));
  });
}

it('reorders tabs only on release and keeps the same mounted views', () => {
  act(() => root.render(<Primary />));
  const notes = find('textarea');
  const handle = tab('Notes');
  const order = () => Array.from(handle.parentElement!.querySelectorAll('[role=tab]'), el => el.textContent);
  vi.spyOn(handle.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 2, 220, 32));
  vi.spyOn(tab('Controls'), 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 2, 100, 32));
  vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(new DOMRect(600, 2, 100, 32));
  point(handle, 'pointerdown', 650, 20);
  point(handle, 'pointermove', 510, 20);
  expect(order()).toEqual(['Controls', 'Notes']);
  expect(find('[data-pane-target]')).toBeNull();
  point(handle, 'pointerup', 510, 20);
  expect(order()).toEqual(['Notes', 'Controls']);
  expect(tab('Notes').getAttribute('aria-selected')).toBe('true');
  expect(find('textarea')).toBe(notes);
});

const location = (name: string) => tab(name).parentElement!.getAttribute('aria-label');

it('shows all five targets before moving just the dragged tab, keeping its contents mounted', () => {
  act(() => root.render(<Primary />));
  const notes = element.querySelector('textarea')!;
  const map = find('canvas');
  notes.value = 'Retain this';
  expect(location('Map')).toBe('Middle');
  expect(find('[data-pane-grip]')).toBeNull();
  const handle = tab('Notes');
  point(handle, 'pointerdown', 700, 20);
  point(handle, 'pointermove', 405, 200);
  expect(Array.from(element.querySelectorAll('[data-pane-target]'), el => el.getAttribute('aria-label')))
    .toEqual(['Left', 'Middle', 'Right', 'Bottom', 'Picture-in-picture']);
  expect(find('[data-highlighted]').textContent).toContain('Join Map');
  expect(location('Notes')).toBe('Right');
  point(handle, 'pointerup', 405, 200);
  expect(find('[data-pane-target]')).toBeNull();
  expect(location('Notes')).toBe('Middle');
  expect(location('Controls')).toBe('Right');
  expect(map.parentElement!.hidden).toBe(true);
  press(tab('Notes'), 'ArrowLeft');
  expect(map.parentElement!.hidden).toBe(false);

  for (const [place, x, y] of [
    ['Left', 100, 150], ['Bottom', 300, 440], ['Picture-in-picture', 720, 440], ['Right', 720, 190],
  ] as const) {
    const tabToMove = tab('Notes');
    point(tabToMove, 'pointerdown', 450, 20);
    point(tabToMove, 'pointermove', x, y);
    expect(find('[data-highlighted]').getAttribute('aria-label')).toBe(place);
    point(tabToMove, 'pointerup', x, y);
    expect(location('Notes')).toBe(place);
    expect(tab('Notes').getAttribute('aria-selected')).toBe('true');
  }
  expect(element.querySelector('textarea')).toBe(notes);
  expect(notes.value).toBe('Retain this');
  expect(find('canvas')).toBe(map);
});

it('keeps the dragged tab above the picker and disables the picker during fade-out', () => {
  act(() => root.render(<Primary />));
  const notes = tab('Notes');
  point(notes, 'pointerdown', 700, 20);
  point(notes, 'pointermove', 405, 215);
  const picker = find('[data-pane-picker]');
  const preview = find('[data-pane-drag]');
  expect(preview.textContent).toBe('Notes');
  expect(Number(preview.style.zIndex)).toBeGreaterThan(Number(picker.style.zIndex));
  expect(preview.style.pointerEvents).toBe('none');
  expect(find('[data-highlighted]').textContent).toContain('Join Map');
  point(notes, 'pointerup', 405, 215);
  expect(find('[data-pane-drag]')).toBeNull();
  expect(picker.hasAttribute('inert')).toBe(true);
  expect(picker.style.pointerEvents).toBe('none');
  expect(picker.textContent).toContain('Join Map');
  act(() => { picker.dispatchEvent(new Event('transitionend', { bubbles: true })); });
  expect(find('[data-pane-picker]')).toBeNull();
});

it('defaults to inline tabs for every view and offers the same destinations without dragging', () => {
  act(() => root.render(<Pane>
    <Pane.Item id="map" title="Map">Map</Pane.Item>
    <Pane.Item id="one" title="One" defaultPosition="left">Uno</Pane.Item>
    <Pane.Item id="two" title="Two" defaultPosition="left">Dos</Pane.Item>
    <Pane.Item id="three" title="Three" defaultPosition="bottom">Tres</Pane.Item>
  </Pane>));
  expect(tab('One').parentElement).toBe(tab('Two').parentElement);
  click('Move Map');
  expect(element.querySelectorAll('[role=dialog] button')).toHaveLength(5);
  press(button('Middle'), 'ArrowRight');
  expect(document.activeElement).toBe(button('Right'));
  press(button('Right'), 'Escape');
  expect(document.activeElement).toBe(tab('Map'));
  expect(find('[role=dialog]')).toBeNull();
  click('Move Map');
  click('Left');
  expect(tab('One').parentElement).toBe(tab('Map').parentElement);
  expect(tab('Map').getAttribute('aria-selected')).toBe('true');
  point(tab('Two'), 'pointerdown', 60, 20);
  point(tab('Two'), 'pointermove', 300, 490);
  expect(find('[data-highlighted]').textContent).toContain('Swap with Three');
  press(tab('Two'), 'Escape');
  point(tab('Two'), 'pointerup', 300, 490);
  expect(location('Three')).toBe('Bottom');
  click('Move Map');
  click('Bottom');
  expect(location('Map')).toBe('Bottom');
  expect(location('Three')).toBe('Left');
  expect(tab('Two').parentElement).toBe(tab('Three').parentElement);
});

it('respects disabled destinations and allows a floating view to be positioned separately', () => {
  act(() => root.render(<Primary positions={['pip', 'bottom']} />));
  click('Move Controls');
  expect(button('Left').disabled).toBe(true);
  expect(button('Right').disabled).toBe(true);
  click('Picture-in-picture');
  const side = find('[id="' + tab('Controls').getAttribute('aria-controls') + '"]');
  const top = parseFloat(side.style.top);
  press(button('Reposition picture in picture'), 'ArrowUp');
  expect(parseFloat(side.style.top)).toBe(top - 10);
  const width = parseFloat(side.style.width);
  press(button('Resize picture in picture'), 'ArrowLeft');
  expect(parseFloat(side.style.width)).toBeCloseTo(width - 10);
  point(tab('Controls'), 'pointerdown', 500, 300);
  point(tab('Controls'), 'pointerup', 30, 120);
  expect(location('Controls')).toBe('Picture-in-picture');
});
