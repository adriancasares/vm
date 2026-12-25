import { GeometryCache } from '../geometry/cache.ts';
import type { MetroIndex, MetroShapes } from './data.ts';

const PARALLEL = 4;

interface Waiting {
  signals: (AbortSignal | undefined)[];
  start: () => void;
  cancel: () => void;
}

/**
 * Local detail for urban areas, loaded one area at a time. Maps ask for what is
 * near the viewport and withdraw requests that are no longer near before they
 * start, so a fast pan doesn't queue downloads for every city it passed.
 */
export class MetroSource {
  private cache: GeometryCache<MetroShapes>;
  private list: MetroIndex | undefined;
  private listing: Promise<MetroIndex> | undefined;
  private waiting = new Map<string, Waiting>();
  private pending = new Map<string, Promise<MetroShapes>>();
  private active = 0;

  constructor(
    private readonly read: { index(): Promise<MetroIndex>; metro(id: string): Promise<MetroShapes> },
    budget: number,
  ) {
    this.cache = new GeometryCache(budget);
  }

  /** Bytes held for areas, within the budget unless a map is showing more. */
  get bytes() { return this.cache.bytes; }

  peekIndex = () => this.list;

  /** A failed index can be asked for again. */
  index(): Promise<MetroIndex> {
    return (this.listing ??= this.read.index().then(
      list => (this.list = list),
      error => { this.listing = undefined; throw error; },
    ));
  }

  peek = (id: string) => this.cache.peek(id);
  retain = (id: string) => this.cache.retain(id);

  /** Rejects with an AbortError if every caller withdraws before the download starts. */
  load(id: string, signal?: AbortSignal): Promise<MetroShapes> {
    const queued = this.waiting.get(id);
    if (queued) queued.signals.push(signal);
    const pending = this.pending.get(id);
    if (pending) return pending;
    const loading = this.cache.load(id, () => new Promise<void>((resolve, reject) => {
      this.waiting.set(id, {
        signals: [signal], start: resolve,
        cancel: () => reject(new DOMException('No longer needed', 'AbortError')),
      });
      this.next();
    }).then(() => this.read.metro(id).finally(() => { this.active--; this.next(); })))
      .finally(() => this.pending.delete(id));
    this.pending.set(id, loading);
    return loading;
  }

  private next() {
    // The latest request is the most likely to still be on screen.
    for (const [id, item] of [...this.waiting].reverse()) {
      if (this.active >= PARALLEL) break;
      this.waiting.delete(id);
      if (item.signals.every(s => s?.aborted)) item.cancel();
      else { this.active++; item.start(); }
    }
  }
}
