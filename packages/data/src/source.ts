import type { DataSource } from "./manifest.ts";

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Releases can be served from a same-origin directory or a CORS-enabled CDN. */
export function httpSource(baseUrl: string, fetchImpl: FetchLike = url => globalThis.fetch(url)): DataSource {
  const prefix = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  return {
    async read(path) {
      const url = prefix + path;
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

export function memorySource(files: Readonly<Record<string, string | Uint8Array>>): DataSource {
  return {
    async read(path) {
      if (!Object.hasOwn(files, path)) throw new Error(`Missing file: ${path}`);
      const value = files[path];
      return typeof value === "string" ? new TextEncoder().encode(value) : value;
    },
  };
}
