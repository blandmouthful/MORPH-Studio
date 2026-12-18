# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Run python server.py from any directory."""
import csv
import io
import json
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit, parse_qs

import geometry
import models

ROOT = Path(__file__).parent
BASE = geometry.baseline()


def sweep():
    return [{**p, **geometry.generate(p,False)['metrics']}
            for level in (1,2,3) for void in (10,25,40,55)
            for thickness in (20,35,50) for coverage in (25,50,75)
            for p in [dict(levels=level,void=void,twist=12,thickness=thickness,coverage=coverage)]]


class Studio(BaseHTTPRequestHandler):
    def send(self, data, mime='application/json', status=200):
        if mime == 'application/json':
            data = json.dumps(data,allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = urlsplit(self.path).path
        # The website is the site-sensing page only. The earlier workbench
        # (index.html, studio.js, view.js) stays on disk but is no longer served.
        assets = {'/':('site.html','text/html'),'/site':('site.html','text/html'),
                  '/style.css':('style.css','text/css'),'/site.css':('site.css','text/css'),'/site.js':('site.js','text/javascript'),
                  '/sitegl.js':('sitegl.js','text/javascript'),'/morph.js':('morph.js','text/javascript'),
                  '/figures.js':('figures.js','text/javascript'),
                  # The studio: the same first four steps, then agents kitbash a mass before any catalogue.
                  '/studio':('studio.html','text/html'),'/studio.js':('studio.js','text/javascript'),'/kitbash.js':('kitbash.js','text/javascript'),
                  '/articulate.js':('articulate.js','text/javascript'),'/transform.js':('transform.js','text/javascript'),'/catalogue.js':('catalogue.js','text/javascript'),'/derive.js':('derive.js','text/javascript'),'/units.js':('units.js','text/javascript'),'/systems.js':('systems.js','text/javascript'),'/genome.js':('genome.js','text/javascript')}
        try:
            if path in assets:
                f,m = assets[path]
                return self.send((ROOT/'web'/f).read_bytes(),m+'; charset=utf-8')
            # Third-party files kept locally so the page works offline (Hairline, Figtree).
            m = re.fullmatch(r'/vendor/([\w.-]+\.(js|woff2|txt))',path)
            if m and (ROOT/'web'/'vendor'/m.group(1)).is_file():
                kind = {'js':'text/javascript; charset=utf-8','woff2':'font/woff2','txt':'text/plain; charset=utf-8'}[m.group(2)]
                return self.send((ROOT/'web'/'vendor'/m.group(1)).read_bytes(),kind)
            if path=='/api/baseline':
                return self.send(BASE)
            if path=='/api/sweep':
                return self.send(sweep())
            if path=='/api/models':
                return self.send({k:models.call(models.COMFY+'/models/'+k) for k in ('checkpoints','controlnet')})
            if re.fullmatch(r'/api/sense/[\w-]+',path):
                return self.send(models.sense_result(path.rsplit('/',1)[1]))
            if re.fullmatch(r'/api/part/[\w-]+',path):
                return self.send(models.part_result(path.rsplit('/',1)[1]))
            if re.fullmatch(r'/api/jobs/[\w-]+',path):
                return self.send(models.history(path.rsplit('/',1)[1]))
            self.send_error(404)
        except Exception as e:
            self.failure(e)

    def failure(self, e):
        if isinstance(e,HTTPError):
            detail = e.read(1800).decode(errors='replace')
        else:
            detail = str(e)
        self.send({'error':detail},status=400 if isinstance(e,(ValueError,KeyError,TypeError)) else 502)

    def do_POST(self):
        try:
            origin = self.headers.get('Origin')
            if origin and urlsplit(origin).netloc != self.headers.get('Host'):
                return self.send_error(403)
            size=int(self.headers.get('Content-Length',0))
            if not 0<size<=1800000:
                return self.send_error(413)
            data=json.loads(self.rfile.read(size))
            if self.path=='/api/design':
                return self.send(geometry.generate(data))
            if self.path=='/api/critique':
                design=geometry.generate(data['params'],False)
                reference=data.get('baseProject') or BASE['metrics']
                return self.send(models.critique(design,reference,data['prompt']))
            if self.path=='/api/render':
                return self.send(models.submit(data))
            if self.path=='/api/sense':
                return self.send(models.sense(data))
            if self.path=='/api/brief':
                return self.send(models.brief(data))
            if self.path=='/api/intent':
                return self.send(models.intent(data))
            if self.path=='/api/catalogue':
                return self.send(models.catalogue_read(data))
            if self.path=='/api/transform':
                return self.send(models.transform_intent(data))
            if self.path=='/api/visualise':
                return self.send(models.visualise(data))
            if self.path=='/api/part':
                return self.send(models.part(data))
            self.send_error(404)
        except Exception as e:
            self.failure(e)


if __name__=='__main__':
    port=int(os.getenv('MORPH_PORT','8788'))
    print(f'MORPH Studio is ready at http://127.0.0.1:{port}',flush=True)
    ThreadingHTTPServer(('127.0.0.1',port),Studio).serve_forever()
