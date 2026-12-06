// Names the user types or that come from files become keys of stored objects (programs,
// macros): trimmed, and never a key that every object already has ("__proto__" would
// replace the object's prototype instead of adding a program).
const RESERVED = new Set(Object.getOwnPropertyNames(Object.prototype));

export function safeName(name) {
  const s = String(name ?? '').trim().slice(0, 100);
  return RESERVED.has(s) ? `${s}_` : s;
}

// Brick names: the bricks show and advertise them in ASCII (the NXT and EV3 screens have no
// other letters, the hubs cut multi-byte UTF-8 in the middle), so a name typed in Russian or
// Lithuanian is written in Latin letters instead of turning into garbage: «Робот» → "Robot".
const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};

/** The name as the brick will store it: printable ASCII, at most `max` characters. */
export function brickName(input, max = 15) {
  let out = '';
  for (const ch of String(input ?? '').trim()) {
    const low = ch.toLowerCase();
    if (low in CYR) {
      const l = CYR[low];
      out += ch === low ? l : l.charAt(0).toUpperCase() + l.slice(1);
      continue;
    }
    // ą → a, š → s, é → e …: drop the accents, keep the letter
    out += ch.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max).trim();
}
