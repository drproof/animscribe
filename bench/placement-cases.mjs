// Independent seeds keep scene IDs reproducible across worker counts and subsets.
export function scene(id, seed = 56001) {
  let state = (seed ^ Math.imul(id + 1, 0x9e3779b1)) >>> 0;
  const pick = (a, b) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return a + Math.floor(((b - a + 1) * state) / 2 ** 32);
  };
  // Integer millimetres. Each block of 16 spans both hands and both directions.
  const shape = ['book', 'cube', 'ball', 'parcel'][id % 4],
    side = id & 4 ? 'l' : 'r',
    reverse = !!(id & 8),
    sign = (side === 'l' ? 1 : -1) * (reverse ? -1 : 1),
    blocked = Math.floor(id / 16) % 4 === 1,
    height = pick(1550, 2050),
    top = pick(720, 960),
    size = 2 * pick(40, 73),
    [x, y, z] =
      shape === 'book'
        ? [pick(160, 220), pick(24, 46), size]
        : shape === 'parcel'
          ? [size, pick(50, 96), pick(160, 210)]
          : [size, size, size],
    start = [sign * pick(165, 230), top + y / 2, pick(445, 590)],
    goal = [-sign * pick(165, 230), top + y / 2, pick(445, 590)],
    rise = pick(25, 120),
    blockHeight = pick(65, 180),
    vector = v => v.map(n => n / 1000).join(','),
    block = blocked
      ? 'part Block box .06,' +
        blockHeight / 1000 +
        ',.06 at ' +
        vector([0, top + blockHeight / 2, (goal[2] + start[2]) / 2]) +
        '\n'
      : '',
    geo = shape === 'ball' ? 'ball ' + size / 2000 : 'box ' + vector([x, y, z]);
  const src = `figure h ${height / 1000}
part Tisch box 1,.05,.6 at 0,${(top - 25) / 1000},.6
${block}part D ${geo} at ${vector(start)} free
clip A 4
idle
grab hand.${side} D 1-3 to ${vector([goal[0], goal[1] + rise, goal[2]])}
`;
  return { id, seed, shape, side, reverse, blocked, height, top, size, goal: goal.map(n => n / 1000), src };
}
