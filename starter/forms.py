"""
forms.py - four families of simple building forms, the checks that run on each form, and
its drawings.

A form is made of plain parts: rooms (enclosed boxes), roofs (flat, folded or vaulted) and
columns. Each family turns a few settings into parts:

    canopy     one large roof on columns; the enclosed rooms are a box under one end of it
    courtyard  a ring of rooms around an open court, with an optional covered walkway
    pods       a few small square rooms around a shared middle, which may have a light roof
    stack      one to three boxes stacked, each shifted from the one below

Everything else follows by geometry, with no AI: the enclosed floor area, the covered
outdoor area, the height, the longest span and cantilever, whether the form fits the site,
and six descriptors of its shape that the board uses to say how different two forms are.

The checks against the brief come in two kinds. A form that does not fit the site or is
taller than allowed is refused. A form whose floor area is off, whose covered outdoor space is
too small, or whose span or cantilever is beyond the brief's rule of thumb is accepted, and
the failed check is reported.

You do not need to change this file. Read it to see how each number is computed.
"""
import math

FAMILIES = {
    "canopy": {
        "roof_length_m": (8.0, 34.0), "roof_width_m": (6.0, 24.0), "height_m": (3.0, 8.0),
        "enclosed_share": (0.1, 0.9), "roof_shape": ("flat", "folded", "vaulted"), "bays": (1, 8)},
    "courtyard": {
        "length_m": (12.0, 34.0), "width_m": (12.0, 24.0), "ring_depth_m": (3.0, 9.0), "height_m": (3.0, 8.0),
        "opening": ("none", "north", "south", "east", "west"), "walkway_m": (0.0, 4.0)},
    "pods": {
        "pods": (2, 6), "pod_size_m": (4.0, 10.0), "ring_radius_m": (4.0, 14.0), "height_m": (3.0, 8.0),
        "middle_roof": ("yes", "no")},
    "stack": {
        "levels": (1, 3), "length_m": (6.0, 30.0), "width_m": (5.0, 20.0), "shift_m": (0.0, 10.0),
        "level_height_m": (3.0, 4.5), "shift_toward": ("east", "west", "north", "south")},
}
GRID = 0.5               # meters: the ground is measured on a grid of 0.5 m squares
DESCRIPTORS = ("openness", "pieces", "height", "court", "elongation", "roof_curvature")


# ------------------------------------------------------------------- making a form

def make_design(family, changes, starts, brief):
    """A complete design of one family: its starting settings (starts[family]) with the
    given changes, checked. Raises ValueError, in plain words, if a setting is wrong or the
    form breaks a hard rule of the brief (the site, the height)."""
    if family not in FAMILIES:
        raise ValueError(f"there is no family called {family}. The families are: {', '.join(FAMILIES)}")
    spec = FAMILIES[family]
    design = {"family": family, **starts[family]}
    for key, value in (changes or {}).items():
        if value is None or value == "":
            continue
        if key not in spec:
            raise ValueError(f"a {family} has no setting called {key}. Its settings are: {', '.join(spec)}")
        design[key] = value
    for key, allowed in spec.items():
        v = design.get(key)
        if isinstance(allowed[0], str):
            v = str(v).strip().lower()
            if v not in allowed:
                raise ValueError(f"{key} must be one of {', '.join(allowed)}, not {design.get(key)!r}")
            design[key] = v
            continue
        try:
            v = float(v)
        except (TypeError, ValueError):
            raise ValueError(f"{key} must be a number from {allowed[0]:g} to {allowed[1]:g}")
        if isinstance(allowed[0], int):
            v = int(round(v))
        else:
            v = round(v, 2)
        if not allowed[0] <= v <= allowed[1]:
            raise ValueError(f"{key} must be from {allowed[0]:g} to {allowed[1]:g}, not {design.get(key)}")
        design[key] = v
    parts = make_parts(design, brief)                 # raises ValueError for impossible forms
    x0, y0, x1, y1 = _bounds(parts)
    s = brief["setback_m"]
    over = {"west": s - x0, "south": s - y0, "east": x1 - (brief["site_length_m"] - s), "north": y1 - (brief["site_depth_m"] - s)}
    side, by = max(over.items(), key=lambda kv: kv[1])
    if by > 1e-6:
        raise ValueError(f"the form ({x1 - x0:.1f} × {y1 - y0:.1f} m) reaches {max(by, 0.01):.2f} m past the setback line on its "
                         f"{side} side. The area you may build on is {brief['site_length_m'] - 2 * s:g} × "
                         f"{brief['site_depth_m'] - 2 * s:g} m (the site minus its setbacks), with the form in its middle. "
                         "Make it smaller")
    top = max(p.get("z1", p.get("top", 0)) for p in parts)
    if top > brief["max_height_m"] + 1e-6:
        raise ValueError(f"the form is {top:.1f} m high, higher than the brief allows ({brief['max_height_m']} m)")
    return design


def make_parts(d, brief):
    """The parts of a design, centered on the site: rooms, roofs and columns."""
    cx, cy = brief["site_length_m"] / 2, brief["site_depth_m"] / 2
    parts = []
    f = d["family"]
    if f == "canopy":
        L, W, H = d["roof_length_m"], d["roof_width_m"], d["height_m"]
        rise = {"flat": 0.0, "folded": 1.2, "vaulted": round(0.2 * W, 2)}[d["roof_shape"]]
        x0, y0 = cx - L / 2, cy - W / 2
        parts.append({"type": "roof", "x0": x0, "y0": y0, "x1": x0 + L, "y1": y0 + W, "z": H, "shape": d["roof_shape"],
                      "rise": rise, "top": H + rise})
        enclosed_len = max(2.0, d["enclosed_share"] * L)
        inset = 1.0 if W > 4 else 0.0
        parts.append({"type": "room", "x0": x0, "y0": y0 + inset, "x1": x0 + enclosed_len, "y1": y0 + W - inset,
                      "z0": 0.0, "z1": H - 0.3})
        for k in range(d["bays"] + 1):
            x = x0 + k * L / d["bays"]
            parts += [{"type": "column", "x": x, "y": y0, "z1": H}, {"type": "column", "x": x, "y": y0 + W, "z1": H}]
    elif f == "courtyard":
        L, W, R, H = d["length_m"], d["width_m"], d["ring_depth_m"], d["height_m"]
        if min(L, W) - 2 * R < 4:
            raise ValueError(f"a ring {R:g} m deep leaves no court inside a {L:g} × {W:g} m form. "
                             "Use a smaller ring_depth_m or a larger form")
        x0, y0 = cx - L / 2, cy - W / 2
        x1, y1 = x0 + L, y0 + W
        wings = {"south": (x0, y0, x1, y0 + R), "north": (x0, y1 - R, x1, y1),
                 "west": (x0, y0 + R, x0 + R, y1 - R), "east": (x1 - R, y0 + R, x1, y1 - R)}
        if d["opening"] != "none":
            del wings[d["opening"]]
        for name, (a, b, c, e) in wings.items():
            parts.append({"type": "room", "x0": a, "y0": b, "x1": c, "y1": e, "z0": 0.0, "z1": H, "name": name})
        if d["walkway_m"] > 0:
            w = d["walkway_m"]
            ix0, iy0, ix1, iy1 = x0 + R, y0 + R, x1 - R, y1 - R
            if min(ix1 - ix0, iy1 - iy0) - 2 * w < 2:
                raise ValueError(f"a walkway {w:g} m wide on each side fills the {ix1 - ix0:g} × {iy1 - iy0:g} m "
                                 "court. Use a narrower walkway_m, a shallower ring_depth_m or a larger form")
            ring = {"south": (ix0, iy0, ix1, iy0 + w), "north": (ix0, iy1 - w, ix1, iy1),
                    "west": (ix0, iy0 + w, ix0 + w, iy1 - w), "east": (ix1 - w, iy0 + w, ix1, iy1 - w)}
            for name, (a, b, c, e) in ring.items():
                if name == d["opening"]:
                    continue
                parts.append({"type": "roof", "x0": a, "y0": b, "x1": c, "y1": e, "z": min(3.0, H), "shape": "flat",
                              "rise": 0.0, "top": min(3.0, H), "walkway": True})
    elif f == "pods":
        n, s, r, H = d["pods"], d["pod_size_m"], d["ring_radius_m"], d["height_m"]
        if r < s * 0.75:
            raise ValueError(f"pods {s:g} m wide on a ring of radius {r:g} m overlap. Use a larger ring_radius_m "
                             "or smaller pods")
        for k in range(n):
            a = math.radians(90 + 360 * k / n)
            px, py = cx + r * math.cos(a), cy + r * math.sin(a)
            parts.append({"type": "room", "x0": px - s / 2, "y0": py - s / 2, "x1": px + s / 2, "y1": py + s / 2,
                          "z0": 0.0, "z1": H, "name": f"pod {k + 1}"})
        rooms = [p for p in parts if p["type"] == "room"]
        for i in range(len(rooms)):
            for j in range(i + 1, len(rooms)):
                a, b = rooms[i], rooms[j]
                if min(a["x1"], b["x1"]) - max(a["x0"], b["x0"]) > 0.05 and min(a["y1"], b["y1"]) - max(a["y0"], b["y0"]) > 0.05:
                    raise ValueError(f"with {n} pods {s:g} m wide on a ring of radius {r:g} m, two pods overlap. "
                                     "Use fewer pods, smaller pods or a larger ring_radius_m")
        if d["middle_roof"] == "yes":
            half = max(1.0, r - s / 2)
            parts.append({"type": "roof", "x0": cx - half, "y0": cy - half, "x1": cx + half, "y1": cy + half,
                          "z": max(3.0, H - 0.6), "shape": "flat", "rise": 0.0, "top": max(3.0, H - 0.6), "middle": True})
    else:                                        # stack
        n, L, W, sh, h = d["levels"], d["length_m"], d["width_m"], d["shift_m"], d["level_height_m"]
        dx, dy = {"east": (1, 0), "west": (-1, 0), "north": (0, 1), "south": (0, -1)}[d["shift_toward"]]
        total_x, total_y = L + abs(dx) * sh * (n - 1), W + abs(dy) * sh * (n - 1)
        bx = cx - total_x / 2 + (0 if dx >= 0 else sh * (n - 1))
        by = cy - total_y / 2 + (0 if dy >= 0 else sh * (n - 1))
        for k in range(n):
            x0, y0 = bx + dx * sh * k, by + dy * sh * k
            parts.append({"type": "room", "x0": x0, "y0": y0, "x1": x0 + L, "y1": y0 + W, "z0": k * h, "z1": (k + 1) * h,
                          "name": f"level {k + 1}"})
    for p in parts:
        for k in ("x0", "y0", "x1", "y1", "x", "y"):
            if k in p:
                p[k] = round(p[k], 3)
    return parts


def _bounds(parts):
    xs, ys = [], []
    for p in parts:
        if p["type"] == "column":
            xs.append(p["x"]); ys.append(p["y"])
        else:
            xs += [p["x0"], p["x1"]]; ys += [p["y0"], p["y1"]]
    return min(xs), min(ys), max(xs), max(ys)


# ------------------------------------------------------------------- the numbers

def evaluate(design, brief):
    """Everything about a design that geometry can tell. No AI."""
    parts = make_parts(design, brief)
    rooms = [p for p in parts if p["type"] == "room"]
    roofs = [p for p in parts if p["type"] == "roof"]
    x0, y0, x1, y1 = _bounds(parts)
    nx, ny = int(math.ceil((x1 - x0) / GRID)), int(math.ceil((y1 - y0) / GRID))
    ground_room = cover = 0
    court = 0
    ground_rooms = [r for r in rooms if r["z0"] == 0]
    upper = [r for r in rooms if r["z0"] > 0]
    for j in range(ny):
        y = y0 + (j + 0.5) * GRID
        for i in range(nx):
            x = x0 + (i + 0.5) * GRID
            on_ground = any(r["x0"] <= x <= r["x1"] and r["y0"] <= y <= r["y1"] for r in ground_rooms)
            covered = any(r["x0"] <= x <= r["x1"] and r["y0"] <= y <= r["y1"] for r in roofs + upper)
            if on_ground:
                ground_room += 1
            elif covered:
                cover += 1
    cell = GRID * GRID
    enclosed = sum((r["x1"] - r["x0"]) * (r["y1"] - r["y0"]) for r in rooms)
    covered_outdoor = cover * cell
    top = max(p.get("z1", p.get("top", 0)) for p in parts)
    f = design["family"]
    if f == "canopy":
        span = max(design["roof_width_m"], design["roof_length_m"] / design["bays"])
        cantilever = 0.0
        court = 0.0
        pieces = 1
    elif f == "courtyard":
        span = design["ring_depth_m"]
        cantilever = design["walkway_m"]
        court = (design["length_m"] - 2 * design["ring_depth_m"]) * (design["width_m"] - 2 * design["ring_depth_m"])
        court -= sum((p["x1"] - p["x0"]) * (p["y1"] - p["y0"]) for p in roofs if p.get("walkway"))   # open: no roof
        pieces = 1
    elif f == "pods":
        span = max(design["pod_size_m"], 2 * design["ring_radius_m"] - design["pod_size_m"]) \
            if design["middle_roof"] == "yes" else design["pod_size_m"]
        cantilever = 0.0
        half = max(0.0, design["ring_radius_m"] - design["pod_size_m"] / 2)
        court = (2 * half) ** 2 if design["middle_roof"] == "no" else 0.0
        pieces = design["pods"]
    else:
        span = min(design["length_m"], design["width_m"])
        cantilever = design["shift_m"] if design["levels"] > 1 else 0.0
        court = 0.0
        pieces = 1
    target, tol = brief["enclosed_area_m2"], brief["area_tolerance_percent"]
    dev = round(100 * (enclosed - target) / target)
    checks = {
        "enclosed_area": {"value_m2": round(enclosed), "target_m2": target, "off_target_percent": dev,
                          "met": abs(dev) <= tol},
        "covered_outdoor": {"value_m2": round(covered_outdoor), "at_least_m2": brief["covered_outdoor_m2"],
                            "met": covered_outdoor >= brief["covered_outdoor_m2"]},
        "span": {"value_m": round(span, 1), "at_most_m": brief["max_span_m"], "met": span <= brief["max_span_m"] + 1e-6},
        "cantilever": {"value_m": round(cantilever, 1), "at_most_m": brief["max_cantilever_m"],
                       "met": cantilever <= brief["max_cantilever_m"] + 1e-6},
    }
    W, D = x1 - x0, y1 - y0
    curv = {"canopy": {"flat": 0.0, "folded": 0.5, "vaulted": 1.0}.get(design.get("roof_shape"), 0.0)}.get(f, 0.0)
    descriptors = {
        "openness": round(covered_outdoor / max(1e-6, covered_outdoor + ground_room * cell), 2),
        "pieces": round(min(1.0, (pieces - 1) / 5), 2),
        "height": round(top / brief["max_height_m"], 2),
        "court": round(court / max(1e-6, W * D), 2),
        "elongation": round(1 - min(W, D) / max(W, D), 2),
        "roof_curvature": curv,
    }
    return {
        "parts": parts,
        "enclosed_area_m2": round(enclosed),
        "covered_outdoor_m2": round(covered_outdoor),
        "footprint_m2": round((ground_room + cover) * cell),
        "open_court_m2": round(court),
        "height_m": round(top, 1),
        "overall_m": f"{W:.1f} × {D:.1f}",
        "span_m": round(span, 1),
        "cantilever_m": round(cantilever, 1),
        "separate_rooms": pieces,
        "checks": checks,
        "checks_met": sum(1 for c in checks.values() if c["met"]),
        "checks_total": len(checks),
        "descriptors": descriptors,
    }


def difference(a, b):
    """How different two forms are: the distance between their six descriptors, scaled so
    that 0 means the same shape and 1 the most different two forms could be."""
    return round(math.sqrt(sum((a[k] - b[k]) ** 2 for k in DESCRIPTORS) / len(DESCRIPTORS)), 2)


# ------------------------------------------------------------------- drawings (SVG)

INK, MUTED, PAPER, ROOM, ROOF, ACCENT = "#1d1b26", "#8a8796", "#fbfaf7", "#e9e4f1", "#f3efe4", "#4b2e83"


def plan_svg(test, brief, width=240):
    """A plan, north up: the site and its setback, rooms (filled), roofs over open ground
    (hatched), columns (dots)."""
    parts = test["results"]["parts"]
    L, D = brief["site_length_m"], brief["site_depth_m"]
    m = 12
    s = (width - 2 * m) / L
    height = D * s + 2 * m + 12

    def X(x):
        return m + x * s

    def Y(y):
        return m + (D - y) * s
    out = [f'<svg viewBox="0 0 {width} {height:.0f}" class="plan" role="img" aria-label="Plan">',
           '<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
           f'<line x1="0" y1="0" x2="0" y2="5" stroke="{MUTED}" stroke-width=".8"/></pattern></defs>',
           f'<rect x="{m}" y="{m}" width="{L * s:.1f}" height="{D * s:.1f}" fill="#eef0e8" stroke="{MUTED}" stroke-width=".8"/>',
           f'<rect x="{X(brief["setback_m"]):.1f}" y="{Y(D - brief["setback_m"]):.1f}" width="{(L - 2 * brief["setback_m"]) * s:.1f}" '
           f'height="{(D - 2 * brief["setback_m"]) * s:.1f}" fill="none" stroke="{MUTED}" stroke-width=".6" stroke-dasharray="3 3"/>']
    for p in parts:
        if p["type"] == "roof":
            out.append(f'<rect x="{X(p["x0"]):.1f}" y="{Y(p["y1"]):.1f}" width="{(p["x1"] - p["x0"]) * s:.1f}" '
                       f'height="{(p["y1"] - p["y0"]) * s:.1f}" fill="url(#hatch)" stroke="{MUTED}" stroke-width=".7"/>')
    for p in sorted([p for p in parts if p["type"] == "room"], key=lambda p: p["z0"]):
        op = 1.0 if p["z0"] == 0 else 0.55
        out.append(f'<rect x="{X(p["x0"]):.1f}" y="{Y(p["y1"]):.1f}" width="{(p["x1"] - p["x0"]) * s:.1f}" '
                   f'height="{(p["y1"] - p["y0"]) * s:.1f}" fill="{ROOM}" fill-opacity="{op}" stroke="{INK}" stroke-width=".9"/>')
    for p in parts:
        if p["type"] == "column":
            out.append(f'<circle cx="{X(p["x"]):.1f}" cy="{Y(p["y"]):.1f}" r="1.6" fill="{INK}"/>')
    out.append(f'<g transform="translate({width - 8},{m + 1})"><path d="M0,-8 L4,3 L0,0 L-4,3 Z" fill="{INK}"/></g>')
    out.append(f'<text x="{m}" y="{height - 2:.0f}" class="ax">hatched: roof over open ground</text></svg>')
    return "".join(out)


def axo_svg(test, brief, width=240):
    """A view from the south-west: rooms as boxes, roofs with their shape, columns."""
    parts = test["results"]["parts"]
    L, D, Hmax = brief["site_length_m"], brief["site_depth_m"], brief["max_height_m"]
    c30, s30 = math.cos(math.radians(30)), 0.5
    s = (width - 16) / ((L + D) * c30)
    size = ((L + D) * s30 + Hmax) * s + 22
    x0, y0 = 8 + D * c30 * s, size - 12

    def p(x, y, z):
        return x0 + (x - y) * c30 * s, y0 - ((x + y) * s30 + z) * s

    def poly(pts, fill, stroke=INK, w=.8, op=1.0):
        return (f'<polygon points="{" ".join(f"{a:.1f},{b:.1f}" for a, b in pts)}" fill="{fill}" fill-opacity="{op}" '
                f'stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round"/>')
    out = [f'<svg viewBox="0 0 {width} {size:.0f}" class="axo" role="img" aria-label="View from the south-west">',
           poly([p(0, 0, 0), p(L, 0, 0), p(L, D, 0), p(0, D, 0)], "#eef0e8", MUTED, .6)]
    def depth(q):                                    # farther from the viewer (north-east) is drawn first
        return -((q["x0"] + q["x1"] + q["y0"] + q["y1"]) / 2 if "x0" in q else q["x"] + q["y"])
    ground = sorted([q for q in parts if q["type"] == "room" and q["z0"] == 0], key=depth)
    upper = sorted([q for q in parts if q["type"] == "room" and q["z0"] > 0], key=lambda q: (q["z0"], depth(q)))
    columns = sorted([q for q in parts if q["type"] == "column"], key=depth)
    roofs = sorted([q for q in parts if q["type"] == "roof"], key=depth)
    for q in ground + columns + upper + roofs:       # roofs last, drawn see-through over what is under them
        if q["type"] == "room":
            xa, ya, xb, yb, za, zb = q["x0"], q["y0"], q["x1"], q["y1"], q["z0"], q["z1"]
            out.append(poly([p(xa, yb, za), p(xa, ya, za), p(xa, ya, zb), p(xa, yb, zb)], "#e6e2ee"))
            out.append(poly([p(xa, ya, za), p(xb, ya, za), p(xb, ya, zb), p(xa, ya, zb)], "#f6f4f9"))
            out.append(poly([p(xa, ya, zb), p(xb, ya, zb), p(xb, yb, zb), p(xa, yb, zb)], "#ffffff"))
        elif q["type"] == "column":
            a, b = p(q["x"], q["y"], 0), p(q["x"], q["y"], q["z1"])
            out.append(f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="{INK}" stroke-width=".9"/>')
        else:
            xa, ya, xb, yb, z, r = q["x0"], q["y0"], q["x1"], q["y1"], q["z"], q["rise"]
            if q["shape"] == "flat" or r == 0:
                out.append(poly([p(xa, ya, z), p(xb, ya, z), p(xb, yb, z), p(xa, yb, z)], ROOF, op=.6))
            elif q["shape"] == "folded":                     # folds across the length, ridges running north to south
                n = max(2, int((xb - xa) // 6))
                for k in range(n):
                    a, b = xa + (xb - xa) * k / n, xa + (xb - xa) * (k + 1) / n
                    za, zb = (z, z + r) if k % 2 == 0 else (z + r, z)
                    out.append(poly([p(a, ya, za), p(b, ya, zb), p(b, yb, zb), p(a, yb, za)], ROOF, op=.6))
            else:                                            # a vault spanning north to south
                n = 8
                for k in range(n):
                    t0, t1 = k / n, (k + 1) / n
                    ya_, yb_ = ya + (yb - ya) * t0, ya + (yb - ya) * t1
                    za_, zb_ = z + r * math.sin(math.pi * t0), z + r * math.sin(math.pi * t1)
                    out.append(poly([p(xa, ya_, za_), p(xb, ya_, za_), p(xb, yb_, zb_), p(xa, yb_, zb_)], ROOF, op=.55, w=.5))
    out.append(f'<text x="8" y="{size - 2:.0f}" class="ax">{test["results"]["height_m"]:g} m high</text></svg>')
    return "".join(out)
