// Inclusive sample bounds. A loop's last sample repeats its first pose.
export function contactPhases(times, tracks, loop = false) {
  const feet = [],
    support = [],
    events = [];
  function spans(values, target, name) {
    for (let i = 0; i < times.length; ) {
      let j = i;
      while (j + 1 < times.length && values[j + 1] === values[i]) j++;
      target.push({ name, phase: values[i], start: times[i], end: times[j] });
      i = j + 1;
    }
  }
  for (const [name, down] of tracks) {
    spans(
      down.map(v => (v ? 'stance' : 'swing')),
      feet,
      name,
    );
    for (let i = 0; i < times.length - (loop ? 1 : 0); i++) {
      if (!i && (!loop || times.length < 3 || down.at(-1) !== down[0])) continue;
      if (down[i] !== down[i ? i - 1 : times.length - 2])
        events.push({ name, time: times[i], type: down[i] ? 'touchdown' : 'liftoff' });
    }
  }
  if (tracks.length)
    spans(
      times.map((_, i) => tracks.reduce((n, [, d]) => n + Number(d[i]), 0)),
      support,
      'feet',
    );
  return { feet, support, events: events.sort((a, b) => a.time - b.time) };
}
