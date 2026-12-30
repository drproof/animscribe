// Wissen ueber Koerper: Masse, Gelenkgrenzen, Fussfolgen und bevorzugte Einstellungen je Koerperart.
// Eigene, gerundete Festlegungen aus allgemeiner Anatomie und der Aehnlichkeitsregel fuer Gangarten (Froude-Zahl), keine Messreihen und keine Bewegungsdaten.
// Landmarken bei Widerristhoehe 1; tip = Spitze der Zehe bzw. des Hufs
export const SPECIES = {
  dog: {
    h: 0.6,
    hips: [0, 0.86, -0.4],
    spine: [0, 0.88, -0.24],
    spine1: [0, 0.885, -0.05],
    spine2: [0, 0.87, 0.14],
    neck: [0, 0.86, 0.36],
    neck1: [0, 0.935, 0.465],
    head: [0, 1.01, 0.57],
    clav: [0.06, 0.9, 0.24],
    arm: [0.108, 0.65, 0.345],
    elbow: [0.122, 0.5, 0.205],
    hand: [0.112, 0.215, 0.235],
    paw: [0.108, 0.045, 0.27],
    ptip: [0.108, 0.026, 0.36],
    leg: [0.105, 0.8, -0.44],
    knee: [0.135, 0.52, -0.33],
    foot: [0.115, 0.255, -0.565],
    toe: [0.112, 0.045, -0.51],
    ttip: [0.112, 0.026, -0.42],
    tail: [
      [0, 0.87, -0.55],
      [0, 0.8, -0.67],
      [0, 0.7, -0.76],
      [0, 0.6, -0.82],
      [0, 0.52, -0.86],
    ],
  },
  cat: {
    h: 0.26,
    hips: [0, 0.86, -0.5],
    spine: [0, 0.885, -0.33],
    spine1: [0, 0.885, -0.12],
    spine2: [0, 0.85, 0.1],
    neck: [0, 0.815, 0.33],
    neck1: [0, 0.845, 0.43],
    head: [0, 0.885, 0.535],
    clav: [0.065, 0.89, 0.2],
    arm: [0.115, 0.6, 0.315],
    elbow: [0.13, 0.425, 0.17],
    hand: [0.118, 0.155, 0.215],
    paw: [0.112, 0.05, 0.25],
    ptip: [0.112, 0.026, 0.335],
    leg: [0.115, 0.74, -0.53],
    knee: [0.155, 0.44, -0.385],
    foot: [0.128, 0.2, -0.64],
    toe: [0.125, 0.05, -0.565],
    ttip: [0.125, 0.026, -0.475],
    tail: [
      [0, 0.85, -0.68],
      [0, 0.8, -0.87],
      [0, 0.68, -1.03],
      [0, 0.58, -1.19],
      [0, 0.56, -1.37],
    ],
  },
  horse: {
    h: 1.55,
    hips: [0, 0.86, -0.4],
    spine: [0, 0.87, -0.22],
    spine1: [0, 0.87, -0.02],
    spine2: [0, 0.86, 0.16],
    neck: [0, 0.86, 0.36],
    neck1: [0, 1.04, 0.54],
    head: [0, 1.25, 0.69],
    clav: [0.06, 0.92, 0.24],
    arm: [0.12, 0.65, 0.385],
    elbow: [0.14, 0.55, 0.255],
    hand: [0.125, 0.315, 0.295],
    paw: [0.12, 0.125, 0.3],
    ptip: [0.12, 0.022, 0.37],
    leg: [0.125, 0.75, -0.44],
    knee: [0.16, 0.56, -0.31],
    foot: [0.13, 0.345, -0.5],
    toe: [0.125, 0.13, -0.475],
    ttip: [0.125, 0.022, -0.4],
    tail: [
      [0, 0.92, -0.6],
      [0, 0.84, -0.69],
      [0, 0.7, -0.73],
      [0, 0.54, -0.735],
      [0, 0.38, -0.73],
    ],
  },
  bear: {
    h: 1.1,
    hips: [0, 0.8, -0.42],
    spine: [0, 0.84, -0.24],
    spine1: [0, 0.87, -0.05],
    spine2: [0, 0.87, 0.14],
    neck: [0, 0.82, 0.36],
    neck1: [0, 0.85, 0.47],
    head: [0, 0.89, 0.6],
    clav: [0.08, 0.88, 0.24],
    arm: [0.145, 0.62, 0.33],
    elbow: [0.17, 0.43, 0.19],
    hand: [0.155, 0.125, 0.265],
    paw: [0.15, 0.05, 0.305],
    ptip: [0.15, 0.032, 0.42],
    leg: [0.13, 0.7, -0.44],
    knee: [0.18, 0.43, -0.3],
    foot: [0.155, 0.135, -0.49],
    toe: [0.145, 0.05, -0.37],
    ttip: [0.145, 0.032, -0.265],
    tail: [
      [0, 0.8, -0.55],
      [0, 0.76, -0.61],
      [0, 0.71, -0.645],
    ],
  },
  dragon: {
    h: 2,
    wings: 1,
    wing: [0.1, 0.985, 0.17],
    hips: [0, 0.8, -0.44],
    spine: [0, 0.83, -0.25],
    spine1: [0, 0.85, -0.04],
    spine2: [0, 0.86, 0.16],
    neck: [0, 0.9, 0.37],
    neck1: [0, 1.04, 0.54],
    neck2: [0, 1.22, 0.66],
    neck3: [0, 1.41, 0.77],
    head: [0, 1.55, 0.91],
    clav: [0.08, 0.9, 0.25],
    arm: [0.15, 0.62, 0.34],
    elbow: [0.18, 0.45, 0.17],
    hand: [0.175, 0.19, 0.22],
    paw: [0.175, 0.055, 0.27],
    ptip: [0.175, 0.03, 0.4],
    leg: [0.14, 0.72, -0.46],
    knee: [0.18, 0.47, -0.29],
    foot: [0.17, 0.23, -0.55],
    toe: [0.17, 0.055, -0.48],
    ttip: [0.17, 0.03, -0.345],
    tail: [
      [0, 0.8, -0.62],
      [0, 0.74, -0.84],
      [0, 0.66, -1.07],
      [0, 0.58, -1.31],
      [0, 0.51, -1.55],
      [0, 0.46, -1.79],
      [0, 0.43, -2.03],
      [0, 0.42, -2.26],
      [0, 0.43, -2.48],
    ],
  },
};
// Abweichungen von den gemeinsamen Grenzen in beast.js: wie weit eine Art ihren Rumpf und ihre Beine wirklich biegt, in Grad ab Ruhestellung
const all = (a, ...n) => Object.fromEntries(n.map(x => [x, a]));
export const LIMITS = {
  dragon: {
    ...all(
      [
        [-65, 105],
        [-12, 12],
        [-30, 30],
      ],
      'elbow',
    ),
    ...all(
      [
        [-75, 95],
        [-12, 12],
        [-30, 30],
      ],
      'knee',
    ),
    arm: [
      [-100, 95],
      [-30, 55],
      [-60, 60],
    ],
    hand: [
      [-145, 60],
      [-30, 30],
      [-60, 60],
    ],
    foot: [
      [-90, 95],
      [-25, 25],
      [-35, 35],
    ],
    ...all(
      [
        [-18, 22],
        [-16, 16],
        [-10, 10],
      ],
      'spine',
      'spine1',
      'spine2',
    ),
    ...all(
      [
        [-45, 50],
        [-28, 28],
        [-35, 35],
      ],
      'neck',
      'neck1',
      'neck2',
      'neck3',
    ),
    ...all(
      [
        [-28, 28],
        [-12, 12],
        [-28, 28],
      ],
      'tail1',
      'tail2',
      'tail3',
      'tail4',
      'tail5',
      'tail6',
      'tail7',
      'tail8',
    ),
  },
  dog: {
    arm: [
      [-70, 90],
      [-36, 40],
      [-45, 45],
    ],
    hand: [
      [-130, 45],
      [-25, 25],
      [-40, 40],
    ],
    ...all(
      [
        [-75, 100],
        [-12, 12],
        [-30, 30],
      ],
      'elbow',
      'knee',
    ),
    ...all(
      [
        [-18, 26],
        [-16, 16],
        [-13, 13],
      ],
      'spine',
      'spine1',
      'spine2',
    ),
  },
  bear: {
    ...all(
      [
        [-75, 100],
        [-12, 12],
        [-30, 30],
      ],
      'elbow',
      'knee',
    ),
    ...all(
      [
        [-14, 22],
        [-14, 14],
        [-10, 10],
      ],
      'spine',
      'spine1',
      'spine2',
    ),
    arm: [
      [-75, 95],
      [-30, 60],
      [-60, 60],
    ],
    hand: [
      [-130, 60],
      [-30, 30],
      [-65, 65],
    ],
    leg: [
      [-65, 85],
      [-25, 55],
      [-60, 60],
    ],
  }, // Baeren sitzen und liegen mit ausgestellten Hinterbeinen
  cat: {
    ...all(
      [
        [-75, 100],
        [-12, 12],
        [-30, 30],
      ],
      'elbow',
      'knee',
    ),
    ...all(
      [
        [-25, 35],
        [-25, 25],
        [-18, 18],
      ],
      'spine',
      'spine1',
      'spine2',
    ),
    arm: [
      [-70, 95],
      [-36, 55],
      [-65, 65],
    ],
    hand: [
      [-130, 60],
      [-30, 30],
      [-65, 65],
    ],
  }, // Katzen und Baeren drehen den Unterarm weit ein und aus
  horse: {
    ...all(
      [
        [-65, 100],
        [-15, 15],
        [-30, 30],
      ],
      'elbow',
      'knee',
    ),
    ...all(
      [
        [-6, 8],
        [-7, 7],
        [-5, 5],
      ],
      'spine',
      'spine1',
      'spine2',
    ),
    arm: [
      [-47, 62],
      [-26, 32],
      [-18, 18],
    ],
    hand: [
      [-155, 30],
      [-18, 18],
      [-15, 15],
    ],
    leg: [
      [-45, 70],
      [-20, 25],
      [-25, 25],
    ],
    foot: [
      [-88, 112],
      [-18, 18],
      [-15, 15],
    ],
  },
};
// Anteil am Koerpergewicht, Beinteile je Seite
export const BMASS = {
  hips: 0.15,
  spine: 0.13,
  spine1: 0.15,
  spine2: 0.19,
  neck: 0.05,
  neck1: 0.04,
  head: 0.06,
  arm: 0.025,
  elbow: 0.012,
  hand: 0.004,
  paw: 0.002,
  leg: 0.045,
  knee: 0.015,
  foot: 0.005,
  toe: 0.002,
  neck2: 0.03,
  neck3: 0.02,
  tail1: 0.03,
  tail2: 0.025,
  tail3: 0.02,
  tail4: 0.015,
  tail5: 0.01,
  tail6: 0.006,
  wing: 0.012,
  wing1: 0.008,
  fin1: 0.002,
  fin2: 0.002,
  fin3: 0.002,
};
// Gangarten der Vierbeiner: ph = Aufsetzen hinten l/r, vorn l/r als Anteil am Schritt, duty = Bodenanteil, fr = Tempo als Froude-Zahl, reach = Schrittweite in Beinlaengen, fold = Einrollen in der Luft
export const GAITS = {
  walk: { ph: [0, 0.5, 0.23, 0.73], duty: 0.64, fr: 0.22, reach: 0.92, lift: 0.1, fold: 34 },
  trot: { ph: [0, 0.5, 0.5, 0], duty: 0.43, fr: 0.95, reach: 0.88, lift: 0.11, fold: 55 },
  canter: { ph: [0, 0.3, 0.3, 0.55], duty: 0.37, fr: 1.8, reach: 0.95, lift: 0.13, fold: 60 },
  gallop: {
    ph: [0, 0.1, 0.52, 0.42],
    duty: 0.22,
    fr: 9,
    reach: 1,
    lift: 0.15,
    fold: 62,
    hoof: {
      ph: [0, 0.12, 0.37, 0.51],
      duty: 0.26,
      fr: 5.6,
      reach: 1.1,
      fold: 74,
      whip: 0.4,
      off: [50, 45],
      fore: [0.13, 0.08],
      sink: 0.09,
      hindFold: 0.5,
      hindLift: 0.64,
    },
  }, // Hund und Katze kreisfoermig, Huftiere quer
};
export const COLS = {
  dragon: { fur: '#6f2f2b', belly: '#c79a63', dark: '#2a1c1c', wing: '#a4503c' },
  dog: { fur: '#b98a5a', belly: '#e6d3b4', dark: '#4a3527' },
  bear: { fur: '#5f3f28', belly: '#4d3220', dark: '#2a1c14' },
  cat: { fur: '#8d8f98', belly: '#e9e7e2', dark: '#4b4d57' },
  horse: { fur: '#8a5533', belly: '#7c4a2b', dark: '#2c211c' },
};

// Gelernte Vorlieben: Urteile aus dem Variantenvergleich. body.bewegung -> Einstellungen, die ohne eigene Angabe gelten.
// Jeder Eintrag nennt in `aus`, aus welchem Vergleich er stammt. Leer heisst: noch kein Urteil.
export const PREFER = {
  'cat.swipe': {
    opt: { taps: 2 },
  },
  'bear.shake': {
    opt: { power: 0.9 },
  },
  'dragon.eat': { opt: { sway: 0.5 }, },
  'human.strike.kick': {
    opt: {},
  },
  'dog.shake': {
    opt: { power: 1.7 },
  },
  'horse.eat': { opt: {}, },
  'horse.lie': {
    opt: {},
  },
  'cat.sit': { opt: {}, },
  'human.leap': {
    opt: { height: 0.2 },
  },
  'bear.gallop': { opt: { stretch: 0.4 }, },
  'dragon.fly': {
    opt: { flap: 1.25, bounce: 1.2, sway: 1.4 },
  },
  'dragon.walk': {
    opt: { sway: 1.5, bounce: 1.5, lift: 1.2, head: -8 },
  },
  'dragon.roar': {
    opt: { power: 1.15, sway: 1.6 },
  },
  'dragon.jump': {
    opt: { rise: 0.3, reach: 2 },
  },
  'horse.gallop': {
    opt: { bounce: 1.2, head: 14 },
  },
  'bear.swipe': {
    opt: { high: true, power: 1.2 },
  },
  'bear.rear': {
    opt: {},
  },
  'dragon.death': {
    opt: {},
  },
  'dragon.takeoff': {
    opt: {},
  },
  'bear.walk': {
    opt: { sway: 1.6, bounce: 1.4, head: -14 },
  },
  'wolf.walk': {
    opt: { head: -22, sway: 1.3, bounce: 0.7 },
  },
  'dog.howl': { opt: { power: 1.2, sway: 1.8 }, },
  'hunched.run': {
    opt: { arms: 0.6, bounce: 0.7, lean: 10 },
  },
  'human.strike.thrust': {
    opt: { power: 1.35, step: 1.3 },
  },
  'biped.march': {
    opt: { weight: 1.7 },
  },
  'human.look': {
    opt: { look: 1.6, shift: 1.3, breath: 1.3 },
  },
  'human.stun': {
    opt: { stagger: 1, drag: 1, uneven: 0.5 },
  },
  'human.walk': {
    opt: { upper: 1 },
  },
  'human.walk.styled': {
    opt: { upper: 0 },
  },
  'human.run': { opt: { upper: 0 }, },
  'bear.turn': {
    opt: {},
  },
  'human.idle': {
    opt: { upper: 0.5 },
  },
  'dog.gallop': {
    opt: { stretch: 1.12, bounce: 1.3 },
  },
  'dog.jump': {
    opt: { rise: 0.52, reach: 3.8 },
  },
  'horse.walk': {
    opt: { head: 8, bounce: 1.5 },
  },
  'horse.rear': {
    opt: { power: 0.7 },
  },
  'horse.jump': {
    opt: { rise: 0.45, reach: 2.6 },
  },
  'cat.walk': {
    opt: { head: -14, sway: 1.5, lift: 0.8 },
  },
  'cat.gallop': {
    opt: { stretch: 1.2, bounce: 1.3 },
  },
  'cat.jump': {
    opt: { rise: 0.54, reach: 2.9 },
  },
  'cat.eat': {
    opt: {},
  },
  'dragon.swipe': {
    opt: { high: true },
  },
  'dragon.gallop': {
    opt: { bounce: 1.5, sway: 1.4 },
  },
  'dragon.rear': {
    opt: { power: 1.3, jaw: 34 },
  },
  'hunched.jump': { opt: { height: 0.3 }, },
  'human.sneak': {
    opt: { lift: 5, sway: 1.8 },
  },
  'human.strafe': {
    opt: {},
  },
  'human.walk.back': {
    opt: {},
  },
  'human.strike.slash': {
    opt: { power: 1.45, step: 1.4 },
  },
  'hunched.strike.slash': {
    opt: { power: 1.35, step: 1.3 },
  },
  'human.strike.overhead': {
    opt: { power: 1.4, step: 1.3 },
  },
  'human.dodge.back': {
    opt: { reach: 0.9 },
  },
  'human.cast': {
    opt: { power: 0.5 },
  },
  'human.block': { opt: { power: 0.4 }, },
};
export const prefer = (body, kind) => PREFER[body + '.' + kind]?.opt ?? {};
// Alle Vorlieben, die auf einen Clip passen; spaeter genannte Koerper und genauere Bewegungen gewinnen
export const preferAll = (bodies, kinds) =>
  Object.assign({}, ...bodies.flatMap(b => kinds.map(k => prefer(b, k))));
