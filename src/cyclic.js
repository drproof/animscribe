// Degrees in local hinge coordinates. Distribute accumulated drift around
// the whole cycle, then minimize deviation from that path, neighbouring
// samples and the neutral joint angle. The end sample aliases phase zero.
export function cyclicSeeds(raw, limits) {
  const n = raw.length - 1;
  const bound = (x, j) => (limits[j] ? Math.max(limits[j][0], Math.min(limits[j][1], x)) : x);
  const target = raw
    .slice(0, n)
    .map((pose, k) => pose.map((v, j) => bound(v + (0.5 - k / n) * (raw[n][j] - raw[0][j]), j)));
  let ring = target;
  for (let pass = 0; pass < 5; pass++) {
    const prev = ring;
    ring = target.map((pose, k) =>
      pose.map((v, j) =>
        bound((v + 0.18 * (prev[(k + n - 1) % n][j] + prev[(k + 1) % n][j]) + 0.06 * bound(0, j)) / 1.42, j),
      ),
    );
  }
  return ring;
}
