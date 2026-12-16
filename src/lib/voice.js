// Voice commands: words heard by the browser's speech recognition → drive commands.
// Pure functions here (tested); the microphone side is composables/useVoice.js.

// every word form a child may say; matched as whole words, the last command in a phrase wins
const WORDS = {
  forward: ['вперёд', 'вперед', 'прямо', 'едь', 'поехали', 'forward', 'go', 'ahead', 'straight', 'pirmyn', 'važiuok', 'tiesiai', 'varom', 'їдь', 'поїхали', 'naprzód', 'przód', 'przodu', 'prosto', 'jedź', 'vorwärts', 'vorwarts', 'geradeaus', 'fahr', 'los', 'adelante', 'avanza', 'avanzar', 'recto'],
  back: ['назад', 'обратно', 'back', 'backward', 'backwards', 'reverse', 'atgal', 'tyłu', 'tył', 'wstecz', 'cofnij', 'zurück', 'rückwärts', 'atrás', 'atras', 'retrocede'],
  left: ['налево', 'влево', 'лево', 'left', 'kairėn', 'kairę', 'kairė', 'kairen', 'ліворуч', 'вліво', 'наліво', 'lewo', 'links', 'izquierda'],
  right: ['направо', 'вправо', 'право', 'right', 'dešinėn', 'dešinę', 'dešinė', 'desinen', 'праворуч', 'prawo', 'rechts', 'derecha'],
  stop: ['стоп', 'стой', 'стоять', 'хватит', 'тормоз', 'stop', 'halt', 'wait', 'brake', 'sustok', 'stok', 'stabdyk', 'gana', 'стій', 'досить', 'гальмуй', 'stój', 'hamuj', 'dość', 'stopp', 'anhalten', 'bremsen', 'alto', 'para', 'detente', 'frena', 'parar'],
  horn: ['гудок', 'гуди', 'бибика', 'би-би', 'бип', 'сигнал', 'horn', 'beep', 'honk', 'pyptelk', 'pypt', 'signalas', 'bip', 'біп', 'klakson', 'trąb', 'hupe', 'hupen', 'tröt', 'bocina', 'claxon', 'pita'],
  action: ['действие', 'огонь', 'action', 'fire', 'veiksmas', 'ugnis', 'šauk', 'дія', 'вогонь', 'akcja', 'ogień', 'ognia', 'aktion', 'feuer', 'acción', 'accion', 'fuego', 'dispara'],
  faster: ['быстрее', 'быстро', 'faster', 'fast', 'greičiau', 'greitai', 'швидше', 'швидко', 'szybciej', 'szybko', 'schneller', 'schnell', 'rápido', 'rapido'],
  slower: ['медленнее', 'медленно', 'тише', 'slower', 'slow', 'lėčiau', 'lėtai', 'повільніше', 'повільно', 'wolniej', 'wolno', 'langsamer', 'langsam', 'lento', 'despacio'],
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

// A car drives on until "stop", like a train: "forward" / "back" set the direction with the wheels
// straight, "left" / "right" turn the wheels and keep going (forward, if it stood still).
// Higher speeds than a robot's: a heavy car with the wheels turned barely moves at a third.
export const CAR_SPEEDS = [0.55, 0.8, 1];
const CAR_DIR = { forward: 1, back: -1 };
const CAR_STEER = { left: -1, right: 1 };

/** The car's next voice state { dir: −1 | 0 | 1, steer: −1 | 0 | 1 } after a command; null if it isn't a drive command. */
export function carVoice(state, cmd) {
  if (CAR_DIR[cmd]) return { dir: CAR_DIR[cmd], steer: 0 };
  if (CAR_STEER[cmd]) return { dir: state?.dir || 1, steer: CAR_STEER[cmd] };
  return null;
}

/** Joystick (x, y) for a car's voice state at a speed step. */
export const carInput = (state, speed) => ({ x: state.steer, y: state.dir * (CAR_SPEEDS[speed] ?? CAR_SPEEDS[1]) });

/** The joystick (x, y) and time of a drive command at a speed step (ms Infinity: until stopped); null if it doesn't move. */
export function voiceMove(cmd, speed, { train = false } = {}) {
  const k = SPEEDS[speed] ?? SPEEDS[1];
  // a train is on its rails: "forward" / "back" keep it going until "stop" (or a red brick)
  if (train) return cmd === 'forward' || cmd === 'back' ? { x: 0, y: MOVES[cmd].y * k, ms: Infinity } : null;
  const m = MOVES[cmd];
  return m ? { x: m.x * k, y: m.y * k, ms: m.ms } : null;
}
