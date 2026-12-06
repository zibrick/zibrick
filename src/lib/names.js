// Names the user types or that come from files become keys of stored objects (programs,
// macros): trimmed, and never a key that every object already has ("__proto__" would
// replace the object's prototype instead of adding a program).
const RESERVED = new Set(Object.getOwnPropertyNames(Object.prototype));

export function safeName(name) {
  const s = String(name ?? '').trim().slice(0, 100);
  return RESERVED.has(s) ? `${s}_` : s;
}
