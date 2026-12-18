// Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
// Minimal WebGL orbit viewer for coloured points and shaded meshes. Z up, metres.
// With quality on, a still view is rendered like a clay model: sun shadows (shadow map, soft-edged), screen-space ambient
// occlusion, thin outline edges where the surface turns or steps, and 2x supersampling. While orbiting it draws the fast way.
const VS_POINTS = `attribute vec3 p;attribute vec3 c;uniform mat4 m;uniform float s;varying vec3 v;
void main(){gl_Position=m*vec4(p,1.);gl_PointSize=s;v=c;}`;
const VS_MESH = `attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 m;uniform mat4 pm;varying vec3 vc;varying vec3 vn;varying vec3 wp;varying vec4 pp;
void main(){gl_Position=m*vec4(p,1.);pp=pm*vec4(p,1.);vc=c;vn=n;wp=p;}`;
const FS = `precision mediump float;varying vec3 v;void main(){gl_FragColor=vec4(v,1.);}`;
const UNPACK = `float unpack(vec4 c){return dot(c,vec4(1.,1./255.,1./65025.,1./16581375.));}`;
// Lit in the fragment: ambient + sun (shadowed when a shadow map is bound) + a little side light.
// Meshes can also carry a projected image (projection mapping): seen from the projector's camera, a fragment takes the
// image's colour if it was the nearest surface there (its depth against the projector's depth map), unlit.
const FS_MESH = `precision highp float;varying vec3 vc;varying vec3 vn;varying vec3 wp;varying vec4 pp;
uniform vec3 L;uniform vec3 ldir;uniform float useP;uniform float useS;uniform float stexel;uniform mat4 sm;
uniform sampler2D tex;uniform sampler2D dtex;uniform sampler2D stex;uniform vec4 crop;
${UNPACK}
void main(){vec3 n=normalize(vn);float dif=max(dot(n,ldir),0.);float sh=1.;
if(useS>.5&&dif>0.){vec3 s=(sm*vec4(wp,1.)).xyz*.5+.5;float b=.0006+.002*(1.-dif);float lit=0.;
for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)lit+=s.z-b<=unpack(texture2D(stex,s.xy+vec2(float(i),float(j))*stexel))?1.:0.;sh=.2+.8*lit/25.;}
vec3 col=min(vc*(L.x+L.y*dif*sh+L.z*n.x),1.);
if(useP>.5&&pp.w>0.){vec3 nd=pp.xyz/pp.w;vec2 s=nd.xy*.5+.5;float dz=nd.z*.5+.5;
if(s.x>0.&&s.x<1.&&s.y>0.&&s.y<1.){float sd=unpack(texture2D(dtex,s));vec2 u=s*crop.xy-crop.zw;
if(dz<=sd+.0006&&u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.)col=texture2D(tex,u).rgb;}}
gl_FragColor=vec4(col,1.);}`;
const VS_DEPTH = `attribute vec3 p;uniform mat4 m;void main(){gl_Position=m*vec4(p,1.);}`;
const FS_DEPTH = `precision highp float;vec4 pack(float d){vec4 e=fract(d*vec4(1.,255.,65025.,16581375.));e-=e.yzww*vec4(1./255.,1./255.,1./255.,0.);return e;}
void main(){gl_FragColor=pack(gl_FragCoord.z);}`;
// G-buffer: view-space normals, and linear view depth (/far) packed into rgb.
const VS_NRM = `attribute vec3 p;attribute vec3 n;uniform mat4 m;uniform mat4 V;varying vec3 vn;void main(){gl_Position=m*vec4(p,1.);vn=(V*vec4(n,0.)).xyz;}`;
const FS_NRM = `precision mediump float;varying vec3 vn;void main(){gl_FragColor=vec4(normalize(vn)*.5+.5,1.);}`;
const VS_LD = `attribute vec3 p;uniform mat4 m;uniform mat4 V;uniform float far;varying float z;void main(){gl_Position=m*vec4(p,1.);z=-(V*vec4(p,1.)).z/far;}`;
const FS_LD = `precision highp float;varying float z;void main(){vec3 e=fract(z*vec3(1.,255.,65025.));e-=e.yzz*vec3(1./255.,1./255.,0.);gl_FragColor=vec4(e,1.);}`;
const VS_QUAD = `attribute vec2 q;void main(){gl_Position=vec4(q,0.,1.);}`;
const UNPACK3 = `float z3(vec4 c){return dot(c.rgb,vec3(1.,1./255.,1./65025.));}`;
// Ambient occlusion: 16 samples in the normal's hemisphere, turned per pixel, against the linear depth.
const FS_AO = `precision highp float;uniform sampler2D D;uniform sampler2D N;uniform vec2 size;uniform float ortho;uniform vec2 tn;uniform float far;uniform float R;uniform float k;
${UNPACK3}
vec3 vpos(vec2 uv){float z=z3(texture2D(D,uv))*far;vec2 d=uv*2.-1.;return ortho>.5?vec3(d*tn,-z):vec3(d*tn*z,-z);}
vec2 toUV(vec3 P){return (ortho>.5?P.xy/tn:P.xy/(-P.z)/tn)*.5+.5;}
void main(){vec2 uv=gl_FragCoord.xy/size;float z0=z3(texture2D(D,uv));if(z0>.999){gl_FragColor=vec4(1.);return;}
vec3 P=vpos(uv),Nn=normalize(texture2D(N,uv).xyz*2.-1.);
float a=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.2832;vec3 rv=vec3(cos(a),sin(a),0.);
vec3 T=normalize(rv-Nn*dot(rv,Nn)),B=cross(Nn,T);float occ=0.;
for(int i=0;i<16;i++){float fi=float(i),s=(fi+.5)/16.,sc=mix(.12,1.,s*s),th=fi*2.39996,zc=.15+.85*fract(fi*.618034),rr=sqrt(1.-zc*zc);
vec3 kk=vec3(rr*cos(th),rr*sin(th),zc)*sc;vec3 S=P+(T*kk.x+B*kk.y+Nn*kk.z)*R;vec2 u=toUV(S);
float sz=-z3(texture2D(D,u))*far;occ+=(sz>=S.z+R*.03?1.:0.)*smoothstep(0.,1.,R/abs(P.z-sz));}
float ao=1.-k*occ/16.;gl_FragColor=vec4(vec3(ao),1.);}`;
// Composite: the supersampled colour, the blurred occlusion and outline edges, down to the canvas.
const FS_COMP = `precision highp float;uniform sampler2D C;uniform sampler2D A;uniform sampler2D N;uniform sampler2D D;uniform vec2 size;uniform vec2 px;uniform float edge;uniform float ss;
${UNPACK3}
void main(){vec2 uv=gl_FragCoord.xy/size;vec3 col=texture2D(C,uv).rgb;float z0=z3(texture2D(D,uv));
if(z0<.999){float ao=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)ao+=texture2D(A,uv+vec2(float(i),float(j))*px*2.).r;ao/=9.;
vec3 n0=texture2D(N,uv).xyz*2.-1.;float e=0.;
for(int i=0;i<4;i++){vec2 o=(i==0?vec2(1.,0.):i==1?vec2(-1.,0.):i==2?vec2(0.,1.):vec2(0.,-1.))*px*ss*.75;
vec3 n1=texture2D(N,uv+o).xyz*2.-1.;float z1=z3(texture2D(D,uv+o));
e=max(e,smoothstep(.12,.4,1.-dot(n0,n1)));e=max(e,smoothstep(.006,.03,abs(z1-z0)/max(z0,1e-4)));}
col*=ao;col*=1.-edge*e;}
gl_FragColor=vec4(col,1.);}`;
// Instanced parts: one mesh drawn many times; per instance an offset, a scale, a turn about Z and a colour.
const VS_INST = `attribute vec3 p;attribute vec3 n;attribute vec3 o;attribute vec3 k;attribute float r;attribute vec3 c;uniform mat4 m;varying vec3 v;
void main(){float cr=cos(r),sr=sin(r);vec3 q=p*k;q=vec3(cr*q.x-sr*q.y,sr*q.x+cr*q.y,q.z);vec3 nn=normalize(n/k);nn=vec3(cr*nn.x-sr*nn.y,sr*nn.x+cr*nn.y,nn.z);
gl_Position=m*vec4(o+q,1.);v=c*(.42+.58*max(dot(nn,normalize(vec3(.45,-.3,.85))),0.)+.06*nn.x);}`;
const LDIR = (() => { const l = Math.hypot(.45, -.3, .85); return [.45 / l, -.3 / l, .85 / l]; })();

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  return p;
}

function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), r = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * r, -1, 0, 0, 2 * far * near * r, 0];
}
function orthographic(h, aspect, near, far) {   // h: half the view height, m
  const r = 1 / (near - far);
  return [1 / (h * aspect), 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, 2 * r, 0, 0, 0, (far + near) * r, 1];
}
function lookAt(e, t, u) {
  const sub = (a, b) => a.map((x, i) => x - b[i]), norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(e, t)), x = norm(cross(u, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
}
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl', {antialias: true, preserveDrawingBuffer: true});
    if (!gl) throw Error('WebGL is unavailable in this browser.');
    this.points = program(gl, VS_POINTS, FS);
    this.mesh = program(gl, VS_MESH, FS_MESH);
    this.depth = program(gl, VS_DEPTH, FS_DEPTH);
    this.proj = null;
    this.inst = program(gl, VS_INST, FS);
    this.ext = gl.getExtension('ANGLE_instanced_arrays');
    this.layers = [];
    Object.assign(this, {yaw: -2.2, pitch: .55, dist: 100, target: [0, 0, 0], pointSize: 2, bg: [0, 0, 0], light: [.5, .5, .08], ortho: false,
      quality: false, ao: .85, edge: .45, shadows: true, moving: false});
    let drag = null;
    const touch = () => { this.moving = true; clearTimeout(this._idle); this._idle = setTimeout(() => { this.moving = false; this.draw(); }, 180); };
    canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY, e.button]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
      drag[0] = e.clientX; drag[1] = e.clientY;
      if (drag[2] === 0 && !e.shiftKey) {
        this.yaw -= dx * .008; this.pitch = Math.max(-.1, Math.min(1.55, this.pitch + dy * .008));
      } else {
        // Pan (right-drag or shift-drag): screen right is (-sin yaw, cos yaw, 0) seen from the eye.
        const k = this.dist * .0016, rx = -Math.sin(this.yaw), ry = Math.cos(this.yaw);
        this.target = [this.target[0] - rx * dx * k, this.target[1] - ry * dx * k, this.target[2] + dy * k];
      }
      touch(); this.draw();
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.dist *= Math.exp(e.deltaY * .001); touch(); this.draw(); }, {passive: false});
    new ResizeObserver(() => requestAnimationFrame(() => this.draw())).observe(canvas);
  }

  buffer(data) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }

  clear() {
    for (const l of this.layers) for (const b of l.buffers) this.gl.deleteBuffer(b);
    this.layers = []; this.box = null;
  }

  addPoints({pos, col}) {
    this.layers.push({kind: 'points', count: pos.length / 3, buffers: [this.buffer(pos), this.buffer(col)], pos}); this.box = null;
  }

  addMesh({pos, nrm, col}) {
    this.layers.push({kind: 'mesh', count: pos.length / 3, buffers: [this.buffer(pos), this.buffer(nrm), this.buffer(col)], pos}); this.box = null;
  }

  // part: {pos, nrm} triangles; inst: Float32Array of [ox, oy, oz, sx, sy, sz, turn, r, g, b] (colour 0..1) per instance.
  addInstances(part, inst) {
    const count = inst.length / 10, corners = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const b = i * 10, R = Math.hypot(inst[b + 3], inst[b + 4]) / 2;
      corners.set([inst[b] - R, inst[b + 1] - R, inst[b + 2], inst[b] + R, inst[b + 1] + R, inst[b + 2] + inst[b + 5]], i * 6);
    }
    this.layers.push({kind: 'inst', count: part.pos.length / 3, instances: count, buffers: [this.buffer(part.pos), this.buffer(part.nrm), this.buffer(inst)], pos: corners}); this.box = null;
  }

  bounds() {
    if (this.box) return this.box;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const l of this.layers) for (let i = 0; i < l.pos.length; i += 3) for (let a = 0; a < 3; a++) {
      const v = l.pos[i + a]; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
    }
    return this.box = isFinite(min[0]) ? [min, max] : null;
  }

  frame() {
    const b = this.bounds();
    if (!b) return;
    const [min, max] = b;
    this.target = min.map((v, a) => (v + max[a]) / 2);
    this.dist = Math.hypot(...max.map((v, a) => v - min[a])) * 1.15;
    this.draw();
  }

  // force: draw the quality view now, even while moving (for captures).
  draw(force = false) {
    const gl = this.gl, c = this.canvas, dpr = devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const m = this.matrix(w, h);
    if (this.quality && this.layers.some(l => l.kind === 'mesh') && (force || !this.moving)) this.drawQuality(m, w, h);
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(this.bg[0], this.bg[1], this.bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      this.drawScene(m, false);
    }
    this.lastM = m;
    if (this.onDraw) this.onDraw(m, c.clientWidth, c.clientHeight);
  }

  drawScene(m, shadowed) {
    const gl = this.gl, dpr = devicePixelRatio || 1;
    for (const l of this.layers) {
      if (l.kind === 'inst') { this.drawInstances(l, m); continue; }
      const p = l.kind === 'points' ? this.points : this.mesh;
      gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, m);
      if (l.kind !== 'points') {
        gl.uniform3fv(gl.getUniformLocation(p, 'L'), this.light);
        gl.uniform3fv(gl.getUniformLocation(p, 'ldir'), LDIR);
        const P = this.proj;
        // Every sampler gets a texture that is never a render target, so drawing into one cannot read from it.
        if (!this.dummy) { this.dummy = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.dummy); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255])); }
        for (let u = 0; u < 4; u++) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, this.dummy); }
        gl.uniform1i(gl.getUniformLocation(p, 'tex'), 0); gl.uniform1i(gl.getUniformLocation(p, 'dtex'), 1); gl.uniform1i(gl.getUniformLocation(p, 'stex'), 2);
        gl.uniform1f(gl.getUniformLocation(p, 'useP'), P ? 1 : 0);
        gl.uniformMatrix4fv(gl.getUniformLocation(p, 'pm'), false, P ? P.m : m);
        gl.uniform1f(gl.getUniformLocation(p, 'useS'), shadowed ? 1 : 0);
        if (P) {
          gl.uniform4fv(gl.getUniformLocation(p, 'crop'), P.crop);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.ptex); gl.uniform1i(gl.getUniformLocation(p, 'tex'), 0);
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.pdepth); gl.uniform1i(gl.getUniformLocation(p, 'dtex'), 1);
        }
        if (shadowed) {
          gl.uniformMatrix4fv(gl.getUniformLocation(p, 'sm'), false, this.sm);
          gl.uniform1f(gl.getUniformLocation(p, 'stexel'), 1 / this.SM);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.T.shadow.tex); gl.uniform1i(gl.getUniformLocation(p, 'stex'), 2);
        }
        gl.activeTexture(gl.TEXTURE0);
      }
      const attrs = l.kind === 'points' ? [['p', 3, gl.FLOAT, false], ['c', 3, gl.UNSIGNED_BYTE, true]]
        : [['p', 3, gl.FLOAT, false], ['n', 3, gl.FLOAT, false], ['c', 3, gl.UNSIGNED_BYTE, true]];
      this.bindAttrs(p, l, attrs);
      if (l.kind === 'points') {
        gl.uniform1f(gl.getUniformLocation(p, 's'), this.pointSize * dpr);
        gl.drawArrays(gl.POINTS, 0, l.count);
      } else gl.drawArrays(gl.TRIANGLES, 0, l.count);
      this.unbindAttrs(p, attrs);
    }
  }

  bindAttrs(p, l, attrs) {
    const gl = this.gl;
    attrs.forEach(([name, size, type, normalized], i) => {
      const loc = gl.getAttribLocation(p, name); if (loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, l.buffers[i]);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
    });
  }
  unbindAttrs(p, attrs) { for (const [name] of attrs) { const loc = this.gl.getAttribLocation(p, name); if (loc >= 0) this.gl.disableVertexAttribArray(loc); } }

  // Render targets: a colour texture with a depth buffer, resized as needed.
  rt(name, w, h, filter) {
    const gl = this.gl;
    this.T = this.T || {};
    let t = this.T[name];
    if (t && t.w === w && t.h === h) return t;
    if (!t) t = this.T[name] = {fb: gl.createFramebuffer(), tex: gl.createTexture(), rb: gl.createRenderbuffer()};
    t.w = w; t.h = h;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rb);
    return t;
  }

  meshPass(prog, m, uniforms = () => {}, withNormals = false) {
    const gl = this.gl;
    gl.useProgram(prog); gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'm'), false, m); uniforms(prog);
    const attrs = withNormals ? [['p', 3, gl.FLOAT, false], ['n', 3, gl.FLOAT, false]] : [['p', 3, gl.FLOAT, false]];
    for (const l of this.layers) if (l.kind === 'mesh') { this.bindAttrs(prog, l, attrs); gl.drawArrays(gl.TRIANGLES, 0, l.count); this.unbindAttrs(prog, attrs); }
  }

  quad(prog) {
    const gl = this.gl;
    if (!this.qbuf) this.qbuf = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]));
    const loc = gl.getAttribLocation(prog, 'q');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.qbuf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(loc);
  }

  drawQuality(m, w, h) {
    const gl = this.gl;
    if (!this.Q) this.Q = {nrm: program(gl, VS_NRM, FS_NRM), ld: program(gl, VS_LD, FS_LD), ao: program(gl, VS_QUAD, FS_AO), comp: program(gl, VS_QUAD, FS_COMP)};
    const Q = this.Q, max = gl.getParameter(gl.MAX_TEXTURE_SIZE), ss = Math.max(1, Math.min(2, Math.floor(Math.min(max / w, max / h) * 10) / 10));
    const W = Math.round(w * ss), H = Math.round(h * ss);
    const cp = Math.cos(this.pitch), eye = [this.target[0] + this.dist * cp * Math.cos(this.yaw), this.target[1] + this.dist * cp * Math.sin(this.yaw), this.target[2] + this.dist * Math.sin(this.pitch)];
    const V = lookAt(eye, this.target, [0, 0, 1]), far = this.dist * 20;
    gl.enable(gl.DEPTH_TEST);
    for (let u = 0; u < 4; u++) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    // 1 · shadow map, from the sun, over the scene's bounds.
    const b = this.bounds();
    if (this.shadows && b) {
      this.SM = 2048;
      // Fitted to what the camera sees (the whole scene from afar, the neighbourhood of the target close up), so close shadows stay sharp.
      const Rs = Math.hypot(...b[1].map((v, a) => v - b[0][a])) / 2 || 1, R = Math.min(Rs, Math.max(8, this.dist * (this.ortho ? .9 : .75)));
      const c = R < Rs ? this.target.slice() : b[0].map((v, a) => (v + b[1][a]) / 2);
      const sv = lookAt(c.map((v, a) => v + LDIR[a] * R * 3), c, [0, 0, 1]);
      this.sm = mul(orthographic(R, 1, R, R * 5), sv);
      const t = this.rt('shadow', this.SM, this.SM, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, this.SM, this.SM);
      gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.meshPass(this.depth, this.sm);
    }
    // 2 · colour, lit and shadowed, supersampled.
    const C = this.rt('color', W, H, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.fb); gl.viewport(0, 0, W, H);
    gl.clearColor(this.bg[0], this.bg[1], this.bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.drawScene(m, this.shadows && !!b);
    // 3 · normals and 4 · linear depth.
    const Nt = this.rt('nrm', W, H, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, Nt.fb); gl.viewport(0, 0, W, H); gl.clearColor(.5, .5, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.meshPass(Q.nrm, m, p => gl.uniformMatrix4fv(gl.getUniformLocation(p, 'V'), false, V), true);
    const Dt = this.rt('ld', W, H, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, Dt.fb); gl.viewport(0, 0, W, H); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.meshPass(Q.ld, m, p => { gl.uniformMatrix4fv(gl.getUniformLocation(p, 'V'), false, V); gl.uniform1f(gl.getUniformLocation(p, 'far'), far); });
    // 5 · ambient occlusion.
    gl.disable(gl.DEPTH_TEST);
    const A = this.rt('ao', W, H, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.viewport(0, 0, W, H);
    const tex = (p, name, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(gl.getUniformLocation(p, name), unit); };
    let p = Q.ao; gl.useProgram(p);
    tex(p, 'D', 0, Dt); tex(p, 'N', 1, Nt);
    const half = this.dist * .4, tanY = Math.tan(.4);
    gl.uniform2f(gl.getUniformLocation(p, 'size'), W, H);
    gl.uniform1f(gl.getUniformLocation(p, 'ortho'), this.ortho ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(p, 'tn'), this.ortho ? half * w / h : tanY * w / h, this.ortho ? half : tanY);
    gl.uniform1f(gl.getUniformLocation(p, 'far'), far);
    gl.uniform1f(gl.getUniformLocation(p, 'R'), Math.min(4, Math.max(.25, this.dist * .012)));
    gl.uniform1f(gl.getUniformLocation(p, 'k'), this.ao);
    this.quad(p);
    // 6 · composite to the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    p = Q.comp; gl.useProgram(p);
    tex(p, 'C', 0, C); tex(p, 'A', 1, A); tex(p, 'N', 2, Nt); tex(p, 'D', 3, Dt);
    gl.uniform2f(gl.getUniformLocation(p, 'size'), w, h);
    gl.uniform2f(gl.getUniformLocation(p, 'px'), 1 / W, 1 / H);
    gl.uniform1f(gl.getUniformLocation(p, 'edge'), this.edge);
    gl.uniform1f(gl.getUniformLocation(p, 'ss'), ss);
    this.quad(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
  }

  matrix(w, h) {
    const cp = Math.cos(this.pitch), eye = [this.target[0] + this.dist * cp * Math.cos(this.yaw),
      this.target[1] + this.dist * cp * Math.sin(this.yaw), this.target[2] + this.dist * Math.sin(this.pitch)];
    const proj = this.ortho ? orthographic(this.dist * .4, w / h, this.dist / 200, this.dist * 20) : perspective(.8, w / h, this.dist / 200, this.dist * 20);
    return mul(proj, lookAt(eye, this.target, [0, 0, 1]));
  }

  // Projection mapping: cast an image back onto the meshes from the current camera. The image covers the square
  // [x, y, side] of the canvas (pixels, top-left origin). A depth map from this camera keeps it off hidden surfaces.
  // snap() records the camera when the image is captured, so orbiting while it renders does not shift the projection.
  snap(x, y, side) { const c = this.canvas; return {m: this.matrix(c.width, c.height), w: c.width, h: c.height, x, y, side}; }
  project(image, S) {
    const gl = this.gl, {m, w, h, x, y, side} = S;
    const tex = (t, filter) => { gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
    if (!this.pfb) { this.pfb = gl.createFramebuffer(); this.prb = gl.createRenderbuffer(); this.pdepth = gl.createTexture(); this.ptex = gl.createTexture(); }
    tex(this.pdepth, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.prb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pfb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pdepth, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.prb);
    gl.viewport(0, 0, w, h); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    this.meshPass(this.depth, m);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.proj = null;
    tex(this.ptex, gl.LINEAR); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // Screen uv s (bottom-up) to image uv: u = (s * [w, h] - [x, h - y - side]) / side.
    this.proj = {m, crop: [w / side, h / side, x / side, (h - y - side) / side]};
    this.draw();
  }
  clearProjection() { this.proj = null; this.draw(); }

  drawInstances(l, m) {
    const gl = this.gl, p = this.inst, x = this.ext;
    gl.useProgram(p);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, m);
    const used = [];
    for (const [i, name] of [[0, 'p'], [1, 'n']]) {
      const loc = gl.getAttribLocation(p, name); gl.bindBuffer(gl.ARRAY_BUFFER, l.buffers[i]);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0); used.push(loc);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, l.buffers[2]);
    for (const [name, size, at] of [['o', 3, 0], ['k', 3, 3], ['r', 1, 6], ['c', 3, 7]]) {
      const loc = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, at * 4);
      x.vertexAttribDivisorANGLE(loc, 1); used.push(loc);
    }
    x.drawArraysInstancedANGLE(gl.TRIANGLES, 0, l.count, l.instances);
    for (const loc of used) { x.vertexAttribDivisorANGLE(loc, 0); gl.disableVertexAttribArray(loc); }
  }
}
