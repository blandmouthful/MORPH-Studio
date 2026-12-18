# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Drive the real MORPH page: edge guide, ControlNet 0 vs 0.9 renders, run JSONs, PLYs."""
import base64, json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from cdp import Page

MORPH = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8789/"
OUT = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
SCRATCH = Path(__file__).parent

HOOK = """
window.__dl=[];window.__blobs={};
const _c=URL.createObjectURL;URL.createObjectURL=function(b){const u=_c.call(URL,b);window.__blobs[u]=b;return u};
window.E=id=>document.getElementById(id);HTMLAnchorElement.prototype.click=function(){window.__dl.push({name:this.download,href:this.href})};
"""

def grab(p, name_part):
    """Return (name, bytes) of the newest captured download containing name_part."""
    meta = p.js(f"window.__dl.filter(d=>d.name.includes({json.dumps(name_part)})).at(-1)")
    if not meta: raise RuntimeError("no download " + name_part)
    if meta["href"].startswith("data:"):
        return meta["name"], base64.b64decode(meta["href"].split(",", 1)[1])
    b64 = p.js(f"""(async()=>{{const b=window.__blobs[{json.dumps(meta['href'])}];
      const a=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)}})()""")
    return meta["name"], base64.b64decode(b64)

p = Page(9333, str(SCRATCH / "edge-profile"))
try:
    p.cmd("Page.enable")
    p.cmd("Page.addScriptToEvaluateOnNewDocument", source=HOOK)
    p.cmd("Page.navigate", url=MORPH)
    p.wait("document.querySelector('#metrics strong') && document.querySelectorAll('#chart .bar').length>0", 60)
    state = p.js("({params:{family:E('family').value,levels:+E('levels').value,void:+E('void').value,twist:+E('twist').value,thickness:+E('thickness').value,coverage:+E('coverage').value},"
                 "orbit:+E('orbit').value,camera:E('camera').value,prompt:E('prompt').value,seed:+E('seed').value,metrics:[...document.querySelectorAll('#metrics div')].map(d=>d.innerText.replace('\\n',': '))})")
    print(json.dumps(state, indent=1))
    p.js("E('guide').click()")
    name, data = grab(p, "edge-guide"); (OUT / name).write_bytes(data); print("saved", name)
    p.js("E('obj').click()")
    name, data = grab(p, "morph-form.obj"); (OUT / name).write_bytes(data); print("saved", name)
    p.js("E('connect').click()")
    p.wait("E('checkpoint').options.length>0 && E('control').options.length>0 || E('job').textContent.includes('Could not')", 60)
    print("models:", p.js("({ckpt:[...E('checkpoint').options].map(o=>o.value),cn:[...E('control').options].map(o=>o.value),job:E('job').textContent})"))
    p.js("E('checkpoint').value=[...E('checkpoint').options].find(o=>o.value.includes('v1-5')).value;"
         "E('control').value=[...E('control').options].find(o=>o.value.includes('canny')).value")
    for s in ("0", "0.9"):
        p.js(f"E('strength').value='{s}'")
        t = time.time()
        p.js("E('render').click()")
        p.wait("[...E('result').querySelectorAll('button')].some(b=>b.textContent.includes('.ply')) || E('job').textContent.includes('failed') || E('job').textContent.includes('Polling ended')", 900, 2)
        job = p.js("E('job').textContent"); print(f"strength {s}: {job} ({time.time()-t:.1f}s)")
        if "failed" in job or "Polling" in job: raise SystemExit(job)
        jid = job.split(" ")[0]
        img = p.js("E('result').querySelector('img').src")
        (OUT / f"render-strength-{s}.png").write_bytes(base64.b64decode(img.split(",", 1)[1]))
        p.js("[...E('result').querySelectorAll('button')].find(b=>b.textContent.includes('JSON')).click()")
        name, data = grab(p, jid + ".json"); (OUT / f"run-strength-{s}.json").write_bytes(data)
        p.js("[...E('result').querySelectorAll('button')].find(b=>b.textContent.includes('.ply')).click()")
        name, data = grab(p, jid + ".ply"); (OUT / f"cloud-strength-{s}.ply").write_bytes(data)
        print("  saved render, run JSON, PLY", len(data), "bytes")
    (OUT / "render-state.json").write_text(json.dumps(state, indent=1))
finally:
    p.close()
