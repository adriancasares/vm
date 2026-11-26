/**
 * Byte-budgeted LRU with in-flight deduplication and retryable errors. Entries
 * retained by a mounted map are never evicted; retains are counted so several
 * maps can hold the same key.
 */
export class GeometryCache<T extends { bytes: number }> {
  private entries = new Map<string, T>();
  private pending = new Map<string, Promise<T>>();
  private retained = new Map<string, number>();
  private used = 0;
  constructor(readonly budget: number) {}

  get bytes() { return this.used; }
  get size() { return this.entries.size; }

  /** The cached value, if loaded. Does not touch recency. */
  peek(key: string): T | undefined {
    return this.entries.get(key);
  }

  load(key: string, loader: () => Promise<T>): Promise<T> {
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
      return Promise.resolve(cached);
    }
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const pending = loader()
      .then(value => {
        this.entries.set(key, value);
        this.used += value.bytes;
        this.evict();
        return value;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, pending);
    return pending;
  }

  /** Keep `key` from being evicted until the returned release is called. */
  retain(key: string): () => void {
    this.retained.set(key, (this.retained.get(key) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const n = (this.retained.get(key) ?? 1) - 1;
      if (n > 0) this.retained.set(key, n);
      else this.retained.delete(key);
      this.evict();
    };
  }

  private evict() {
    for (const [key, value] of this.entries) {
      if (this.used <= this.budget) break;
      if (this.retained.has(key)) continue;
      this.entries.delete(key);
      this.used -= value.bytes;
    }
  }
}
