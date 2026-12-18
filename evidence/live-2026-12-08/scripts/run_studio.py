# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Drive /studio in headless Edge: sense, slice, let the agents kitbash the mass, screenshot it.
INTENT=1 also has the local LLM read the intent and kitbashes again."""
import base64, json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from cdp import Page

URL, IMG, OUT = sys.argv[1], sys.argv[2], Path(sys.argv[3])
POLY = json.loads(sys.argv[4]) if len(sys.argv) > 4 else [[40, 330], [560, 40], [630, 120], [120, 440]]
OUT.mkdir(parents=True, exist_ok=True)
HOOK = """window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));
addEventListener('unhandledrejection',e=>__errs.push('rejection: '+(e.reason&&e.reason.message||e.reason)));
window.E=id=>document.getElementById(id);
window.__dl=[];const _c=URL.createObjectURL;window.__blobs={};URL.createObjectURL=function(b){const u=_c.call(URL,b);__blobs[u]=b;return u};
HTMLAnchorElement.prototype.click=function(){__dl.push({name:this.download,href:this.href})};"""

p = Page(9336, str(Path(__file__).parent / "edge-profile-studio"))
try:
    p.cmd("Page.enable"); p.cmd("DOM.enable"); p.cmd("Runtime.enable")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1400, height=1000, deviceScaleFactor=1, mobile=False)
    p.cmd("Page.addScriptToEvaluateOnNewDocument", source=HOOK)
    p.cmd("Page.navigate", url=URL)
    p.wait("document.readyState==='complete' && !!E('file')", 30)
    time.sleep(1)
    print("errors after load:", p.js("__errs"))
    doc = p.cmd("DOM.getDocument")
    node = p.cmd("DOM.querySelector", nodeId=doc["root"]["nodeId"], selector="#file")["nodeId"]
    p.cmd("DOM.setFileInputFiles", nodeId=node, files=[IMG])
    p.wait("E('aerialTag').textContent.includes(' px')", 20)
    p.js("E('aerial').scrollIntoView({block:'center'})"); time.sleep(.3)
    for x, y in POLY + [POLY[0]]:
        r = p.js(f"(()=>{{const c=E('aerial'),r=c.getBoundingClientRect();return [r.left+{x}*r.width/c.width,r.top+{y}*r.height/c.height]}})()")
        for t in ("mousePressed", "mouseReleased"):
            p.cmd("Input.dispatchMouseEvent", type=t, x=r[0], y=r[1], button="left", clickCount=1)
    p.js("E('connect').click()")
    p.wait("!E('sense').disabled", 30)
    t = time.time(); p.js("E('sense').click()")
    p.wait("E('job').textContent.includes('failed') || E('kSkip').disabled===false", 600, 1)
    print("job:", p.js("E('job').textContent"))

    def shot(sel, name):
        p.js(f"document.querySelector('{sel}').scrollIntoView({{block:'start'}})"); time.sleep(.6)
        r = p.js(f"(()=>{{const r=document.querySelector('{sel}').getBoundingClientRect();return {{x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1}}}})()")
        data = p.cmd("Page.captureScreenshot", format="png", clip=r, captureBeyondViewport=True)["data"]
        (OUT / name).write_bytes(base64.b64decode(data)); print("shot", name)

    def kitbash(tag):
        t = time.time()
        p.wait("!E('massObj').disabled", 300, 1)
        print(f"kitbash {tag}: {time.time()-t:.1f}s"); print(p.js("E('massStats').textContent"))
        shot("#s5 .stage", f"5-mass-{tag}.png"); shot("#massPlans", f"5-mass-plans-{tag}.png")
        p.js("(()=>{const v=morphViews.massView;v.pitch=.12;v.dist*=.8;v.draw()})()"); shot("#s5 .stage", f"5-mass-{tag}-eye.png")
    time.sleep(2); shot("#s5 .stage", "5-mass-growing.png")
    kitbash("default")
    p.js("E('kColor').value='white';E('kColor').onchange()"); time.sleep(.5); shot("#s5 .stage", "5-mass-white.png")
    p.js("E('kColor').value='paint';E('kColor').onchange()")
    # 7 · Catalogue: system families, the LLM's own criterion (CATLLM=1), then pieces (PIECES=n makes pieces for at most n of the kept families).
    p.wait("!E('catJson').disabled", 60, .5)
    print(p.js("E('cCriterion').textContent")); print(p.js("E('catStats').textContent"))
    shot("#s7 .stage", "7-catalogue.png"); shot("#catPlans", "7-locations.png")
    shot("#s8", "8-empty-figure.png"); shot("#s5", "5-section-head.png")
    print("derivative before pieces (empty-state hidden, sidebar, built):", p.js("[E('e8').hidden, E('st8').textContent, !!window.__derive()]"))
    if os.environ.get("CATLLM"):
        p.js("E('cRead').click()"); time.sleep(1)
        p.wait("!E('cRead').disabled", 400, 1)
        print(p.js("E('cCriterion').textContent")); print(p.js("E('catStats').textContent"))
        shot("#s7 .stage", "7-catalogue-llm.png")
    if os.environ.get("PIECES"):
        keep = int(os.environ["PIECES"])
        p.js(f"(()=>{{let n=0;for(const f of window.__cat().families)if(f.works){{f.works=n<{keep};n++}}}})()")
        t = time.time(); p.js("E('cMake').click()"); time.sleep(2)
        p.wait("!E('cMake').disabled", 1200, 2)
        print("pieces:", p.js("E('cJob').textContent"), f"{time.time()-t:.0f}s")
        shot("#s7 .stage", "7-catalogue-pieces.png")
        if os.environ.get("DERIVE"):
            # Test of the derivative's language: per piece, raw Hunyuan mesh | voxelized | plated, white clay.
            res = p.cmd("Runtime.evaluate", awaitPromise=True, returnByValue=True, expression="""(async () => {
              const D = await import('/derive.js'), Mo = await import('/morph.js'), v = morphViews.catView, ps = Object.values(__pieces());
              v.clear(); v.bg = [1, 1, 1]; const out = [], S = 8, gap = 12;
              ps.forEach((p, n) => {
                const a = p.mesh.aspect, m = Math.max(...a), sz = a.map(x => x / m * S), y = n * gap;
                const pos = new Float32Array(p.mesh.pos.length), col = new Uint8Array(pos.length).fill(232);
                for (let i = 0; i < pos.length; i += 3) { pos[i] = p.mesh.pos[i] * sz[0]; pos[i + 1] = p.mesh.pos[i + 1] * sz[1] + y; pos[i + 2] = p.mesh.pos[i + 2] * sz[2]; }
                v.addMesh({pos, nrm: p.mesh.nrm, col});
                const t0 = performance.now(), vox = D.voxelizePiece(p.mesh, S, .25), M1 = new Mo.Mesh(), M2 = new Mo.Mesh();
                D.platePiece(M1, vox, gap, y, {}, n + 1, true);
                const st = D.platePiece(M2, vox, 2 * gap, y, {}, n + 1, false);
                v.addMesh(M1.done()); v.addMesh(M2.done());
                out.push({voxels: vox.count, grid: [vox.X, vox.Y, vox.Z], ...st, ms: Math.round(performance.now() - t0)});
              });
              v.frame(); v.yaw = -2.0; v.pitch = .45; v.dist *= .75; v.draw();
              return out;
            })()""")
            print("derive test:", res["result"].get("value", res))
            shot("#s7 .view", "8-test-raw-vox-plated.png")
            p.js("(()=>{const v=morphViews.catView;v.yaw=-1.1;v.pitch=.3;v.dist*=.85;v.draw()})()"); shot("#s7 .view", "8-test-raw-vox-plated-2.png")
    # 8 · Derivative: rebuilt from the catalogue (pieces where made, chunks otherwise), plated, clay on white.
    print("derivative now (empty-state hidden, sidebar, built):", p.js("[E('e8').hidden, E('st8').textContent, !!window.__derive()]"))
    if not os.environ.get("PIECES"):
        p.js("E('dChunks').checked=true")
    p.js("E('dRun').click()"); time.sleep(1)
    print(p.js("E('derStats').textContent"))
    tag = "pieces" if os.environ.get("PIECES") else "chunks"
    shot("#s8 .stage", f"8-derivative-{tag}.png")
    p.js("(()=>{const v=morphViews.derView;v.yaw=-1.0;v.pitch=.22;v.dist*=.7;v.draw()})()"); shot("#s8 .view", f"8-derivative-{tag}-eye.png")
    if os.environ.get("REFINE"):
        # Refined derivative: bevels, panels, greebles; the viewer's clay mode (shadows, AO, edges) against the plain one.
        iso = "(()=>{const v=morphViews.derView;v.frame();v.yaw=-2.2;v.pitch=.5;v.dist*=.85;v.draw()})()"
        near = "(()=>{const v=morphViews.derView;v.frame();v.yaw=-1.0;v.pitch=.3;v.dist*=.3;v.draw()})()"
        detail = "(()=>{const v=morphViews.derView;v.frame();v.yaw=-1.3;v.pitch=.35;v.dist*=.12;v.draw()})()"
        for name, js in (("iso", iso), ("near", near), ("detail", detail)):
            p.js(js); time.sleep(1); shot("#s8 .view", f"8-refine-{name}.png")
        p.js("morphViews.derView.quality=false;" + detail); time.sleep(1); shot("#s8 .view", "8-refine-detail-plain-viewer.png")
        p.js("morphViews.derView.quality=true")
        for vw in ("multiples", "exploded"):
            p.js(f"E('dView').value='{vw}';E('dView').onchange()"); time.sleep(1.5); shot("#s8 .view", f"8-refine-{vw}.png")
        p.js("E('dView').value='mutation';E('dView').onchange()"); time.sleep(1)
        print(p.js("E('derStats').textContent"))
        print("errors:", p.js("__errs"))
        if os.environ.get("REFINE") == "only":
            raise SystemExit
    if os.environ.get("GENOME"):
        # Derived definition: the same view for several seeds, then the old hand-set defaults, then other catalogues.
        eye = "(()=>{const v=morphViews.derView;v.frame();v.yaw=-1.0;v.pitch=.32;v.dist*=.38;v.draw()})()"
        def gshot(name):
            p.js(eye); time.sleep(.5); shot("#s8 .view", f"8-genome-{name}.png")
            print(name, p.js("JSON.stringify(window.__genome()&&window.__genome().values)"))
            print(p.js("E('derStats').textContent"))
        for s in (1, 2, 3):
            p.js(f"E('dSeed').value={s};E('dSeed').onchange()"); time.sleep(1); gshot(f"seed{s}")
        if not os.environ.get("PIECES"):
            for cs in (3, 7):
                p.js(f"E('cSeed').value={cs};E('cSeed').onchange()"); time.sleep(1)
                p.js("E('dRun').click()"); time.sleep(1); gshot(f"catalogue{cs}")
            p.js("E('cSeed').value=1;E('cSeed').onchange()"); time.sleep(1); p.js("E('dRun').click()"); time.sleep(1)
    p.js("E('dSeed').value=2;E('dSeed').onchange()"); time.sleep(1); shot("#s8 .view", f"8-derivative-{tag}-seed2.png")
    p.js("E('dView').value='multiples';E('dView').onchange()"); time.sleep(1); shot("#s8 .view", f"8-derivative-{tag}-multiples.png")
    p.js("E('dView').value='mutation';E('dView').onchange()"); time.sleep(1)
    p.js("(()=>{const v=morphViews.derView;v.yaw=-1.0;v.pitch=.22;v.dist*=.7;v.draw()})()"); shot("#s8 .view", f"8-derivative-{tag}-mutation-eye.png")
    p.js("(()=>{const v=morphViews.derView;v.dist*=.45;v.pitch=.12;v.draw()})()"); shot("#s8 .view", f"8-derivative-{tag}-mutation-close.png")
    p.js("E('dRender').value='family';E('dRender').onchange()"); time.sleep(1); shot("#s8 .view", f"8-derivative-{tag}-family.png")
    p.js("E('dRender').value='white';E('dGrain').value='0.375';E('dGrain').onchange()"); time.sleep(2)
    print(p.js("E('derStats').textContent")); shot("#s8 .view", f"8-derivative-{tag}-fine.png")
    p.js("E('derObj').click()")
    meta = p.js("__dl.filter(d=>d.name.startsWith('morph-studio-derivative')).at(-1)")
    txt = p.js(f"__blobs[{json.dumps(meta['href'])}].text()"); (OUT / meta["name"]).write_text(txt, encoding="utf-8"); print("export", meta["name"], len(txt), "chars")
    # Same derivative seed on another catalogue reading (chunk preview only, since a new catalogue drops the pieces).
    print(p.js("E('derStats').textContent"))
    if not os.environ.get("PIECES"):
        p.js("E('cSeed').value=3;E('cSeed').onchange()"); time.sleep(1)
        print("after a new catalogue, derivative built:", p.js("!!window.__derive()"))
        p.js("E('dRun').click()"); time.sleep(1); print(p.js("E('derStats').textContent"))
        shot("#s8 .view", "8-compare-chunks-catalogue-seed3.png")
    p.js("E('catJson').click()")
    meta = p.js("__dl.filter(d=>d.name==='morph-studio-catalogue.json').at(-1)")
    txt = p.js(f"__blobs[{json.dumps(meta['href'])}].text()"); (OUT / meta["name"]).write_text(txt, encoding="utf-8"); print("export", meta["name"], len(txt), "chars")
    if os.environ.get("INTENT"):
        p.js("E('readIntent').click()")
        p.wait("!E('readIntent').disabled", 300, 1)
        print("intent:", p.js("E('intentNote').textContent"))
        print("weights:", p.js("JSON.stringify(window.__intent())"))
        kitbash("intent")
    for btn, part in (("massObj", ".obj"), ("massJson", ".json")):
        p.js(f"E('{btn}').click()")
        meta = p.js(f"__dl.filter(d=>d.name.endsWith('{part}')).at(-1)")
        txt = p.js(f"__blobs[{json.dumps(meta['href'])}].text()")
        (OUT / meta["name"]).write_text(txt, encoding="utf-8"); print("export", meta["name"], len(txt), "chars")
    print("final errors:", p.js("__errs"))
finally:
    p.close()
