// Womit sich ein Gesicht bewegt: kleine Einheiten von 0 bis 1 (Braue hoch, Mundwinkel hoch, Kiefer auf ...), dazu die Stimmungen und Laute,
// die daraus entstehen. Welche Knochen oder Formen eine Datei dafür hat, klärt rig.js.
export const UNITS = [
  'blink', 'wide', 'squint', 'browUp', 'browIn', 'browDown', 'jaw', 'smile', 'frown', 'stretch', 'round', 'press', 'teeth', 'sneer', 'cheek',
]; // prettier-ignore

// Stimmung: Einheiten bei Stärke 1. `.l` und `.r` machen es schief. on, off: Sekunden, bis sie da und wieder weg ist.
// lid: so oft wird geblinzelt, body: Kopf und Schultern dazu [Kopf vor, Brust vor, Schultern hoch] in Grad
const MOOD = {
  neutral: {},
  happy: { smile: 0.8, cheek: 0.55, squint: 0.25, jaw: 0.1, browUp: 0.15, on: 0.35, off: 0.7, body: [-4, -2, 0] },
  laugh: { smile: 1, cheek: 0.9, squint: 0.6, jaw: 0.75, teeth: 0.4, on: 0.25, off: 0.8, body: [-9, -3, 4] },
  sad: { browIn: 0.95, frown: 0.7, squint: 0.2, press: 0.15, on: 0.7, off: 1, lid: 0.8, body: [13, 6, -4] },
  angry: { browDown: 1, squint: 0.4, sneer: 0.5, teeth: 0.35, stretch: 0.25, frown: 0.25, jaw: 0.08, on: 0.22, off: 0.6, lid: 0.5, body: [6, 5, 4] },
  scared: { browUp: 0.7, browIn: 0.8, wide: 0.9, stretch: 0.65, jaw: 0.3, on: 0.14, off: 0.8, lid: 1.6, body: [-3, -5, 9] },
  surprised: { browUp: 1, browIn: 0.6, wide: 0.8, jaw: 0.5, round: 0.2, on: 0.13, off: 0.5, lid: 0.3, body: [-10, -5, 6] },
  disgusted: { sneer: 1, teeth: 0.45, browDown: 0.45, squint: 0.45, frown: 0.35, on: 0.3, off: 0.6, body: [-7, -4, 2] },
  pain: { browDown: 0.8, browIn: 0.35, squint: 0.4, blink: 0.65, stretch: 0.7, teeth: 0.7, cheek: 0.6, jaw: 0.15, on: 0.09, off: 0.7, body: [8, 6, 8] },
  effort: { browDown: 0.7, squint: 0.55, press: 0.2, stretch: 0.45, teeth: 0.45, jaw: 0.08, on: 0.18, off: 0.45, lid: 0.3, body: [3, 0, 3] },
  focused: { browDown: 0.4, squint: 0.35, press: 0.2, on: 0.4, off: 0.6, lid: 0.45, body: [3, 1, 0] },
  tired: { blink: 0.42, browIn: 0.3, frown: 0.25, jaw: 0.08, on: 0.9, off: 0.9, lid: 1.4, body: [11, 6, -5] },
  smug: { 'smile.l': 0.75, 'smile.r': 0.2, blink: 0.22, 'browUp.l': 0.5, cheek: 0.2, on: 0.45, off: 0.7, body: [-6, -2, 0] },
  confused: { 'browUp.l': 0.8, 'browDown.r': 0.6, squint: 0.25, press: 0.25, 'frown.r': 0.3, on: 0.35, off: 0.6, body: [-2, 0, 2] },
  relaxed: { smile: 0.2, blink: 0.15, on: 0.8, off: 0.8, lid: 0.8, body: [0, 0, -3] },
  asleep: { blink: 1, jaw: 0.06, on: 0.6, off: 0.5, lid: 0, body: [12, 4, -4] },
}; // prettier-ignore
// Andere Wörter für dasselbe, auch die Charaktere aus `nature` und deutsche
const SAME = {
  none: 'neutral', calm: 'relaxed', joy: 'happy', smile: 'happy', glad: 'happy', playful: 'happy', cheerful: 'happy', funny: 'laugh',
  laughing: 'laugh', unhappy: 'sad', crying: 'sad', mad: 'angry', furious: 'angry', rage: 'angry', afraid: 'scared', fear: 'scared',
  panic: 'scared', nervous: 'scared:.45', worried: 'scared:.4', shocked: 'surprised', surprise: 'surprised', disgust: 'disgusted',
  hurt: 'pain', strain: 'effort', determined: 'focused', concentrated: 'focused', sleepy: 'tired', sneaky: 'focused:.8', proud: 'smug:.7',
  dead: 'asleep', sleep: 'asleep', unconscious: 'asleep', glücklich: 'happy', fröhlich: 'happy', lachend: 'laugh', lachen: 'laugh',
  traurig: 'sad', wütend: 'angry', böse: 'angry', ängstlich: 'scared', angst: 'scared', panisch: 'scared', überrascht: 'surprised',
  erschrocken: 'surprised', ekel: 'disgusted', angeekelt: 'disgusted', schmerz: 'pain', anstrengung: 'effort', müde: 'tired',
  konzentriert: 'focused', schläft: 'asleep', stolz: 'smug:.7', verwirrt: 'confused', ruhig: 'relaxed', neutral: 'neutral',
}; // prettier-ignore
export const MOODS = Object.keys(MOOD);

// `angry` oder `angry:.6` -> { name, k, units, on, off, lid, body }
export function moodOf(word, fail) {
  const [n, k = '1'] = word.toLowerCase().split(':'),
    [name, own = '1'] = (SAME[n] ?? n).split(':');
  if (!MOOD[name] || !(+k >= 0 && +k <= 1.6))
    fail(`mood "${word}"? ${MOODS.join(' ')}, with :K from 0 to 1.5`);
  const { on = 0.4, off = 0.6, lid = 1, body = [0, 0, 0], ...units } = MOOD[name];
  return { name, k: +k * +own, units, on, off, lid, body };
}

// Mundform je Laut: Kiefer, breit, rund, zu, Zähne
export const SOUND = {
  a: { jaw: 0.62, stretch: 0.1 },
  e: { jaw: 0.34, stretch: 0.45, teeth: 0.15 },
  i: { jaw: 0.18, stretch: 0.6, teeth: 0.2 },
  o: { jaw: 0.42, round: 0.7 },
  u: { jaw: 0.2, round: 1 },
  m: { jaw: 0, press: 0.7 },
  f: { jaw: 0.08, teeth: 0.4, press: 0.2 },
  s: { jaw: 0.1, stretch: 0.35, teeth: 0.25 },
  l: { jaw: 0.24, stretch: 0.15 },
  w: { jaw: 0.12, round: 0.8 },
};
// Aus geschriebenem Text eine Folge von Lauten mit Dauer. Es zählt der Klang im Groben, für jede Sprache in lateinischer Schrift
export function sounds(text) {
  const s = text
      .toLowerCase()
      .replace(/ä/g, 'e')
      .replace(/ö/g, 'o')
      .replace(/ü/g, 'u')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/sch|sh|ch/g, 's')
      .replace(/ph/g, 'f')
      .replace(/qu/g, 'kw')
      .replace(/oo/g, 'u')
      .replace(/ee|ie/g, 'i'),
    out = [];
  for (const c of s) {
    const last = out.at(-1),
      put = (q, len) => (last?.q === q ? (last.len += 0.4 * len) : out.push({ q, len }));
    if ('aeiou'.includes(c)) put(c, 1);
    else if (c === 'y') put('i', 0.8);
    else if ('mbp'.includes(c)) put('m', 0.7);
    else if ('fv'.includes(c)) put('f', 0.6);
    else if (c === 'w') put('w', 0.6);
    else if ('szcxjg'.includes(c)) put('s', 0.55);
    else if ('ltdnrkhq'.includes(c)) put('l', 0.45);
    else if (/[.,;:!?…-]/.test(c)) put('', 1.8);
    else if (/\s/.test(c)) put('', 0.25);
  }
  while (out.at(-1)?.q === '') out.pop();
  return out;
}
