# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""Local-only inference clients. Failures propagate to the UI."""
import base64
import json
import os
import uuid
from urllib import request, parse

COMFY = os.getenv('MORPH_COMFY_URL','http://127.0.0.1:8188').rstrip('/')
OLLAMA = os.getenv('MORPH_OLLAMA_URL','http://127.0.0.1:11434').rstrip('/')
MODEL = 'qwen3.5:4b'


def call(url, payload=None, timeout=15):
    data = json.dumps(payload).encode() if payload is not None else None
    req = request.Request(url, data, {'Content-Type':'application/json'})
    with request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def critique(design, baseline, intent):
    system = ('You are an architecture studio critic. If the reference supplies only bounding dimensions, discuss addition metrics independently. Never infer base floor area. Compare available measured plate area and height '
              'to the supplied baseline. Plate area includes walls. Discuss one trade-off and '
              'recommend a single numerical control change, stating the expected direction. '
              'Do not infer energy, daylight or structural performance. Limit to 100 words.')
    data = dict(model=MODEL,stream=False,think=False,options=dict(temperature=0.2,seed=498),
                messages=[dict(role='system',content=system), dict(role='user',content=json.dumps(
                    dict(intent=intent, design=design, baseline=baseline)))])
    answer = call(OLLAMA+'/api/chat',data,180)['message']['content'].strip()
    if not answer:
        raise ValueError('Ollama returned an empty critique.')
    return dict(model=MODEL,text=answer)


def graph(image, prompt, seed, strength, checkpoint, control):
    nodes = {}
    def add(i, cls, **inputs):
        nodes[str(i)] = dict(class_type=cls,inputs=inputs)
    add(1,'CheckpointLoaderSimple',ckpt_name=checkpoint)
    add(2,'LoadImage',image=image)
    add(3,'ControlNetLoader',control_net_name=control)
    add(4,'CLIPTextEncode',text=prompt,clip=['1',1])
    add(5,'CLIPTextEncode',text='text, watermark, distorted perspective',clip=['1',1])
    add(6,'ControlNetApplyAdvanced',positive=['4',0],negative=['5',0],control_net=['3',0],
        image=['2',0],strength=strength,start_percent=0,end_percent=1)
    add(7,'EmptyLatentImage',width=512,height=512,batch_size=1)
    add(8,'KSampler',model=['1',0],positive=['6',0],negative=['6',1],latent_image=['7',0],
        seed=seed,steps=20,cfg=7,sampler_name='euler',scheduler='normal',denoise=1)
    add(9,'VAEDecode',samples=['8',0],vae=['1',2])
    add(10,'SaveImage',images=['9',0],filename_prefix='MORPH')
    return nodes


PNG, JPEG = b'\x89PNG\r\n\x1a\n', b'\xff\xd8\xff'


def upload(b64, uid, kinds=(PNG,)):
    """Upload one base64 image to ComfyUI's input folder and return its node name."""
    data = base64.b64decode(b64,validate=True)
    kind = next((k for k in kinds if data.startswith(k)),None)
    if not kind or len(data)>1200000:
        raise ValueError('Expected a '+'/'.join('PNG' if k==PNG else 'JPEG' for k in kinds)+' image under 1.2 MB.')
    ext, mime = ('png','image/png') if kind==PNG else ('jpg','image/jpeg')
    header = (f'--{uid}\r\nContent-Disposition: form-data; name="image"; filename="morph-{uuid.uuid4().hex}.{ext}"'
              f'\r\nContent-Type: {mime}\r\n\r\n').encode()
    req = request.Request(COMFY+'/upload/image',header+data+f'\r\n--{uid}--\r\n'.encode(),
                          {'Content-Type':f'multipart/form-data; boundary={uid}'})
    with request.urlopen(req,timeout=20) as r:
        img=json.load(r)
    return '/'.join(filter(None,[img.get('subfolder'),img['name']]))


def check_seed(seed):
    if type(seed) is not int or not 0<=seed<=2147483647:
        raise ValueError('Invalid seed.')


def submit(data):
    seed, strength = data['seed'],data['strength']
    check_seed(seed)
    if not 0<=strength<=2:
        raise ValueError('Invalid control strength.')
    uid = uuid.uuid4().hex
    name = upload(data['guide'],uid)
    workflow=graph(name,data['prompt'],seed,strength,data['checkpoint'],data['control'])
    return dict(id=call(COMFY+'/prompt',dict(prompt=workflow,client_id=uid))['prompt_id'],workflow=workflow)


def fetch(row, node):
    img = row['outputs'][node]['images'][0]
    with request.urlopen(COMFY+'/view?'+parse.urlencode(img),timeout=30) as r:
        return 'data:image/png;base64,'+base64.b64encode(r.read()).decode()


def finished(job):
    row = call(COMFY+'/history/'+job).get(job)
    if row and row.get('status',{}).get('status_str')=='error':
        msgs=[m for m in row['status'].get('messages',[]) if m[0]=='execution_error']
        detail=msgs[0][1].get('exception_message','') if msgs else ''
        raise ValueError('ComfyUI reported an execution error. '+detail.strip())
    return row


def history(job):
    row = finished(job)
    if not row:
        return dict(state='queued or running')
    return dict(state='complete', image=fetch(row,'10'))


# Site sensing: SD repaints only the masked site, Depth Anything reads the result.
def sense_graph(aerial, mask, prompt, seed, denoise, checkpoint):
    nodes = {}
    def add(i, cls, **inputs):
        nodes[str(i)] = dict(class_type=cls,inputs=inputs)
    add(1,'CheckpointLoaderSimple',ckpt_name=checkpoint)
    add(2,'LoadImage',image=aerial)
    add(3,'LoadImageMask',image=mask,channel='red')
    add(4,'CLIPTextEncode',text=prompt,clip=['1',1])
    add(5,'CLIPTextEncode',text='text, watermark, blurry, frame, border',clip=['1',1])
    add(6,'VAEEncode',pixels=['2',0],vae=['1',2])
    add(7,'SetLatentNoiseMask',samples=['6',0],mask=['3',0])
    add(8,'KSampler',model=['1',0],positive=['4',0],negative=['5',0],latent_image=['7',0],
        seed=seed,steps=25,cfg=7,sampler_name='euler',scheduler='normal',denoise=denoise)
    add(9,'VAEDecode',samples=['8',0],vae=['1',2])
    add(10,'ImageCompositeMasked',destination=['2',0],source=['9',0],x=0,y=0,resize_source=False,mask=['3',0])
    add(11,'SaveImage',images=['10',0],filename_prefix='MORPH_site_paint')
    add(12,'MORPHDepthAnything',image=['10',0])
    add(13,'SaveImage',images=['12',0],filename_prefix='MORPH_site_depth')
    return nodes


def sense(data):
    seed, denoise = data['seed'],data['denoise']
    check_seed(seed)
    if not .05<=denoise<=1:
        raise ValueError('Denoise must be between 0.05 and 1.')
    uid = uuid.uuid4().hex
    aerial = upload(data['aerial'],uid,(JPEG,PNG))
    mask = upload(data['mask'],uid)
    workflow = sense_graph(aerial,mask,data['prompt'],seed,denoise,data['checkpoint'])
    if data.get('depth') is False:  # layered-intent mode only needs the painting
        del workflow['12'], workflow['13']
    return dict(id=call(COMFY+'/prompt',dict(prompt=workflow,client_id=uid))['prompt_id'],workflow=workflow)


def sense_result(job):
    row = finished(job)
    if not row:
        return dict(state='queued or running')
    out = dict(state='complete', paint=fetch(row,'11'))
    if '13' in row['outputs']:
        out['depth'] = fetch(row,'13')
    return out


# Building brief: the local LLM turns a description of what the building should become into
# the tectonic controls. The schema keeps it to known keys; values are clamped here, not trusted.
BRIEF_SCHEMA = dict(type='object', required=['base','crown','slab','overhang','glazing','hollow','green','ramps','colors','render_prompt','parts_prompt','summary'],
    properties=dict(base=dict(type='integer'), crown=dict(type='integer'), slab=dict(type='number'), overhang=dict(type='number'),
        glazing=dict(type='number'), hollow=dict(type='number'), green=dict(type='number'), ramps=dict(type='boolean'),
        colors=dict(type='object', required=['base','middle','crown','glass','plant','slab'],
            properties={k: dict(type='string') for k in ('base','middle','crown','glass','plant','slab')}),
        render_prompt=dict(type='string'), parts_prompt=dict(type='string'), summary=dict(type='string')))
BRIEF_SYSTEM = (
    'You translate an architecture student\'s description of what a generated building should become into controls for a '
    'rule-based tectonic system. The building has the given number of storeys, split into a base zone (lowest storeys), a middle '
    'zone and a crown zone (top storeys), each with its own material colour. Controls: base and crown = number of storeys in '
    'those zones (0 to storeys); slab = floor slab depth in metres (0.15 to 0.8); overhang = slab overhang past the facade in '
    'metres (0 to 1.5); glazing = share of facade that is glass (0 to 1); hollow = how open the rooms are, 0 solid blocks to 1 '
    'thin partitions; green = share of terraces planted (0 to 1); ramps = whether ramps connect terraces; colors = hex colours '
    '#rrggbb for base, middle, crown, glass, plant and slab materials. render_prompt = a Stable Diffusion 1.5 prompt under 60 '
    'words for an architectural render of this building, naming materials, light and mood. parts_prompt = a Stable '
    'Diffusion 1.5 prompt under 50 words for ONE isolated experimental architectural fragment in the spirit of the description '
    '(form, material, porosity, like a SCI-Arc or Bartlett thesis model), centred on a plain white background. summary = one sentence restating '
    'how you read the description. Answer with JSON only.')


def brief(data):
    text = str(data.get('brief','')).strip()[:1200]
    if not text:
        raise ValueError('Write what the building should become.')
    storeys = int(data.get('storeys',6))
    msg = dict(model=MODEL,stream=False,think=False,format=BRIEF_SCHEMA,options=dict(temperature=0.3,seed=int(data.get('seed',498))),
               messages=[dict(role='system',content=BRIEF_SYSTEM),
                         dict(role='user',content=json.dumps(dict(description=text,storeys=storeys)))])
    raw = call(OLLAMA+'/api/chat',msg,240)['message']['content']
    out = json.loads(raw)
    clamp = lambda v, lo, hi: max(lo, min(hi, v))
    hexok = lambda s, d: s if isinstance(s,str) and len(s)==7 and s[0]=='#' and all(c in '0123456789abcdefABCDEF' for c in s[1:]) else d
    D = dict(base='#e9e7e1',middle='#b98d5e',crown='#2b2f33',glass='#9fb4c0',plant='#56703f',slab='#f2f1ec')
    return dict(model=MODEL, raw=raw, params=dict(
        base=clamp(int(out['base']),0,storeys), crown=clamp(int(out['crown']),0,storeys),
        slab=round(clamp(float(out['slab']),.15,.8),2), overhang=round(clamp(float(out['overhang']),0,1.5),2),
        glazing=round(clamp(float(out['glazing']),0,1),2), hollow=round(clamp(float(out['hollow']),0,1),2),
        green=round(clamp(float(out['green']),0,1),2), ramps=bool(out['ramps']),
        colors={k: hexok(out['colors'].get(k), D[k]) for k in D}),
        render_prompt=str(out['render_prompt'])[:500], parts_prompt=str(out.get('parts_prompt',''))[:500], summary=str(out['summary'])[:400])


# Studio intent: the local LLM reads the brief once and sets the kitbash agents' weights; the rules
# then run in the browser on their own. Values are clamped here, not trusted.
INTENT_KEYS = ('fill','gravity','height','cohesion','spill','overhang','voids','lay','turn','travel','region_cut')
INTENT_SCHEMA = dict(type='object', required=[*INTENT_KEYS,'min_size','max_size','agents','summary'],
    properties={**{k: dict(type='number') for k in INTENT_KEYS}, 'min_size': dict(type='number'), 'max_size': dict(type='number'),
        'agents': dict(type='integer'), 'summary': dict(type='string')})
INTENT_SYSTEM = (
    'You set the intent of rule-based agents that kitbash one experimental building mass out of fragments cut from a point cloud '
    'of a site. Each move an agent cuts a chunk of the cloud, may turn it or lay it on its side, and fuses it into the mass where '
    'it best fills the floor plans. Weights are 0 to 1: fill = share of the plan volume to cover before stopping (0.4 sparse to 1 '
    'dense); gravity = fill low storeys first and put big chunks low; height = cut chunks from the tallest parts of the cloud; '
    'cohesion = chunks must touch the mass (low gives a scattered field); spill = how far chunks may burst past the plans; '
    'overhang = tolerance for cantilevered chunks with nothing under them; voids = how much a carver agent cuts back out; '
    'lay = share of chunks laid on their side (tall streaks become bars); turn = share of chunks rotated; travel = 0 chunks '
    'come from right where they land (the mass resembles the site), 1 chunks come from anywhere (a collage); region_cut = '
    'chunks follow one painted colour region (organic outlines) rather than straight box cuts. min_size and max_size = chunk '
    'plan size in metres (2 to 30). agents = 2 to 8. summary = one sentence restating how you read the brief. Answer with JSON only.')


def intent(data):
    text = str(data.get('brief','')).strip()[:1200]
    if not text:
        raise ValueError('Write what the mass should become.')
    msg = dict(model=MODEL,stream=False,think=False,format=INTENT_SCHEMA,options=dict(temperature=0.3,seed=int(data.get('seed',498))),
               messages=[dict(role='system',content=INTENT_SYSTEM),
                         dict(role='user',content=json.dumps(dict(brief=text,storeys=int(data.get('storeys',6)))))])
    raw = call(OLLAMA+'/api/chat',msg,240)['message']['content']
    out = json.loads(raw)
    c = lambda v, lo, hi: round(max(lo, min(hi, float(v))), 2)
    lo = c(out['min_size'],2,30); hi = c(out['max_size'],2,30)
    p = {('regionCut' if k=='region_cut' else k): c(out[k],0,1) for k in INTENT_KEYS}
    p['fill'] = max(p['fill'], .3)
    p.update(minSize=min(lo,hi), maxSize=max(lo,hi,min(lo,hi)+1), agents=int(c(out['agents'],2,8)))
    return dict(model=MODEL, raw=raw, params=p, summary=str(out['summary'])[:400])


# Studio transformation: the LLM reads a brief into the weights of step 6 (the mass kept whole, cracked into shards).
TF_SCHEMA = dict(type='object', required=['shards','crack','spin','datum','color','summary'],
    properties={'shards': dict(type='number'), 'crack': dict(type='number'), 'spin': dict(type='number'), 'datum': dict(type='boolean'),
        'color': dict(type='string', enum=['height','shard','fragment','painting','white']), 'summary': dict(type='string')})
TF_SYSTEM = (
    'You set how a kitbashed architectural mass is cracked before a catalogue reads it, for abstract, fragmented, sci-fi '
    'architecture (SCI-Arc / Bartlett speculative work). The mass stays whole and in place. shards = 0 to 1, how much each '
    'fragment cracks into pieces; crack = crack width between pieces in metres (0 to 0.6, hairline 0.05, open 0.4); spin = 0 to 1, '
    'how much pieces turn a few degrees out of line; datum = keep faint storey lines; color = height | shard | fragment '
    '(false-colour LiDAR ramps), painting (the site painting colours) or white. summary = one sentence on how you read the '
    'brief. Answer with JSON only.')


def transform_intent(data):
    text = str(data.get('brief','')).strip()[:1200]
    if not text:
        raise ValueError('Write how the mass should be cracked.')
    msg = dict(model=MODEL,stream=False,think=False,format=TF_SCHEMA,options=dict(temperature=0.3,seed=int(data.get('seed',498))),
               messages=[dict(role='system',content=TF_SYSTEM), dict(role='user',content=text)])
    raw = call(OLLAMA+'/api/chat',msg,240)['message']['content']
    out = json.loads(raw)
    c = lambda v, lo, hi: round(max(lo, min(hi, float(v))), 2)
    p = dict(shards=c(out['shards'],0,1), crack=c(out['crack'],0,.6), spin=c(out['spin'],0,1), datum=bool(out['datum']),
             color=out['color'] if out['color'] in ('height','shard','fragment','painting','white') else 'height')
    return dict(model=MODEL, raw=raw, params=p, summary=str(out['summary'])[:400])

# Studio catalogue: the LLM sees only unnamed families of abstract measures and formulates its own
# criterion of what works, its own names and a prompt per family. It is given no vocabulary of building
# elements, and names that use one anyway are refused (the code is kept instead).
BANNED = ('balcon','slab','wall','roof','floor','stair','window','door','column','beam','room','facade','façade','terrace',
          'corridor','tower','podium','atrium','ceiling','pillar','canopy','apartment','office','house','building','plinth','storey','story')
CAT_SCHEMA = dict(type='object', required=['criterion','families'], properties=dict(
    criterion=dict(type='string'),
    families=dict(type='array', items=dict(type='object', required=['code','works','name','reading','prompt'], properties=dict(
        code=dict(type='string'), works=dict(type='boolean'), name=dict(type='string'), reading=dict(type='string'), prompt=dict(type='string'))))))
CAT_SYSTEM = (
    'You are reading families of fragments found in a computationally generated mass, for speculative, experimental '
    'architecture in the spirit of SCI-Arc and the Bartlett. Nothing about them is predefined: they are not building '
    'elements and must not be described as any (no walls, slabs, roofs, floors, balconies, stairs, windows, rooms, towers or '
    'similar). Each family has a code, how many locations it recurs at, and z-scored measures (0 = average): density (how '
    'filled), skin (exposed surface per volume), stretch (elongation), rise (verticality), hang (share hanging over nothing), '
    'seams (how many kitbashed fragments meet in it), cracks (how many cracked shards), lift (height in the mass), events '
    '(how much the plan drawing happens around it); plus the system\'s own score. Formulate YOUR OWN criterion of what '
    '"works" in this mass, in your own terms, one or two sentences; decide for every family whether it works by that '
    'criterion; coin a name for each family that is invented, not an architectural or everyday object word; write one '
    'sentence reading of what the family does; and write a Stable Diffusion 1.5 prompt under 45 words for ONE physical '
    'object embodying that family, described through matter, forces, behaviour and surface, not through function or building '
    'parts, ending with "single object centred on white background". Answer with JSON only, families in the given order.')


def catalogue_read(data):
    fams = data.get('families') or []
    if not fams or len(fams) > 16:
        raise ValueError('Send 1 to 16 families.')
    clean = [dict(code=str(f['code'])[:6], locations=int(f['locations']), score=round(float(f['score']),3),
                  measures={k: round(float(v),2) for k, v in dict(f['measures']).items()}) for f in fams]
    ctx = str(data.get('context',''))[:600]
    msg = dict(model=MODEL,stream=False,think=False,format=CAT_SCHEMA,options=dict(temperature=0.6,seed=int(data.get('seed',498))),
               messages=[dict(role='system',content=CAT_SYSTEM),
                         dict(role='user',content=json.dumps(dict(project_intent=ctx, families=clean)))])
    raw = call(OLLAMA+'/api/chat',msg,300)['message']['content']
    out = json.loads(raw)
    byc = {str(f.get('code')): f for f in out.get('families',[])}
    res = []
    for i, f in enumerate(clean):
        g = byc.get(f['code']) or (out['families'][i] if i < len(out.get('families',[])) else {})
        name = str(g.get('name','')).strip()[:40]
        refused = not name or any(b in name.lower() for b in BANNED)
        res.append(dict(code=f['code'], works=bool(g.get('works',True)), name=f['code'] if refused else name, refused=refused,
                        reading=str(g.get('reading',''))[:300], prompt=str(g.get('prompt',''))[:400]))
    return dict(model=MODEL, raw=raw, criterion=str(out.get('criterion',''))[:500], families=res)


# Render view: SD repaints a view of the building (img2img) while ControlNet holds its edges.
def visualise_graph(view, guide, prompt, seed, denoise, strength, checkpoint, control):
    nodes = {}
    def add(i, cls, **inputs):
        nodes[str(i)] = dict(class_type=cls,inputs=inputs)
    add(1,'CheckpointLoaderSimple',ckpt_name=checkpoint)
    add(2,'LoadImage',image=guide)
    add(3,'ControlNetLoader',control_net_name=control)
    add(4,'CLIPTextEncode',text=prompt,clip=['1',1])
    add(5,'CLIPTextEncode',text='text, watermark, blurry, distorted, cartoon, people',clip=['1',1])
    add(6,'ControlNetApplyAdvanced',positive=['4',0],negative=['5',0],control_net=['3',0],
        image=['2',0],strength=strength,start_percent=0,end_percent=1)
    add(11,'LoadImage',image=view)
    add(7,'VAEEncode',pixels=['11',0],vae=['1',2])
    add(8,'KSampler',model=['1',0],positive=['6',0],negative=['6',1],latent_image=['7',0],
        seed=seed,steps=25,cfg=7,sampler_name='euler',scheduler='normal',denoise=denoise)
    add(9,'VAEDecode',samples=['8',0],vae=['1',2])
    add(10,'SaveImage',images=['9',0],filename_prefix='MORPH_building')
    return nodes


def visualise(data):
    seed, denoise, strength = data['seed'],data['denoise'],data['strength']
    check_seed(seed)
    if not .1<=denoise<=1 or not 0<=strength<=2:
        raise ValueError('Denoise must be 0.1 to 1 and control strength 0 to 2.')
    uid = uuid.uuid4().hex
    view, guide = upload(data['view'],uid,(JPEG,PNG)), upload(data['guide'],uid)
    workflow = visualise_graph(view,guide,data['prompt'],seed,denoise,strength,data['checkpoint'],data['control'])
    return dict(id=call(COMFY+'/prompt',dict(prompt=workflow,client_id=uid))['prompt_id'],workflow=workflow)


# Kit of parts: SD paints one architectural object (from a prompt, or img2img from a crop of the
# sensing painting), Hunyuan3D-2 (native ComfyUI nodes) turns it into a mesh, decimated and saved as GLB.
HUNYUAN = os.getenv('MORPH_HUNYUAN','hunyuan3d-dit-v2_fp16.safetensors')


def part_graph(prompt, seed, checkpoint, faces, source=None, denoise=.75, octree=256, steps=20):
    nodes = {}
    def add(i, cls, **inputs):
        nodes[str(i)] = dict(class_type=cls,inputs=inputs)
    add(1,'CheckpointLoaderSimple',ckpt_name=checkpoint)
    add(2,'CLIPTextEncode',text=prompt,clip=['1',1])
    add(3,'CLIPTextEncode',text='text, watermark, multiple objects, cropped, cut off, cluttered background, people, ground plane, frame, border',clip=['1',1])
    if source:
        add(7,'LoadImage',image=source)
        add(4,'VAEEncode',pixels=['7',0],vae=['1',2])
    else:
        add(4,'EmptyLatentImage',width=512,height=512,batch_size=1)
    add(5,'KSampler',model=['1',0],positive=['2',0],negative=['3',0],latent_image=['4',0],
        seed=seed,steps=25,cfg=7,sampler_name='euler',scheduler='normal',denoise=denoise if source else 1)
    add(6,'VAEDecode',samples=['5',0],vae=['1',2])
    add(10,'SaveImage',images=['6',0],filename_prefix='MORPH_part')
    add(20,'ImageOnlyCheckpointLoader',ckpt_name=HUNYUAN)
    add(21,'CLIPVisionEncode',clip_vision=['20',1],image=['6',0],crop='center')
    add(22,'Hunyuan3Dv2Conditioning',clip_vision_output=['21',0])
    add(23,'ModelSamplingAuraFlow',model=['20',0],shift=1.0,sampling='flow')
    add(24,'EmptyLatentHunyuan3Dv2',resolution=3072,batch_size=1)
    add(25,'KSampler',model=['23',0],positive=['22',0],negative=['22',1],latent_image=['24',0],
        seed=seed,steps=steps,cfg=6,sampler_name='euler',scheduler='normal',denoise=1)
    add(26,'VAEDecodeHunyuan3D',samples=['25',0],vae=['20',2],num_chunks=8000,octree_resolution=octree)
    add(27,'VoxelToMesh',voxel=['26',0],algorithm='surface net',threshold=0.6)
    add(28,'DecimateMesh',mesh=['27',0],target_face_count=faces,placement_mode='midpoint')
    add(29,'SaveGLB',mesh=['28',0],filename_prefix='morph_parts/part')
    return nodes


def free_llm():
    """Ask Ollama to unload its model so the 3D model has the GPU memory."""
    try:
        call(OLLAMA+'/api/generate',dict(model=MODEL,keep_alive=0),20)
    except Exception:
        pass


def part(data):
    seed = data['seed']
    check_seed(seed)
    faces = int(data.get('faces',2500))
    if not 300<=faces<=20000:
        raise ValueError('Faces must be 300 to 20000.')
    octree = int(data.get('octree',256))
    if octree not in (128,192,256,320):
        raise ValueError('Resolution must be 128, 192, 256 or 320.')
    denoise = float(data.get('denoise',.75))
    if not .3<=denoise<=1:
        raise ValueError('Denoise must be 0.3 to 1.')
    free_llm()
    uid = uuid.uuid4().hex
    source = upload(data['source'],uid,(JPEG,PNG)) if data.get('source') else None
    workflow = part_graph(str(data['prompt'])[:600],seed,data['checkpoint'],faces,source,denoise,octree)
    return dict(id=call(COMFY+'/prompt',dict(prompt=workflow,client_id=uid))['prompt_id'],workflow=workflow)


def glb_mesh(raw):
    """Positions and triangle indices of every primitive in a GLB, converted from glTF Y-up to Z-up."""
    import struct
    magic, _, length = struct.unpack_from('<4sII',raw,0)
    if magic != b'glTF':
        raise ValueError('Not a GLB file.')
    off, doc, binary = 12, None, b''
    while off < length:
        size, kind = struct.unpack_from('<I4s',raw,off)
        chunk = raw[off+8:off+8+size]
        if kind == b'JSON': doc = json.loads(chunk)
        elif kind == b'BIN\x00': binary = chunk
        off += 8+size
    def acc(i):
        a = doc['accessors'][i]; v = doc['bufferViews'][a['bufferView']]
        start = v.get('byteOffset',0)+a.get('byteOffset',0)
        n = {'SCALAR':1,'VEC3':3}[a['type']]*a['count']
        fmt = {5126:'f',5125:'I',5123:'H',5121:'B'}[a['componentType']]
        return list(struct.unpack_from('<%d%s' % (n,fmt),binary,start))
    pos, idx = [], []
    for mesh in doc.get('meshes',[]):
        for prim in mesh['primitives']:
            base = len(pos)//3
            p = acc(prim['attributes']['POSITION'])
            for k in range(0,len(p),3):
                pos += [p[k], -p[k+2], p[k+1]]
            ind = acc(prim['indices']) if 'indices' in prim else list(range(len(p)//3))
            idx += [base+i for i in ind]
    return pos, idx


def part_result(job):
    row = finished(job)
    if not row:
        return dict(state='queued or running')
    out = row['outputs']
    glb = None
    for value in out.get('29',{}).values():
        if isinstance(value,list) and value and isinstance(value[0],dict) and str(value[0].get('filename','')).endswith('.glb'):
            glb = value[0]
    if not glb:
        raise ValueError('ComfyUI finished without a GLB output: '+json.dumps(out.get('29',{}))[:300])
    with request.urlopen(COMFY+'/view?'+parse.urlencode(dict(filename=glb['filename'],subfolder=glb.get('subfolder',''),type=glb.get('type','output'))),timeout=60) as r:
        pos, idx = glb_mesh(r.read())
    return dict(state='complete', image=fetch(row,'10'), pos=[round(v,4) for v in pos], idx=idx, glb=glb['filename'])
