// Gleichgewicht: auf einer Linie gehen, stolpern und sich fangen, Seitschritte.
// Alles eigene Schlüsselposen und Regeln, keine aufgenommenen Bewegungsdaten.
import { clamp } from './math.js';

const TAU = 2 * Math.PI;

// Gang auf einer Linie: ein Fuß vor den anderen, der freie Fuß geht außen herum, die Arme sind die Balancierstange.
// k: wie sehr die Figur um ihr Gleichgewicht kämpft (0 = sicher, 1 = üblich, 2 = kurz vor dem Fallen)
export function onLine(gait, k, lr, apart = 0) {
  const { pose } = gait,
    calm = 0.35 + 0.65 * Math.min(1, k),
    wide = [1, 0.55, 1.3, 0.75];
  return {
    ...gait,
    pose: (u, i = 0) => {
      const g = pose(u, i),
        A = { ...g.angles },
        turn = (n, f, a, t) => {
          A[n] = (A[n] ?? [0, 0, 0]).map((v, j) => v + [f, a, t][j]);
        },
        size = k * wide[i % 4],
        next = k * wide[(i + 1) % 4],
        amp = size + (next - size) * u * u * (3 - 2 * u),
        tilt = amp * (0.75 * Math.sin(TAU * (u + 0.08)) + 0.35 * Math.sin(TAU * (2 * u + 0.3))),
        late = amp * (0.75 * Math.sin(TAU * (u + 0.03)) + 0.35 * Math.sin(TAU * (2 * u + 0.2))),
        feet = {};
      for (const c of 'lr') {
        const out = c === 'l' ? 1 : -1,
          v = (u + (c === 'l' ? 0 : 0.5)) % 1,
          swing = clamp((v - 0.63) / 0.35, 0, 1),
          arc = Math.sin(Math.PI * swing) ** 2,
          f = g.feet[c];
        feet[c] = { ...f, p: [f.p[0] + out * (apart + 0.105 * lr * arc), f.p[1] + 0.02 * lr * arc, f.p[2]] };
        // Der Arm auf der Seite, zu der es kippt, geht hoch
        A['arm.' + c] = [6 + 5 * late * out, 74 - 8 * (1 - calm) + 13 * tilt * out, 0];
        A['elbow.' + c] = [14 + 6 * Math.abs(late), 0, 0];
        A['hand.' + c] = [-6 * late * out, -8, 0];
        turn('clav.' + c, 0, 4 + 2 * tilt * out, 0);
      }
      for (const n of ['spine', 'spine1', 'spine2']) turn(n, 0.6, -1.7 * tilt, 0.8 * late);
      turn('hips', 0, 1.6 * tilt, 0);
      turn('neck', 6, 1.6 * tilt, 0);
      turn('head', 11, 2.4 * tilt, 0);
      return { ...g, angles: A, feet, hipX: (g.hipX ?? 0) * 0.55 + 0.012 * lr * tilt };
    },
  };
}

// Stolpern und sich fangen. Liefert Schlüsselposen [Zeit, Haltung] für den Spieler in acts.js; `right` spiegelt der Aufrufer.
export function stumbleKeys(word, T, d, back, step, line) {
  const at = x => x * T;
  // Auf der Linie: Füße voreinander, Arme ausgestreckt
  const L = line ? [0.15, 0, 0, -0.095] : [0, 0, 0, 0],
    R = line ? [-0.13, 0, 0, 0.095] : [0, 0, 0, 0],
    poise = line
      ? { ar: [6, 72, 0], al: [6, 72, 0], er: [14, 0, 0], el: [14, 0, 0], neck: [5, 0, 0], head: [11, 0, 0] }
      : {},
    raise = ([f, a, t]) => [f, line ? Math.max(a, 66) : a, t];
  if (word === 'left')
    // Gewicht kippt zur Seite, die Arme rudern, der Fuß rettet mit einem Ausfallschritt
    return {
      caught: at(0.47),
      keys: [
        [0, { ...poise, fl: L, fr: R }],
        [
          at(0.1),
          {
            hx: 0.02,
            hips: [1, 2, 0],
            torso: [3, 5, 0],
            head: [5, -2, 0],
            ar: raise([4, 34, 4]),
            al: raise([6, 24, 4]),
          },
        ],
        [
          at(0.2),
          {
            hx: 0.055,
            hy: -0.012,
            hips: [2, -3, 0],
            torso: [2, 9, 4],
            neck: [0, -3, 0],
            head: [6, -5, -4],
            ar: [-14, 62, 0],
            er: [34, 0, 0],
            al: [40, 74, 0],
            el: [22, 0, 0],
            cr: [0, 6, 0],
            cl: [0, 10, 0],
            gr: 0.1,
            gl: 0.1,
          },
        ],
        [
          at(0.3),
          {
            hx: 0.13 * d + 0.03,
            hy: -0.03,
            hips: [3, -7, -4],
            torso: [5, -8, -6],
            neck: [-2, 5, 2],
            head: [2, 9, 4],
            ar: [38, 112, 0],
            er: [30, 0, 0],
            al: [-24, 58, 0],
            el: [30, 0, 0],
            cr: [0, 16, 0],
          },
        ],
        [
          at(0.4),
          {
            hx: 0.42 * d,
            hy: -0.055,
            hips: [4, -9, -4],
            torso: [10, -12, -6],
            neck: [-3, 6, 2],
            head: [-2, 10, 4],
            ar: [62, 96, 0],
            er: [18, 0, 0],
            al: [10, 84, 0],
            el: [14, 0, 0],
            cl: [0, 12, 0],
          },
        ],
        [
          at(0.49),
          {
            hx: 0.66 * d,
            hy: -0.13,
            hips: [8, -6, 0],
            torso: [19, -9, 0],
            neck: [-6, 4, 0],
            head: [-8, 7, 0],
            ar: [22, 72, 0],
            er: [30, 0, 0],
            al: [44, 62, 0],
            el: [34, 0, 0],
          },
        ],
        [
          at(0.58),
          {
            hx: 0.7 * d,
            hy: -0.15,
            hips: [9, -4, 0],
            torso: [21, -5, 0],
            head: [-8, 4, 0],
            ar: [2, 58, 0],
            al: [26, 48, 4],
            er: [38, 0, 0],
            el: [40, 0, 0],
            cr: [0, 4, 0],
            cl: [0, 4, 0],
          },
        ],
        [
          at(0.72),
          {
            hx: (back ? 0.46 : 0.78) * d,
            hy: -0.065,
            hips: [4, 1, 0],
            torso: [9, 2, 0],
            neck: [-2, 0, 0],
            head: [0, -1, 0],
            ar: [16, 40, 4],
            al: [16, 36, 4],
            er: [30, 0, 0],
            el: [30, 0, 0],
          },
        ],
        [
          at(0.88),
          {
            hx: back ? 0.04 * d : 0.97 * d,
            hy: -0.02,
            hips: [2, 0, 0],
            torso: [2, 0, 0],
            head: [0, 0, 0],
            ar: back ? raise([4, 18, 8]) : [4, 18, 8],
            al: back ? raise([4, 18, 8]) : [4, 18, 8],
            er: [20, 0, 0],
            el: [20, 0, 0],
          },
        ],
        [
          T,
          {
            all: true,
            hx: back ? 0 : d,
            ...(back ? { ...poise, fl: L, fr: R } : { fl: [0, 0, 0, d], fr: [0, 0, 0, d] }),
          },
        ],
        ...step('fl', at(0.25), at(0.46), L, [0.05, 0, 0, d], 0.075),
        [at(0.36), { fr: R }],
        [at(0.5), { fr: [R[0], 0, -16, R[3]] }],
        ...(back
          ? [[at(0.62), { fr: R }], ...step('fl', at(0.66), at(0.88), [0.05, 0, 0, d], L, 0.06)]
          : step('fr', at(0.66), at(0.88), [R[0], 0, -16, R[3]], [0, 0, 0, d], 0.06)),
      ],
    };
  const f = word === 'back' ? -1 : 1;
  if (f > 0)
    // Der Fuß bleibt hängen, der Oberkörper kippt vor, schnelle Schritte holen das Gewicht wieder ein
    return {
      caught: at(0.56),
      keys: [
        [0, {}],
        [
          at(0.1),
          { hx: 0.045, hz: 0.05 * d, hips: [2, 0, 4], torso: [3, 0, -4], ar: [-10, 12, 8], al: [14, 12, 8] },
        ],
        [
          at(0.2),
          {
            hx: 0.03,
            hy: -0.03,
            hz: 0.19 * d,
            hips: [9, 0, 8],
            torso: [24, 0, -6],
            neck: [-8, 0, 0],
            head: [-14, 0, 0],
            ar: [30, 40, 0],
            er: [40, 0, 0],
            al: [34, 44, 0],
            el: [36, 0, 0],
            gr: 0.1,
            gl: 0.1,
          },
        ],
        [
          at(0.33),
          {
            hx: 0,
            hy: -0.085,
            hz: 0.42 * d,
            hips: [15, 0, -6],
            torso: [36, 0, 8],
            neck: [-12, 0, 0],
            head: [-20, 0, 0],
            ar: [70, 44, 0],
            er: [34, 0, 0],
            al: [22, 58, 0],
            el: [26, 0, 0],
          },
        ],
        [
          at(0.47),
          {
            hy: -0.1,
            hz: 0.72 * d,
            hips: [13, 0, 7],
            torso: [31, 0, -7],
            ar: [18, 56, 0],
            er: [28, 0, 0],
            al: [66, 40, 0],
            el: [40, 0, 0],
          },
        ],
        [
          at(0.6),
          {
            hy: -0.1,
            hz: 0.93 * d,
            hips: [8, 0, -4],
            torso: [18, 0, 5],
            neck: [-6, 0, 0],
            head: [-9, 0, 0],
            ar: [34, 38, 4],
            er: [44, 0, 0],
            al: [16, 42, 4],
            el: [38, 0, 0],
          },
        ],
        [
          at(0.76),
          {
            hy: -0.04,
            hz: 0.99 * d,
            hips: [2, 0, 0],
            torso: [4, 0, 0],
            neck: [-1, 0, 0],
            head: [0, 0, 0],
            ar: [6, 24, 8],
            er: [26, 0, 0],
            al: [6, 24, 8],
            el: [26, 0, 0],
          },
        ],
        [T, { all: true, hz: d, fl: [d, 0, 0, 0], fr: [d, 0, 0, 0] }],
        ...step('fr', at(0.06), at(0.16), [0, 0, 0, 0], [0.1 * d, 0.035, -34, 0], 0.02),
        [at(0.21), { fr: [0.12 * d, 0.05, -40, 0] }],
        ...step('fr', at(0.21), at(0.36), [0.12 * d, 0.05, -40, 0], [0.62 * d, 0, 0, 0], 0.07),
        [at(0.2), { fl: [0, 0, 0, 0] }],
        [at(0.32), { fl: [0, 0, -34, 0] }],
        ...step('fl', at(0.34), at(0.5), [0, 0, -34, 0], [1.12 * d, 0, 0, 0.02], 0.085),
        [at(0.5), { fr: [0.62 * d, 0, -14, 0] }],
        ...step('fr', at(0.6), at(0.76), [0.62 * d, 0, -14, 0], [d, 0, 0, 0], 0.05),
        ...step('fl', at(0.8), at(0.95), [1.12 * d, 0, 0, 0.02], [d, 0, 0, 0], 0.03),
      ],
    };
  // Nach hinten: die Hüfte sackt zurück, Rumpf und Arme gehen als Gegengewicht vor, zwei schnelle Schritte
  return {
    caught: at(0.55),
    keys: [
      [0, {}],
      [
        at(0.13),
        {
          hx: 0.03,
          hz: -0.13 * d,
          hips: [-4, 0, 0],
          torso: [-5, 0, 0],
          neck: [4, 0, 0],
          head: [4, 0, 0],
          ar: [24, 30, 0],
          al: [28, 32, 0],
          er: [24, 0, 0],
          el: [24, 0, 0],
          fl: [0, 0, 7, 0],
        },
      ],
      [
        at(0.28),
        {
          hx: 0.01,
          hy: -0.06,
          hz: -0.45 * d,
          hips: [2, 0, -5],
          torso: [20, 0, 4],
          neck: [-3, 0, 0],
          head: [-4, 0, 0],
          ar: [82, 42, 0],
          al: [58, 58, 0],
          er: [14, 0, 0],
          el: [18, 0, 0],
          gr: 0.1,
          gl: 0.1,
        },
      ],
      [
        at(0.42),
        {
          hx: 0,
          hy: -0.09,
          hz: -0.78 * d,
          hips: [6, 0, 5],
          torso: [26, 0, -4],
          neck: [-6, 0, 0],
          head: [-9, 0, 0],
          ar: [48, 66, 0],
          al: [84, 40, 0],
          er: [22, 0, 0],
          el: [16, 0, 0],
        },
      ],
      [
        at(0.57),
        {
          hy: -0.12,
          hz: -0.96 * d,
          hips: [9, 0, 2],
          torso: [26, 0, 0],
          neck: [-7, 0, 0],
          head: [-11, 0, 0],
          ar: [40, 42, 4],
          al: [44, 40, 4],
          er: [36, 0, 0],
          el: [36, 0, 0],
        },
      ],
      [
        at(0.76),
        {
          hy: -0.045,
          hz: -d,
          hips: [3, 0, 0],
          torso: [8, 0, 0],
          neck: [-2, 0, 0],
          head: [-1, 0, 0],
          ar: [10, 24, 6],
          al: [10, 24, 6],
          er: [28, 0, 0],
          el: [28, 0, 0],
        },
      ],
      [T, { all: true, hz: -d, fl: [-d, 0, 0, 0], fr: [-d, 0, 0, 0] }],
      ...step('fr', at(0.1), at(0.28), [0, 0, 0, 0], [-0.72 * d, 0, -16, -0.02], 0.07),
      ...step('fl', at(0.3), at(0.47), [0, 0, 7, 0], [-1.22 * d, 0, -14, 0.03], 0.08),
      [at(0.4), { fr: [-0.72 * d, 0, 0, -0.02] }],
      [at(0.56), { fl: [-1.22 * d, 0, -9, 0.03] }],
      [at(0.7), { fl: [-1.22 * d, 0, 0, 0.03] }],
      ...step('fr', at(0.6), at(0.76), [-0.72 * d, 0, 0, -0.02], [-d, 0, 0, 0], 0.045),
      ...step('fl', at(0.8), at(0.95), [-1.22 * d, 0, 0, 0.03], [-d, 0, 0, 0], 0.03),
    ],
  };
}

// Ruhige Schritte zur Seite: ein Fuß öffnet, der andere schließt
export function sideKeys(T, d, steps, step) {
  const keys = [[0, {}]],
    D = T / steps,
    each = d / steps;
  for (let i = 0; i < steps; i++) {
    const t = u => (i + u) * D,
      x = i * each,
      last = i === steps - 1;
    keys.push(
      [
        t(0.14),
        { hx: x - 0.045, hy: -0.018, hips: [2, 2, 0], torso: [4, -2, 0], ar: [2, 13, 8], al: [2, 11, 8] },
      ],
      [
        t(0.46),
        {
          hx: x + 0.5 * each,
          hy: -0.035,
          hips: [2, -2, 0],
          torso: [5, 2, 0],
          neck: [-1, -1, 0],
          head: [0, 0, 3],
          ar: [4, 17, 8],
          al: [0, 17, 8],
          er: [20, 0, 0],
          el: [20, 0, 0],
        },
      ],
      [
        t(0.7),
        {
          hx: x + each + 0.028,
          hy: -0.016,
          hips: [1, -2, 0],
          torso: [3, 1.5, 0],
          ar: [3, 11, 8],
          al: [2, 13, 8],
        },
      ],
      ...step('fl', t(0.16), t(0.48), [0, 0, 0, x], [0, 0, 0, x + each], 0.045),
      [t(0.4), { fr: [0, 0, 0, x] }],
      [t(0.56), { fr: [0, 0, -14, x] }],
      ...step('fr', t(0.56), t(0.9), [0, 0, -14, x], [0, 0, 0, x + each], 0.035),
    );
    if (last) keys.push([T, { all: true, hx: d, fl: [0, 0, 0, d], fr: [0, 0, 0, d] }]);
  }
  return keys;
}
