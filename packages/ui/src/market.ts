import { useSyncExternalStore } from 'react';

const empty = () => undefined;
const idle = () => empty;

/** Market snapshots come from the host, never from editable params. */
export function useMarket(name: string) {
  const host = globalThis.__models;
  return useSyncExternalStore(host?.subscribeMarket ?? idle, () => host?.market?.(name), empty);
}
