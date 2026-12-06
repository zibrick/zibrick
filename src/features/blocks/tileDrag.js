// Drag and drop in the tile editor: which place in the program a DOM element stands for.
// TileRow / TileEditor tag their elements with tag(el, loc); the editor looks the element under
// the finger up with locAt(x, y). loc = { kind, list, index, tile? }:
//   tile   a tile (or a loop's head) at list[index]: drop before or after it, by the half
//   slot   a place in a list (the + at the end, the gap shown while dragging, the flag = index 0)
//   end    a row's empty space after its last tile (index = list.length when asked)
const LOC = new WeakMap();

export function tag(el, loc) {
  if (!el) return;
  LOC.set(el, loc);
  el.dataset.tl = '';
}

/** The place an element was tagged with, or undefined. */
export const locOf = (el) => LOC.get(el);

/** Where a tile dropped at (x, y) goes: { list, index }, or null outside the program. */
export function locAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest('[data-tl]');
  const loc = el && LOC.get(el);
  if (!loc) return null;
  if (loc.kind === 'tile') {
    const r = el.getBoundingClientRect();
    return { list: loc.list, index: loc.index + (x > r.left + r.width / 2 ? 1 : 0) };
  }
  if (loc.kind === 'end') return { list: loc.list, index: loc.list.length };
  return { list: loc.list, index: loc.index };
}

/** Does `tile` (a loop) hold `list` somewhere inside? A loop can't go into itself. */
export function holds(tile, list) {
  if (!tile?.body) return false;
  return tile.body === list || tile.body.some((t) => holds(t, list));
}

/** Move `tile` from `from` to `list` at `index` (an index counted before the move). */
export function moveTile(tile, from, list, index) {
  const i = from.indexOf(tile);
  if (i < 0) return false;
  if (list === from && (index === i || index === i + 1)) return false; // the same place
  from.splice(i, 1);
  list.splice(list === from && index > i ? index - 1 : index, 0, tile);
  return true;
}
