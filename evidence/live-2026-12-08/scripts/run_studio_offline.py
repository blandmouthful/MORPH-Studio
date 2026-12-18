# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Test /studio's geometry without ComfyUI: a procedural painting stands in for the SD painting, then
regions -> plans -> linework -> kitbash -> articulation run in the page and the result is drawn into the
studio's own viewers. Usage: run_studio_offline.py <studio url> <outdir> [mass seed] [articulation seeds, comma separated]"""
import base64, json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from cdp import Page

URL, OUT = sys.argv[1], Path(sys.argv[2])
KSEED = int(sys.argv[3]) if len(sys.argv) > 3 else 7
ASEEDS = [int(s) for s in (sys.argv[4] if len(sys.argv) > 4 else "1,2").split(",")]
COLOR = sys.argv[5] if len(sys.argv) > 5 else "height"
OUT.mkdir(parents=True, exist_ok=True)
JS = """(async () => {
  const M = await import('/morph.js'), K = await import('/kitbash.js'), A = await import('/transform.js');
  const w = 640, h = 384, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), r = M.rng(5);
  g.fillStyle = '#d9d4c8'; g.fillRect(0, 0, w, h);
  const pal = ['#b8432f', '#e0a23a', '#3d5a80', '#7a8b4f', '#c96f9b', '#efe9dc', '#5b4a3f', '#f2c14e'];
  for (let n = 0; n < 140; n++) {   // overlapping rectangles and bars, denser along a diagonal band
    const t = r(), x = t * w * .9, y = h * .75 - t * h * .55 + (r() - .5) * 120;
    g.fillStyle = pal[Math.floor(r() * pal.length)];
    g.fillRect(x, y, 12 + r() * 70, 8 + r() * (r() < .3 ? 90 : 35));
  }
  const paint = g.getImageData(0, 0, w, h), mask = new Uint8Array(w * h).fill(1);
  const s = M.regions(paint, mask, {mpp: 150 / w, k: 7, maxH: 24, open: .2, seed: 1});
  const v = M.plans(s, {cell: 3, smooth: 1, minIsland: 4});
  const lw = M.linework(s, v, {seed: 1});
  const kb = new K.Kitbash(s, lw, {}, %KSEED%); kb.finish();
  window.__t = {s, v, lw, kb, A};
  const mv = morphViews.massView; mv.clear(); mv.addMesh(kb.mesh('paint')); mv.frame(); mv.pitch = .5; mv.dist *= .8; mv.draw();
  return {levels: v.levels, frags: kb.frags.length, coverage: kb.coverage};
})()"""
ART = """(() => {
  const {kb, lw, A} = window.__t, t = performance.now(), art = A.transform(kb, lw, {color: '%COLOR%'}, %SEED%), ms = performance.now() - t;
  const av = morphViews.artView; av.clear();
  av.addMesh(art.mesh); if (art.points.pos.length) av.addPoints(art.points); av.pointSize = 1.6;
  av.frame(); av.pitch = %PITCH%; av.dist *= %DIST%; av.draw();
  document.getElementById('e6').hidden = true; document.getElementById('e5').hidden = true;
  return {ms: Math.round(ms), stats: art.stats, tris: art.mesh.pos.length / 9};
})()"""

p = Page(9337, str(Path(__file__).parent / "edge-profile-studio-offline"))
try:
    p.cmd("Page.enable"); p.cmd("Runtime.enable")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1400, height=1000, deviceScaleFactor=1, mobile=False)
    p.cmd("Page.navigate", url=URL)
    p.wait("document.readyState==='complete' && !!window.morphViews", 30)
    res = p.cmd("Runtime.evaluate", expression=JS.replace("%KSEED%", str(KSEED)), awaitPromise=True, returnByValue=True)
    print("pipeline:", res["result"].get("value", res))

    def shot(sel, name):
        p.js(f"document.querySelector('{sel}').scrollIntoView({{block:'start'}})"); time.sleep(.6)
        r = p.js(f"(()=>{{const r=document.querySelector('{sel}').getBoundingClientRect();return {{x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1}}}})()")
        (OUT / name).write_bytes(base64.b64decode(p.cmd("Page.captureScreenshot", format="png", clip=r, captureBeyondViewport=True)["data"])); print("shot", name)
    shot("#s5 .view", "5-mass.png")
    for sd in ASEEDS:
        for tag, pitch, dist in (("aerial", .55, .75), ("eye", .16, .6)):
            res = p.cmd("Runtime.evaluate", expression=ART.replace("%SEED%", str(sd)).replace("%COLOR%", COLOR).replace("%PITCH%", str(pitch)).replace("%DIST%", str(dist)), returnByValue=True)["result"]
            if tag == "aerial": print("seed", sd, res.get("value", res))
            shot("#s6 .view", f"6-art-seed{sd}-{tag}.png")
finally:
    p.close()
