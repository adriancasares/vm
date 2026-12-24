import type { FrameToHost, HostToFrame, ModelsHost, ParamSchema, ParamValue } from "@models/protocol";

export function bridge(preview: Extract<HostToFrame, { type: "preview" }>, send: (reply: FrameToHost) => void) {
  const { requestId } = preview;
  const values = new Map(Object.entries(preview.values));
  const declarations = new Set<ParamSchema>();
  const subscriptions = new Map<string, Set<() => void>>();
  const themes = new Set<() => void>();
  const marketListeners = new Set<() => void>();
  let market: Extract<HostToFrame, { type: "market" }> | undefined;
  let theme = preview.mode;
  let mounted = false;
  let queued = false;

  function ready() {
    const paramsSchema = [...new Map([...declarations].map(item => [item.name, item])).values()];
    send({ v: 1, type: "ready", requestId, paramsSchema });
  }

  function schemaChanged() {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; ready(); });
  }

  function update(name: string, value: ParamValue) {
    if (Object.is(values.get(name), value)) return false;
    values.set(name, value);
    subscriptions.get(name)?.forEach(notify => notify());
    return true;
  }

  const host: ModelsHost = {
    localTable: preview.localTable,
    get: name => values.get(name),
    set(name, value) {
      if (update(name, value)) send({ v: 1, type: "paramChange", requestId, name, value });
    },
    subscribe(name, notify) {
      const listeners = subscriptions.get(name) ?? new Set();
      subscriptions.set(name, listeners);
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    register(schema) {
      declarations.add(schema);
      schemaChanged();
      return () => { declarations.delete(schema); schemaChanged(); };
    },
    market: name => market?.name === name ? market.snapshot : undefined,
    subscribeMarket(notify) {
      marketListeners.add(notify);
      return () => marketListeners.delete(notify);
    },
    theme: () => theme,
    subscribeTheme(notify) {
      themes.add(notify);
      return () => themes.delete(notify);
    },
  };

  return {
    host,
    mounted() { mounted = true; ready(); },
    receive(message: HostToFrame) {
      if (message.requestId !== requestId) return;
      if (message.type === "params") {
        for (const [name, value] of Object.entries(message.values)) update(name, value);
      } else if (message.type === "market") {
        market = message;
        marketListeners.forEach(notify => notify());
      } else if (message.type === "theme" && theme !== message.mode) {
        theme = message.mode;
        themes.forEach(notify => notify());
      }
    },
  };
}
