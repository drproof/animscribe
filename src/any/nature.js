// Wie sich etwas bewegt: die Art (mechanisch, organisch, fließend) und der Charakter (schwer, locker, verspielt ...).
// Daraus folgen Ausholen, Nachschwingen, Verzögerung entlang einer Kette, Schritthöhe und Atmen.
import { clamp } from '../math.js';

const KIND = {
  // lag: s je Meter Kette, ant und over: Anteil des Weges, freq: Schwingung in Hz bei 1 m Größe, damp: wie schnell sie endet,
  // drag: Nachziehen durch Trägheit, most: größter Winkel dafür, wave: ständige Welle in Grad, idle: Atmen und kleine Regungen
  organic: { lag: 0.1, ant: 0.1, over: 0.05, freq: 1.9, damp: 0.42, drag: 0.5, most: 26, wave: 0, idle: 1 },
  mech: { lag: 0, ant: 0, over: 0.012, freq: 7, damp: 0.2, drag: 0, most: 0, wave: 0, idle: 0 },
  fluid: { lag: 0.24, ant: 0.06, over: 0.1, freq: 0.9, damp: 0.3, drag: 1, most: 60, wave: 7, idle: 1 },
};
const BASE = { pace: 1, bounce: 1, lift: 1, dip: 1, sway: 1, twitch: 0, tilt: 0, droop: 0 },
  // Faktoren auf die Werte oben, twitch, tilt und droop sind Winkel
  MOOD = {
    heavy: {
      pace: 0.7,
      ant: 1.6,
      over: 0.6,
      lag: 1.4,
      freq: 0.6,
      bounce: 0.7,
      lift: 0.65,
      dip: 2.4,
      sway: 1.7,
    },
    light: { pace: 1.3, ant: 0.7, lag: 0.7, freq: 1.5, bounce: 1.4, lift: 1.25, dip: 0.3, sway: 0.7 },
    loose: { over: 1.9, lag: 1.6, damp: 0.65, drag: 1.8, bounce: 1.3, sway: 1.3 },
    stiff: { over: 0.3, lag: 0.35, drag: 0.25, idle: 0.5, sway: 0.5, bounce: 0.6 },
    playful: { pace: 1.15, ant: 1.6, over: 2, bounce: 2.1, lift: 1.6, idle: 1.5, sway: 1.3, tilt: 7 },
    calm: { pace: 0.75, over: 0.6, ant: 0.7, idle: 0.8, bounce: 0.7 },
    nervous: { pace: 1.4, idle: 1.4, twitch: 5, over: 1.2, lift: 0.9 },
    tired: { pace: 0.6, lag: 1.6, lift: 0.5, idle: 1.3, bounce: 0.6, droop: 14, dip: 1.5 },
    sneaky: { pace: 0.5, lift: 1.25, bounce: 0.15, dip: 0.1, ant: 0.6, over: 0.4 },
    proud: { pace: 0.9, lift: 1.4, bounce: 1.2, droop: -8 },
    angry: { pace: 1.35, ant: 1.3, over: 1.3, dip: 1.6, freq: 1.3, droop: 5 },
  };
// Andere Wörter für dasselbe, auch deutsch
const SAME = {
  mechanical: 'mech',
  mechanisch: 'mech',
  robotic: 'mech',
  organisch: 'organic',
  liquid: 'fluid',
  fliessend: 'fluid',
  fließend: 'fluid',
  schwer: 'heavy',
  schwerfällig: 'heavy',
  clumsy: 'heavy',
  leicht: 'light',
  locker: 'loose',
  floppy: 'loose',
  relaxed: 'loose',
  steif: 'stiff',
  verspielt: 'playful',
  ruhig: 'calm',
  nervös: 'nervous',
  müde: 'tired',
  schleichend: 'sneaky',
  stolz: 'proud',
  wütend: 'angry',
};
export const KINDS = Object.keys(KIND),
  MOODS = Object.keys(MOOD);

// words: ['organic', 'heavy:.5', ...]. Der Zusatz :K sagt, wie stark
export function nature(words, fail) {
  const out = { ...KIND.organic, ...BASE, kind: 'organic' };
  const L = words.map(w => {
    const [n, k] = w.toLowerCase().split(':'),
      name = SAME[n] ?? n;
    if (!KIND[name] && !MOOD[name])
      fail(`nature "${n}"? kinds: ${KINDS.join(' ')}, characters: ${MOODS.join(' ')}`);
    return [name, k === undefined ? 1 : +k];
  });
  for (const [n] of L) if (KIND[n]) Object.assign(out, KIND[n], { kind: n });
  for (const [n, k] of L)
    for (const [q, v] of Object.entries(MOOD[n] ?? {}))
      if (/^(twitch|tilt|droop)$/.test(q)) out[q] += v * k;
      else out[q] *= Math.max(0, 1 + (v - 1) * k);
  // Eine Maschine wird durch Charakter langsamer oder schneller, aber sie atmet und wippt nicht
  if (out.kind === 'mech') Object.assign(out, { tilt: 0, twitch: 0, sway: 0, bounce: 0 });
  out.damp = clamp(out.damp, 0.08, 1);
  out.words = L.map(([n]) => n);
  return out;
}
