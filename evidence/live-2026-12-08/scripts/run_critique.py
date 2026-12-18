# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Drive the real MORPH page: set controls, save iteration, request a live Qwen critique.
usage: run_critique.py URL OUTFILE '{"void":28}' [critique|nocritique]"""
import json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from cdp import Page

url, out, overrides = sys.argv[1], Path(sys.argv[2]), json.loads(sys.argv[3])
ask = len(sys.argv) < 5 or sys.argv[4] == "critique"
p = Page(9334, str(Path(__file__).parent / "edge-profile-crit"))
try:
    p.cmd("Page.enable")
    p.cmd("Page.addScriptToEvaluateOnNewDocument", source="window.E=id=>document.getElementById(id)")
    p.cmd("Page.navigate", url=url)
    p.wait("document.querySelector('#metrics strong') && document.querySelectorAll('#chart .bar').length>0", 60)
    for k, v in overrides.items():
        p.js(f"(()=>{{const i=E({json.dumps(k)});i.value={json.dumps(str(v))};i.dispatchEvent(new Event(i.tagName==='SELECT'?'change':'input'))}})()")
    time.sleep(1.5)
    p.js("E('save').click()")
    rec = dict(params=p.js("({family:E('family').value,levels:+E('levels').value,void:+E('void').value,twist:+E('twist').value,thickness:+E('thickness').value,coverage:+E('coverage').value})"),
               metrics=p.js("[...document.querySelectorAll('#metrics div')].map(d=>d.innerText.replace('\\n',': '))"),
               delta=p.js("E('delta').textContent"), intent=p.js("E('prompt').value"))
    if ask:
        t = time.time()
        p.js("E('critic').click()")
        rec["critique"] = p.wait("!E('critic').disabled && !E('crit').textContent.startsWith('Waiting') && E('crit').textContent", 400, 2)
        rec["seconds"] = round(time.time() - t, 1)
    print(json.dumps(rec, indent=1, ensure_ascii=False))
    out.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
finally:
    p.close()
