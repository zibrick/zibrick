// Voice commands: words heard by the browser's speech recognition → drive commands.
// Pure functions here (tested); the microphone side is composables/useVoice.js.

// every word form a child may say; matched as whole words, the last command in a phrase wins
const WORDS = {
  forward: ['вперёд', 'вперед', 'прямо', 'едь', 'поехали', 'forward', 'go', 'ahead', 'straight', 'pirmyn', 'važiuok', 'tiesiai', 'varom'],
  back: ['назад', 'обратно', 'back', 'backward', 'backwards', 'reverse', 'atgal'],
  left: ['налево', 'влево', 'лево', 'left', 'kairėn', 'kairę', 'kairė', 'kairen'],
  right: ['направо', 'вправо', 'право', 'right', 'dešinėn', 'dešinę', 'dešinė', 'desinen'],
  stop: ['стоп', 'стой', 'стоять', 'хватит', 'тормоз', 'stop', 'halt', 'wait', 'brake', 'sustok', 'stok', 'stabdyk', 'gana'],
  horn: ['гудок', 'гуди', 'бибика', 'би-би', 'бип', 'сигнал', 'horn', 'beep', 'honk', 'pyptelk', 'pypt', 'signalas', 'bip'],
  action: ['действие', 'огонь', 'action', 'fire', 'veiksmas', 'ugnis', 'šauk'],
  faster: ['быстрее', 'быстро', 'faster', 'fast', 'greičiau', 'greitai'],
  slower: ['медленнее', 'медленно', 'тише', 'slower', 'slow', 'lėčiau', 'lėtai'],
};
const LOOKUP = new Map(Object.entries(WORDS).flatMap(([cmd, ws]) => ws.map((w) => [w, cmd])));

/** "Робот, вперёд!" → 'forward'; null if no command word */
export function parseCommand(text) {
  const words = text.toLowerCase().split(/[^\p{L}-]+/u).filter(Boolean);
  let cmd = null;
  for (const w of words) cmd = LOOKUP.get(w) ?? LOOKUP.get(w.replace(/ё/g, 'е')) ?? cmd;
  return cmd;
}

// how a drive command moves: joystick (x, y) and for how long (ms)
export const MOVES = {
  forward: { x: 0, y: 1, ms: 2000 },
  back: { x: 0, y: -1, ms: 1500 },
  left: { x: -1, y: 0, ms: 700 },
  right: { x: 1, y: 0, ms: 700 },
};
export const SPEEDS = [0.35, 0.6, 0.9]; // "slower" / "faster" step through these
