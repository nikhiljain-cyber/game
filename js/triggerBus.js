/** Small, namespaced event bus for optional lore and interaction hooks. */
export class TriggerBus {
  constructor(onError = (error, event) => console.error(`Trigger '${event}' failed:`, error)) {
    this.handlers = new Map();
    this.onError = onError;
  }

  on(event, handler) {
    if (typeof event !== 'string' || !event || typeof handler !== 'function') throw new TypeError('Trigger subscriptions need an event name and callback.');
    let listeners = this.handlers.get(event);
    if (!listeners) this.handlers.set(event, listeners = new Set());
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (listeners.size === 0) this.handlers.delete(event);
    };
  }

  emit(event, payload = {}) {
    const listeners = this.handlers.get(event);
    if (!listeners?.size) return 0;
    let invoked = 0;
    // Snapshot so handlers can subscribe/unsubscribe safely during dispatch.
    for (const handler of [...listeners]) {
      try { handler(payload, event); invoked++; }
      catch (error) { this.onError(error, event); }
    }
    return invoked;
  }

  clear() { this.handlers.clear(); }
}
