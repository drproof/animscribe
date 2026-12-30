// Zusätzliche Gelenkbewegung aus den vorhandenen periodischen Gangkurven.
// Alle Winkel in Grad. Keine Abhängigkeit von Bildrate oder Abspielreihenfolge.
import { clamp } from './math.js';

const bounded = (x, max) => max * Math.tanh(x / max);

export function armSwing(A, side, flex, elbow, phase, period, amplitude, running, out) {
  // Das Schlüsselbein bewegt den Schulterpunkt nach vorn, bevor der Arm
  // seinen Umkehrpunkt erreicht. Die Hand folgt Unterarm und Ellenbogen.
  const lag = Math.min(0.09, 0.065 / period);
  const swing = flex(phase) - flex.mean;
  const reach = flex(phase + lag * 0.45) - flex.mean;
  const trail = flex(phase - lag) - flex(phase);
  const bend = elbow(phase - lag) - elbow(phase);
  const drive = amplitude * bounded(reach * 0.34, 6);
  const lift = amplitude * bounded((elbow(phase) - elbow.mean) * 0.12 + swing * 0.05, 2.7);

  const clavicle = A['clav.' + side];
  clavicle[1] += lift;
  clavicle[2] += drive;
  const arm = A['arm.' + side];
  // Beim Vorschwingen führt der Unterarm etwas zur Körpermitte. Der
  // ausdrücklich eingestellte Abstand (out) bleibt davon unabhängig.
  const forward = clamp((swing + 3) / 12, 0, 1);
  const inward = running ? 0 : bounded(Math.max(0, arm[1] - out - 8), 6);
  arm[1] -= lift * 0.75 + amplitude * inward * (0.4 + 0.55 * forward);
  arm[2] += amplitude * (bounded(swing * 0.36, 7) + forward * (running ? 4 : 9)) - drive;
  const forearm = A['elbow.' + side];
  forearm[0] += amplitude * bounded(bend * 0.28, 3);
  forearm[2] += amplitude * bounded((swing + trail) * 0.5, 9);
  const hand = A['hand.' + side];
  hand[0] += amplitude * bounded((trail + bend) * (running ? 0.42 : 0.85), 8);
  hand[1] += amplitude * bounded((swing + trail) * 0.25, 4);
  hand[2] += amplitude * bounded(trail * 0.6, 5);
}

export function trunk(A, curves, u, period, strength, options, running) {
  // Die Schulterlinie enthält bereits die Bewegung beider Schlüsselbeine.
  // Deren Anteil am gemessenen Drehwinkel nicht ein zweites Mal auftragen.
  const yaw = (A['clav.l'][2] - A['clav.r'][2]) * 0.34;
  const roll = (A['clav.r'][1] - A['clav.l'][1]) * 0.34;
  const [pitch, list, twist] = A.spine;
  const lag = Math.min(0.06, 0.035 / period);
  const wave = bounded(curves.pel_yaw(u) - curves.pel_yaw(u - lag), 4) * strength * 0.35;

  // Die Lende folgt dem Becken. Der Brustkorb übernimmt mehr Gegenrotation.
  // Die drei Beiträge summieren sich wieder zum Zielwinkel.
  const bend = strength * pitch * 0.3;
  // Gegenneigung über dem Standbein dämpft das seitliche Pendeln des Kopfes.
  const balance = bounded(curves.hipX(u) * options.sway * (running ? 210 : 78), 2.8);
  const lean = strength * (list * 0.55 - balance);
  const turn = strength * twist * 0.48 + wave;
  A.spine = [pitch - bend, list - lean, twist - turn];
  A.spine1 = [pitch, list + roll * 0.4, twist + yaw * 0.4];
  A.spine2 = [pitch + bend, list + lean + roll * 0.6, twist + turn + yaw * 0.6];

  // Auf der Innenseite der Rumpfbeugung braucht der Oberarm Platz an den Rippen.
  // Den Ausgleich weich einblenden und den freien Arm unverändert lassen.
  for (const side of 'lr') {
    const inward = Math.max(0, side === 'l' ? -lean : lean);
    A['arm.' + side][1] += (clamp(options.arms, 0, 1) * inward ** 2) / (inward + 0.8);
  }

  // Kleine verzögerte Nickbewegung aus dem vertikalen Schrittimpuls.
  // Die Halsbasis gleicht die Brustdrehung aus, der Kopf folgt nur wenig.
  const nod = strength * bounded((curves.hipY(u - lag) - curves.hipY(u)) * options.bounce * 90, 1.4);
  const follow = strength * bounded(curves.sho_yaw(u - lag) * 0.2, 1.9);
  const target = [nod, -roll, follow - yaw];
  for (const axis of [0, 1, 2]) {
    const share = A.neck[axis] * strength * 0.26;
    A.neck[axis] += share + target[axis] * 0.55;
    A.head[axis] += target[axis] * 0.45 - share;
  }
}

// Weiche Ein- und Ausatmung mit etwas längerem Ausatmen. Die Verzögerung
// wird in Sekunden angegeben und für kurze Schleifen begrenzt.
export function breathAt(phase, count, duration, delay) {
  const t = 2 * Math.PI * (phase * count - clamp((delay * count) / duration, 0, 0.12));
  return Math.sin(t + 0.22 * Math.sin(t));
}
