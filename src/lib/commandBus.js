// Commands for a panel that may not be on the screen yet (the command palette asks the
// Programs tab to run a program, share it…): kept until the panel is mounted and listening.
let pending = [];
const handlers = new Set();

/** Send a command to the Programs tab (now, or as soon as it opens). */
export function sendToBlocks(action, arg) {
  if (handlers.size) handlers.forEach((h) => h(action, arg));
  else pending.push([action, arg]);
}

/** The Programs tab listens; returns the function that stops listening. */
export function onBlocksCommand(handler) {
  handlers.add(handler);
  const queued = pending;
  pending = [];
  queued.forEach(([a, x]) => handler(a, x));
  return () => handlers.delete(handler);
}
