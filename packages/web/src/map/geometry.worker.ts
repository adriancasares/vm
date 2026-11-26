import { decodeGeometry, type DecodeRequest } from './decode';
const worker = self as unknown as { onmessage: (event: MessageEvent<DecodeRequest>) => void; postMessage: (data: unknown, transfer?: Transferable[]) => void };
worker.onmessage = event => {
  try {
    const data = decodeGeometry(event.data);
    worker.postMessage({ data }, [data.positions.buffer, data.triangles.buffer, data.startIndices.buffer, data.vertexValid.buffer]);
  } catch (error) { worker.postMessage({ error: error instanceof Error ? error.message : 'Geometry decoding failed' }); }
};
