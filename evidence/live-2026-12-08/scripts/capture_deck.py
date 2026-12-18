# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Capture /studio for the final presentation: every step's view and read-outs, for one scenario.

usage: capture_deck.py <url> <aerial.png> <outdir> <prompt> [pieces]
Same aerial, boundary and seeds for every scenario; only the sensing prompt changes.
Writes <outdir>/s1.png ... s8.png, ui.png (whole page with sidebar), stats.json."""
import base64, json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from cdp import Page

URL, IMG, OUT, PROMPT = sys.argv[1], sys.argv[2], Path(sys.argv[3]), sys.argv[4]
PIECES = int(sys.argv[5]) if len(sys.argv) > 5 else 2
POLY = [[40, 330], [560, 40], [630, 120], [120, 440]]
OUT.mkdir(parents=True, exist_ok=True)
HOOK = """window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));
addEventListener('unhandledrejection',e=>__errs.push('rejection: '+(e.reason&&e.reason.message||e.reason)));
window.E=id=>document.getElementById(id);"""

stats, times = {"prompt": PROMPT}, {}
p = Page(9337, str(Path(__file__).parent / "edge-profile-deck"))
try:
    p.cmd("Page.enable"); p.cmd("DOM.enable"); p.cmd("Runtime.enable")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1600, height=1000, deviceScaleFactor=2, mobile=False)
    p.cmd("Page.addScriptToEvaluateOnNewDocument", source=HOOK)
    p.cmd("Page.navigate", url=URL)
    p.wait("document.readyState==='complete' && !!E('file')", 30)
    time.sleep(1)

    def shot(sel, name):
        # The deck labels each image itself: hide the page's own tags and labels while shooting.
        p.js("(()=>{let s=document.getElementById('deckHide');if(!s){s=document.createElement('style');s.id='deckHide';"
             "s.textContent='.tag,.sheet-labels{display:none!important}.view.below canvas{padding-top:0!important}';document.head.append(s)}})()")
        p.js(f"document.querySelector('{sel}').scrollIntoView({{block:'start'}})"); time.sleep(.8)
        r = p.js(f"(()=>{{const r=document.querySelector('{sel}').getBoundingClientRect();return {{x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1}}}})()")
        data = p.cmd("Page.captureScreenshot", format="png", clip=r, captureBeyondViewport=True)["data"]
        (OUT / name).write_bytes(base64.b64decode(data)); print("shot", name, flush=True)

    def text(i):
        return p.js(f"(E('{i}')||{{}}).textContent||''")

    # 1 Site
    doc = p.cmd("DOM.getDocument")
    node = p.cmd("DOM.querySelector", nodeId=doc["root"]["nodeId"], selector="#file")["nodeId"]
    p.cmd("DOM.setFileInputFiles", nodeId=node, files=[IMG])
    p.wait("E('aerialTag').textContent.includes(' px')", 20)
    p.js("E('aerial').scrollIntoView({block:'center'})"); time.sleep(.3)
    for x, y in POLY + [POLY[0]]:
        r = p.js(f"(()=>{{const c=E('aerial'),r=c.getBoundingClientRect();return [r.left+{x}*r.width/c.width,r.top+{y}*r.height/c.height]}})()")
        for t in ("mousePressed", "mouseReleased"):
            p.cmd("Input.dispatchMouseEvent", type=t, x=r[0], y=r[1], button="left", clickCount=1)
    stats["site"] = text("siteStats")
    shot("#s1 .view", "s1.png")

    # 2 Sensing
    p.js("E('connect').click()")
    p.wait("!E('sense').disabled", 60)
    p.js(f"E('prompt').value={json.dumps(PROMPT)}")
    t = time.time(); p.js("E('sense').click()")
    p.wait("E('job').textContent.includes('failed') || E('kSkip').disabled===false", 600, 1)
    times["sense_to_agents_start_s"] = round(time.time() - t, 1)
    stats["job"] = text("job")
    shot("#paint", "s2.png"); shot("#regionMap", "s2-regions.png")
    stats["cloud"] = text("cloudStats"); shot("#s3 .view", "s3.png")
    stats["plans"] = text("planStats"); shot("#s4 .view", "s4.png")

    # 5 Kitbash
    t = time.time()
    p.wait("!E('massObj').disabled", 300, 1)
    times["kitbash_s"] = round(time.time() - t, 1)
    stats["mass"] = text("massStats")
    shot("#s5 .view", "s5.png"); shot("#massPlans", "s5-plans.png")
    p.js("(()=>{const v=morphViews.massView;v.pitch=.12;v.dist*=.8;v.draw()})()"); shot("#s5 .view", "s5-eye.png")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1600, height=1000, deviceScaleFactor=1, mobile=False)
    p.js("E('s5').scrollIntoView({block:'start'})"); time.sleep(.8)
    (OUT / "ui.png").write_bytes(base64.b64decode(p.cmd("Page.captureScreenshot", format="png")["data"])); print("shot ui.png")
    p.cmd("Emulation.setDeviceMetricsOverride", width=1600, height=1000, deviceScaleFactor=2, mobile=False)

    # 6 Catalogue (system reading, then pieces for the first PIECES kept families)
    p.wait("!E('catJson').disabled", 60, .5)
    stats["criterion"] = text("cCriterion"); stats["catalogue"] = text("catStats")
    shot("#s7 .view", "s7.png"); shot("#catPlans", "s7-locations.png")
    p.js(f"(()=>{{let n=0;for(const f of window.__cat().families)if(f.works){{f.works=n<{PIECES};n++}}}})()")
    t = time.time(); p.js("E('cMake').click()"); time.sleep(2)
    p.wait("!E('cMake').disabled", 1500, 2)
    times["pieces_s"] = round(time.time() - t, 1)
    stats["pieces_job"] = text("cJob"); stats["catalogue_after_pieces"] = text("catStats")
    shot("#s7 .view", "s7-pieces.png")

    # 7 Derivative
    p.js("E('dRun').click()"); time.sleep(2)
    p.wait("!E('derObj').disabled", 300, 1)
    stats["derivative"] = text("derStats")
    shot("#s8 .view", "s8.png")
    p.js("(()=>{const v=morphViews.derView;v.yaw=-1.0;v.pitch=.22;v.dist*=.7;v.draw()})()"); time.sleep(1); shot("#s8 .view", "s8-eye.png")
    p.js("E('dView').value='multiples';E('dView').onchange()"); time.sleep(1.5); shot("#s8 .view", "s8-multiples.png")
    p.js("E('dView').value='exploded';E('dView').onchange()"); time.sleep(1.5); shot("#s8 .view", "s8-exploded.png")
    stats["times"] = times
    stats["errors"] = p.js("__errs")
    (OUT / "stats.json").write_text(json.dumps(stats, indent=2), encoding="utf-8")
    print(json.dumps(stats, indent=2))
finally:
    p.close()
