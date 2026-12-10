// EV3 infrared sensor (45509) with the IR beacon (45508), as LEGO's firmware reports them:
//   mode 1 "IR-SEEK":   8 values, for channels 1–4: heading −25..25 (beacon left … right),
//                       distance 0..100 (−128: this channel's beacon isn't seen)
//   mode 2 "IR-REMOTE": 4 values, the button code of each channel's beacon / remote
// Button codes (EV3 firmware, the same as EV3-G's "Remote" mode):
//   0 none, 1 red up, 2 red down, 3 blue up, 4 blue down, 5 red up + blue up,
//   6 red up + blue down, 7 red down + blue up, 8 red down + blue down,
//   9 beacon (the big grey button), 10 red up + red down, 11 blue up + blue down
export const IR_SEEK = 1;
export const IR_REMOTE = 2;
export const IR_CHANNELS = 4;

export const IR_BUTTONS = ['redUp', 'redDown', 'blueUp', 'blueDown', 'beacon'];
const CODE_BUTTONS = [
  [],
  ['redUp'],
  ['redDown'],
  ['blueUp'],
  ['blueDown'],
  ['redUp', 'blueUp'],
  ['redUp', 'blueDown'],
  ['redDown', 'blueUp'],
  ['redDown', 'blueDown'],
  ['beacon'],
  ['redUp', 'redDown'],
  ['blueUp', 'blueDown'],
];

/** The buttons held in a code. */
export const irButtonsOf = (code) => CODE_BUTTONS[Math.round(code)] ?? [];
/** The codes in which `button` is held (for programs that compare numbers). */
export const irCodesWith = (button) => CODE_BUTTONS.flatMap((list, code) => (list.includes(button) ? [code] : []));

/** The code for a set of held buttons (the simulator; unknown combinations: 0). */
export function irCodeOf(buttons) {
  const want = [...buttons].sort().join();
  const i = CODE_BUTTONS.findIndex((list) => [...list].sort().join() === want);
  return i < 0 ? 0 : i;
}

/** IR-SEEK values → [{ heading, distance, seen }] for the 4 channels. */
export function parseSeek(values) {
  return Array.from({ length: IR_CHANNELS }, (_, ch) => {
    const heading = Math.round(values[ch * 2] ?? 0);
    const distance = Math.round(values[ch * 2 + 1] ?? -128);
    const seen = distance !== -128 && distance >= 0;
    return { heading: seen ? heading : 0, distance: seen ? distance : 100, seen };
  });
}

/**
 * Remote buttons → a stick like the LEGO remote's (tank: red = left side, blue = right side).
 * Any channel drives; the beacon button is a stop.
 */
export function irToTracks(codes) {
  let left = 0;
  let right = 0;
  let stop = false;
  for (const code of codes) {
    const b = irButtonsOf(code);
    if (b.includes('beacon')) stop = true;
    if (b.includes('redUp')) left += 1;
    if (b.includes('redDown')) left -= 1;
    if (b.includes('blueUp')) right += 1;
    if (b.includes('blueDown')) right -= 1;
  }
  const c = (v) => Math.max(-1, Math.min(1, v));
  return { left: c(left), right: c(right), stop };
}
