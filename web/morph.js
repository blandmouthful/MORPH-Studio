// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// MORPH site pipeline, one step after another so each step stays free of the next:
//   1 one Stable Diffusion painting of the site
//   2 regions: the painting splits into colour regions and each region rises to its own height
//   3 cloud: points on the tops, faces, streaks and dust of that height field
//   4 plans: abstracted floor plans, sliced from the height field every storey
//   5 Builder: agents fit modules into the plans, ground floor up; the module catalogue is not
//     preset but grown during the build by 2D cellular automata whose generations stack upwards
// All lengths in metres, Z up. Plan cell (i, j): i grows east, j grows north.
export const LEVEL = 3;              // storey height, m
export const S = 4, Z = 6;           // a module is S x S x Z voxels: S across a plan cell, Z up a storey
const SLAB = .12;                    // floor plate thickness when plates are shown, m
const CARRY = .25;                   // a module carries the one above when this share of its top layer is solid

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const gaussOf = r => () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());
const luma = (r, g, b) => .299 * r + .587 * g + .114 * b;
const xy = (s, px, py) => [(px + .5) * s.mpp, (s.h - py - .5) * s.mpp];

// ---- 2 · Colour regions and heights ---------------------------------------------------------
// paint: ImageData; mask: Uint8Array (1 = site). The painting is averaged on a grid of grain px,
// clustered into k colours (seeded k-means), split into connected regions, small regions merged.
// Each region rises by how saturated, dark and busy it is, ranked against the others, with seed
// jitter; the least of them stay open ground. Inside a region, darker cells rise a little higher.
export function regions(paint, mask, {mpp, k = 7, maxH = 24, open = .2, seed = 1, grain = 4} = {}) {
  const {width: w, height: h, data} = paint, G = grain, gw = Math.ceil(w / G), gh = Math.ceil(h / G), n = gw * gh;
  if (mask.length !== w * h) throw Error('Painting and boundary sizes differ.');
  const rgb = new Float32Array(3 * n), tex = new Float32Array(n), lum = new Float32Array(n), site = new Uint8Array(n);
  let siteCells = 0;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let c = 0, inside = 0, R = 0, Gs = 0, B = 0, t = 0;
    for (let y = gy * G; y < Math.min(h, gy * G + G); y++) for (let x = gx * G; x < Math.min(w, gx * G + G); x++) {
      const i = y * w + x, l = luma(data[4 * i], data[4 * i + 1], data[4 * i + 2]);
      c++; inside += mask[i]; R += data[4 * i]; Gs += data[4 * i + 1]; B += data[4 * i + 2];
      if (x + 1 < w) t += Math.abs(l - luma(data[4 * i + 4], data[4 * i + 5], data[4 * i + 6]));
      if (y + 1 < h) t += Math.abs(l - luma(data[4 * (i + w)], data[4 * (i + w) + 1], data[4 * (i + w) + 2]));
    }
    const g = gy * gw + gx;
    rgb[3 * g] = R / c; rgb[3 * g + 1] = Gs / c; rgb[3 * g + 2] = B / c;
    lum[g] = luma(R / c, Gs / c, B / c) / 255; tex[g] = t / c / 255;
    if (inside * 2 >= c) { site[g] = 1; siteCells++; }
  }
  if (!siteCells) throw Error('The site boundary contains no pixels.');

  // Seeded k-means on colour (k-means++ start, 12 rounds).
  const r = rng(seed), cells = [];
  for (let g = 0; g < n; g++) if (site[g]) cells.push(g);
  const K = Math.max(2, Math.min(k, cells.length)), cent = [];
  const d2 = (g, c) => (rgb[3 * g] - c[0]) ** 2 + (rgb[3 * g + 1] - c[1]) ** 2 + (rgb[3 * g + 2] - c[2]) ** 2;
  const pick = g => [rgb[3 * g], rgb[3 * g + 1], rgb[3 * g + 2]];
  cent.push(pick(cells[Math.floor(r() * cells.length)]));
  while (cent.length < K) {
    const dist = cells.map(g => Math.min(...cent.map(c => d2(g, c)))), sum = dist.reduce((a, b) => a + b, 0);
    let x = r() * sum, q = 0;
    while (q < cells.length - 1 && (x -= dist[q]) > 0) q++;
    cent.push(pick(cells[q]));
  }
  const cls = new Int32Array(n).fill(-1);
  for (let it = 0; it < 12; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (const g of cells) {
      let best = 0, bd = Infinity;
      cent.forEach((c, q) => { const d = d2(g, c); if (d < bd) { bd = d; best = q; } });
      cls[g] = best; const a = acc[best]; a[0] += rgb[3 * g]; a[1] += rgb[3 * g + 1]; a[2] += rgb[3 * g + 2]; a[3]++;
    }
    acc.forEach((a, q) => { if (a[3]) cent[q] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }

  // Connected regions of one colour cluster, then small ones merged into their longest neighbour.
  const label = new Int32Array(n).fill(-1), nb = g => {
    const x = g % gw, y = (g - x) / gw, out = [];
    if (x > 0) out.push(g - 1); if (x < gw - 1) out.push(g + 1); if (y > 0) out.push(g - gw); if (y < gh - 1) out.push(g + gw);
    return out;
  };
  let count = 0;
  for (const g0 of cells) {
    if (label[g0] >= 0) continue;
    const stack = [g0]; label[g0] = count;
    while (stack.length) { const g = stack.pop(); for (const m of nb(g)) if (site[m] && label[m] < 0 && cls[m] === cls[g0]) { label[m] = count; stack.push(m); } }
    count++;
  }
  const minCells = Math.max(6, Math.round(siteCells / 350));
  for (let pass = 0; pass < 6; pass++) {
    const size = new Int32Array(count);
    for (const g of cells) size[label[g]]++;
    const small = [...size.keys()].filter(q => size[q] && size[q] < minCells).sort((a, b) => size[a] - size[b]);
    if (!small.length) break;
    const smallSet = new Set(small), border = new Map();
    for (const g of cells) if (smallSet.has(label[g])) for (const m of nb(g)) if (site[m] && label[m] !== label[g]) {
      const key = label[g] * count + label[m]; border.set(key, (border.get(key) || 0) + 1);
    }
    const into = new Map();
    for (const [key, c] of border) {
      const a = Math.floor(key / count), b = key % count, cur = into.get(a);
      if (!cur || c > cur[1] || (c === cur[1] && size[b] > size[cur[0]])) into.set(a, [b, c]);
    }
    // Resolve chains (a -> b -> c) so every merged label lands on a surviving one.
    const root = q => { const seen = new Set(); while (into.has(q) && !seen.has(q)) { seen.add(q); q = into.get(q)[0]; } return q; };
    for (const g of cells) if (into.has(label[g])) label[g] = root(label[g]);
  }
  // Renumber, then gather per-region colour, saturation, luminance and texture.
  const remap = new Map();
  for (const g of cells) if (!remap.has(label[g])) remap.set(label[g], remap.size);
  for (const g of cells) label[g] = remap.get(label[g]);
  const regs = [...Array(remap.size)].map((_, id) => ({id, cells: 0, rgb: [0, 0, 0], lum: 0, tex: 0}));
  for (const g of cells) {
    const q = regs[label[g]]; q.cells++; q.lum += lum[g]; q.tex += tex[g];
    for (let c = 0; c < 3; c++) q.rgb[c] += rgb[3 * g + c];
  }
  const texAll = cells.reduce((a, g) => a + tex[g], 0) / cells.length || 1;
  for (const q of regs) {
    q.rgb = q.rgb.map(v => Math.round(v / q.cells)); q.lum /= q.cells; q.tex /= q.cells;
    const mx = Math.max(...q.rgb), mn = Math.min(...q.rgb);
    q.sat = mx ? (mx - mn) / mx : 0;
    q.area = q.cells * (G * mpp) ** 2;
    q.score = .45 * q.sat + .3 * (1 - q.lum) + .25 * Math.min(1, q.tex / (2 * texAll));
  }
  const order = [...regs].sort((a, b) => a.score - b.score);
  order.forEach((q, rank) => {
    const p = order.length > 1 ? rank / (order.length - 1) : 1;
    q.height = p < open ? 0 : maxH * (.1 + .9 * ((p - open) / (1 - open || 1)) ** 1.4) * (.75 + .5 * r());
    q.height = Math.round(q.height * 10) / 10;
  });
  // Height field: region height with local relief (darker cells higher) and a few spires on busy cells.
  const H = new Float32Array(n);
  for (const g of cells) {
    const q = regs[label[g]];
    if (!q.height) continue;
    let v = q.height * (1 + .9 * (q.lum - lum[g]));
    if (tex[g] > 1.8 * q.tex && r() < .12) v += LEVEL * (.5 + r());
    H[g] = Math.max(q.height * .55, Math.min(maxH * 1.15, v));
  }
  return {w, h, mpp, grain: G, gw, gh, mask, rgb: data, site, label, regions: regs, H, grid: rgb, maxH,
    top: Math.max(...H), siteCells, sitePixels: mask.reduce((a, b) => a + b, 0), k: K, seed};
}

// ---- 3 · Point cloud ---------------------------------------------------------------------------
// Tops: painted colours sampled inside each cell. Faces: points down every drop to a lower
// neighbour, darkening towards the ground. Streaks hang below tops; dust floats; open regions are ground.
export function cloud(s, {context = true, soft = .5, seed = 1} = {}) {
  const r = rng(seed), gauss = gaussOf(r), pos = [], col = [], G = s.grain, gm = G * s.mpp;
  const push = (x, y, z, i, f = 1) => { pos.push(x, y, Math.max(0, z)); col.push(s.rgb[4 * i] * f, s.rgb[4 * i + 1] * f, s.rgb[4 * i + 2] * f); };
  if (context) for (let py = 0; py < s.h; py += 4) for (let px = 0; px < s.w; px += 4) {
    const i = py * s.w + px; if (s.mask[i]) continue;
    const [x, y] = xy(s, px, py); push(x, y, 0, i, .35);
  }
  const Hat = (gx, gy) => gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh ? 0 : s.H[gy * s.gw + gx];
  const pixel = (gx, gy, fx = r(), fy = r()) => {
    const px = Math.min(s.w - 1, Math.floor(gx * G + fx * G)), py = Math.min(s.h - 1, Math.floor(gy * G + fy * G));
    return py * s.w + px;
  };
  const jit = soft * .35;
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx; if (!s.site[g]) continue;
    const top = s.H[g], x0 = gx * gm, yTop = (s.h - gy * G) * s.mpp;
    // Tops (or ground for open regions).
    for (let c = 0, m = top ? 6 : 3; c < m; c++) {
      const fx = r(), fy = r(), i = pixel(gx, gy, fx, fy);
      push(x0 + fx * gm + gauss() * jit * .3, yTop - fy * gm + gauss() * jit * .3, top + gauss() * soft * .2, i, top ? 1 : .7);
    }
    if (!top) continue;
    // Faces down to each lower neighbour: E, W, N (up the image), S.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
      const low = Hat(gx + dx, gy + dy), drop = top - low;
      if (drop < .6) continue;
      for (let c = 0, m = Math.round(drop * 2.4); c < m; c++) {
        const t = r(), z = low + r() * drop;
        const fx = dx ? (dx > 0 ? .999 : 0) : t, fy = dy ? (dy > 0 ? .999 : 0) : t, i = pixel(gx, gy, fx, fy);
        const out = gauss() * jit * .5 + .05;
        push(x0 + fx * gm + dx * out, yTop - fy * gm - dy * out, z, i, .35 + .65 * (z / top));
      }
    }
    // Streaks below the top, interior points and dust.
    if (r() < .1 + soft * .35) {
      const fx = r(), fy = r(), i = pixel(gx, gy, fx, fy), len = top * (.15 + .5 * r());
      for (let z = 0; z < len; z += .25) push(x0 + fx * gm, yTop - fy * gm, top - z, i, .9 - .5 * z / len);
    }
    if (r() < .1) { const i = pixel(gx, gy); push(x0 + r() * gm, yTop - r() * gm, r() * top, i, .3); }
    if (r() < soft * .06) { const i = pixel(gx, gy); push(x0 + gauss() * gm, yTop + gauss() * gm, top + r() * LEVEL * soft * 2, i, .45); }
  }
  return {pos: new Float32Array(pos), col: new Uint8Array(col)};
}

export function ply(s, opt = {}) {
  const {pos, col} = cloud(s, {...opt, context: false}), rows = [];
  for (let i = 0; i < pos.length / 3; i++)
    rows.push(`${pos[3 * i].toFixed(3)} ${pos[3 * i + 1].toFixed(3)} ${pos[3 * i + 2].toFixed(3)} ${col[3 * i]} ${col[3 * i + 1]} ${col[3 * i + 2]}`);
  return ['ply', 'format ascii 1.0', 'comment MORPH site cloud metres Z up', 'element vertex ' + rows.length,
    'property float x', 'property float y', 'property float z', 'property uchar red',
    'property uchar green', 'property uchar blue', 'end_header', ...rows].join('\n') + '\n';
}

// ---- 4 · Abstracted floor plans ---------------------------------------------------------------
// Each plan cell takes the share of its ground whose height passes the storey's mid-height;
// the shares are blurred (smooth passes), thresholded at a half, and islands below minIsland dropped.
export function plans(s, {cell = 2, smooth = 1, minIsland = 3} = {}) {
  const cols = Math.ceil(s.w * s.mpp / cell), rows = Math.ceil(s.h * s.mpp / cell), n = cols * rows, gm = s.grain * s.mpp;
  const levels = Math.max(0, Math.ceil((s.top - LEVEL / 2) / LEVEL));
  const den = new Float32Array(n), above = [...Array(levels)].map(() => new Float32Array(n));
  const votes = new Map(), colAcc = new Float32Array(4 * n);
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx, cx = (gx + .5) * gm, cy = (s.h - (gy + .5) * s.grain) * s.mpp;
    const i = Math.min(cols - 1, Math.floor(cx / cell)), j = Math.min(rows - 1, Math.max(0, Math.floor(cy / cell))), k = j * cols + i;
    den[k]++;
    if (!s.site[g]) continue;
    for (let L = 0; L < levels; L++) if (s.H[g] > L * LEVEL + LEVEL / 2) above[L][k]++;
    if (s.H[g] > 0) {
      const key = k * 4096 + s.label[g]; votes.set(key, (votes.get(key) || 0) + 1);
      for (let c = 0; c < 3; c++) colAcc[4 * k + c] += s.grid[3 * g + c];
      colAcc[4 * k + 3]++;
    }
  }
  const blur = f => {
    const o = new Float32Array(n);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      let a = 0, c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const wgt = di || dj ? 1 : 2; a += f[y * cols + x] * wgt; c += wgt;
      }
      o[j * cols + i] = a / c;
    }
    return o;
  };
  const occ = above.map(a => {
    let f = a.map((v, k) => den[k] ? v / den[k] : 0);
    for (let p = 0; p < smooth; p++) f = blur(f);
    const o = new Uint8Array(n);
    for (let k = 0; k < n; k++) o[k] = f[k] > .5 ? 1 : 0;
    dropIslands(o, cols, rows, minIsland);
    return o;
  });
  while (occ.length && !occ[occ.length - 1].some(Boolean)) occ.pop();
  const region = new Int32Array(n).fill(-1), best = new Int32Array(n);
  for (const [key, c] of votes) { const k = Math.floor(key / 4096); if (c > best[k]) { best[k] = c; region[k] = key % 4096; } }
  const color = new Uint8Array(3 * n);
  for (let k = 0; k < n; k++) {
    const q = region[k] >= 0 ? s.regions[region[k]] : null;
    for (let c = 0; c < 3; c++) color[3 * k + c] = q ? q.rgb[c] : colAcc[4 * k + 3] ? colAcc[4 * k + c] / colAcc[4 * k + 3] : 120;
  }
  const areas = occ.map(o => o.reduce((a, b) => a + b, 0) * cell * cell);
  return {cols, rows, cell, levels: occ.length, occ, region, color, areas, smooth, minIsland};
}
function dropIslands(o, cols, rows, min) {
  const seen = new Uint8Array(o.length);
  for (let k0 = 0; k0 < o.length; k0++) {
    if (!o[k0] || seen[k0]) continue;
    const part = [k0], stack = [k0]; seen[k0] = 1;
    while (stack.length) {
      const k = stack.pop(), i = k % cols, j = (k - i) / cols;
      for (const [x, y] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const m = y * cols + x; if (o[m] && !seen[m]) { seen[m] = 1; stack.push(m); part.push(m); }
      }
    }
    if (part.length < min) for (const k of part) o[k] = 0;
  }
}

// ---- 4b · Linework plans ----------------------------------------------------------------------
// The same storeys drawn as walls instead of cells. Each storey is resampled at a quarter of the plan
// cell (S subcells, 0.75 m at a 3 m cell) straight from the height field, so its outline follows the
// painted regions rather than the cell grid; it keeps only floor next to a plan cell, so dropped islands
// stay dropped. Inside, rooms come from a random binary split of the floor (walls only where floor lies
// on both sides) and, optionally, from region edges. Walls get door gaps and are broken back from one
// end (erode), so the plan reads as a fragmentary drawing. Segments are [x0, y0, x1, y1, kind] in
// metres; kind 0 outline, 1 room wall, 2 region edge, 3 poché block (x0, y0, x1, y1 is its box).
export function linework(s, v, {seed = 1, room = 5, doors = .7, erode = .35, regions = true} = {}) {
  const f = v.cell / S, fc = v.cols * S, fr = v.rows * S, n = fc * fr, gm = s.grain * s.mpp, top = s.h * s.mpp;
  const ground = (x, y) => {
    const gx = Math.floor(x / gm), gy = Math.floor((top - y) / gm);
    return gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh ? -1 : gy * s.gw + gx;
  };
  const runs = (len, test, min = 1) => {
    const out = []; let a = -1;
    for (let t = 0; t <= len; t++) {
      const on = t < len && test(t);
      if (on && a < 0) a = t; else if (!on && a >= 0) { if (t - a >= min) out.push([a, t]); a = -1; }
    }
    return out;
  };
  const levels = [], hf = new Float32Array(n), labf = new Int32Array(n).fill(-1);  // height and region per subcell
  for (let j = 0; j < fr; j++) for (let i = 0; i < fc; i++) {
    const g = ground((i + .5) * f, (j + .5) * f); if (g < 0 || !s.site[g]) continue;
    hf[j * fc + i] = s.H[g]; labf[j * fc + i] = s.label[g];
  }
  for (let L = 0; L < v.levels; L++) {
    const r = rng(seed * 977 + L * 131 + 3), mid = L * LEVEL + LEVEL / 2, o = v.occ[L];
    const near = new Uint8Array(v.cols * v.rows);
    for (let j = 0; j < v.rows; j++) for (let i = 0; i < v.cols; i++) if (o[j * v.cols + i])
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < v.cols && y < v.rows) near[y * v.cols + x] = 1;
      }
    const raw = new Uint8Array(n), lab = new Int32Array(n).fill(-1);
    for (let j = 0; j < fr; j++) for (let i = 0; i < fc; i++) {
      const g = ground((i + .5) * f, (j + .5) * f); if (g < 0 || !s.site[g]) continue;
      lab[j * fc + i] = s.label[g];
      if (near[Math.floor(j / S) * v.cols + Math.floor(i / S)] && s.H[g] > mid) raw[j * fc + i] = 1;
    }
    const F = new Uint8Array(n);                                   // one majority pass takes out speckle
    for (let j = 0; j < fr; j++) for (let i = 0; i < fc; i++) {
      let c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < fc && y < fr && raw[y * fc + x]) c++;
      }
      F[j * fc + i] = c >= 5 ? 1 : 0;
    }
    const at = (i, j) => i >= 0 && j >= 0 && i < fc && j < fr ? F[j * fc + i] : 0;
    const segs = [], rooms = [], door = Math.max(1, Math.round(1.1 / f));
    const add = (kind, horiz, line, a, b) => segs.push(horiz ? [a * f, line * f, b * f, line * f, kind] : [line * f, a * f, line * f, b * f, kind]);
    const cut = (kind, horiz, line, a, b, dp, ep) => {
      let pieces = [[a, b]];
      if (b - a >= door + 3 && r() < dp) { const p = a + 1 + Math.floor(r() * (b - a - door - 1)); pieces = [[a, p], [p + door, b]]; }
      if (r() < ep) {
        const q = pieces[Math.floor(r() * pieces.length)], c = Math.round((q[1] - q[0]) * (.25 + .5 * r()));
        if (r() < .5) q[0] += c; else q[1] -= c;
      }
      for (const [x, y] of pieces) if (y > x) {
        add(kind, horiz, line, x, y);
        if (kind === 1 && r() < .07) {                            // a poché block at one end of the wall
          const e = r() < .5 ? x : y - 1, w = 1, px = horiz ? e : line - w / 2, py = horiz ? line - w / 2 : e;
          segs.push([px * f, py * f, (px + (horiz ? 1 : w)) * f, (py + (horiz ? w : 1)) * f, 3]);
        }
      }
    };
    // Outline: floor/void edges merged into straight runs. Runs shorter than three subcells (the steps of
    // a diagonal) are left out, so slanted edges break into fragments instead of a staircase.
    for (let j = 0; j <= fr; j++) for (const [a, b] of runs(fc, i => at(i, j - 1) !== at(i, j), 3)) cut(0, true, j, a, b, doors * .25, erode * .4);
    for (let i = 0; i <= fc; i++) for (const [a, b] of runs(fr, j => at(i - 1, j) !== at(i, j), 3)) cut(0, false, i, a, b, doors * .25, erode * .4);
    // Rooms: split the floor's box until the parts are about the room size.
    let i0 = fc, i1 = -1, j0 = fr, j1 = -1;
    for (let k = 0; k < n; k++) if (F[k]) { const i = k % fc, j = (k - i) / fc; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    const side = Math.max(2, Math.round(room / f));
    const split = (x0, y0, x1, y1, d) => {
      const w = x1 - x0, h = y1 - y0;
      if (d > 14 || (w < 2 * side && h < 2 * side) || (d > 1 && w * h < 5 * side * side && r() < .25)) { rooms.push([x0, y0, x1, y1]); return; }
      const vert = w > h * 1.3 ? true : h > w * 1.3 ? false : r() < .5, len = vert ? w : h;
      if (len < 2 * side) { rooms.push([x0, y0, x1, y1]); return; }
      const p = (vert ? x0 : y0) + Math.round(len * (.28 + .44 * r()));
      if (vert) {
        for (const [a, b] of runs(h, t => at(p - 1, y0 + t) && at(p, y0 + t), 2)) cut(1, false, p, y0 + a, y0 + b, doors, erode);
        split(x0, y0, p, y1, d + 1); split(p, y0, x1, y1, d + 1);
      } else {
        for (const [a, b] of runs(w, t => at(x0 + t, p - 1) && at(x0 + t, p), 2)) cut(1, true, p, x0 + a, x0 + b, doors, erode);
        split(x0, y0, x1, p, d + 1); split(x0, p, x1, y1, d + 1);
      }
    };
    if (i1 >= 0) split(i0, j0, i1 + 1, j1 + 1, 0);
    // Region edges: where two painted regions meet inside the floor, long runs only.
    if (regions) {
      const lb = (i, j) => lab[j * fc + i];
      for (let j = 1; j < fr; j++) for (const [a, b] of runs(fc, i => at(i, j - 1) && at(i, j) && lb(i, j - 1) !== lb(i, j), 3)) cut(2, true, j, a, b, doors * .5, erode);
      for (let i = 1; i < fc; i++) for (const [a, b] of runs(fr, j => at(i - 1, j) && at(i, j) && lb(i - 1, j) !== lb(i, j), 3)) cut(2, false, i, a, b, doors * .5, erode);
    }
    let wall = 0, area = 0;
    for (const q of segs) if (q[4] < 3) wall += Math.abs(q[2] - q[0]) + Math.abs(q[3] - q[1]);
    for (let k = 0; k < n; k++) area += F[k];
    levels.push({segs, rooms, wall, area: area * f * f, F});   // rooms: the split's leaf boxes, in subcells
  }
  return {f, fc, fr, levels, hf, lab: labf};
}
export function lineworkSVG(lw, {gap = 12, stroke = .25} = {}) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lw.levels) for (const q of l.segs) { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y0 = Math.min(y0, q[1], q[3]); y1 = Math.max(y1, q[1], q[3]); }
  if (x1 < x0) return '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const w = x1 - x0, h = y1 - y0, W = lw.levels.length * (w + gap) + gap, H = h + 2 * gap, d = v => v.toFixed(2);
  const body = lw.levels.map((l, L) => {
    const ox = gap + L * (w + gap) - x0, Y = y => d(gap + y1 - y);
    const lines = l.segs.filter(q => q[4] < 3).map(q => `<line x1="${d(ox + q[0])}" y1="${Y(q[1])}" x2="${d(ox + q[2])}" y2="${Y(q[3])}" stroke-width="${d(q[4] ? stroke : stroke * 1.6)}"/>`);
    const blocks = l.segs.filter(q => q[4] === 3).map(q => `<rect x="${d(ox + q[0])}" y="${Y(q[3])}" width="${d(q[2] - q[0])}" height="${d(q[3] - q[1])}"/>`);
    return `<g id="L${L + 1}"><text x="${d(ox + x0)}" y="${d(gap * .6)}" font-size="2.4" fill="#fff" stroke="none" font-family="monospace">L${L + 1} +${L * LEVEL} m</text>${lines.join('')}${blocks.join('')}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d(W)} ${d(H)}" width="${d(W * 10)}" height="${d(H * 10)}"><rect width="100%" height="100%" fill="#000"/><g stroke="#fff" fill="#fff" stroke-linecap="square">${body.join('')}</g></svg>\n`;
}

// ---- 5 · Cellular-automata catalogue --------------------------------------------------------------
// A module type is a 2D outer-totalistic automaton on an S x S torus (rule B.../S... over the eight
// neighbours); its first generation is the floor and each next generation is the layer above, so the
// rule literally grows the module upwards. Tori tile, so neighbouring modules tend to meet cleanly.
const PALETTE = [[232, 105, 60], [96, 140, 230], [110, 200, 160], [235, 200, 110], [225, 120, 170], [70, 175, 190],
  [170, 140, 230], [160, 175, 90], [140, 200, 235], [240, 150, 120], [200, 160, 60], [190, 190, 196],
  [120, 110, 200], [90, 160, 110], [230, 170, 200], [150, 110, 90]];
const SS = S * S, idx = (x, y) => y * S + x;
const pop = a => { let c = 0; for (const v of a) c += v; return c; };
function caStep(a, rule) {
  const o = new Uint8Array(SS);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) c += a[idx((x + dx + S) % S, (y + dy + S) % S)];
    o[idx(x, y)] = a[idx(x, y)] ? (rule.S.includes(c) ? 1 : 0) : (rule.B.includes(c) ? 1 : 0);
  }
  return o;
}
const subset = (r, from, lo, hi) => { const pool = [...from], out = [], m = lo + Math.floor(r() * (hi - lo + 1)); while (out.length < m && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]); return out.sort((a, b) => a - b); };
const randomRule = r => ({B: subset(r, [1, 2, 3, 4, 5, 6], 1, 3), S: subset(r, [0, 1, 2, 3, 4, 5, 6, 7, 8], 2, 5)});
function mutate(r, rule) {
  const out = {B: [...rule.B], S: [...rule.S]}, key = r() < .5 ? 'B' : 'S', v = key === 'B' ? 1 + Math.floor(r() * 6) : Math.floor(r() * 9);
  out[key] = out[key].includes(v) ? out[key].filter(x => x !== v) : [...out[key], v].sort((a, b) => a - b);
  if (!out.B.length) out.B = [3];
  return out;
}
export const ruleText = rule => 'B' + rule.B.join('') + '/S' + rule.S.join('');
function seedLayer(r) {
  const sym = Math.floor(r() * 4), d = .3 + r() * .35, a = new Uint8Array(SS);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (r() < d) a[idx(x, y)] = 1;
  if (sym) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = a[idx(Math.min(x, S - 1 - x), sym > 1 ? Math.min(y, S - 1 - y) : y)];
    a[idx(x, y)] = sym === 3 ? a[idx(Math.min(x, S - 1 - x, y, S - 1 - y), Math.max(Math.min(x, S - 1 - x), Math.min(y, S - 1 - y)))] : v;
  }
  return a;
}
function rotLayer(a, rot) {
  let out = a;
  for (let t = 0; t < rot; t++) { const o = new Uint8Array(SS); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) o[idx(S - 1 - y, x)] = out[idx(x, y)]; out = o; }
  return out;
}
// Side faces as S x Z bit patterns, ordered E, N, W, S; position = along * Z + z.
function faces(layers) {
  return [[x => S - 1, 1], [y => S - 1, 0], [x => 0, 1], [y => 0, 0]].map(([fix, vertical]) => {
    const f = new Uint8Array(S * Z);
    for (let z = 0; z < Z; z++) for (let t = 0; t < S; t++) f[t * Z + z] = vertical ? layers[z][idx(fix(), t)] : layers[z][idx(t, fix())];
    return f;
  });
}
function makeType(id, rule, layers, origin) {
  const rots = [0, 1, 2, 3].map(rot => { const L = layers.map(l => rotLayer(l, rot)); return {layers: L, faces: faces(L)}; });
  const fill = layers.reduce((a, l) => a + pop(l), 0) / (SS * Z);
  return {id, name: 'M' + (id + 1), rule, layers, rots, origin, fill, top: pop(layers[Z - 1]) / SS, floor: pop(layers[0]) / SS,
    color: PALETTE[id % PALETTE.length]};
}
// A new type: its floor is the given base (the top of the module below, slightly mutated) or a
// random symmetric seed; its rule mutates the parent's or is new. Retried until the module is
// neither empty nor solid and every layer is alive. Most types end with a top that can carry another
// module; a cap ends sparse, so the plan above it stays open unless a neighbour cantilevers over it.
function genType(r, id, base, parent, cap = false) {
  for (let tries = 0; tries < 160; tries++) {
    const rule = parent && tries < 60 ? mutate(r, parent.rule) : randomRule(r);
    let layer;
    if (base && tries < 110) { layer = base.slice(); for (let f = 0, m = 1 + Math.floor(r() * 2); f < m; f++) layer[Math.floor(r() * SS)] ^= 1; }
    else layer = seedLayer(r);
    if (pop(layer) < 3) continue;
    const layers = [layer];
    for (let z = 1; z < Z; z++) layers.push(layer = caStep(layer, rule));
    const fill = layers.reduce((a, l) => a + pop(l), 0) / (SS * Z);
    const top = pop(layers[Z - 1]) / SS;
    if (fill < .2 || fill > .72 || layers.some(l => !pop(l)) || (cap ? top >= CARRY : top < CARRY)) continue;
    return makeType(id, rule, layers, (cap ? 'cap, ' : '') + (base ? 'continues the module below' : parent ? 'mutation of ' + parent.name : 'new rule'));
  }
  // Fallback: four corner columns under a half slab.
  const col = new Uint8Array(SS); for (const [x, y] of [[0, 0], [S - 1, 0], [0, S - 1], [S - 1, S - 1]]) col[idx(x, y)] = 1;
  const slab = col.slice(); for (let x = 0; x < S; x++) for (let y = 0; y < S / 2; y++) slab[idx(x, y)] = 1;
  return makeType(id, {B: [], S: [0, 1, 2, 3, 4, 5, 6, 7, 8]}, [...Array(Z - 1).fill(col), slab], 'fallback');
}

// ---- 5 · Agents: ground floor up ---------------------------------------------------------------
// One storey at a time. A plan cell can be built when it is in the storey's plan and either on the
// ground, on a module whose top can carry it, or (one cell only) cantilevered from a carried
// neighbour. Agents walk to buildable cells and place the type that fits best: its floor on the
// top of the module below and its sides against the neighbours already placed, over 4 rotations.
// When nothing fits well enough (below the reuse threshold) and the catalogue has room, the agent
// grows a new type whose floor continues the module below, so the catalogue develops with the building.
const DI = [1, 0, -1, 0], DJ = [0, 1, 0, -1];
export class Builder {
  constructor(v, {seed = 7, maxTypes = 10, reuse = .6, agents = 4, caps = .25, variety = .35} = {}) {
    Object.assign(this, {v, r: rng(seed), seed, maxTypes, reuse, caps, variety, nAgents: agents, types: [], mods: [], L: -1, t: 0, done: false, agents: [], cantilevers: 0});
    const n = v.cols * v.rows;
    this.placed = v.occ.map(() => new Int32Array(n).fill(-1));
    this.voids = v.occ.map(() => 0);
    this.inF = new Int32Array(n).fill(-1); this.front = [];
    this.nextLevel();
  }
  carried(L, k) { const b = L ? this.placed[L - 1][k] : -2; return L === 0 || (b >= 0 && this.types[this.mods[b].type].top >= CARRY); }
  buildable(L, k) {
    if (!this.v.occ[L][k] || this.placed[L][k] >= 0) return false;
    if (this.carried(L, k)) return true;
    const i = k % this.v.cols, j = (k - i) / this.v.cols;
    for (let d = 0; d < 4; d++) {
      const x = i + DI[d], y = j + DJ[d]; if (x < 0 || y < 0 || x >= this.v.cols || y >= this.v.rows) continue;
      const m = y * this.v.cols + x; if (this.placed[L][m] >= 0 && this.carried(L, m)) return true;
    }
    return false;
  }
  addF(k) { if (this.inF[k] < 0) { this.inF[k] = this.front.length; this.front.push(k); } }
  dropF(k) { const p = this.inF[k]; if (p < 0) return; const last = this.front.pop(); if (last !== k) { this.front[p] = last; this.inF[last] = p; } this.inF[k] = -1; }
  nextLevel() {
    const v = this.v, n = v.cols * v.rows;
    if (this.L >= 0) for (let k = 0; k < n; k++) if (v.occ[this.L][k] && this.placed[this.L][k] < 0) this.voids[this.L]++;
    for (const k of this.front) this.inF[k] = -1;
    this.front = []; this.agents = []; this.onLevel = []; this.levelStart = this.mods.length;
    while (++this.L < v.levels) {
      for (let k = 0; k < n; k++) if (this.buildable(this.L, k)) this.addF(k);
      if (this.front.length) break;
      for (let k = 0; k < n; k++) if (v.occ[this.L][k]) this.voids[this.L]++;
    }
    if (this.L >= v.levels) { this.done = true; this.L = v.levels - 1; return; }
    for (let a = 0; a < this.nAgents; a++) {
      const k = this.front[Math.floor(this.r() * this.front.length)];
      this.agents.push({i: k % v.cols, j: Math.floor(k / v.cols), target: -1, trail: []});
    }
  }
  step(n = 1) {
    for (let s = 0; s < n && !this.done; s++) {
      this.t++;
      for (const a of this.agents) this.act(a);
      if (!this.front.length) this.nextLevel();
    }
  }
  finish() { let guard = 0; while (!this.done && guard++ < 1e6) this.step(50); }
  act(a) {
    const v = this.v, here = a.j * v.cols + a.i;
    if (a.target < 0 || this.inF[a.target] < 0) {
      a.target = -1;
      const near = [0, 1, 2, 3].map(d => [a.i + DI[d], a.j + DJ[d]]).filter(([x, y]) => x >= 0 && y >= 0 && x < v.cols && y < v.rows && this.inF[y * v.cols + x] >= 0);
      if (this.inF[here] >= 0) a.target = here;
      else if (near.length) { const [x, y] = near[Math.floor(this.r() * near.length)]; a.target = y * v.cols + x; }
      else if (this.front.length) {
        let bd = Infinity;
        for (let q = 0; q < 8; q++) {
          const k = this.front[Math.floor(this.r() * this.front.length)], x = k % v.cols, y = (k - x) / v.cols, d = Math.abs(x - a.i) + Math.abs(y - a.j);
          if (d < bd) { bd = d; a.target = k; }
        }
      }
      if (a.target < 0) return;
    }
    const tx = a.target % v.cols, ty = (a.target - tx) / v.cols;
    a.trail.push([a.i, a.j]); if (a.trail.length > 6) a.trail.shift();
    if (tx === a.i && ty === a.j) { this.place(this.L, a.target); a.target = -1; return; }
    if (tx !== a.i && (ty === a.j || this.r() < .5)) a.i += Math.sign(tx - a.i); else a.j += Math.sign(ty - a.j);
  }
  fit(L, k, type, rot) {
    const v = this.v, R = type.rots[rot], i = k % v.cols, j = (k - i) / v.cols, b = L ? this.placed[L - 1][k] : -1;
    let support = null;
    if (b >= 0) {
      const top = this.types[this.mods[b].type].rots[this.mods[b].rot].layers[Z - 1], floor = R.layers[0];
      let on = 0; for (let q = 0; q < SS; q++) if (floor[q] && top[q]) on++;
      support = on / Math.max(1, pop(floor));
    }
    let side = 0, sides = 0;
    for (let d = 0; d < 4; d++) {
      const x = i + DI[d], y = j + DJ[d]; if (x < 0 || y < 0 || x >= v.cols || y >= v.rows) continue;
      const m = this.placed[L][y * v.cols + x]; if (m < 0) continue;
      const o = this.mods[m], fa = R.faces[d], fb = this.types[o.type].rots[o.rot].faces[(d + 2) % 4];
      let same = 0; for (let q = 0; q < S * Z; q++) if (fa[q] === fb[q]) same++;
      side += same / (S * Z); sides++;
    }
    const sideFit = sides ? side / sides : .7;
    return support === null ? sideFit : .6 * support + .4 * sideFit;
  }
  place(L, k) {
    const v = this.v;
    // A type loses appeal with its share of the storey so far, so one rule does not take a storey over.
    let best = null, score = -1;
    const here = this.mods.length - this.levelStart, share = t => here ? this.onLevel[t] / here : 0;
    for (const type of this.types) for (let rot = 0; rot < 4; rot++) {
      const f = this.fit(L, k, type, rot) - this.variety * share(type.id) + this.r() * .04;
      if (f > score) { score = f; best = {type: type.id, rot}; }
    }
    if ((!best || score < this.reuse) && this.types.length < this.maxTypes) {
      const b = L ? this.placed[L - 1][k] : -1;
      const base = b >= 0 ? this.types[this.mods[b].type].rots[this.mods[b].rot].layers[Z - 1] : null;
      const parent = best ? this.types[best.type] : null;
      const type = genType(this.r, this.types.length, base, parent, this.types.length > 0 && this.r() < this.caps);
      this.types.push(type);
      best = {type: type.id, rot: 0}; score = this.fit(L, k, type, 0);
    }
    const i = k % v.cols, j = (k - i) / v.cols, carried = this.carried(L, k);
    if (!carried) this.cantilevers++;
    this.onLevel[best.type] = (this.onLevel[best.type] || 0) + 1;
    this.mods.push({L, i, j, k, type: best.type, rot: best.rot, fit: this.fit(L, k, this.types[best.type], best.rot), cantilever: !carried, t: this.t});
    this.placed[L][k] = this.mods.length - 1;
    this.dropF(k);
    // A newly placed, carried module lets its plan neighbours cantilever.
    for (let d = 0; d < 4; d++) {
      const x = i + DI[d], y = j + DJ[d]; if (x < 0 || y < 0 || x >= v.cols || y >= v.rows) continue;
      const m = y * v.cols + x; if (this.buildable(L, m)) this.addF(m);
    }
  }
  counts() { const c = this.types.map(() => 0); for (const m of this.mods) c[m.type]++; return c; }
  stats() {
    const counts = this.counts(), used = counts.filter(Boolean).length;
    const meanFit = this.mods.length ? this.mods.reduce((a, m) => a + m.fit, 0) / this.mods.length : 0;
    const levels = this.v.occ.map((_, L) => this.mods.filter(m => m.L === L).length);
    return {modules: this.mods.length, types: this.types.length, used, counts, meanFit, levels, voids: this.voids.reduce((a, b) => a + b, 0),
      cantilevers: this.cantilevers, storeys: levels.filter(Boolean).length, floor: this.mods.length * this.v.cell ** 2};
  }
}

// ---- Meshes: exposed voxel faces, merged along rows ---------------------------------------------------
export class Mesh {
  constructor() { this.pos = []; this.nrm = []; this.col = []; }
  quad(a, b, c, d, n, col) {
    for (const p of [a, b, c, a, c, d]) { this.pos.push(...p); this.nrm.push(...n); this.col.push(...col); }
  }
  box(x0, y0, z0, x1, y1, z1, col) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1], col);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], col);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col);
  }
  // A box with its edges chamfered by b (clamped under half its thinnest side): six inset faces, twelve 45° edge strips,
  // eight corner triangles, so each edge catches light the way a machined or bevelled part does.
  bbox(x0, y0, z0, x1, y1, z1, col, b = 0) {
    const h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    b = Math.min(b, .45 * Math.min(...h));
    if (b < .004) return this.box(x0, y0, z0, x1, y1, z1, col);
    const P = (s, inset) => c.map((v, a) => v + s[a] * (h[a] - (inset[a] ? b : 0)));
    const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {   // faces
      const t1 = (a + 1) % 3, t2 = (a + 2) % 3, q = [], n = [0, 0, 0]; n[a] = s;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const sg = [0, 0, 0], ins = [0, 0, 0]; sg[a] = s; sg[t1] = u; sg[t2] = v; ins[t1] = ins[t2] = 1; q.push(P(sg, ins)); }
      this.quad(...q, n, col);
    }
    for (let a = 0; a < 3; a++) {   // edges along axis a
      const t1 = (a + 1) % 3, t2 = (a + 2) % 3;
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        const pt = (sa, onT1) => { const sg = [0, 0, 0], ins = [1, 1, 1]; sg[a] = sa; sg[t1] = s1; sg[t2] = s2; if (onT1) ins[t1] = 0; else ins[t2] = 0; return P(sg, ins); };
        const n = [0, 0, 0]; n[t1] = s1; n[t2] = s2;
        this.quad(pt(-1, true), pt(1, true), pt(1, false), pt(-1, false), unit(n), col);
      }
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {   // corners
      const sg = [sx, sy, sz], n = unit(sg), tri = [0, 1, 2].map(a => { const ins = [1, 1, 1]; ins[a] = 0; return P(sg, ins); });
      for (const p of tri) { this.pos.push(...p); this.nrm.push(...n); this.col.push(...col); }
    }
  }
  // Any six-sided solid from its 8 corners: bottom a b c d (counter-clockwise from above), top e f g h.
  hexa([a, b, c, d, e, f, g, h], col) {
    const mid = [0, 1, 2].map(k => [a, b, c, d, e, f, g, h].reduce((s, p) => s + p[k], 0) / 8);
    for (const q of [[e, f, g, h], [a, d, c, b], [a, b, f, e], [b, c, g, f], [c, d, h, g], [d, a, e, h]]) {
      const u = q[1].map((v, k) => v - q[0][k]), w = q[2].map((v, k) => v - q[0][k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
      const out = [0, 1, 2].reduce((s, k) => s + n[k] * ((q[0][k] + q[2][k]) / 2 - mid[k]), 0) < 0 ? -1 : 1;
      this.quad(...q, n.map(v => out * v / l), col);
    }
  }
  done() { return {pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), col: new Uint8Array(this.col)}; }
}
// grid: Int32Array (z * Y + y) * X + x, 0 empty, else a key. colorOf(key, z) -> [r, g, b].
// fx, fy: grid line -> world; fz(z) -> [bottom, top] of layer z.
export function voxels(M, X, Y, NZ, grid, colorOf, fx, fy, fz) {
  const at = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= NZ ? 0 : grid[(z * Y + y) * X + x];
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const [dx, dy, dz] of dirs) {
    const alongY = dx !== 0;   // x faces merge along y, others along x
    for (let z = 0; z < NZ; z++) {
      const [z0, z1] = fz(z);
      for (let a = 0; a < (alongY ? X : Y); a++) {
        let run = -1, key = 0;
        const flush = end => {
          if (run < 0) return;
          const col = colorOf(key, z);
          if (alongY) {
            const x = dx > 0 ? fx(a + 1) : fx(a), y0 = fy(run), y1 = fy(end);
            M.quad([x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1], [dx, 0, 0], col);
          } else {
            const x0 = fx(run), x1 = fx(end);
            if (dz) { const zz = dz > 0 ? z1 : z0, y0 = fy(a), y1 = fy(a + 1); M.quad([x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz], [0, 0, dz], col); }
            else { const y = dy > 0 ? fy(a + 1) : fy(a); M.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, dy, 0], col); }
          }
          run = -1;
        };
        for (let b = 0; b <= (alongY ? Y : X); b++) {
          const x = alongY ? a : b, y = alongY ? b : a, kk = b < (alongY ? Y : X) ? at(x, y, z) : 0;
          const open = kk && !at(x + dx, y + dy, z + dz);
          if (open && run >= 0 && kk === key) continue;
          flush(b);
          if (open) { run = b; key = kk; }
        }
      }
    }
  }
}
const WHITE = [232, 232, 226];
function modColor(b, m, colorBy) {
  return colorBy === 'type' ? b.types[m.type].color : colorBy === 'paint' ? [...b.v.color.subarray(3 * m.k, 3 * m.k + 3)] : WHITE;
}
// The built assembly. opt: dx, dy offsets, plates (thin floor plates under each module), only (a type id).
export function builtMesh(b, colorBy = 'type', {dx = 0, dy = 0, plates = true, only = -1} = {}) {
  const M = new Mesh(), mods = b.mods.filter(m => only < 0 || m.type === only);
  if (!mods.length) return M.done();
  const i0 = Math.min(...mods.map(m => m.i)), j0 = Math.min(...mods.map(m => m.j));
  const X = (Math.max(...mods.map(m => m.i)) - i0 + 1) * S, Y = (Math.max(...mods.map(m => m.j)) - j0 + 1) * S, NZ = b.v.levels * Z;
  const grid = new Int32Array(X * Y * NZ), hx = b.v.cell / S, base = plates ? SLAB : 0, hz = (LEVEL - base) / Z;
  mods.forEach(m => {
    const lay = b.types[m.type].rots[m.rot].layers, q = b.mods.indexOf(m) + 1;
    for (let z = 0; z < Z; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
      if (lay[z][idx(x, y)]) grid[((m.L * Z + z) * Y + (m.j - j0) * S + y) * X + (m.i - i0) * S + x] = q;
  });
  const shade = (c, z) => { const f = .8 + .2 * (z % Z) / (Z - 1); return c.map(v => Math.round(v * f)); };
  voxels(M, X, Y, NZ, grid, (key, z) => shade(modColor(b, b.mods[key - 1], colorBy), z),
    x => dx + (i0 * S + x) * hx, y => dy + (j0 * S + y) * hx, z => { const L = Math.floor(z / Z), z0 = L * LEVEL + base + (z % Z) * hz; return [z0, z0 + hz]; });
  if (plates) for (const m of mods) {
    const c = modColor(b, m, colorBy).map(v => Math.round(v * .62)), x0 = dx + m.i * b.v.cell, y0 = dy + m.j * b.v.cell;
    M.box(x0 + .02, y0 + .02, m.L * LEVEL, x0 + b.v.cell - .02, y0 + b.v.cell - .02, m.L * LEVEL + SLAB, c);
  }
  return M.done();
}
// The catalogue: each type standing on its own, in the order it was grown, with a bar for its count.
export function catalogueMesh(b, {row = 0, colorBy = 'type'} = {}) {
  const M = new Mesh(), cell = b.v.cell, hx = cell / S, hz = LEVEL / Z, gap = cell * .9, counts = b.counts(), most = Math.max(1, ...counts);
  b.types.forEach((t, n) => {
    const ox = n * (cell + gap), oy = -row * (cell + gap + 7), grid = new Int32Array(SS * Z);
    for (let z = 0; z < Z; z++) for (let q = 0; q < SS; q++) if (t.layers[z][q]) grid[z * SS + q] = 1;
    const col = colorBy === 'type' ? t.color : WHITE;
    voxels(M, S, S, Z, grid, (_, z) => col.map(v => Math.round(v * (.8 + .2 * z / (Z - 1)))), x => ox + x * hx, y => oy + y * hx, z => [z * hz, (z + 1) * hz]);
    M.box(ox, oy - .5 - 6 * counts[n] / most, 0, ox + cell * .35, oy - .4, .08, col.map(v => Math.round(v * .7)));
  });
  return M.done();
}
export function builtOBJ(b, plates = true) {
  // Shared vertices: each distinct point is written once, faces index it.
  const out = ['# MORPH site assembly, metres, Z up', '# one group per catalogue type, then the floor plates'], ids = new Map();
  const add = (name, mesh) => {
    if (!mesh.pos.length) return;
    out.push('g ' + name);
    const face = [];
    for (let p = 0; p < mesh.pos.length; p += 3) {
      const key = mesh.pos[p].toFixed(3) + ' ' + mesh.pos[p + 1].toFixed(3) + ' ' + mesh.pos[p + 2].toFixed(3);
      let id = ids.get(key);
      if (!id) { id = ids.size + 1; ids.set(key, id); out.push('v ' + key); }
      face.push(id);
      if (face.length === 3) { out.push('f ' + face.join(' ')); face.length = 0; }
    }
  };
  b.types.forEach(t => add(t.name + '_' + ruleText(t.rule).replace('/', '_'), builtMesh(b, 'type', {plates: false, only: t.id})));
  if (plates) {
    const M = new Mesh();
    for (const m of b.mods) { const x0 = m.i * b.v.cell, y0 = m.j * b.v.cell; M.box(x0 + .02, y0 + .02, m.L * LEVEL, x0 + b.v.cell - .02, y0 + b.v.cell - .02, m.L * LEVEL + SLAB, WHITE); }
    add('floor_plates', M.done());
  }
  return out.join('\n') + '\n';
}
// Footprint of a module's layer z in world orientation (for plan drawings).
export const layerOf = (b, m, z) => b.types[m.type].rots[m.rot].layers[z];

// ---- 6 · Tectonics: the assembly read as a building -----------------------------------------------
// Each storey falls in a zone (base, middle, crown) with its own material. Slabs run continuously
// under every built cell and over the roofs below, with an overhang at open edges. Each module is
// hollowed: sub-cells its automaton fills on most layers stay solid as cores, and the edges of its
// footprint become partitions. Outer sides become facade panels, one per sub-cell column: glass with
// a mullion where the module's side is porous (below the glazing share), solid wall where it is dense;
// base facades sit deep behind the slab edge. Roofs left open become terraces with planting and glass
// rails, and ramps climb from a pair of terraces onto the roof of the storey above.
export const TECTONIC_DEFAULTS = {base: 2, crown: 2, slab: .35, overhang: .6, glazing: .55, hollow: .6, green: .5, ramps: true, parts: null, partFit: 1, partHeight: 1, partTurn: false,
  colors: {base: '#e9e7e1', middle: '#b98d5e', crown: '#2b2f33', glass: '#9fb4c0', plant: '#56703f', slab: '#f2f1ec'}};
const hex = s => [1, 3, 5].map(k => parseInt(s.slice(k, k + 2), 16));
export function tectonics(b, P = TECTONIC_DEFAULTS, seed = 1) {
  const v = b.v, cell = v.cell, n = v.cols * v.rows, r = rng(seed), C = Object.fromEntries(Object.entries(P.colors).map(([k, c]) => [k, hex(c)]));
  const storeys = b.mods.reduce((a, m) => Math.max(a, m.L + 1), 0);
  const built = [...Array(storeys + 1)].map((_, L) => { const o = new Uint8Array(n); if (L < storeys) for (let k = 0; k < n; k++) o[k] = b.placed[L][k] >= 0 ? 1 : 0; return o; });
  const zone = L => L < P.base ? 'base' : L >= storeys - P.crown ? 'crown' : 'middle';
  const G = {}, mesh = name => G[name] || (G[name] = new Mesh());
  const nb = (k, d) => { const i = k % v.cols + DI[d], j = Math.floor(k / v.cols) + DJ[d]; return i < 0 || j < 0 || i >= v.cols || j >= v.rows ? -1 : j * v.cols + i; };
  const shade = (c, f) => c.map(x => Math.max(0, Math.min(255, Math.round(x * f))));
  const stats = {storeys, slabArea: 0, glass: 0, solid: 0, cores: 0, partitions: 0, planted: 0, terraces: 0, ramps: 0, parts: 0};
  // Parts: the most used type gets part 1, the next part 2, and so on, wrapping round the kit.
  const kit = P.parts && P.parts.length ? P.parts : null, counts = b.counts();
  const rank = b.types.map(t => t.id).sort((a, c) => counts[c] - counts[a]), inst = kit ? kit.map(() => []) : [];
  const partOf = kit ? type => rank.indexOf(type) % kit.length : null, slabsOn = !kit || P.partSlabs !== false;
  const w = cell / S, th = P.slab;
  // Glazing is a share: every exterior panel is ranked by how porous its module side is (with a tiny
  // fixed tie-break), and the most porous share becomes glass.
  const jit = (L, k, d, t) => (((k * 73856093) ^ (L * 19349663) ^ ((d * S + t) * 83492791)) >>> 0) % 1000 / 1e5;
  const solidity = (L, k, d, t) => {
    const m = b.mods[b.placed[L][k]], face = b.types[m.type].rots[m.rot].faces[d];
    let s = 0; for (let z = 0; z < Z; z++) s += face[t * Z + z];
    return s / Z + jit(L, k, d, t);
  };
  const all = [];
  for (let L = 0; L < storeys; L++) for (let k = 0; k < n; k++) if (built[L][k])
    for (let d = 0; d < 4; d++) { const m2 = nb(k, d); if (m2 < 0 || !built[L][m2]) for (let t = 0; t < S; t++) all.push(solidity(L, k, d, t)); }
  all.sort((a, c) => a - c);
  const glassBelow = P.glazing >= 1 ? Infinity : all.length ? all[Math.floor(P.glazing * all.length)] : 0;
  for (let L = 0; L <= storeys; L++) {
    const z0 = L * LEVEL, zb = z0 + th, zt = (L + 1) * LEVEL, here = built[L], below = L ? built[L - 1] : null;
    const slabSet = k => here[k] || (below && below[k]);
    for (let k = 0; k < n; k++) {
      if (!slabSet(k)) continue;
      const i = k % v.cols, j = (k - i) / v.cols, open = [0, 1, 2, 3].map(d => { const m = nb(k, d); return m < 0 || !slabSet(m); });
      const o = d => open[d] ? P.overhang : 0;
      if (!slabsOn && !here[k]) continue;
      if (slabsOn) { mesh('slab').box(i * cell - o(2), j * cell - o(3), z0, (i + 1) * cell + o(0), (j + 1) * cell + o(1), zb, C.slab); stats.slabArea += cell * cell; }
      const x0 = i * cell, y0 = j * cell;
      if (here[k] && partOf) {
        // Kit of parts: the module's type picks a part; it fills the module, turned with the module.
        // Bigger parts are placed on fewer modules (one in size² on average), so they overlap rather than pile up.
        const m = b.mods[b.placed[L][k]], zn = zone(L), pi = partOf(m.type), sz = P.partSize || 1;
        const c = shade(P.partColors && P.partColors[pi] ? P.partColors[pi] : C[zn], .85 + .3 * r());
        if (r() < 1 / (sz * sz)) {
          inst[pi].push(x0 + cell / 2, y0 + cell / 2, slabsOn ? zb : z0, cell * P.partFit * sz, cell * P.partFit * sz, (slabsOn ? zt - zb : LEVEL) * P.partHeight * (1 + (sz - 1) * .7),
            m.rot * Math.PI / 2 + (P.partTurn ? Math.floor(r() * 4) * Math.PI / 2 : 0), c[0] / 255, c[1] / 255, c[2] / 255);
          stats.parts++;
        }
      } else if (here[k]) {
        const m = b.mods[b.placed[L][k]], R = b.types[m.type].rots[m.rot], zn = zone(L), mat = C[zn];
        // Cores and partitions from the automaton's layers.
        const count = new Uint8Array(SS);
        for (const l of R.layers) for (let q = 0; q < SS; q++) count[q] += l[q];
        const T = 2 + Math.round(P.hollow * 4);
        for (let q = 0; q < SS; q++) if (count[q] >= T) {
          const x = q % S, y = (q - x) / S;
          mesh(zn).box(x0 + x * w + .05, y0 + y * w + .05, zb, x0 + (x + 1) * w - .05, y0 + (y + 1) * w - .05, zt, shade(mat, .86)); stats.cores++;
        }
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const a = count[idx(x, y)] > 0;
          if (x + 1 < S && a !== (count[idx(x + 1, y)] > 0)) { const xx = x0 + (x + 1) * w; mesh(zn).box(xx - .05, y0 + y * w, zb, xx + .05, y0 + (y + 1) * w, zt - .3, shade(mat, 1.08)); stats.partitions++; }
          if (y + 1 < S && a !== (count[idx(x, y + 1)] > 0)) { const yy = y0 + (y + 1) * w; mesh(zn).box(x0 + x * w, yy - .05, zb, x0 + (x + 1) * w, yy + .05, zt - .3, shade(mat, 1.08)); stats.partitions++; }
        }
        // Facade on sides facing open air.
        const recess = zn === 'base' ? .9 : .12;
        for (let d = 0; d < 4; d++) {
          const m2 = nb(k, d); if (m2 >= 0 && here[m2]) continue;
          for (let t = 0; t < S; t++) {
            const glass = solidity(L, k, d, t) < glassBelow, depth = glass ? .05 : .22, a0 = t * w, a1 = (t + 1) * w;
            // Panel rectangle in plan for side d at the recess line.
            const rect = (dep, from, to) => d === 0 ? [x0 + cell - recess - dep, y0 + from, x0 + cell - recess, y0 + to]
              : d === 2 ? [x0 + recess, y0 + from, x0 + recess + dep, y0 + to]
              : d === 1 ? [x0 + from, y0 + cell - recess - dep, x0 + to, y0 + cell - recess] : [x0 + from, y0 + recess, x0 + to, y0 + recess + dep];
            const [px0, py0, px1, py1] = rect(depth, a0, a1);
            if (glass) {
              // Panes always in the crown (dark glass); elsewhere only if asked, so rooms show through frames.
              if (P.panes || zn === 'crown') mesh('glass').box(px0, py0, zb, px1, py1, zt, zn === 'crown' ? shade(mat, .8) : C.glass);
              stats.glass++;
              const fc = zn === 'crown' ? shade(mat, .6) : shade(mat, .75), [mx0, my0, mx1, my1] = rect(.16, a0, a0 + .07);
              mesh('frame').box(mx0, my0, zb, mx1, my1, zt, fc);
              const [hx0, hy0, hx1, hy1] = rect(.12, a0, a1);
              mesh('frame').box(hx0, hy0, zt - .12, hx1, hy1, zt, fc);
              mesh('frame').box(hx0, hy0, zb, hx1, hy1, zb + .9, shade(fc, 1.1));
            } else { mesh(zn).box(px0, py0, zb, px1, py1, zt, mat); stats.solid++; }
          }
        }
      } else {
        // Terrace: the roof of the storey below. Planting and a glass rail at open edges.
        stats.terraces++;
        if (r() < P.green) {
          stats.planted++;
          for (let c = 0, m = 1 + Math.floor(r() * (2 + 4 * P.green)); c < m; c++) {
            const sx = .4 + r() * .9, sy = .4 + r() * .9, h = .3 + r() * 1.3 * P.green, px = x0 + r() * (cell - sx), py = y0 + r() * (cell - sy);
            mesh('plant').box(px, py, zb, px + sx, py + sy, zb + h, shade(C.plant, .75 + r() * .5));
          }
        }
        for (let d = 0; d < 4; d++) {
          const m2 = nb(k, d); if (m2 >= 0 && slabSet(m2)) continue;
          const e = P.overhang + .05, [ax0, ay0, ax1, ay1] = d === 0 ? [x0 + cell + e - .04, y0, x0 + cell + e, y0 + cell] : d === 2 ? [x0 - e, y0, x0 - e + .04, y0 + cell]
            : d === 1 ? [x0, y0 + cell + e - .04, x0 + cell, y0 + cell + e] : [x0, y0 - e, x0 + cell, y0 - e + .04];
          mesh('glass').box(ax0, ay0, zb, ax1, ay1, zb + 1, C.glass);
        }
      }
    }
    // Ramps: two terrace cells in a line at this level lead up onto the roof of a cell built here.
    if (P.ramps && slabsOn && L > 0 && L < storeys) {
      const used = new Uint8Array(n);
      for (let k = 0; k < n && stats.ramps < 3 * storeys; k++) {
        if (!here[k] || built[L + 1][k] || used[k] || r() > .25) continue;
        for (let d = 0; d < 4; d++) {
          const a1 = nb(k, d), a2 = a1 < 0 ? -1 : nb(a1, d);
          if (a2 < 0 || here[a1] || here[a2] || !below[a1] || !below[a2] || used[a1] || used[a2]) continue;
          used[k] = used[a1] = used[a2] = 1; stats.ramps++;
          const i = k % v.cols, j = (k - i) / v.cols, cx = (i + .5) * cell, cy = (j + .5) * cell, hw = cell * .28;
          // From the far edge of a2 (on the terrace) up to the shared edge of a1 and k (on the roof above).
          const far = cell * 2.5, near = cell * .5, za = zb, zc = (L + 1) * LEVEL + th, T2 = .25;
          const P0 = s => [cx + DI[d] * s, cy + DJ[d] * s], side = [-DJ[d] * hw, DI[d] * hw];
          const [ax, ay] = P0(far), [bx, by] = P0(near);
          const c4 = (x, y, z) => [[x - side[0], y - side[1], z], [x + side[0], y + side[1], z]];
          const [p1, p2] = c4(ax, ay, za - T2), [p3, p4] = c4(bx, by, zc - T2), [q1, q2] = c4(ax, ay, za), [q3, q4] = c4(bx, by, zc);
          mesh('ramp').hexa([p1, p2, p4, p3, q1, q2, q4, q3], C.slab);
          break;
        }
      }
    }
  }
  const groups = Object.fromEntries(Object.entries(G).map(([k, m]) => [k, m.done()]));
  const instances = kit ? kit.map((part, i) => ({part, data: new Float32Array(inst[i])})).filter(x => x.data.length) : [];
  return {groups, stats, zone, storeys, instances, partOf, rank};
}
export function tectonicOBJ(t) {
  const out = ['# MORPH building, metres, Z up, one group per material'], ids = new Map();
  for (const [name, mesh] of Object.entries(t.groups)) {
    out.push('g ' + name); const face = [];
    for (let p = 0; p < mesh.pos.length; p += 3) {
      const key = mesh.pos[p].toFixed(3) + ' ' + mesh.pos[p + 1].toFixed(3) + ' ' + mesh.pos[p + 2].toFixed(3);
      let id = ids.get(key); if (!id) { id = ids.size + 1; ids.set(key, id); out.push('v ' + key); }
      face.push(id); if (face.length === 3) { out.push('f ' + face.join(' ')); face.length = 0; }
    }
  }
  return out.join('\n') + '\n';
}

// A part from the server (positions, triangle indices; Z up) normalised to fill a module: x and y
// centred in [-0.5, 0.5], z in [0, 1], each axis scaled on its own. Flat normals per triangle.
export function normalisePart({pos, idx}) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[i + a]); hi[a] = Math.max(hi[a], pos[i + a]); }
  const span = hi.map((h, a) => h - lo[a] || 1), P = new Float32Array(idx.length * 3), N = new Float32Array(idx.length * 3);
  const at = (v, a) => a < 2 ? (pos[3 * v + a] - lo[a]) / span[a] - .5 : (pos[3 * v + 2] - lo[2]) / span[2];
  for (let f = 0; f < idx.length; f += 3) {
    const p = [0, 1, 2].map(c => [0, 1, 2].map(a => at(idx[f + c], a)));
    const u = p[1].map((v, a) => v - p[0][a]), w = p[2].map((v, a) => v - p[0][a]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    for (let c = 0; c < 3; c++) { P.set(p[c], 3 * (f + c)); N.set(n.map(x => x / l), 3 * (f + c)); }
  }
  return {pos: P, nrm: N, faces: idx.length / 3, aspect: span};
}
// The kit for Rhino: each part once (in a 1 m module box) and one row per placed instance.
export function partsKitOBJ(t) {
  const out = ['# MORPH kit of parts: each part in a 1 x 1 x 1 m box (x, y centred, z from 0), Z up'];
  let base = 1;
  t.instances.forEach(({part}, i) => {
    out.push('g part_' + (i + 1));
    for (let p = 0; p < part.pos.length; p += 3) out.push(`v ${part.pos[p].toFixed(4)} ${part.pos[p + 1].toFixed(4)} ${part.pos[p + 2].toFixed(4)}`);
    for (let f = 0; f < part.pos.length / 3; f += 3) out.push(`f ${base + f} ${base + f + 1} ${base + f + 2}`);
    base += part.pos.length / 3;
  });
  return out.join('\n') + '\n';
}
export function partsPlacementCSV(t) {
  const rows = ['part,x,y,z,scale_x,scale_y,scale_z,rotation_deg'];
  t.instances.forEach(({data}, i) => {
    for (let q = 0; q < data.length; q += 10)
      rows.push([i + 1, ...[0, 1, 2, 3, 4, 5].map(a => data[q + a].toFixed(3)), Math.round(data[q + 6] * 180 / Math.PI) % 360].join(','));
  });
  return rows.join('\n') + '\n';
}