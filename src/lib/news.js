// "What's new" after an update (components/WhatsNew.vue) and the dots on new buttons (components/NewDot.vue).
// Each version lists a few things with where "Show" takes you: a tab (route), the drive settings,
// the connect wizard or the simulator. need: what the model must have for the item to make sense.

export const NEWS = [
  {
    v: '2.7',
    items: [
      { id: 'wizard', icon: 'apps', key: 'news.wizard', show: { wizard: true } },
      { id: 'remotes', icon: 'settings_remote', key: 'news.remotes', need: 'motors', show: { route: '/drive', driveSettings: true } },
      { id: 'dualsense', icon: 'sports_esports', key: 'news.dualsense', need: 'motors', show: { route: '/drive', driveSettings: true } },
      { id: 'pf', icon: 'train', key: 'news.pf', show: { wizard: true } },
      { id: 'field', icon: 'edit_road', key: 'news.field', show: { route: '/drive', sim: true } },
      { id: 'voices', icon: 'record_voice_over', key: 'news.voices', show: { route: '/blocks' } },
      { id: 'mecanum', icon: 'open_with', key: 'news.mecanum', need: 'motors', show: { route: '/drive', driveSettings: true } },
    ],
  },
  {
    v: '2.6',
    items: [{ id: 'screen', icon: 'monitor', key: 'news.screen', need: 'screen', show: { route: '/screen' } }],
  },
];

/** 'X.Y' of a version string ('2.8.1' → '2.8'). */
export const minor = (v) => String(v).split('.').slice(0, 2).join('.');
const num = (v) => minor(v).split('.').map(Number).reduce((a, b) => a * 1000 + b, 0);
export const newer = (a, b) => num(a) > num(b);

/** What's new since version `seen` up to `current`, newest first, only what `can` allows; at most `max`. */
export function newsSince(seen, current, can = () => true, max = 7) {
  return NEWS.filter((n) => newer(n.v, seen) && !newer(n.v, current))
    .flatMap((n) => n.items.map((i) => ({ ...i, v: n.v })))
    .filter((i) => !i.need || can(i.need))
    .slice(0, max);
}

/** The version a dot belongs to (NewDot shows it only to someone who used the app before it). */
export const versionOf = (id) => NEWS.find((n) => n.items.some((i) => i.id === id))?.v ?? null;

/** The latest version's news (up to `current`): "What's new" opened from the menu after it was seen. */
export function latestNews(current, can = () => true) {
  const n = NEWS.find((x) => !newer(x.v, current));
  return n ? n.items.map((i) => ({ ...i, v: n.v })).filter((i) => !i.need || can(i.need)) : [];
}
