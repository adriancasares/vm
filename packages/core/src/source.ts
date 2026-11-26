/** Where a Dataset reads its files from. Paths are relative to the data root. */
export interface DataSource {
  read(path: string): Promise<Uint8Array>;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Reads files over HTTP, relative to `baseUrl` (e.g. a CDN prefix). */
export function httpSource(baseUrl: string, fetchImpl: FetchLike = url => globalThis.fetch(url)): DataSource {
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  return {
    async read(path) {
      const res = await fetchImpl(base + path);
      if (!res.ok) throw new Error(`GET ${base + path}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

/** In-memory source, mainly for tests. */
export function memorySource(files: Record<string, Uint8Array | string>): DataSource {
  return {
    async read(path) {
      const f = files[path];
      if (f === undefined) throw new Error(`not found: ${path}`);
      return typeof f === 'string' ? new TextEncoder().encode(f) : f;
    },
  };
}
