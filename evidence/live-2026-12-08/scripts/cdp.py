# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Minimal Chrome DevTools Protocol client (stdlib only) for driving headless Edge."""
import base64, json, os, socket, struct, subprocess, time
from urllib import request
from urllib.parse import urlsplit

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"


class WS:
    def __init__(self, url):
        u = urlsplit(url)
        self.s = socket.create_connection((u.hostname, u.port), timeout=600)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET {u.path} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\n"
                        f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            head += self.s.recv(1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise RuntimeError(head.decode(errors="replace"))

    def send(self, text):
        data = text.encode()
        hdr = bytearray([0x81])
        n = len(data)
        if n < 126: hdr.append(0x80 | n)
        elif n < 65536: hdr += bytes([0x80 | 126]) + struct.pack(">H", n)
        else: hdr += bytes([0x80 | 127]) + struct.pack(">Q", n)
        mask = os.urandom(4)
        self.s.sendall(bytes(hdr) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _exact(self, n):
        buf = bytearray()
        while len(buf) < n:
            chunk = self.s.recv(n - len(buf))
            if not chunk: raise ConnectionError("socket closed")
            buf += chunk
        return bytes(buf)

    def recv(self):
        msg = bytearray()
        while True:
            b0, b1 = self._exact(2)
            n = b1 & 0x7F
            if n == 126: n = struct.unpack(">H", self._exact(2))[0]
            elif n == 127: n = struct.unpack(">Q", self._exact(8))[0]
            payload = self._exact(n)
            op = b0 & 0x0F
            if op == 8: raise ConnectionError("closed")
            if op in (9, 10): continue
            msg += payload
            if b0 & 0x80: return msg.decode()


class Page:
    def __init__(self, port, profile):
        self.proc = subprocess.Popen([EDGE, "--headless=new", f"--remote-debugging-port={port}",
                                      f"--user-data-dir={profile}", "--no-first-run", "about:blank"])
        for _ in range(60):
            try:
                targets = json.load(request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2))
                page = next(t for t in targets if t["type"] == "page")
                break
            except Exception:
                time.sleep(.5)
        self.ws = WS(page["webSocketDebuggerUrl"]); self.n = 0

    def cmd(self, method, **params):
        self.n += 1; i = self.n
        self.ws.send(json.dumps(dict(id=i, method=method, params=params)))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == i:
                if "error" in m: raise RuntimeError(m["error"])
                return m["result"]

    def js(self, expr):
        r = self.cmd("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True)
        if "exceptionDetails" in r: raise RuntimeError(r["exceptionDetails"])
        return r["result"].get("value")

    def wait(self, expr, timeout=600, step=1):
        end = time.time() + timeout
        while time.time() < end:
            v = self.js(expr)
            if v: return v
            time.sleep(step)
        raise TimeoutError(expr)

    def close(self):
        try: self.cmd("Browser.close")
        except Exception: pass
        self.proc.wait(10)
