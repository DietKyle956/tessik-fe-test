// Deterministic integer hash: remaps one (particle index, stream id) pair to
// a uniform value in [0, 1) without touching Math.random.
export function hashUnit(index: number, stream: number): number {
  let h =
    Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(stream + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
