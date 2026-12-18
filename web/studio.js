// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
import {regions, cloud, ply, plans, linework, lineworkSVG, normalisePart, Mesh, LEVEL, rng} from './morph.js';
import {Kitbash, INTENT_DEFAULTS, massOBJ} from './kitbash.js';
import {transform, TF_DEFAULTS} from './transform.js';
import {catalogue, profileWords, scanImage, chunkMesh, catalogueJSON, piecesOBJ} from './catalogue.js';
import {derive, library, fieldSkin, plateField, derivativeOBJ, DERIVE_DEFAULTS} from './derive.js';
import {planSystems, systemsReserve, buildSystems, SYS_DEFAULTS} from './systems.js';
import {units, unitMesh, unitsMesh} from './units.js';
import {genome} from './genome.js';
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
function unfill(id) {   // back to the empty state, with its figure
  const e = el(id);
  if (!e || !e.hidden) return;
  e.hidden = false;
  const f = figure(e.querySelector('.fig'), e.querySelector('.fig').dataset.fig, e);
  if (f) figures[id] = f;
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
// Prompt boxes hold a suggestion in grey (the placeholder); it is used until something is typed.
const text = id => el(id).value.trim() || el(id).placeholder;
const rgb = c => 'rgb(' + c.join(',') + ')';

// Range read-outs.
const OUTS = {k: ['kOut', ''], maxH: ['maxHOut', ' m'], open: ['openOut', '%', 100], soft: ['softOut', ''],
  lRoom: ['lRoomOut', ' m'], lDoors: ['lDoorsOut', '%', 100], lErode: ['lErodeOut', '%', 100],
  cLoc: ['cLocOut', ''], cReach: ['cReachOut', ' m'], cFam: ['cFamOut', ''], cKeep: ['cKeepOut', '%', 100], cDenoise: ['cDenoiseOut', ''],
  uInhabit: ['uInhabitOut', '%', 100], uOpen: ['uOpenOut', ''], uFam: ['uFamOut', '']};
for (const [id, [out, unit, k]] of Object.entries(OUTS)) {
  const show = () => { el(out).textContent = Math.round(num(id) * (k || 1) * 100) / 100 + unit; };
  el(id).addEventListener('input', show); show();
}

// ---- 1 · Aerial and boundary -------------------------------------------------
const src = document.createElement('canvas');
src.width = src.height = 0;   // no image yet
let poly = [], closed = false, busy = false;
let last = null, site = null, plan = null, lines = null, kb = null, raf = 0;
const cloudView = new Viewer(el('cloud')), massView = new Viewer(el('mass'));
const catView = new Viewer(el('cat')), derView = new Viewer(el('der'));
catView.quality = derView.quality = true;   // shadows, ambient occlusion and outline edges once the view is still
window.morphViews = {cloudView, massView, catView, derView}; // for scripted screenshots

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
  el('kGrow').disabled = !plan || !plan.levels;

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
    last = await paintOnce(text('prompt'), el('paint'), 'painting');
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
const PLAN = {cell: 3, smooth: 1, minIsland: 4};   // the storey grid under the linework
function slice() {
  if (!site) return;
  plan = plans(site, PLAN);
  drawLines();
  if (!plan.levels) { el('planStats').textContent = 'No part of the cloud reaches one storey. Raise the tallest region or lower the open ground.'; return; }
  fill('e4'); step(4, plan.levels + (plan.levels === 1 ? ' storey' : ' storeys'));
  startMass();
  updateSite();
}
const lineOpts = () => ({seed: num('seed'), room: num('lRoom'), doors: num('lDoors'), erode: num('lErode'), regions: el('lRegions').checked});
function drawLines() {
  lines = plan && plan.levels ? linework(site, plan, lineOpts()) : null;
  el('planSvg').disabled = !lines;
  if (!lines) { const c = el('plans'); c.getContext('2d').fillStyle = '#08090a'; c.getContext('2d').fillRect(0, 0, c.width, c.height); return; }
  drawPlans(el('plans'), plan, lines);
  el('planStats').textContent = 'Lines at ' + lines.f + ' m\n' +
    plan.areas.map((a, L) => 'L' + (L + 1) + ' +' + (L * LEVEL).toFixed(0).padStart(2) + ' m  ' + fmt(lines.levels[L].area).padStart(6) + ' m²  ' +
      fmt(lines.levels[L].wall).padStart(5) + ' m wall').join('\n');
}
for (const id of ['lRoom', 'lDoors', 'lErode', 'lRegions']) el(id).onchange = () => { if (plan && plan.levels) { drawLines(); startMass(); } };
el('planSvg').onclick = () => lines && download('morph-site-plans.svg', lineworkSVG(lines), 'image/svg+xml');

// Linework tiles, one per storey, cropped to the plans' extent.
function drawPlans(canvas, v, lw) {
  const ctx = canvas.getContext('2d');
  let i0 = v.cols, i1 = -1, j0 = v.rows, j1 = -1;
  for (const o of v.occ) for (let k = 0; k < o.length; k++) if (o[k]) {
    const i = k % v.cols, j = (k - i) / v.cols; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  if (i1 < 0) { ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height); return; }
  i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(v.cols - 1, i1 + 1); j1 = Math.min(v.rows - 1, j1 + 1);
  const W = i1 - i0 + 1, Hn = j1 - j0 + 1, n = v.levels, cols = Math.min(n, 2), rows = Math.ceil(n / cols);
  const top = 40, tw = canvas.width / cols, sc = Math.min((tw - 24) / W, 640 / Hn), th = Hn * sc + 34;
  if (canvas.height !== Math.ceil(top + rows * th)) canvas.height = Math.ceil(top + rows * th);
  ctx.fillStyle = '#08090a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let L = 0; L < n; L++) {
    const ox = (L % cols) * tw + 12, oy = top + Math.floor(L / cols) * th + 26;
    const X = i => ox + (i - i0) * sc, Y = j => oy + (j1 + 1 - j) * sc;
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
  }
}


// ---- 5 · Agents kitbash the mass ------------------------------------------------------
// No catalogue yet: agents cut fragments out of the cloud and fuse them into one mass (kitbash.js).
// The agents' weights: defaults, or what the LLM read from the intent. No sliders.
let intent = {...INTENT_DEFAULTS};
window.__intent = () => intent;   // for scripted tests
function setIntent(p) {
  intent = {...INTENT_DEFAULTS};
  for (const k of Object.keys(INTENT_DEFAULTS)) if (typeof p[k] === 'number' && isFinite(p[k])) intent[k] = p[k];
  if (intent.minSize > intent.maxSize) [intent.minSize, intent.maxSize] = [intent.maxSize, intent.minSize];
}
const SPEED = 12;   // rounds per second, so the kitbash can be watched

function startMass() {
  cancelAnimationFrame(raf);
  if (!plan || !plan.levels || !lines) return;
  kb = new Kitbash(site, lines, intent, num('kSeed'));
  el('kGrow').disabled = el('kSkip').disabled = false; el('massObj').disabled = el('massJson').disabled = true;
  fill('e5');
  // Frame the plans' footprint and height once, so the view holds still while the mass grows.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const {F} of lines.levels) for (let k = 0; k < F.length; k++) if (F[k]) {
    const i = k % lines.fc, j = (k - i) / lines.fc; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
  }
  const f = lines.f, h = kb.levels * LEVEL;
  massView.target = [(x0 + x1 + 1) * f / 2, (y0 + y1 + 1) * f / 2, h * .35];
  massView.dist = Math.hypot((x1 - x0) * f, (y1 - y0) * f, h) * .72; massView.pitch = .45; massView.pointSize = 1.6;
  // Speed is rounds per second (each agent moves once a round), so the kitbash can be watched.
  let frame = 0, acc = 0;
  const tick = () => {
    acc += SPEED / 60;
    if (acc >= 1) { kb.step(Math.floor(acc)); acc %= 1; }
    if (kb.done) { finishMass(); return; }
    if (++frame % 5 === 0) { showMass(); drawMassPlans(); massText(); }
    raf = requestAnimationFrame(tick);
  };
  showMass(); massText();
  raf = requestAnimationFrame(tick);
}
function finishMass() {
  cancelAnimationFrame(raf);
  kb.finish();
  showMass(); drawMassPlans(); massText();
  el('kSkip').disabled = true; el('massObj').disabled = el('massJson').disabled = false;
  // The mass cracked into shards for the catalogue to read, with default weights and no step of its own.
  art = transform(kb, lines, TF_DEFAULTS, num('kSeed'));
  runCatalogue(true);
}
function showMass() {
  if (!kb) return;
  massView.clear();
  massView.addMesh(kb.mesh(el('kColor').value));
  if (el('kMoves').checked && kb.moves.length) massView.addPoints(kb.moveLines(kb.done ? 400 : 60));
  massView.draw();
}
function massText() {
  const s = kb.stats();
  el('massStats').textContent = 'Fragments ' + s.fragments + ' · ' + s.laid + ' laid · ' + s.turned + ' turned\n' +
    'Along one region ' + s.oneRegion + ' · mean travel ' + fmt(s.travel) + ' m\n' +
    'Plans filled ' + Math.round(s.coverage * 100) + '% (stops at ' + Math.round(kb.P.fill * 100) + '%)\n' +
    'Volume ' + fmt(s.volume) + ' m³ · spill ' + fmt(s.spill) + ' · carved ' + fmt(s.carved) + '\n' +
    'Agents ' + kb.agents.map(a => a.role + ' ' + a.placed).join(' · ') + '\n' +
    'Weights ' + Object.entries(intent).map(([k, v]) => k + ' ' + (Math.round(v * 100) / 100)).join(' · ');
  step(5, s.fragments + ' fragments · ' + Math.round(s.coverage * 100) + '%');
  el('massTag').textContent = (kb.done ? 'Mass · ' : 'Agents kitbashing · ') + s.fragments + ' fragments cut from the cloud';
}
// One tile per storey: the section through the mass at mid-storey over the plan floor and its linework.
function drawMassPlans() {
  const c = el('massPlans'), ctx = c.getContext('2d'), lw = lines, X = lw.fc, n = kb.levels;
  let i0 = X, i1 = -1, j0 = lw.fr, j1 = -1;
  const grow = k => { const i = k % X, j = (k - i) / X; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); };
  for (let L = 0; L < n; L++) { const F = lw.levels[L].F, sec = kb.section(L); for (let k = 0; k < F.length; k++) if (F[k] || sec[k]) grow(k); }
  if (i1 < 0) return;
  const W = i1 - i0 + 3, H = j1 - j0 + 3, cols = Math.min(n, 2), rows = Math.ceil(n / cols);
  const top = 30, tw = c.width / cols, sc = Math.min((tw - 24) / W, 520 / H), th = H * sc + 34;
  if (c.height !== Math.ceil(top + rows * th)) c.height = Math.ceil(top + rows * th);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
  const shade = el('kColor').value === 'paint' ? id => rgb(kb.frags[id - 1].color) : () => '#e6e6e6';
  for (let L = 0; L < n; L++) {
    const ox = (L % cols) * tw + 12, oy = top + Math.floor(L / cols) * th + 16, F = lw.levels[L].F, sec = kb.section(L);
    const PX = i => ox + (i - i0 + 1) * sc, PY = j => oy + (j1 + 2 - j) * sc;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * X + i;
      if (sec[k]) ctx.fillStyle = shade(sec[k]); else if (F[k]) ctx.fillStyle = '#262626'; else continue;
      ctx.fillRect(PX(i), PY(j + 1), sc + .4, sc + .4);
    }
    // Fragment seams in the section, then the storey's linework.
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.beginPath();
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * X + i, a = sec[k]; if (!a) continue;
      if (sec[k + 1] && sec[k + 1] !== a) { ctx.moveTo(PX(i + 1), PY(j)); ctx.lineTo(PX(i + 1), PY(j + 1)); }
      if (sec[k + X] && sec[k + X] !== a) { ctx.moveTo(PX(i), PY(j + 1)); ctx.lineTo(PX(i + 1), PY(j + 1)); }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160,160,160,.8)'; ctx.beginPath();
    for (const q of lw.levels[L].segs) if (q[4] < 3) { ctx.moveTo(PX(q[0] / lw.f), PY(q[1] / lw.f)); ctx.lineTo(PX(q[2] / lw.f), PY(q[3] / lw.f)); }
    ctx.stroke();
    ctx.fillStyle = '#a1a1a6'; ctx.font = '12px Consolas, monospace';
    let m = 0, t = 0; for (let k = 0; k < F.length; k++) { if (sec[k]) m++; if (F[k]) t++; }
    ctx.fillText('L' + (L + 1) + '  +' + (L * LEVEL).toFixed(1) + ' m  ·  mass ' + fmt(m * lw.f * lw.f) + ' m² of ' + fmt(t * lw.f * lw.f) + ' m² plan', ox, oy - 4);
  }
}
el('kSeed').onchange = startMass;
el('kGrow').onclick = startMass;
el('kSkip').onclick = () => kb && finishMass();
for (const id of ['kColor', 'kMoves']) el(id).onchange = () => { showMass(); if (kb) drawMassPlans(); };
el('resetIntent').onclick = () => { setIntent(INTENT_DEFAULTS); el('intentNote').textContent = 'Default weights'; startMass(); };
el('readIntent').onclick = async () => {
  el('readIntent').disabled = true; el('intentNote').textContent = 'Reading the intent…';
  try {
    const r = await api('intent', {brief: text('intent'), storeys: plan && plan.levels || 6, seed: num('kSeed')});
    setIntent(r.params || {});
    el('intentNote').textContent = r.summary + ' (' + r.model + ')';
    startMass();
  } catch (e) { el('intentNote').textContent = 'Could not read the intent. ' + e.message; }
  finally { el('readIntent').disabled = false; }
};
el('massObj').onclick = () => kb && download('morph-studio-mass.obj', massOBJ(kb), 'text/plain');
el('massJson').onclick = () => kb && download('morph-studio-fragments.json', kb.lineage(), 'application/json');
let art = null;   // the cracked mass (transform.js), made silently when the agents finish
// ---- 6 · Catalogue ----------------------------------------------------------------------
// Read from the cracked mass with no preset vocabulary (catalogue.js); pieces by SD + Hunyuan3D.
let cat = null, pieces = {}, stopPieces = false, makingPieces = false;
window.__cat = () => cat; window.__pieces = () => pieces;   // for scripted tests
const catParams = () => ({locations: num('cLoc'), reach: num('cReach'), families: num('cFam'), keep: num('cKeep')});
function runCatalogue(reframe) {
  if (!kb || !kb.done || !art || makingPieces) return;
  cat = catalogue(kb, lines, art, catParams(), num('cSeed'));
  pieces = {};
  if (!cat) { el('catStats').textContent = 'No plan events stand on the mass. Lower the plan cell or raise the fill.'; return; }
  fill('e7');
  el('cCriterion').textContent = 'System criterion: ' + cat.criterion;
  for (const fm of cat.families) fm.scan = scanImage(kb, fm.medoid, num('cSeed') + fm.i);
  runUnits();
  showCatalogue(reframe); drawCatPlans(); catText();
  el('cRead').disabled = false; el('catJson').disabled = false; el('catObj').disabled = true;
  el('cMake').disabled = !el('checkpoint').value;
  clearDerive();   // a new catalogue: the derivative waits for its pieces
}
// Units: where to inhabit (units.js), read from the plan's rooms against the mass. Recomputed alone, so pieces survive.
let un = null;
window.__units = () => un;   // for scripted tests
const unitParams = () => ({inhabit: num('uInhabit'), open: num('uOpen'), families: num('uFam')});
function runUnits() {
  if (!kb || !kb.done || !cat) return;
  un = units(kb, lines, unitParams(), num('cSeed'));
}
for (const id of ['uInhabit', 'uOpen', 'uFam']) el(id).onchange = () => { runUnits(); showCatalogue(true); drawCatPlans(); catText(); if (dv) runDerive(); };
function catText() {
  el('catStats').textContent = 'Locations ' + cat.chunks.length + ' · families ' + cat.families.length + ' · kept ' + cat.families.filter(f => f.works).length + '\n' +
    cat.families.map(fm => fm.code.padEnd(4) + String(fm.members.length).padStart(3) + ' at  score ' + fm.score.toFixed(2) + (fm.works ? '  works' : '') +
      (fm.name !== fm.code ? '\n     ' + fm.name : '')).join('\n') +
    (un ? '\nUnits ' + un.list.length + ' inhabited rooms\n' + un.families.map(fm => fm.code.padEnd(4) + String(fm.members.length).padStart(3) + ' units · enclosed ' +
      Math.round(fm.profile.enclosure * 100) + '% · walls ' + fm.profile.walls + ' · roofed ' + Math.round(fm.members.filter(u => u.roof).length / fm.members.length * 100) + '% · ' + Math.round(fm.profile.area) + ' m²').join('\n') : '\nNo room is large enough to inhabit');
  step(7, cat.families.filter(f => f.works).length + ' families · ' + (un ? un.list.length + ' units · ' : '') + Object.keys(pieces).length + ' pieces');
  el('catTag').textContent = 'Catalogue · isometric sheet · one row per unit family, most complete at top · last row: the pieces (their chunk of mass until made)';
}
// The catalogue as an isometric sheet, white on black: one row per unit family (up to four of its most typical units),
// then a row of the kept families' pieces. Each object is moved along the camera's own right and up vectors, so the
// orthographic view shows a flat grid however the units sit in depth.
const SHEET = {yaw: -2.356, pitch: .615};
function showCatalogue(reframe) {
  catView.clear(); catView.ortho = true; catView.bg = [0, 0, 0]; catView.light = [.62, .45, .1];
  const {yaw, pitch} = SHEET, cp = Math.cos(pitch), zc = [cp * Math.cos(yaw), cp * Math.sin(yaw), Math.sin(pitch)];
  const right = [-Math.sin(yaw), Math.cos(yaw), 0], up = [zc[1] * right[2] - zc[2] * right[1], zc[2] * right[0] - zc[0] * right[2], zc[0] * right[1] - zc[1] * right[0]];
  const rows = un ? un.families.map(fm => fm.members.slice(0, 4)) : [];
  let G = 8;
  for (const row of rows) for (const u of row) G = Math.max(G, Math.hypot(u.x1 - u.x0, u.y1 - u.y0) + 3);
  const spot = (c, n) => right.map((v, a) => v * c * G - up[a] * n * G * .95);
  const M = new Mesh();
  rows.forEach((row, n) => row.forEach((u, c) => {
    const p = spot(c, n);
    unitMesh(M, u, p[0] - (u.x0 + u.x1) / 2, p[1] - (u.y0 + u.y1) / 2, p[2] - u.z, [240, 240, 236], un.P);
  }));
  catView.addMesh(M.done());
  // Last row: the kept families' pieces at about a unit's size (their chunk of mass until made).
  const S = G * .6;
  cat.families.filter(fm => fm.works).forEach((fm, c) => {
    const p = spot(c, rows.length), piece = pieces[fm.code];
    let mesh;
    if (piece) {
      const a = piece.mesh.aspect || [1, 1, 1], m = Math.max(...a), sz = a.map(x => x / m * S);
      const pos = new Float32Array(piece.mesh.pos.length);
      for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] = piece.mesh.pos[i + k] * sz[k] + p[k] - (k === 2 ? S * .4 : 0);
      mesh = {pos, nrm: piece.mesh.nrm, col: new Uint8Array(pos.length).fill(222)};
    } else {
      const T = new Mesh(); chunkMesh(T, kb, fm.medoid, 0, 0, [150, 150, 150]); mesh = T.done();
      for (let i = 0; i < mesh.pos.length; i += 3) for (let k = 0; k < 3; k++) mesh.pos[i + k] += p[k] - (k === 2 ? S * .4 : 0);
    }
    catView.addMesh(mesh);
  });
  if (reframe || !catView.__framed) { catView.frame(); catView.yaw = yaw; catView.pitch = pitch; catView.dist *= .95; catView.draw(); catView.__framed = true; } else catView.draw();
}
// One plan: the ground storey's linework, every location as a dot in its family's colour, with its storey.
function drawCatPlans() {
  const c = el('catPlans'), g = c.getContext('2d'), lw = lines, f = lw.f;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lw.levels) for (const q of l.segs) { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y0 = Math.min(y0, q[1], q[3]); y1 = Math.max(y1, q[1], q[3]); }
  const pad = 30, top = 30, sc = Math.min((c.width - 2 * pad) / (x1 - x0), 900 / (y1 - y0));
  c.height = Math.ceil(top + (y1 - y0) * sc + 2 * pad);
  const PX = x => pad + (x - x0) * sc, PY = y => top + pad + (y1 - y) * sc;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  lw.levels.forEach((l, L) => {
    g.strokeStyle = L ? 'rgba(255,255,255,' + Math.max(.06, .22 - L * .03) + ')' : 'rgba(255,255,255,.55)'; g.lineWidth = 1; g.beginPath();
    for (const q of l.segs) if (q[4] < 3) { g.moveTo(PX(q[0]), PY(q[1])); g.lineTo(PX(q[2]), PY(q[3])); }
    g.stroke();
  });
  if (un) for (const u of un.list) {   // units: their room, in the unit family's colour, with family and storey
    const c = u.fam.color.join(',');
    g.fillStyle = 'rgba(' + c + ',.16)'; g.fillRect(PX(u.x0), PY(u.y1), (u.x1 - u.x0) * sc, (u.y1 - u.y0) * sc);
    g.strokeStyle = 'rgba(' + c + ',.8)'; g.setLineDash(u.roof ? [] : [4, 3]); g.strokeRect(PX(u.x0), PY(u.y1), (u.x1 - u.x0) * sc, (u.y1 - u.y0) * sc); g.setLineDash([]);
    g.fillStyle = 'rgba(' + c + ',.95)'; g.font = '10px Consolas, monospace'; g.fillText(u.fam.code + ' L' + (u.L + 1), PX(u.x0) + 3, PY(u.y1) + 11);
  }
  g.font = '11px Consolas, monospace';
  for (const ch of cat.chunks) {
    const fm = ch.fam, rr = num('cReach') / 2 * sc;
    g.strokeStyle = 'rgba(' + fm.color.join(',') + ',.5)'; g.strokeRect(PX(ch.x) - rr, PY(ch.y) - rr, 2 * rr, 2 * rr);
    g.beginPath(); g.arc(PX(ch.x), PY(ch.y), 5, 0, 7);
    if (fm.works) { g.fillStyle = 'rgb(' + fm.color.join(',') + ')'; g.fill(); } else { g.strokeStyle = 'rgb(' + fm.color.join(',') + ')'; g.stroke(); }
    g.fillStyle = '#ddd'; g.fillText(fm.code + ' L' + (ch.L + 1), PX(ch.x) + 8, PY(ch.y) + 4);
  }
}
el('cRead').onclick = async () => {
  if (!cat) return;
  el('cRead').disabled = true; el('cCriterion').textContent = 'The LLM is reading the families…';
  try {
    const r = await api('catalogue', {seed: num('cSeed'), context: text('intent'),
      families: cat.families.map(fm => ({code: fm.code, locations: fm.members.length, score: fm.score, measures: fm.profile}))});
    for (const g of r.families) {
      const fm = cat.families.find(x => x.code === g.code); if (!fm) continue;
      Object.assign(fm, {works: g.works, name: g.name, reading: g.reading, prompt: g.prompt});
    }
    if (!cat.families.some(f => f.works)) cat.families[0].works = true;
    cat.llm = {model: r.model, criterion: r.criterion, refused: r.families.filter(g => g.refused).map(g => g.code)};
    cat.criterion = r.criterion + ' (' + r.model + ')';
    el('cCriterion').textContent = 'Its criterion: ' + r.criterion + (cat.llm.refused.length ? ' · names refused for using building words: ' + cat.llm.refused.join(', ') : '');
    showCatalogue(); drawCatPlans(); catText(); if (dv) runDerive();
  } catch (e) { el('cCriterion').textContent = 'Could not read the families. ' + e.message; }
  finally { el('cRead').disabled = false; }
};
el('cMake').onclick = async () => {
  if (!cat) return;
  makingPieces = true; stopPieces = false; busy = true; updateSite();
  el('cMake').disabled = true; el('cStop').disabled = false; el('cRead').disabled = true;
  const todo = cat.families.filter(f => f.works);
  try {
    for (let k = 0; k < todo.length && !stopPieces; k++) {
      const fm = todo[k], t0 = performance.now();
      let prompt = fm.prompt || profileWords(fm);
      if (el('cHard').checked) prompt = prompt.replace(/,?\s*single object centred on white background\.?/i, '') +
        ', hard-surface kitbash model, orthogonal machined plates, fins and bars, sharp edges, white 3D printed architectural model, single object centred on white background';
      const {id} = await api('part', {prompt, seed: (num('cSeed') * 31 + fm.i) % 2147483648, checkpoint: el('checkpoint').value,
        faces: el('cHard').checked ? 8000 : 2500, octree: 256, denoise: num('cDenoise'), source: fm.scan.split(',')[1]});
      let r;
      for (let i = 0; ; i++) {
        if (i > 450) throw Error('Timed out. Check the ComfyUI queue for ' + id);
        r = await api('part/' + id);
        el('cJob').textContent = 'Piece ' + (k + 1) + ' / ' + todo.length + ' · ' + fm.code + ' · ' + r.state + ' · ' + Math.round((performance.now() - t0) / 1000) + ' s';
        if (r.state === 'complete') break;
        await new Promise(res => setTimeout(res, 2000));
      }
      pieces[fm.code] = {mesh: normalisePart(r), image: r.image, prompt, color: fm.color.map(v => Math.round(v * .5 + 120)), seconds: Math.round((performance.now() - t0) / 1000)};
      showCatalogue(); catText(); el('catObj').disabled = false; runDerive(!dv);
    }
    el('cJob').textContent = (stopPieces ? 'Stopped: ' : 'Catalogue made: ') + Object.keys(pieces).length + ' pieces.';
  } catch (e) { el('cJob').textContent = 'Pieces failed. ' + e.message; }
  finally { makingPieces = false; busy = false; updateSite(); el('cMake').disabled = false; el('cStop').disabled = true; el('cRead').disabled = false; }
};
el('cStop').onclick = () => { stopPieces = true; el('cJob').textContent = 'Stopping after this piece…'; };
for (const id of ['cSeed', 'cLoc', 'cReach', 'cFam', 'cKeep']) el(id).onchange = () => runCatalogue(true);
el('catJson').onclick = () => cat && download('morph-studio-catalogue.json', catalogueJSON(cat, pieces), 'application/json');
el('catObj').onclick = () => cat && download('morph-studio-catalogue-pieces.obj', piecesOBJ(cat, pieces), 'text/plain');

// ---- 7 · Derivative ----------------------------------------------------------------------
// Rebuilt from catalogue pieces only (derive.js): packed into the mass at many scales, plated, clay.
let dv = null, derOut = null;
window.__derive = () => dv;   // for scripted tests
// The genome (genome.js) sets every parameter from this design, mutated a little by the seed. No sliders.
const MUTATE = .12;
let sysOut = null, derLayers = [], gen = null;
window.__genome = () => gen;
function clearDerive() {
  dv = derOut = null; derLayers = []; derView.onDraw = null; el('derLabels').textContent = ''; derView.clear(); derView.draw(); unfill('e8'); step(8, '–');
  el('derStats').textContent = 'Waits for the catalogue: make its pieces in step 6, and the derivative builds as each one arrives.';
  el('derObj').disabled = el('derPng').disabled = el('dNew').disabled = true;
  el('dRun').disabled = !cat;
}
function runDerive(reframe) {
  if (!kb || !kb.done || !cat) return;
  const seed = num('dSeed');
  gen = genome(cat, un, seed, MUTATE);
  const t0 = performance.now();
  const P = {...DERIVE_DEFAULTS, ...(gen ? gen.values : {}), grain: num('dGrain'), chunks: el('dChunks').checked};
  const SP = {...SYS_DEFAULTS, ...(gen ? gen.systems : {})};
  const lib = library(kb, cat, pieces, P.chunks);
  const sys = lib.length ? planSystems(kb, lines, cat, un, lib, SP, seed) : null;
  dv = derive(kb, cat, pieces, P, seed, un, sys && systemsReserve(sys));
  if (!dv) { clearDerive(); el('derStats').textContent = 'No kept family has a piece yet. Make pieces in step 6, or tick the mass\'s own chunks to preview without them.'; return; }
  const mode = el('dRender').value, skin = fieldSkin(dv, mode === 'family' ? 'family' : 'clay');
  const M = new Mesh(), pl = plateField(M, dv, P, seed, mode === 'family' ? 'family' : 'clay'), plating = M.done();
  const unitsM = un ? unitsMesh(un) : null;   // always white, so in the family render the units stand out from the pieces
  sysOut = buildSystems(sys, dv, un);
  const sysShown = sysOut.out;
  // Layers: the packed pieces, the units, then whichever systems this design has.
  const has = m => m && m.pos && m.pos.length;
  const L = [{name: 'Packed pieces · ' + dv.placed.length, meshes: [skin, plating]}];
  if (unitsM) L.push({name: 'Inhabited units · ' + un.list.length, meshes: [unitsM]});
  if (has(sysShown.plates)) L.push({name: 'Plates and decks', meshes: [sysShown.plates]});
  const cc = [sysShown.cores, sysShown.columns].filter(has); if (cc.length) L.push({name: 'Cores and columns', meshes: cc});
  if (has(sysShown.facade)) L.push({name: 'Facade ribs', meshes: [sysShown.facade]});
  if (has(sysShown.organic)) L.push({name: 'Organic growth', meshes: [sysShown.organic]});
  derLayers = L;
  derOut = {skin, plating, unitsM, sys: sysShown};
  const ms = performance.now() - t0, first = !derView.layers.length;
  derView.bg = mode === 'black' ? [0, 0, 0] : [1, 1, 1];
  derView.light = mode === 'family' ? [.6, .42, .08] : [.66, .44, .12];   // clay: white tops, sides stepped by direction, crevices from the voxel AO
  derView.clear();
  // Mutation: every layer fused. Multiples: a labelled orthographic sheet, the mutation first, then each layer.
  // Exploded: the layers lifted apart in one view, joined by drop lines.
  const view = el('dView').value;
  derView.ortho = view !== 'mutation';
  derView.edge = view === 'mutation' ? .45 : .18; derView.ao = view === 'mutation' ? .85 : .55;   // lighter on the small sheet drawings
  // The sheet and the exploded view get a taller canvas, sized to the number of layers.
  el('der').style.height = view === 'multiples' ? Math.max(560, Math.ceil((L.length + 1) / 2) * 230) + 'px' : view === 'exploded' ? Math.max(560, L.length * 110) + 'px' : '';
  const shifted = (m, off) => { const pos = Float32Array.from(m.pos); for (let i = 0; i < pos.length; i += 3) { pos[i] += off[0]; pos[i + 1] += off[1]; pos[i + 2] += off[2]; } return {pos, nrm: m.nrm, col: m.col}; };
  let box = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const m of L[0].meshes) if (has(m)) for (let i = 0; i < m.pos.length; i += 3) for (let a = 0; a < 3; a++) { box[0][a] = Math.min(box[0][a], m.pos[i + a]); box[1][a] = Math.max(box[1][a], m.pos[i + a]); }
  if (!isFinite(box[0][0])) box = [[dv.ox, dv.oy, 0], [dv.ox + dv.X * dv.res, dv.oy + dv.Y * dv.res, dv.Z * dv.res]];
  const corners = off => [0, 1, 2, 3, 4, 5, 6, 7].map(c => [box[c & 1][0] + off[0], box[(c >> 1) & 1][1] + off[1], box[c >> 2][2] + off[2]]);
  const labels = [];
  if (view === 'multiples') {
    const yaw = -2.2, pitch = .55, cp = Math.cos(pitch), zc = [cp * Math.cos(yaw), cp * Math.sin(yaw), Math.sin(pitch)];
    const right = [-Math.sin(yaw), Math.cos(yaw), 0], up = [zc[1] * right[2] - zc[2] * right[1], zc[2] * right[0] - zc[0] * right[2], zc[0] * right[1] - zc[1] * right[0]];
    const D = Math.hypot(box[1][0] - box[0][0], box[1][1] - box[0][1]), sheet = [{name: 'Mutation · every layer fused', meshes: L.flatMap(l => l.meshes)}, ...L];
    sheet.forEach((l, n) => {
      const col = n % 2, row = Math.floor(n / 2), off = right.map((v, a) => v * col * D * 1.1 - up[a] * row * D * .7);
      for (const m of l.meshes) if (has(m)) derView.addMesh(shifted(m, off));
      labels.push({text: l.name, pts: corners(off), at: 'below'});
    });
    derView.__sheet = {yaw, pitch};
  } else if (view === 'exploded') {
    const H = (box[1][2] - box[0][2]) * .55 + 4, M = new Mesh(), r = rng(seed * 17 + 5);
    L.forEach((l, n) => { const off = [0, 0, n * H]; for (const m of l.meshes) if (has(m)) derView.addMesh(shifted(m, off)); labels.push({text: l.name, pts: corners(off), at: 'right'}); });
    // Drop lines: dotted verticals through every layer at points spread over the footprint.
    const top = (L.length - 1) * H + box[1][2], th = .03 + .0005 * (box[1][0] - box[0][0]), dot = Math.max(.25, top / 90);
    for (let i = 0; i < 18; i++) {
      const x = box[0][0] + (box[1][0] - box[0][0]) * (.08 + .84 * r()), y = box[0][1] + (box[1][1] - box[0][1]) * (.08 + .84 * r());
      for (let z = 0; z < top; z += 2.2 * dot) M.box(x - th, y - th, z, x + th, y + th, Math.min(top, z + dot), [150, 150, 150]);
    }
    derView.addMesh(M.done());
    derView.__sheet = {yaw: -2.2, pitch: .42};
  } else for (const l of L) for (const m of l.meshes) if (has(m)) derView.addMesh(m);
  derView.onDraw = (m, w, h) => {
    const host = el('derLabels'); host.textContent = '';
    for (const lb of labels) {
      const s = lb.pts.map(([x, y, z]) => { const cw = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * .5 + .5) * w, (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * .5 + .5)) * h]; });
      const xs = s.map(p => p[0]), ys = s.map(p => p[1]), e = document.createElement('span');
      e.textContent = lb.text;
      if (lb.at === 'below') { e.style.left = Math.max(4, Math.min(...xs)) + 'px'; e.style.top = Math.min(h - 18, Math.max(...ys) + 4) + 'px'; }
      else { e.style.left = Math.min(w - 250, Math.max(...xs) + 10) + 'px'; e.style.top = ((Math.min(...ys) + Math.max(...ys)) / 2) + 'px'; e.style.transform = 'translateY(-50%)'; }
      host.appendChild(e);
    }
  };
  if (view !== derView.__view) { reframe = true; derView.__view = view; }
  if (first || reframe) { derView.frame(); if (view !== 'mutation') { derView.yaw = derView.__sheet.yaw; derView.pitch = derView.__sheet.pitch; derView.dist *= 1.05; } else { derView.pitch = .45; derView.dist *= .95; } }  derView.draw();
  fill('e8');
  const byFam = {};
  for (const p of dv.placed) byFam[p.family] = (byFam[p.family] || 0) + 1;
  const fromPieces = dv.lib.filter(l => l.fromPiece).length;
  el('derStats').textContent = 'Library  ' + dv.lib.length + ' families · ' + fromPieces + ' from pieces, ' + (dv.lib.length - fromPieces) + ' from chunks\n' +
    'Placed   ' + dv.placed.length + ' pieces · ' + Object.entries(byFam).map(([k, v]) => k + ' ' + v).join(' · ') + '\n' +
    'Filled   ' + Math.round(100 * dv.covered / dv.tCount) + '% of the mass · spill past it ' + Math.round(100 * dv.spill / dv.tCount) + '% of its volume\n' +
    (un ? 'Units    ' + un.list.length + ' inhabited · ' + un.families.map(fm => fm.code + ' ' + fm.members.length).join(' · ') + ' · kept clear of pieces\n' : '') +
    'Systems  ' + Object.entries(sysOut.roles).map(([k, c]) => k + ' ← ' + c).join(' · ') + '\n' +
    '         ' + sysOut.stats.cores + ' cores · ' + fmt(sysOut.stats.decks) + ' m² decks · ' + sysOut.stats.columns + ' columns · ' + fmt(sysOut.stats.facade) + ' ribs · ' + sysOut.stats.organic + ' tendrils\n' +
    'Genome   ' + (gen ? 'fill ' + P.fill + ' · scale ' + P.minScale + '–' + P.maxScale + ' m · stretch ' + P.stretch + ' · hang ' + P.hang + ' · plate ' + P.plate +
      ' · depth ' + P.depth + ' · fins ' + P.fin + ' · bars ' + P.bar + '\n         lead ' + P.lead + ' · joints ' + P.joint + ' · ' +
      Object.entries(SP).map(([k, v]) => k + ' ' + v).join(' · ') + '\n' : 'defaults (no kept family)\n') +
    'Layers   ' + derLayers.length + ': ' + derLayers.map(l => l.name).join(' | ') + '\n' +
    'Lead     ' + dv.lead + ' · joints opened ' + fmt(dv.joints) + ' cells\n' +
    'Plating  ' + fmt(pl.plates) + ' plates in ' + fmt(pl.panels) + ' panels · ' + fmt(pl.greebles) + ' greebles · bevel ' + P.bevel + ' m · ' + fmt(pl.lattices) + ' lattices · ' + fmt(pl.fins) + ' fins · ' + fmt(pl.bars) + ' bars\n' +
    (P.famPlate ? Object.entries(pl.skins).map(([k, s]) => k.padEnd(4) + (s.vertical ? 'vertical' : 'level') + ' strips ' + s.rows.join('–') + ' · plated ×' + s.plate.toFixed(2) + ' · depth ×' + s.depth.toFixed(2) + (s.lattice > .05 ? ' · lattice ' + Math.round(s.lattice * 100) + '%' : '') + ' · fins ×' + s.fin.toFixed(2)).join('\n') + '\n' : '') +
    'Built in ' + Math.round(ms) + ' ms';
  el('derTag').textContent = 'Derivative · seed ' + seed + ' · grain ' + P.grain + ' m';
  step(8, dv.placed.length + ' pieces · seed ' + seed);
  el('derObj').disabled = el('derPng').disabled = el('dNew').disabled = el('dRun').disabled = false;
}
for (const id of ['dSeed', 'dGrain', 'dChunks', 'dView']) el(id).onchange = () => { if (dv || id === 'dChunks') runDerive(); };
el('dRender').onchange = () => { if (dv) runDerive(); };
el('dRun').onclick = () => runDerive(true);
el('dNew').onclick = () => { el('dSeed').value = 1 + Math.floor(Math.random() * 99999); runDerive(); };
el('derObj').onclick = () => derOut && download('morph-studio-derivative-' + num('dSeed') + '.obj', derivativeOBJ(derOut.skin, derOut.plating, derOut.unitsM, derOut.sys), 'text/plain');
el('derPng').onclick = () => { derView.draw(true); download('morph-studio-derivative-' + num('dSeed') + '.png', el('der').toDataURL('image/png')); };
