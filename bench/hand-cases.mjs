export function* cases() {
  for (const height of [1.65, 1.8, 1.95])
    for (const side of ['r', 'l'])
      for (const [object, shape, y] of [
        ['book', 'box .2,.03,.14', 0.84],
        ['cube', 'box .09,.09,.09', 0.87],
        ['ball', 'ball .07', 0.895],
      ]) {
        const sign = side === 'r' ? -1 : 1;
        yield {
          height,
          side,
          object,
          id: [object, height, side].join('-'),
          src: `figure h ${height}
part Tisch box .9,.05,.5 at 0,.8,.62
part D ${shape} at ${sign * 0.12},${y},.5 free
clip A 4
idle
grab hand.${side} D 1-3 to ${-sign * 0.18},.95,.5
`,
        };
      }
}
