# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Drive /site end to end in headless Edge and screenshot every stage."""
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

p = Page(9335, str(Path(__file__).parent / "edge-profile-site"))
try:
    p.cmd("Page.enable"); p.cmd("DOM.enable"); p.cmd("Runtime.enable")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1400, height=1000, deviceScaleFactor=1, mobile=False)
    p.cmd("Page.addScriptToEvaluateOnNewDocument", source=HOOK)
    p.cmd("Page.navigate", url=URL)
    p.wait("document.readyState==='complete' && !!E('file')", 30)
    time.sleep(1)
    print("errors after load:", p.js("__errs"))
    (OUT / "0-empty-page.png").write_bytes(base64.b64decode(p.cmd("Page.captureScreenshot", format="png")["data"]))
    doc = p.cmd("DOM.getDocument")
    node = p.cmd("DOM.querySelector", nodeId=doc["root"]["nodeId"], selector="#file")["nodeId"]
    p.cmd("DOM.setFileInputFiles", nodeId=node, files=[IMG])
    p.wait("E('aerialTag').textContent.includes(' px')", 20)
    p.js("E('aerial').scrollIntoView({block:'center'})"); time.sleep(.3)
    for x, y in POLY + [POLY[0]]:
        r = p.js(f"(()=>{{const c=E('aerial'),r=c.getBoundingClientRect();return [r.left+{x}*r.width/c.width,r.top+{y}*r.height/c.height]}})()")
        for t in ("mousePressed", "mouseReleased"):
            p.cmd("Input.dispatchMouseEvent", type=t, x=r[0], y=r[1], button="left", clickCount=1)
    print(p.js("E('siteStats').textContent"))
    p.js("E('connect').click()")
    p.wait("!E('sense').disabled", 30)
    t = time.time(); p.js("E('sense').click()")
    p.wait("E('job').textContent.includes('failed') || (E('objBtn') && !E('objBtn').disabled)", 600, 1)
    print("job:", p.js("E('job').textContent"), f"({time.time()-t:.1f}s incl. building)")
    print(p.js("E('cloudStats').textContent")); print(p.js("E('planStats').textContent")); print(p.js("E('asmStats').textContent"))
    print("legend:", p.js("E('legend').innerText"))
    print("errors:", p.js("__errs"))

    def shot(sel, name):
        p.js(f"document.querySelector('{sel}').scrollIntoView({{block:'start'}})"); time.sleep(.6)
        r = p.js(f"(()=>{{const r=document.querySelector('{sel}').getBoundingClientRect();return {{x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1}}}})()")
        data = p.cmd("Page.captureScreenshot", format="png", clip=r, captureBeyondViewport=True)["data"]
        (OUT / name).write_bytes(base64.b64decode(data)); print("shot", name)
    shot("#s1 .stage", "1-site.png"); shot("#s2 .stage", "2-sensing.png"); shot("#s3 .stage", "3-cloud.png")
    p.js("(()=>{const v=morphViews.cloudView;v.pitch=.55;v.dist*=1.4;v.draw()})()"); shot("#s3 .stage", "3-cloud-above.png")
    shot("#s4 .stage", "4-plans.png"); shot("#s5 .stage", "5-assembly-3d.png"); shot("#asmPlans", "5-agent-plans.png")
    p.js("E('showCat').click()"); time.sleep(.5); shot("#s5 .stage", "5-catalogue.png")
    p.js("E('colorBy').value='paint';E('colorBy').onchange();E('showAsm').click()"); time.sleep(.5); shot("#s5 .stage", "5-assembly-bypaint.png")
    p.js("E('colorBy').value='white';E('colorBy').onchange()"); time.sleep(.5); shot("#s5 .stage", "5-assembly-white.png")
    p.js("E('colorBy').value='type';E('colorBy').onchange()")
    # 6 · Building: default controls, then the brief read by the language model, then an SD render.
    print(p.js("E('tectStats').textContent"))
    shot("#s6 .stage", "6-building-default.png")
    if os.environ.get("BRIEF"):
        if os.environ["BRIEF"] != "1": p.js(f"E('brief').value={json.dumps(os.environ['BRIEF'])}")
        t = time.time(); p.js("E('readBrief').click()")
        p.wait("!E('readBrief').disabled && E('briefJob').textContent !== 'Reading the brief…'", 300, 1)
        print("brief:", p.js("E('briefJob').textContent"), f"({time.time()-t:.1f}s)")
        print("render prompt:", p.js("E('renderPrompt').value"))
        print(p.js("E('tectStats').textContent"))
        shot("#s6 .stage", "6-building-brief.png")
    if os.environ.get("RENDER"):
        p.js("E('tect').scrollIntoView({block:'center'})"); time.sleep(.5)
        t = time.time(); p.js("E('renderBtn').click()")
        p.wait("/Rendered|failed/.test(E('renderJob').textContent)", 600, 1)
        print("render:", p.js("E('renderJob').textContent"), f"({time.time()-t:.1f}s)")
        shot(".stage.render", "6-render.png")
        if "Rendered" in p.js("E('renderJob').textContent"):
            (OUT / "6-render-full.png").write_bytes(base64.b64decode(p.js("E('renderImg').src").split(",")[1]))
    if os.environ.get("PARTS"):
        n, src = (os.environ["PARTS"].split(":") + ["prompt"])[:2]
        p.js(f"E('pCount').value='{n}';E('pSource').value='{src}';E('pSource').onchange()")
        t = time.time(); p.js("E('genParts').click()")
        p.wait("/Kit complete|Stopped|failed/.test(E('partJob').textContent)", 3600, 3)
        print("parts:", p.js("E('partJob').textContent"), f"({time.time()-t:.1f}s)")
        print(p.js("[...document.querySelectorAll('#partStrip figcaption')].map(f=>f.textContent).join(' | ')"))
        print(p.js("E('tectStats').textContent"))
        shot(".stage.kit", f"7-kit-{src}.png")
        p.js("E('tect').scrollIntoView({block:'center'})"); time.sleep(.5)
        p.js("(()=>{const v=morphViews.tectView;v.frame();v.dist*=.45;v.pitch=.25;v.draw()})()"); time.sleep(.3)
        shot("#s6 .stage", f"7-building-parts-{src}.png")
        p.js("E('pSlabs').checked=false;E('pSlabs').dispatchEvent(new Event('change'))"); time.sleep(.5)
        p.js("(()=>{const v=morphViews.tectView;v.frame();v.dist*=.45;v.pitch=.25;v.draw()})()"); time.sleep(.3)
        shot("#s6 .stage", f"7-aggregation-{src}.png")
        p.js("E('renderBtn').click()")
        p.wait("/Rendered|failed/.test(E('renderJob').textContent) && !E('renderBtn').disabled", 600, 1)
        print("render:", p.js("E('renderJob').textContent"))
        if "Rendered" in p.js("E('renderJob').textContent"):
            (OUT / f"7-render-parts-{src}.png").write_bytes(base64.b64decode(p.js("E('renderImg').src").split(",")[1]))
        for btn, name in (("kitObj", "morph-kit-of-parts.obj"), ("kitCsv", "morph-kit-placements.csv")):
            p.js(f"E('{btn}').click()")
            meta = p.js(f"__dl.filter(d=>d.name==='{name}').at(-1)")
            if meta: (OUT / name).write_text(p.js(f"__blobs[{json.dumps(meta['href'])}].text()")); print("export", name)
    p.js("E('tectObj').click()")
    meta = p.js("__dl.filter(d=>d.name==='morph-building.obj').at(-1)")
    txt = p.js(f"__blobs[{json.dumps(meta['href'])}].text()"); (OUT / meta["name"]).write_text(txt); print("export", meta["name"], len(txt), "chars")
    if os.environ.get("SOFT_SHOTS"):
        for v in ("0", "0.6", "1"):
            p.js(f"E('soft').value='{v}';E('soft').onchange()"); time.sleep(4)
            shot("#s3 .stage", f"3-cloud-soft-{v}.png")
    # Exports
    for btn, part in (("plyBtn", ".ply"), ("objBtn", ".obj"), ("planSvg", ".svg")):
        p.js(f"E('{btn}').click()")
        meta = p.js(f"__dl.filter(d=>d.name.endsWith('{part}')).at(-1)")
        txt = p.js(f"__blobs[{json.dumps(meta['href'])}].text()")
        (OUT / meta["name"]).write_text(txt); print("export", meta["name"], len(txt), "chars")
    print("final errors:", p.js("__errs"))
finally:
    p.close()
