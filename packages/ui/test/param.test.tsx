// @vitest-environment happy-dom
import type { ModelsHost, ParamValue } from '@models/protocol';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { ParamHostContext, useParam } from '../src/index.ts';

afterEach(() => vi.unstubAllGlobals());

function Menu() {
  const mode = useParam('mode', 'state', { options: ['state', 'county'] });
  return <button onClick={() => mode.setValue('county')}>{mode.value}</button>;
}

function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const element = document.createElement('div');
  const root = createRoot(element);
  act(() => root.render(<Menu />));
  return { element, unmount: () => act(() => root.unmount()) };
}

it('works in plain React without a host, independently per mount', () => {
  const a = mount();
  const b = mount();
  act(() => a.element.querySelector('button')!.click());
  expect(a.element.textContent).toBe('county');
  expect(b.element.textContent).toBe('state');
  a.unmount();
  b.unmount();
});

it('keeps one registration across edits, reads external changes, and cleans up', () => {
  let value: ParamValue | undefined;
  let notify: () => void;
  const unregister = vi.fn();
  const unsubscribe = vi.fn();
  const host: ModelsHost = {
    register: vi.fn(() => unregister),
    get: () => value,
    set: vi.fn((_, next) => { value = next; notify(); }),
    subscribe: (_, fn) => { notify = fn; return unsubscribe; },
    theme: () => 'light',
    subscribeTheme: () => () => {},
  };
  vi.stubGlobal('__models', host);
  const { element, unmount } = mount();
  expect(element.textContent).toBe('state');
  act(() => element.querySelector('button')!.click());
  expect(host.set).toHaveBeenCalledWith('mode', 'county');
  expect(element.textContent).toBe('county');
  act(() => { value = 'unsupported'; notify(); });
  expect(element.textContent).toBe('state');
  expect(host.set).toHaveBeenCalledTimes(1);
  expect(host.register).toHaveBeenCalledExactlyOnceWith({
    name: 'mode', kind: 'enum', default: 'state', options: ['state', 'county'],
  });
  unmount();
  expect(unregister).toHaveBeenCalledTimes(1);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('rejects off-step defaults but permits fractional steps', () => {
  function Swing({ value }: { value: number }) {
    return useParam('swing', value, { min: -1, max: 1, step: 0.1 }).value;
  }
  expect(renderToString(<Swing value={0.3} />)).toContain('0.3');
  expect(() => renderToString(<Swing value={0.35} />)).toThrow(/swing/);
});

it('scopes identical parameter names to their nearest host', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const makeHost = (value: string) => ({
    register: vi.fn(() => () => {}), get: () => value, set: vi.fn(), subscribe: () => () => {},
  });
  const left = makeHost('state');
  const right = makeHost('county');
  const element = document.createElement('div');
  const root = createRoot(element);
  act(() => root.render(<>
    <ParamHostContext.Provider value={left}><Menu /></ParamHostContext.Provider>
    <ParamHostContext.Provider value={right}><Menu /></ParamHostContext.Provider>
  </>));
  expect(element.textContent).toBe('statecounty');
  act(() => element.querySelector('button')!.click());
  expect(left.set).toHaveBeenCalledWith('mode', 'county');
  expect(right.set).not.toHaveBeenCalled();
  act(() => root.unmount());
});
