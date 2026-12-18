# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""MORPH geometric kernel. All coordinates and thicknesses are in metres."""
from math import cos, sin, pi, radians, copysign, sqrt
from starter import brief, forms

DEFAULT = dict(levels=2, void=28, twist=12, thickness=30, coverage=50)
LIMITS = dict(levels=(1, 3), void=(5, 65), twist=(-35, 35),
              thickness=(15, 60), coverage=(20, 85))
N = 64


FAMILIES = ('stack', 'split', 'clover', 'terrace')


def checked(raw):
    p = {**DEFAULT, **raw}
    family = p.pop('family', 'stack')
    if family not in FAMILIES:
        raise ValueError('Unknown form family.')
    for k, v in p.items():
        if k not in LIMITS or type(v) is not int or not LIMITS[k][0] <= v <= LIMITS[k][1]:
            raise ValueError(f"Invalid {k}. See geometry.LIMITS.")
    return {**p, 'family': family}


def area(loop):
    return abs(sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(loop, loop[1:]+loop[:1]))) / 2


def shell(outer, inner, z, h, kind, closed=True):
    """Extrude an annular polygon or an open annular sector, with end caps."""
    n = len(outer)
    verts = [[x,y,base] for base in (z,z+h) for loop in (outer,inner) for x,y in loop]
    faces = []
    for i in range(n if closed else n-1):
        j = (i+1) % n
        faces.extend([[i,j,j+2*n,i+2*n], [n+j,n+i,3*n+i,3*n+j],
                      [2*n+i,2*n+j,3*n+j,3*n+i], [n+i,n+j,j,i]])
    if not closed:
        faces.extend([[n,0,2*n,3*n], [4*n-1,3*n-1,n-1,2*n-1]])
    return dict(kind=kind, vertices=verts, faces=faces)


def baseline():
    d = brief.BASELINE
    result = forms.evaluate(d, brief.BRIEF)
    part, = forms.make_parts(d, brief.BRIEF)
    a,b,c,e = (part[k] for k in ('x0','y0','x1','y1'))
    xy = [(a,b),(c,b),(c,e),(a,e)]
    verts = [[x,y,z] for z in (0,part['z1']) for x,y in xy]
    faces = [[3,2,1,0],[4,5,6,7]] + [[i,(i+1)%4,(i+1)%4+4,i+4] for i in range(4)]
    return dict(design=d, starter_metrics=result, meshes=[dict(kind='baseline',vertices=verts,faces=faces)],
                metrics=dict(plate_m2=result['enclosed_area_m2'],height_m=part['z1']))


def plates(rooms, family, twist):
    for k, room in enumerate(rooms):
        cx = (room['x0']+room['x1'])/2
        cy = (room['y0']+room['y1'])/2
        angle = radians(k*twist)
        # The split halves rotate as one assembly to preserve the passage.
        offsets = (-5.6,5.6) if family=='split' else (0,)
        for offset in offsets:
            ox,oy = cx+offset*cos(angle),cy+offset*sin(angle)
            outer = []
            for i in range(N):
                t = 2*pi*i/N
                x = copysign(abs(cos(t))**.55,cos(t))*10
                y = copysign(abs(sin(t))**.55,sin(t))*5.5
                if family=='split':
                    x *= .43
                    y *= 1.22
                elif family=='clover':
                    radius = 1+.32*cos(3*t)
                    x,y = 8.3*radius*cos(t),7.4*radius*sin(t)
                elif family=='terrace':
                    taper = 1-.21*k
                    x,y = x*taper,y*taper
                outer.append((ox+x*cos(angle)-y*sin(angle),oy+x*sin(angle)+y*cos(angle)))
            yield ox,oy,room['z0'],outer


def generate(raw, include_mesh=True):
    p = checked(raw)
    # At three levels use a 3 m storey to stay within the course brief's 9 m cap.
    d = forms.make_design('stack', dict(levels=p['levels'], level_height_m=3,
                          length_m=20, width_m=11, shift_m=1.5), brief.STARTS, brief.BRIEF)
    meshes = []
    plate = gross = material = 0
    rooms = forms.make_parts(d, brief.BRIEF)
    for cx,cy,z,outer in plates(rooms,p['family'],p['twist']):
        def inset(factor):
            return [(cx+(x-cx)*factor, cy+(y-cy)*factor) for x,y in outer]
        inner = inset(sqrt(p['void']/100))
        slab_h = p['thickness']/100
        slab_area = area(outer)-area(inner)
        gross += area(outer)
        plate += slab_area
        material += slab_area*slab_h
        if include_mesh:
            meshes.append(shell(outer,inner,z,slab_h,'slab'))
        wall_inner = inset(.95)
        span = round(N*p['coverage']/200)
        for start in (3,35):
            indices = [(start+j)%N for j in range(span+1)]
            out = [outer[j] for j in indices]
            ins = [wall_inner[j] for j in indices]
            wall_h = d['level_height_m']-slab_h
            material += area(out+ins[::-1])*wall_h
            if include_mesh:
                meshes.append(shell(out,ins,z+slab_h,wall_h,'wall',False))
    return dict(params=p, meshes=meshes, metrics=dict(plate_m2=round(plate,2),
                opening_m2=round(gross-plate,2), material_m3=round(material,2),
                height_m=3*p['levels']))
