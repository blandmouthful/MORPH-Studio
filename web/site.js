// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
import {regions, cloud, ply, plans, linework, lineworkSVG, Builder, builtMesh, catalogueMesh, builtOBJ, ruleText, layerOf, tectonics, tectonicOBJ, normalisePart, partsKitOBJ, partsPlacementCSV, LEVEL, S} from './morph.js';
import {Viewer} from './sitegl.js';
import {figure} from './figures.js';

const el = id => document.getElementById(id);

// Empty viewports show a line drawing of their own step, which answers the pointer, until the step has content.
const figures = {};
for (const e of document.querySelectorAll('.empty')) {
  const f = figure(e.querySelector('.fig'), e.querySelector('.fig').dataset.fig, e);
  if (f) figures[e.id] = f;
}
function fill(id) {
  const e = el(id);
  if (!e || e.hidden) return;
  e.hidden = true;
  if (figures[id]) { figures[id].destroy(); delete figures[id]; }
}
// Sidebar read-out per step, and the step in view.
const step = (n, text) => { el('st' + n).textContent = text; };
const navLinks = [...document.querySelectorAll('.steps a')];
const spy = new IntersectionObserver(entries => {
  for (const en of entries) if (en.isIntersecting)
    for (const a of navLinks) { if (a.hash === '#' + en.target.id) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); }
}, {rootMargin: '-35% 0px -60% 0px'});
for (const s of document.querySelectorAll('main section')) spy.observe(s);
async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await r.json();
  if (!r.ok) throw Error(data.error || r.statusText);
  return data;
}
function download(name, content, type) {
  const url = typeof content === 'string' && content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content], {type}));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  if (!url.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fmt = n => n.toLocaleString('en-US', {maximumFractionDigits: 1});
const num = id => Number(el(id).value);
const rgb = c => 'rgb(' + c.join(',') + ')';

// Range read-outs.
const OUTS = {k: ['kOut', ''], maxH: ['maxHOut', ' m'], open: ['openOut', '%', 100], soft: ['softOut', ''], cell: ['cellOut', ' m'],
  smooth: ['smoothOut', ' passes'], island: ['islandOut', ' cells'], types: ['typesOut', ''], reuse: ['reuseOut', ''], caps: ['capsOut', '%', 100], variety: ['varietyOut', ''],
  agents: ['agentsOut', ''], speed: ['speedOut', ' steps/frame'], tSlab: ['tSlabOut', ' m'], tOver: ['tOverOut', ' m'],
  tGlaze: ['tGlazeOut', '%', 100], tHollow: ['tHollowOut', ''], tGreen: ['tGreenOut', '%', 100], rStrength: ['rStrengthOut', ''],
  pDenoise: ['pDenoiseOut', ''], pFit: ['pFitOut', ''], pSize: ['pSizeOut', ' modules'], pHeight: ['pHeightOut', ''],
  lRoom: ['lRoomOut', ' m'], lDoors: ['lDoorsOut', '%', 100], lErode: ['lErodeOut', '%', 100]};
for (const [id, [out, unit, k]] of Object.entries(OUTS)) {
  const show = () => { el(out).textContent = Math.round(num(id) * (k || 1) * 100) / 100 + unit; };
  el(id).addEventListener('input', show); show();
}

// ---- 1 · Aerial and boundary -------------------------------------------------
const src = document.createElement('canvas');
src.width = src.height = 0;   // no image yet
let poly = [], closed = false, busy = false;
let last = null, site = null, plan = null, lines = null, build = null, raf = 0, showing = 'asm';
const cloudView = new Viewer(el('cloud')), builtView = new Viewer(el('built')), tectView = new Viewer(el('tect'));
window.morphViews = {cloudView, builtView, tectView}; // for scripted screenshots

function size() { return [src.width, src.height]; }
function mpp() { return num('widthM') / src.width; }

el('file').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const s = 640 / Math.max(img.width, img.height);
    const w = Math.max(256, Math.floor(img.width * s / 64) * 64), h = Math.max(256, Math.floor(img.height * s / 64) * 64);
    src.width = w; src.height = h;
    const k = Math.max(w / img.width, h / img.height), ctx = src.getContext('2d');
    ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    for (const id of ['aerial', 'paint', 'regionMap']) { el(id).width = w; el(id).height = h; }
    for (const id of ['paint', 'regionMap']) el(id).getContext('2d').clearRect(0, 0, w, h);
    poly = []; closed = false;
    el('aerialTag').textContent = file.name + ' · ' + w + ' × ' + h + ' px';
    fill('e1'); step(1, w + ' × ' + h + ' px');
    drawAerial(); updateSite();
  } catch (err) { el('siteStats').textContent = 'Could not read that image. ' + err.message; }
  finally { e.target.value = ''; }
};

function drawAerial(hover) {
  const c = el('aerial'), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!src.width) return;
  ctx.drawImage(src, 0, 0);
  if (closed) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.rect(0, 0, c.width, c.height); tracePoly(ctx); ctx.fill('evenodd'); }
  ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.beginPath(); tracePoly(ctx, !closed && hover);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  poly.forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x, y, i === 0 && !closed ? 6 : 3, 0, 7); ctx.fill(); });
}
function tracePoly(ctx, hover) {
  poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  if (hover) ctx.lineTo(...hover);
  if (closed) ctx.closePath();
}
function canvasPoint(e) {
  const c = el('aerial'), r = c.getBoundingClientRect();
  return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
}
el('aerial').onclick = e => {
  if (!src.width || closed) return;
  const p = canvasPoint(e);
  if (poly.length >= 3 && Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]) < 12) closed = true;
  else poly.push(p);
  drawAerial(); updateSite();
};
el('aerial').onmousemove = e => { if (src.width && !closed && poly.length) drawAerial(canvasPoint(e)); };
el('whole').onclick = () => {
  if (!src.width) return;
  const [w, h] = size(); poly = [[1, 1], [w - 1, 1], [w - 1, h - 1], [1, h - 1]]; closed = true; drawAerial(); updateSite();
};
el('clearPoly').onclick = () => { poly = []; closed = false; drawAerial(); updateSite(); };
el('widthM').oninput = updateSite;

function polyArea() {
  let a = 0;
  poly.forEach(([x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; a += x * v - u * y; });
  return Math.abs(a) / 2;
}
function updateSite() {
  if (!src.width) return;
  const [w, h] = size(), m = mpp();
  el('siteStats').textContent = 'Image  ' + fmt(w * m) + ' × ' + fmt(h * m) + ' m  (' + m.toFixed(3) + ' m/px)\n' +
    (closed ? 'Site   ' + fmt(polyArea() * m * m) + ' m², ' + poly.length + ' corners' : 'Boundary: ' + (poly.length ? poly.length + ' points, not closed' : 'not drawn'));
  step(1, closed ? fmt(polyArea() * m * m) + ' m²' : 'no boundary');
  el('sense').disabled = !(closed && el('checkpoint').value) || busy;
  el('renderBtn').disabled = busy || !tect || !el('checkpoint').value;
  el('genParts').disabled = busy || !build || !build.done || !el('checkpoint').value;
}

// ---- 2 · Sensing: one painting -------------------------------------------------
el('connect').onclick = async () => {
  try {
    const m = await api('models');
    el('checkpoint').replaceChildren(...m.checkpoints.map(n => new Option(n, n)));
    const sd15 = m.checkpoints.find(n => /v1-5|sd15|1\.5/i.test(n));
    if (sd15) el('checkpoint').value = sd15;
    el('job').textContent = m.checkpoints.length ? 'Models loaded.' : 'No checkpoints found in ComfyUI.';
  } catch (e) { el('job').textContent = 'Could not reach ComfyUI. ' + e.message; }
  updateSite();
};

function maskCanvas() {
  const [w, h] = size(), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff'; ctx.beginPath(); poly.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
  const d = ctx.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = d[4 * i] > 127 ? 1 : 0;
  return {png: c.toDataURL('image/png').split(',')[1], mask};
}
async function imageData(dataUrl, canvas) {
  const img = new Image(); img.src = dataUrl; await img.decode();
  if (img.naturalWidth !== src.width || img.naturalHeight !== src.height) throw Error('ComfyUI returned a different image size.');
  const off = document.createElement('canvas'); off.width = img.naturalWidth; off.height = img.naturalHeight;
  const ctx = off.getContext('2d', {willReadFrequently: true}); ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, off.width, off.height);
  if (canvas) canvas.getContext('2d').drawImage(img, 0, 0);
  return data;
}
async function job(body, label, status = el('job')) {
  const {id} = await api('sense', body);
  for (let n = 0; ; n++) {
    if (n > 300) throw Error('Timed out. Check the ComfyUI queue for ' + id);
    const r = await api('sense/' + id);
    status.textContent = label + ' · ' + r.state;
    if (r.state === 'complete') return {id, ...r};
    await new Promise(res => setTimeout(res, 1200));
  }
}
function senseBase() {
  const {png, mask} = maskCanvas();
  return {mask, base: {aerial: src.toDataURL('image/jpeg', .92).split(',')[1], mask: png,
    seed: num('seed'), denoise: num('denoise'), checkpoint: el('checkpoint').value, depth: false}};
}
async function paintOnce(prompt, canvas, label, status) {
  const {mask, base} = senseBase();
  const r = await job({...base, prompt}, label, status);
  return {paint: await imageData(r.paint, canvas), mask, run: {id: r.id, prompt, seed: base.seed, denoise: base.denoise, checkpoint: base.checkpoint}};
}

el('sense').onclick = async () => {
  busy = true; updateSite(); el('job').textContent = 'Submitting…';
  try {
    last = await paintOnce(el('prompt').value, el('paint'), 'painting');
    el('job').textContent = 'Sensed';
    fill('e2'); step(2, '1 painting');
    applySense();
  } catch (e) { el('job').textContent = 'Sensing failed. ' + e.message; }
  finally { busy = false; updateSite(); }
};

const regionOpts = () => ({mpp: mpp(), k: num('k'), maxH: num('maxH'), open: num('open'), seed: num('seed')});
// Re-derive everything after the painting from the last ComfyUI result (no new render needed).
function applySense() {
  if (!last) return;
  site = regions(last.paint, last.mask, regionOpts());
  site.run = last.run;
  drawRegionMap(el('regionMap'), site);
  showCloud(true);
  slice();
}
function drawRegionMap(c, s) {
  const ctx = c.getContext('2d'), G = s.grain;
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, c.width, c.height);
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx; if (!s.site[g]) continue;
    const q = s.regions[s.label[g]], f = .25 + .75 * s.H[g] / (s.top || 1);
    ctx.fillStyle = rgb(q.rgb.map(v => Math.round(v * f))); ctx.fillRect(gx * G, gy * G, G, G);
  }
  ctx.fillStyle = '#08090a';
  for (let gy = 0; gy < s.gh; gy++) for (let gx = 0; gx < s.gw; gx++) {
    const g = gy * s.gw + gx; if (!s.site[g]) continue;
    if (gx + 1 < s.gw && s.site[g + 1] && s.label[g + 1] !== s.label[g]) ctx.fillRect(gx * G + G - .5, gy * G, 1, G);
    if (gy + 1 < s.gh && s.site[g + s.gw] && s.label[g + s.gw] !== s.label[g]) ctx.fillRect(gx * G, gy * G + G - .5, G, 1);
  }
}

// ---- 3 · Point cloud ------------------------------------------------------------
function showCloud(reframe) {
  if (!site) return;
  const first = !cloudView.layers.length;
  cloudView.clear();
  const c = cloud(site, {context: el('context').checked, soft: num('soft'), seed: num('seed')});
  cloudView.pointSize = 2 - .6 * num('soft');
  cloudView.addPoints(c);
  fill('e3'); step(3, Math.round(c.pos.length / 3000) + 'k points');
  // Near eye level, looking across the site, like a walk through the cloud.
  if (first || reframe) { cloudView.frame(); cloudView.pitch = .16; cloudView.dist *= .62; cloudView.target[2] = site.top * .3; cloudView.draw(); } else cloudView.draw();
  const byH = [...site.regions].sort((a, b) => b.height - a.height);
  el('cloudStats').textContent = 'Regions  ' + site.regions.length + ' from ' + site.k + ' colours · ' + site.regions.filter(q => !q.height).length + ' open\n' +
    'Heights  0 – ' + fmt(site.top) + ' m\nPoints   ' + fmt(c.pos.length / 3) + '\n' +
    byH.slice(0, 6).map(q => '  ' + String(Math.round(q.height)).padStart(3) + ' m  ' + fmt(q.area) + ' m²  sat ' + q.sat.toFixed(2)).join('\n');
  el('plyBtn').disabled = false;
}
for (const id of ['k', 'maxH', 'open']) el(id).onchange = applySense;
el('soft').onchange = () => showCloud();
el('context').onchange = () => showCloud();
el('plyBtn').onclick = () => site && download('morph-site-cloud.ply', ply(site, {soft: num('soft'), seed: num('seed')}), 'application/octet-stream');

// ---- 4 · Abstracted floor plans ------------------------------------------------------
const planOpts = () => ({cell: num('cell'), smooth: num('smooth'), minIsland: num('island')});
function slice() {
  if (!site) return;
  plan = plans(site, planOpts());
  drawLines();
  if (!plan.levels) { el('planStats').textContent = 'No plan cell reaches one storey. Raise the tallest region or lower the open ground.'; return; }
  fill('e4'); step(4, plan.levels + (plan.levels === 1 ? ' storey' : ' storeys'));
  startBuild();
  updateSite();
}
for (const id of ['cell', 'smooth', 'island']) el(id).onchange = slice;
const lineOpts = () => ({seed: num('seed'), room: num('lRoom'), doors: num('lDoors'), erode: num('lErode'), regions: el('lRegions').checked});
// Linework is a drawing of the same plans: it changes nothing the agents build on.
function drawLines() {
  const asLines = el('planStyle').value === 'lines';
  lines = plan && plan.levels ? linework(site, plan, lineOpts()) : null;
  el('lineCtl').hidden = !asLines; el('planSvg').disabled = !lines;
  el('planTag').textContent = asLines ? 'One plan per storey · outline, rooms split to size, region edges, door gaps and broken ends'
    : "One plan per storey · fill is the region's colour, thin lines are region edges";
  drawPlans(el('plans'), plan, null, asLines ? lines : null);
  if (!plan.levels) return;
  el('planStats').textContent = 'Grid     ' + plan.cols + ' × ' + plan.rows + ' cells of ' + plan.cell + ' m' + (asLines ? ', lines at ' + lines.f + ' m' : '') + '\n' +
    plan.areas.map((a, L) => 'L' + (L + 1) + ' +' + (L * LEVEL).toFixed(0).padStart(2) + ' m  ' + fmt(a).padStart(6) + ' m²' +
      (asLines ? '  ' + fmt(lines.levels[L].wall).padStart(5) + ' m wall' : '')).join('\n');
}
for (const id of ['planStyle', 'lRoom', 'lDoors', 'lErode', 'lRegions']) el(id).onchange = () => plan && drawLines();
el('planSvg').onclick = () => lines && download('morph-site-plans.svg', lineworkSVG(lines), 'image/svg+xml');

// Plan tiles, one per storey, cropped to the built extent. With a builder: plan cells dim, each placed
// module drawn with its floor pattern, unbuilt cells crossed once their storey is done, agents on top.
function drawPlans(canvas, v, b, lw) {
  const ctx = canvas.getContext('2d');
  let i0 = v.cols, i1 = -1, j0 = v.rows, j1 = -1;
  for (const o of v.occ) for (let k = 0; k < o.length; k++) if (o[k]) {
    const i = k % v.cols, j = (k - i) / v.cols; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  if (i1 < 0) { ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height); return; }
  i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(v.cols - 1, i1 + 1); j1 = Math.min(v.rows - 1, j1 + 1);
  const W = i1 - i0 + 1, Hn = j1 - j0 + 1, n = v.levels, cols = lw ? Math.min(n, 2) : n <= 2 ? n : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols);
  const top = 40, tw = canvas.width / cols, sc = Math.min((tw - 24) / W, 640 / Hn), th = Hn * sc + 34;
  if (canvas.height !== Math.ceil(top + rows * th)) canvas.height = Math.ceil(top + rows * th);
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const by = el('colorBy').value;
  for (let L = 0; L < n; L++) {
    const ox = (L % cols) * tw + 12, oy = top + Math.floor(L / cols) * th + 26, o = v.occ[L];
    const X = i => ox + (i - i0) * sc, Y = j => oy + (j1 + 1 - j) * sc;
    const levelDone = b && (b.done || b.L > L);
    if (lw) {
      const px = x => X(x / v.cell), py = y => Y(y / v.cell), segs = lw.levels[L].segs, wd = Math.max(1, sc / 10);
      ctx.fillStyle = '#fff';
      for (const q of segs) if (q[4] === 3) ctx.fillRect(px(q[0]), py(q[3]), Math.max(1, px(q[2]) - px(q[0])), Math.max(1, py(q[1]) - py(q[3])));
      ctx.lineCap = 'square';
      for (const [kind, style, width] of [[2, '#b5b5b5', wd * .8], [1, '#fff', wd], [0, '#fff', wd * 1.8]]) {
        ctx.strokeStyle = style; ctx.lineWidth = width; ctx.beginPath();
        for (const q of segs) if (q[4] === kind) { ctx.moveTo(px(q[0]), py(q[1])); ctx.lineTo(px(q[2]), py(q[3])); }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
      ctx.fillText('L' + (L + 1) + '  +' + (L * LEVEL).toFixed(1) + ' m  ·  ' + fmt(lw.levels[L].area) + ' m²', ox, oy - 9);
      continue;
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * v.cols + i; if (!o[k]) continue;
      const c = [...v.color.subarray(3 * k, 3 * k + 3)];
      if (!b) { ctx.fillStyle = rgb(c.map(x => Math.round(x * .62))); ctx.fillRect(X(i), Y(j + 1), sc, sc); continue; }
      const m = b.placed[L][k];
      ctx.fillStyle = '#232325'; ctx.fillRect(X(i), Y(j + 1), sc, sc);
      if (m >= 0) {
        const mod = b.mods[m], col = by === 'type' ? b.types[mod.type].color : by === 'paint' ? c : [232, 232, 226];
        ctx.fillStyle = rgb(col.map(x => Math.round(x * .35))); ctx.fillRect(X(i), Y(j + 1), sc, sc);
        const lay = layerOf(b, mod, 0), q = sc / S;
        ctx.fillStyle = rgb(col);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (lay[y * S + x]) ctx.fillRect(X(i) + x * q + .5, Y(j + 1) + (S - 1 - y) * q + .5, q - 1, q - 1);
        if (mod.cantilever) { ctx.strokeStyle = '#ededed'; ctx.lineWidth = 1; ctx.strokeRect(X(i) + 1.5, Y(j + 1) + 1.5, sc - 3, sc - 3); }
      } else if (levelDone) {
        ctx.strokeStyle = '#85858b'; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(X(i) + 3, Y(j + 1) + 3); ctx.lineTo(X(i + 1) - 3, Y(j) - 3); ctx.moveTo(X(i + 1) - 3, Y(j + 1) + 3); ctx.lineTo(X(i) + 3, Y(j) - 3); ctx.stroke();
      }
    }
    // Region edges (plans only), then the storey outline.
    const edges = (test, style, width) => {
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.beginPath();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * v.cols + i;
        if (i < i1 && test(k, k + 1)) { ctx.moveTo(X(i + 1), Y(j)); ctx.lineTo(X(i + 1), Y(j + 1)); }
        if (j < j1 && test(k, k + v.cols)) { ctx.moveTo(X(i), Y(j + 1)); ctx.lineTo(X(i + 1), Y(j + 1)); }
        if (i === i0 && o[k]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i), Y(j + 1)); }
        if (j === j0 && o[k]) { ctx.moveTo(X(i), Y(j)); ctx.lineTo(X(i + 1), Y(j)); }
      }
      ctx.stroke();
    };
    if (!b) edges((a, c) => o[a] && o[c] && v.region[a] !== v.region[c], 'rgba(8,9,10,.9)', 1);
    edges((a, c) => o[a] !== o[c], '#ededed', Math.max(1.2, sc / 8));
    if (b && !b.done && L === b.L) for (const a of b.agents) {
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1.5; ctx.beginPath();
      [...a.trail, [a.i, a.j]].forEach(([x, y], t) => t ? ctx.lineTo(X(x + .5), Y(y + .5)) : ctx.moveTo(X(x + .5), Y(y + .5)));
      ctx.stroke();
      ctx.fillStyle = '#fafafa'; ctx.beginPath(); ctx.arc(X(a.i + .5), Y(a.j + .5), Math.max(2.5, sc / 3), 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
    const count = b ? b.mods.filter(m => m.L === L).length + ' modules' : fmt(v.areas[L]) + ' m²';
    ctx.fillText('L' + (L + 1) + '  +' + (L * LEVEL).toFixed(1) + ' m  ·  ' + count, ox, oy - 9);
  }
}

// ---- 5 · Agents and catalogue -------------------------------------------------------
const buildOpts = seed => ({seed: seed === undefined ? num('agentSeed') : seed, maxTypes: num('types'), reuse: num('reuse'), agents: num('agents'), caps: num('caps'), variety: num('variety')});
function startBuild() {
  cancelAnimationFrame(raf);
  if (!plan || !plan.levels) return;
  build = new Builder(plan, buildOpts());
  el('grow').disabled = false; el('skip').disabled = false;
  fill('e5');
  let frame = 0, level = build.L;
  const tick = () => {
    build.step(num('speed'));
    drawPlans(el('asmPlans'), plan, build);
    el('asmStats').textContent = buildText(build);
    step(5, build.mods.length + ' modules · ' + build.types.length + ' types');
    if (build.done) { finishBuild(); return; }
    if (++frame % 20 === 0 || build.L !== level) { level = build.L; showBuilt(frame === 20); legend(); }
    raf = requestAnimationFrame(tick);
  };
  showBuilt(true);
  raf = requestAnimationFrame(tick);
}
function finishBuild() {
  cancelAnimationFrame(raf);
  build.finish();
  drawPlans(el('asmPlans'), plan, build);
  el('asmStats').textContent = buildText(build);
  step(5, build.mods.length + ' modules · ' + build.types.length + ' types');
  legend();
  el('objBtn').disabled = el('planPng').disabled = false;
  el('skip').disabled = true;
  showBuilt(true);
  buildTectonics(true);
  updateSite();
}
function buildText(b) {
  const s = b.stats();
  return 'Modules  ' + fmt(s.modules) + ' on ' + s.storeys + (s.storeys === 1 ? ' storey' : ' storeys') + ' · ' + fmt(s.floor) + ' m² of floor\n' +
    'Types    ' + s.types + ' grown · ' + s.used + ' used · mean fit ' + s.meanFit.toFixed(2) + '\n' +
    'Open     ' + s.voids + ' plan cells unbuilt · ' + s.cantilevers + ' cantilevers\n' +
    (b.done ? 'Done     step ' + b.t : 'Storey   L' + (b.L + 1) + ' · step ' + b.t + ' · ' + b.front.length + ' cells waiting');
}
function legend() {
  const counts = build.counts();
  el('legend').innerHTML = build.types.map((t, n) => '<span title="' + t.origin + '"><i style="background:' + rgb(t.color) + '"></i>' + t.name + ' ' + ruleText(t.rule) + ' · ' + counts[n] + '</span>').join('');
}
function showBuilt(reframe) {
  if (!build) return;
  builtView.clear();
  if (showing === 'cat') builtView.addMesh(catalogueMesh(build, {colorBy: el('colorBy').value === 'white' ? 'white' : 'type'}));
  else builtView.addMesh(builtMesh(build, el('colorBy').value, {plates: el('plates').checked}));
  if (reframe) { builtView.frame(); builtView.dist *= showing === 'cat' ? .75 : .68; builtView.pitch = .45; builtView.draw(); } else builtView.draw();
  for (const [id, v] of [['showAsm', 'asm'], ['showCat', 'cat']]) el(id).setAttribute('aria-pressed', showing === v);
  el('builtTag').textContent = showing === 'cat'
    ? 'Catalogue · ' + build.types.length + ' types in the order they were grown · bars are counts'
    : 'Assembly · ' + build.mods.length + ' modules · ' + build.types.length + ' types · seed ' + build.seed;
}
el('showAsm').onclick = () => { showing = 'asm'; showBuilt(true); };
el('showCat').onclick = () => { showing = 'cat'; showBuilt(true); };
for (const id of ['agentSeed', 'types', 'reuse', 'agents', 'caps', 'variety']) el(id).onchange = startBuild;
el('grow').onclick = startBuild;
el('skip').onclick = () => { if (build && !build.done) finishBuild(); };
el('plates').onchange = () => showBuilt();
el('colorBy').onchange = () => { showBuilt(); if (plan && build) drawPlans(el('asmPlans'), plan, build); };
el('objBtn').onclick = () => build && download('morph-site-assembly.obj', builtOBJ(build, el('plates').checked), 'text/plain');
el('planPng').onclick = () => download('morph-site-plans.png', el('asmPlans').toDataURL('image/png'));

// ---- 6 · Building ----------------------------------------------------------------------
// The finished assembly read as a building (tectonics in morph.js). A brief in words is read by the
// local language model into the controls below; the view can then be rendered by SD with ControlNet.
let tect = null, controlNets = [], kit = [], stopKit = false;
const COLOR_IDS = {base: 'cBase', middle: 'cMiddle', crown: 'cCrown', glass: 'cGlass', plant: 'cPlant', slab: 'cSlab'};
const TECT_IDS = {base: 'tBase', crown: 'tCrown', slab: 'tSlab', overhang: 'tOver', glazing: 'tGlaze', hollow: 'tHollow', green: 'tGreen'};
const tectParams = () => ({...Object.fromEntries(Object.entries(TECT_IDS).map(([k, id]) => [k, num(id)])), ramps: el('tRamps').checked, panes: el('tPanes').checked,
  parts: el('pUse').checked ? kit.map(p => p.mesh) : null, partFit: num('pFit'), partHeight: num('pHeight'), partTurn: el('pTurn').checked, partSize: num('pSize'), partSlabs: el('pSlabs').checked, partColors: el('pColour').checked ? kit.map(p => p.color) : null,
  colors: Object.fromEntries(Object.entries(COLOR_IDS).map(([k, id]) => [k, el(id).value]))});
function setTectParams(p) {
  for (const [k, id] of Object.entries(TECT_IDS)) { el(id).value = p[k]; el(id).dispatchEvent(new Event('input')); }
  el('tRamps').checked = p.ramps;
  for (const [k, id] of Object.entries(COLOR_IDS)) el(id).value = p.colors[k];
}
function buildTectonics(reframe) {
  if (!build || !build.done || !build.mods.length) return;
  tect = tectonics(build, tectParams(), num('agentSeed'));
  const first = !tectView.layers.length;
  tectView.clear();
  for (const m of Object.values(tect.groups)) if (m.pos.length) tectView.addMesh(m);
  for (const {part, data} of tect.instances) tectView.addInstances(part, data);
  if (first || reframe) { tectView.frame(); tectView.dist *= .82; tectView.pitch = .22; tectView.draw(); } else tectView.draw();
  fill('e6'); step(6, tect.storeys + ' storeys');
  const s = tect.stats, zones = {};
  for (let L = 0; L < tect.storeys; L++) (zones[tect.zone(L)] = zones[tect.zone(L)] || []).push(L + 1);
  el('tectStats').textContent = 'Zones    ' + ['base', 'middle', 'crown'].filter(z => zones[z]).map(z => z + ' L' + zones[z][0] + (zones[z].length > 1 ? '–' + zones[z].at(-1) : '')).join(' · ') +
    '\nSlabs    ' + fmt(s.slabArea) + ' m²\nFacade   ' + s.glass + ' glass · ' + s.solid + ' solid panels (' + Math.round(100 * s.glass / Math.max(1, s.glass + s.solid)) + '% glass)' +
    (s.parts ? '\nParts    ' + s.parts + ' modules built from ' + tect.instances.length + ' parts' : '\nRooms    ' + s.cores + ' cores · ' + s.partitions + ' partitions') + '\nTerraces ' + s.terraces + ' · ' + s.planted + ' planted · ' + s.ramps + ' ramps';
  el('tectTag').textContent = 'Building · ' + tect.storeys + ' storeys · from the assembly, seed ' + build.seed;
  el('tectObj').disabled = false;
  updateSite();
}
for (const id of [...Object.values(TECT_IDS), ...Object.values(COLOR_IDS), 'tRamps', 'tPanes']) el(id).addEventListener('change', () => buildTectonics());
el('tectObj').onclick = () => tect && download('morph-building.obj', tectonicOBJ(tect), 'text/plain');

el('readBrief').onclick = async () => {
  el('readBrief').disabled = true; el('briefJob').textContent = 'Reading the brief…';
  try {
    const r = await api('brief', {brief: el('brief').value, storeys: tect ? tect.storeys : plan ? plan.levels : 6, seed: num('rSeed')});
    setTectParams(r.params);
    el('renderPrompt').value = r.render_prompt;
    if (r.parts_prompt) el('partPrompt').value = r.parts_prompt;
    el('briefJob').textContent = r.model + ': ' + r.summary;
    buildTectonics();
  } catch (e) { el('briefJob').textContent = 'Could not read the brief. ' + e.message; }
  finally { el('readBrief').disabled = false; }
};

// The current view, cropped square to 512 px, and its edges (Sobel on luminance) as the ControlNet guide.
function viewImages() {
  tectView.draw();
  const c = el('tect'), side = Math.min(c.width, c.height), out = document.createElement('canvas');
  out.width = out.height = 512;
  const ctx = out.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(c, (c.width - side) / 2, (c.height - side) / 2, side, side, 0, 0, 512, 512);
  const d = ctx.getImageData(0, 0, 512, 512).data, lum = new Float32Array(512 * 512);
  for (let i = 0; i < lum.length; i++) lum[i] = .299 * d[4 * i] + .587 * d[4 * i + 1] + .114 * d[4 * i + 2];
  const g = document.createElement('canvas'); g.width = g.height = 512;
  const gx = g.getContext('2d'), e = gx.createImageData(512, 512);
  for (let y = 1; y < 511; y++) for (let x = 1; x < 511; x++) {
    const i = y * 512 + x, L = k => lum[k];
    const sx = L(i - 511) + 2 * L(i + 1) + L(i + 513) - L(i - 513) - 2 * L(i - 1) - L(i + 511);
    const sy = L(i + 511) + 2 * L(i + 512) + L(i + 513) - L(i - 513) - 2 * L(i - 512) - L(i - 511);
    const v = Math.hypot(sx, sy) > 60 ? 255 : 0;
    e.data[4 * i] = e.data[4 * i + 1] = e.data[4 * i + 2] = v; e.data[4 * i + 3] = 255;
  }
  for (let i = 3; i < e.data.length; i += 4) e.data[i] = 255;
  gx.putImageData(e, 0, 0);
  return {view: out.toDataURL('image/jpeg', .92), guide: g.toDataURL('image/png')};
}
el('renderBtn').onclick = async () => {
  busy = true; updateSite(); el('renderJob').textContent = 'Submitting…';
  try {
    if (!controlNets.length) controlNets = (await api('models')).controlnet || [];
    const control = controlNets.find(n => /canny/i.test(n)) || controlNets[0];
    if (!control) throw Error('No ControlNet model found in ComfyUI.');
    const {view, guide} = viewImages();
    el('guideImg').src = guide;
    const {id} = await api('visualise', {view: view.split(',')[1], guide: guide.split(',')[1], prompt: el('renderPrompt').value,
      seed: num('rSeed'), denoise: num('rDenoise'), strength: num('rStrength'), checkpoint: el('checkpoint').value, control});
    for (let n = 0; ; n++) {
      if (n > 300) throw Error('Timed out. Check the ComfyUI queue for ' + id);
      const r = await api('jobs/' + id);
      el('renderJob').textContent = 'render · ' + r.state;
      if (r.state === 'complete') { el('renderImg').src = r.image; break; }
      await new Promise(res => setTimeout(res, 1200));
    }
    el('renderTag').textContent = 'Edge guide from the view · SD render, denoise ' + num('rDenoise') + ', edge control ' + num('rStrength');
    el('renderJob').textContent = 'Rendered'; el('renderPng').disabled = false;
  } catch (e) { el('renderJob').textContent = 'Render failed. ' + e.message; }
  finally { busy = false; updateSite(); }
};
el('renderPng').onclick = () => el('renderImg').src && download('morph-building-render.png', el('renderImg').src);
// ---- 6 · Kit of parts: SD paints, Hunyuan3D lifts into 3D -------------------------------------
// Part k belongs to the k-th most used type (wrapping round), and is painted from the part prompt
// with a few words read from that type's automaton, or repainted from a colour region of the painting.
el('pSource').onchange = () => { for (const d of document.querySelectorAll('[data-source]')) d.hidden = d.dataset.source !== el('pSource').value; };
const typeRank = () => { const c = build.counts(); return build.types.map(t => t.id).sort((a, b) => c[b] - c[a]); };
function typeWords(t) {
  return [t.fill > .5 ? 'dense eroded mass pierced by deep voids' : t.fill < .35 ? 'branching porous lattice of thin struts' : 'twisted folded shell with interlocking ribs',
    t.top < .25 ? 'splitting into a perforated crown' : t.floor < .35 ? 'lifted on splayed legs' : 'stepping out in cantilevers'].join(', ');
}
// The k-th largest raised colour region, cropped square from the painting, everything else white.
function regionCrop(k) {
  const regs = site.regions.filter(q => q.height > 0).sort((a, b) => b.area - a.area), q = regs[k % regs.length], G = site.grain;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let g = 0; g < site.label.length; g++) if (site.site[g] && site.label[g] === q.id) {
    const gx = g % site.gw, gy = (g - gx) / site.gw; x0 = Math.min(x0, gx); x1 = Math.max(x1, gx); y0 = Math.min(y0, gy); y1 = Math.max(y1, gy);
  }
  const side = Math.max(24, (Math.max(x1 - x0, y1 - y0) + 1) * G * 1.15), cx = (x0 + x1 + 1) * G / 2, cy = (y0 + y1 + 1) * G / 2;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d'), out = ctx.createImageData(512, 512), d = last.paint.data;
  for (let v = 0; v < 512; v++) for (let u = 0; u < 512; u++) {
    const px = Math.floor(cx - side / 2 + u * side / 512), py = Math.floor(cy - side / 2 + v * side / 512), o = 4 * (v * 512 + u);
    let rgb = [255, 255, 255];
    if (px >= 0 && py >= 0 && px < site.w && py < site.h) {
      const g = Math.floor(py / G) * site.gw + Math.floor(px / G), i = 4 * (py * site.w + px);
      if (site.site[g] && site.label[g] === q.id) rgb = [d[i], d[i + 1], d[i + 2]];
    }
    out.data.set([...rgb, 255], o);
  }
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/png');
}
function partFigure(k, image, caption) {
  let f = el('partStrip').children[k];
  if (!f) { f = document.createElement('figure'); f.append(document.createElement('img'), document.createElement('figcaption')); el('partStrip').append(f); }
  if (image) f.querySelector('img').src = image;
  f.querySelector('figcaption').textContent = caption;
}
el('genParts').onclick = async () => {
  busy = true; stopKit = false; updateSite(); el('stopParts').disabled = false;
  kit = []; el('partStrip').replaceChildren(); fill('e7');
  const n = num('pCount'), rank = typeRank(), fromPainting = el('pSource').value === 'painting';
  try {
    for (let k = 0; k < n && !stopKit; k++) {
      const type = build.types[rank[k % rank.length]], prompt = typeWords(type) + ', ' + el('partPrompt').value;
      const source = fromPainting ? regionCrop(k) : null;
      partFigure(k, source, 'P' + (k + 1) + ' · ' + type.name + ' · queued');
      const t0 = performance.now();
      const {id} = await api('part', {prompt, seed: (num('pSeed') + k) % 2147483648, checkpoint: el('checkpoint').value,
        faces: num('pFaces'), octree: num('pOctree'), denoise: num('pDenoise'), source: source ? source.split(',')[1] : undefined});
      let r;
      for (let i = 0; ; i++) {
        if (i > 450) throw Error('Timed out. Check the ComfyUI queue for ' + id);
        r = await api('part/' + id);
        el('partJob').textContent = 'Part ' + (k + 1) + ' / ' + n + ' · ' + r.state + ' · ' + Math.round((performance.now() - t0) / 1000) + ' s';
        if (r.state === 'complete') break;
        await new Promise(res => setTimeout(res, 2000));
      }
      const mesh = normalisePart(r);
      kit.push({mesh, image: r.image, color: await imageColour(r.image), type: type.id, seconds: Math.round((performance.now() - t0) / 1000)});
      partFigure(k, r.image, 'P' + (k + 1) + ' · ' + type.name + ' · ' + fmt(mesh.faces) + ' faces · ' + kit.at(-1).seconds + ' s');
      el('pUse').disabled = false; el('pUse').checked = true;
      el('kitObj').disabled = el('kitCsv').disabled = false;
      buildTectonics();
    }
    el('partJob').textContent = (stopKit ? 'Stopped: ' : 'Kit complete: ') + kit.length + ' parts.';
    el('partTag').textContent = 'Kit of parts · ' + kit.length + ' parts · ' + (fromPainting ? 'from painting regions' : 'from the prompt') + ' · Hunyuan3D 2.0';
  } catch (e) { el('partJob').textContent = 'Parts failed. ' + e.message; }
  finally { busy = false; el('stopParts').disabled = true; updateSite(); }
};
el('stopParts').onclick = () => { stopKit = true; el('partJob').textContent = 'Stopping after this part…'; };
for (const id of ['pUse', 'pFit', 'pHeight', 'pTurn', 'pSize', 'pSlabs', 'pColour']) el(id).addEventListener('change', () => buildTectonics());
el('kitObj').onclick = () => tect && tect.instances.length && download('morph-kit-of-parts.obj', partsKitOBJ(tect), 'text/plain');
el('kitCsv').onclick = () => tect && tect.instances.length && download('morph-kit-placements.csv', partsPlacementCSV(tect), 'text/csv');// Mean colour of an image's object: pixels that are not pale, unsaturated background.
async function imageColour(src) {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d', {willReadFrequently: true}); ctx.drawImage(img, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data, sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    if (mx > 200 && (mx - mn) / mx < .12) continue;
    sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++;
  }
  return n ? sum.map(v => Math.round(v / n)) : [220, 220, 215];
}