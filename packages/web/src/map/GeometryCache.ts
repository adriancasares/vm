/** LRU with in-flight deduplication, retryable errors, and a pinned open state. */
export class GeometryCache<T extends { bytes: number }> {
  private entries = new Map<string, T>();
  private pending = new Map<string, Promise<T>>();
  private used = 0;
  private pinned: string | null = null;
  constructor(readonly budget: number) {}
  get bytes() { return this.used; }
  get size() { return this.entries.size; }
  pin(key: string | null) { this.pinned = key; this.evict(); }
  async load(key: string, loader: () => Promise<T>): Promise<T> {
    const cached = this.entries.get(key);
    if (cached) { this.entries.delete(key); this.entries.set(key, cached); return cached; }
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const pending = loader().then(value => {
      this.entries.set(key, value); this.used += value.bytes; this.evict(); return value;
    }).finally(() => { this.pending.delete(key); });
    this.pending.set(key, pending);
    return pending;
  }
  private evict() {
    for (const [key, value] of this.entries) {
      if (this.used <= this.budget) break;
      if (key === this.pinned) continue;
      this.entries.delete(key); this.used -= value.bytes;
    }
  }
}
