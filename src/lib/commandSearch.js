// Search for the command palette: every word of the query must be found in the command's
// title, group or keywords; titles that start with the query come first, then the ones
// with a word starting with it, then recent commands.
const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

/** commands: [{ id, title, group?, keywords? }], recent: ids, newest first */
export function searchCommands(commands, query, recent = []) {
  const q = norm(query).trim();
  const rank = (c) => {
    const r = recent.indexOf(c.id);
    return r < 0 ? 99 : r;
  };
  if (!q) {
    const fresh = recent.map((id) => commands.find((c) => c.id === id)).filter(Boolean);
    return [...fresh, ...commands.filter((c) => !recent.includes(c.id))];
  }
  const words = q.split(/\s+/);
  const out = [];
  for (const c of commands) {
    const title = norm(c.title);
    const hay = `${title} ${norm(c.group)} ${norm(c.keywords)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const score = title.startsWith(q) ? 0 : title.split(/[\s:«»"(]+/).some((w) => w.startsWith(words[0])) ? 1 : 2;
    out.push({ c, score });
  }
  return out.sort((a, b) => a.score - b.score || rank(a.c) - rank(b.c)).map((x) => x.c);
}
