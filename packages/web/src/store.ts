import { create } from 'zustand';
import type { Scenario } from '@models/core';
import { decodeHash, defaultState, encodeHash, type Display, type UrlState, type ViewMode } from './state-codec';

const initial = decodeHash(window.location.hash);
interface Controls extends UrlState {
  warning?: string;
  selectState: (state: string | null) => void;
  setMode: (mode: ViewMode) => void;
  setScenario: (scenario: Scenario) => void;
  setDisplay: (patch: Partial<Display>) => void;
  reset: () => void;
}
export const useControls = create<Controls>(set => ({
  ...initial.state, warning: initial.warning,
  selectState: selectedState => set({ selectedState }),
  setMode: mode => set({ mode }),
  setScenario: scenario => set({ scenario, warning: undefined }),
  setDisplay: patch => set(s => ({ display: { ...s.display, ...patch } })),
  reset: () => set({ scenario: { ...defaultState().scenario, base: useControls.getState().scenario.base }, warning: undefined }),
}));

/** Slider changes replace one history entry; navigation pushes a new entry. */
export function syncUrl(): () => void {
  let restoring = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restore = () => {
    clearTimeout(timer);
    const decoded = decodeHash(window.location.hash);
    restoring = true;
    useControls.setState({ ...decoded.state, warning: decoded.warning });
    restoring = false;
  };
  const unsubscribe = useControls.subscribe((next, previous) => {
    if (restoring) return;
    const navigation = next.selectedState !== previous.selectedState || next.mode !== previous.mode;
    if (!navigation && next.scenario === previous.scenario && next.display === previous.display) return;
    clearTimeout(timer);
    if (navigation) {
      // Flush the last slider value into the entry we're leaving before pushing.
      window.history.replaceState(null, '', encodeHash(previous));
      window.history.pushState(null, '', encodeHash(next));
    } else {
      timer = setTimeout(() => window.history.replaceState(null, '', encodeHash(useControls.getState())), 120);
    }
  });
  window.addEventListener('popstate', restore);
  window.addEventListener('hashchange', restore);
  return () => {
    unsubscribe(); clearTimeout(timer);
    window.removeEventListener('popstate', restore);
    window.removeEventListener('hashchange', restore);
  };
}
