import { load } from './fetch.ts';
import type { LoadRequest, MetroRequest } from './protocol.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (event: MessageEvent<LoadRequest | MetroRequest>) => {
  const { response, transfer } = await load(event.data);
  scope.postMessage(response, transfer);
};
