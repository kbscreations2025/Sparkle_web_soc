/** What the white-background clean-up and the cutout both do to raw pixels. */

/** 0 up to `lo`, 1 from `hi` on, and a smooth rise between. */
const smoothstep = (lo, hi, v) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

function median(values) {
  const sorted = Float64Array.from(values).sort();
  return sorted.length ? sorted[sorted.length >> 1] : 0;
}

/** Indices of the outermost pixel ring. */
function borderIndices(w, h) {
  const list = [];
  for (let x = 0; x < w; x++) list.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) list.push(y * w, y * w + w - 1);
  return list;
}

/**
 * The backdrop's region: everything reachable from the border through pixels
 * that pass `allowed`. A BFS over a typed-array queue — a recursive fill
 * would overflow the stack on the first large backdrop.
 */
function floodFromBorder(allowed, w, h) {
  const region = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (const p of borderIndices(w, h)) {
    if (allowed(p) && !region[p]) {
      region[p] = 1;
      queue[tail++] = p;
    }
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0 && !region[p - 1] && allowed(p - 1)) (region[p - 1] = 1), (queue[tail++] = p - 1);
    if (x < w - 1 && !region[p + 1] && allowed(p + 1)) (region[p + 1] = 1), (queue[tail++] = p + 1);
    if (y > 0 && !region[p - w] && allowed(p - w)) (region[p - w] = 1), (queue[tail++] = p - w);
    if (y < h - 1 && !region[p + w] && allowed(p + w)) (region[p + w] = 1), (queue[tail++] = p + w);
  }
  return region;
}

module.exports = { smoothstep, median, borderIndices, floodFromBorder };
