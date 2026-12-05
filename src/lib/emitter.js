// Minimal typed-by-convention event emitter. on() returns an unsubscribe function.
export class Emitter {
  #handlers = new Map();

  on(event, fn) {
    if (!this.#handlers.has(event)) this.#handlers.set(event, new Set());
    this.#handlers.get(event).add(fn);
    return () => this.#handlers.get(event)?.delete(fn);
  }

  emit(event, ...args) {
    for (const fn of this.#handlers.get(event) ?? []) {
      try {
        const r = fn(...args);
        if (r && typeof r.catch === 'function') r.catch((e) => console.error(`[${event}]`, e));
      } catch (e) {
        console.error(`[${event}]`, e);
      }
    }
  }
}
