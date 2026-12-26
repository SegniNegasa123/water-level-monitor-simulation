"""
3D model of the prototype, built in Blender (bpy) from design/circuit.py.

Part positions come from the breadboard layout, so the model, the schematic and
the wiring sheet always agree. Units are millimetres, z is up, the bench is z = 0.

    python model/device.py glb   <out.glb>                 geometry for the browser
    python model/device.py bake  <board|bench>:<0..4>     one light map (0 studio, 1-4 LEDs); then: bake pack
    python model/device.py still <out.png> <view> <level> <width> <height> <samples>
"""
import json, math, os, random, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "design"))
import circuit as C

random.seed(7)
LIGHT = len(sys.argv) > 1 and sys.argv[1] == "glb"     # fewer segments for the browser
P = 2.54
BOARD = Matrix.Translation((-72, -74, 0)) @ Matrix.Rotation(math.radians(10), 4, "Z")
TOP = 9.4                                   # height of the breadboard surface
TANK = Vector((76, 40, 0))
# The simulated bottle is 200 mm tall, taller than the cut bottle of the prototype.
R_IN, WALL, H_TANK = C.TANK["diameter_mm"] / 2, 0.7, 206.0
FLOOR = 3.0                                 # inner floor of the bottle above the bench
ROWV = {r: 13.97 - P * k for k, r in enumerate("abcde")}
ROWV.update({r: -3.81 - P * k for k, r in enumerate("fghij")})
ROWV.update({"T-": 21.59, "T+": 24.13, "B+": -21.59, "B-": -24.13})
TEAL, ORANGE = "#0A3F48", "#F15A25"
LEDRGB = {"green": (0.02, 1.0, 0.16), "blue": (0.02, 0.26, 1.0)}


def lin(h):
    h = h.lstrip("#")
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v)


def uv_of(row, col):
    return (col - 32) * P, ROWV[row]


def hole(row, col, z=TOP):
    u, v = uv_of(row, col)
    return BOARD @ Vector((u, v, z))


def on_board(u, v, z):
    return BOARD @ Vector((u, v, z))


# ---------------------------------------------------------------- materials
MATS = {}


def mat(name, color="#808080", rough=0.5, metal=0.0, **kw):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for k, v in kw.items():
        b.inputs[k].default_value = v
    MATS[name] = m
    return m


def vertex_colour(m):
    nt = m.node_tree
    a = nt.nodes.new("ShaderNodeVertexColor")
    a.layer_name = "Col"
    nt.links.new(a.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def bump(m, scale, strength, dist=0.1, detail=4):
    nt = m.node_tree
    n = nt.nodes.new("ShaderNodeTexNoise")
    g = nt.nodes.new("ShaderNodeNewGeometry")
    b = nt.nodes.new("ShaderNodeBump")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    b.inputs["Strength"].default_value = strength
    b.inputs["Distance"].default_value = dist
    nt.links.new(g.outputs["Position"], n.inputs["Vector"])
    nt.links.new(n.outputs[0], b.inputs["Height"])
    nt.links.new(b.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])


def clear(name, color, ior, rough=0.0, tint=(1, 1, 1), absorb=None):
    """Glass that lets shadow rays through, so the bench under it stays lit."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    gl = nt.nodes.new("ShaderNodeBsdfGlass")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mx = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    gl.inputs["Color"].default_value = (*color, 1)
    gl.inputs["IOR"].default_value = ior
    gl.inputs["Roughness"].default_value = rough
    tr.inputs["Color"].default_value = (*tint, 1)
    nt.links.new(lp.outputs["Is Shadow Ray"], mx.inputs[0])
    nt.links.new(gl.outputs[0], mx.inputs[1])
    nt.links.new(tr.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    if absorb:
        v = nt.nodes.new("ShaderNodeVolumeAbsorption")
        v.inputs["Color"].default_value = (*absorb, 1)
        v.inputs["Density"].default_value = 0.004
        nt.links.new(v.outputs[0], out.inputs["Volume"])
    MATS[name] = m
    return m


# ---------------------------------------------------------------- mesh builders
def new_obj(name, verts, faces, material, smooth=True, mats=None, face_mat=None, key=None, xf=None, cols=None, uvs=None):
    me = bpy.data.meshes.new(name)
    if xf is not None:
        verts = [xf @ Vector(v) for v in verts]
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in (mats or [material]):
        me.materials.append(m)
    if face_mat is not None:
        me.polygons.foreach_set("material_index", face_mat)
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    if cols is not None:
        ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.asarray([(*c, 1) for c in cols], dtype=np.float32).ravel())
    if uvs is not None:
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32).ravel())
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if key:
        o["key"] = key
    return o


def catmull(pts, n):
    n = max(3, n if n >= 16 else n // 2) if LIGHT else n
    pts = [Vector(p) for p in pts]
    q = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [pts[-1]]


def tube(name, pts, r, material, seg=12, key=None, colour=None, stripe=None, caps=True, twist=0.0):
    seg = (seg if stripe else max(6, seg * 2 // 3)) if LIGHT else seg
    pts = [Vector(p) for p in pts]
    rad = r if callable(r) else (lambda s: r)
    tan = []
    for i in range(len(pts)):
        a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
        tan.append((b - a).normalized())
    n = tan[0].orthogonal().normalized()
    verts, faces, cols, L = [], [], [], 0.0
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
    for i, p in enumerate(pts):
        if i:
            L += (p - pts[i - 1]).length
            n = tan[i - 1].rotation_difference(tan[i]) @ n
            n = (n - tan[i] * n.dot(tan[i])).normalized()
        b = tan[i].cross(n)
        rr = rad(L / total)
        for k in range(seg):
            a = 2 * math.pi * k / seg
            verts.append(p + (n * math.cos(a) + b * math.sin(a)) * rr)
            if colour:
                c = colour
                if stripe and math.cos(a - L * twist) > 0.72:
                    c = stripe
                cols.append(c)
    for i in range(len(pts) - 1):
        for k in range(seg):
            k2 = (k + 1) % seg
            faces.append((i * seg + k, i * seg + k2, (i + 1) * seg + k2, (i + 1) * seg + k))
    if caps:
        faces.append(tuple(range(seg - 1, -1, -1)))
        faces.append(tuple((len(pts) - 1) * seg + k for k in range(seg)))
    return new_obj(name, verts, faces, material, key=key, cols=cols or None)


def lathe(name, prof, material, seg=64, xf=None, key=None, closed=False, wob=None, mats=None, prof_mat=None):
    seg = max(18, seg * 3 // 5) if LIGHT else seg
    """Revolve (r, z) points about z."""
    verts, faces, fm = [], [], []
    for r, z in prof:
        for k in range(seg):
            a = 2 * math.pi * k / seg
            rr, zz = (r, z) if wob is None else wob(r, z, a)
            verts.append((rr * math.cos(a), rr * math.sin(a), zz))
    m = len(prof)
    for i in range(m if closed else m - 1):
        j = (i + 1) % m
        for k in range(seg):
            k2 = (k + 1) % seg
            faces.append((i * seg + k, i * seg + k2, j * seg + k2, j * seg + k))
            fm.append(prof_mat[i] if prof_mat else 0)
    return new_obj(name, verts, faces, material, xf=xf, key=key, mats=mats, face_mat=fm if prof_mat else None)


def bevelled(name, size, loc, material, r=0.5, key=None, xf=None, seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = name
    o.data.transform(Matrix.Diagonal((*size, 1)))
    b = o.modifiers.new("b", "BEVEL")
    b.width, b.segments = r, seg
    bpy.ops.object.modifier_apply(modifier="b")
    o.data.transform(Matrix.Translation(loc))
    if xf is not None:
        o.data.transform(xf)
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = False
    if key:
        o["key"] = key
    return o


FONT = {}


def text(name, s, size, xf, material, weight="Medium", spacing=1.0, line=1.0):
    path = os.path.join(ROOT, "model", "fonts") + f"/Poppins-{weight}.ttf"
    if weight not in FONT:
        FONT[weight] = bpy.data.fonts.load(path)
    cu = bpy.data.curves.new(name, "FONT")
    cu.body, cu.size, cu.font = s, size, FONT[weight]
    cu.align_x, cu.align_y = "CENTER", "CENTER"
    cu.space_character, cu.space_line, cu.resolution_u = spacing, line, (2 if LIGHT else 4)
    o = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    me.transform(xf)
    me.materials.clear()
    me.materials.append(material)
    q = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(q)
    return q


# ---------------------------------------------------------------- breadboard
def breadboard():
    abs_ = mat("abs", "#E9E9E4", 0.42)
    dark = mat("hole", "#2B2B2A", 0.7)
    clip = mat("clip", "#8C8F92", 0.35, 1.0)
    red, blue, ink = mat("print_red", "#C8372D", 0.6), mat("print_blue", "#2A5DB0", 0.6), mat("print_ink", "#7D8286", 0.6)
    L2, W2, a, q = 82.55, 27.3, 0.72, 0.46
    us = [-L2, L2]
    for c in range(1, 64):
        u = (c - 32) * P
        us += [u - a, u + a]
    us = sorted(us)
    holes_u = {i: c for i, x in enumerate(us) for c in [round(x / P + 32 + a / P)] if 1 <= c <= 63 and abs(x - ((c - 32) * P - a)) < 1e-6}
    vs, holes_v, grooves = [-W2, W2], {}, []
    for r, v in ROWV.items():
        vs += [v - a, v + a]
    for g0, g1, d in ((-1.5, 1.5, 3.2), (17.85, 18.15, 0.7), (-18.15, -17.85, 0.7)):
        vs += [g0, g1]
        grooves.append((g0, d))
    vs = sorted(vs)
    for r, v in ROWV.items():
        holes_v[min(range(len(vs)), key=lambda i: abs(vs[i] - (v - a)))] = r
    gr = {min(range(len(vs)), key=lambda i: abs(vs[i] - g)): d for g, d in grooves}
    V, F, FM, TV, TF = [], [], [], [], []

    def quad(p, m):
        n = len(V)
        V.extend(p); F.append((n, n + 1, n + 2, n + 3)); FM.append(m)

    def top(p):
        n = len(TV)
        TV.extend(p); TF.append((n, n + 1, n + 2, n + 3))

    def ring(o0, z0, o1, z1, cu, cv, m):
        A = [(cu - o0, cv - o0, z0), (cu + o0, cv - o0, z0), (cu + o0, cv + o0, z0), (cu - o0, cv + o0, z0)]
        B = [(cu - o1, cv - o1, z1), (cu + o1, cv - o1, z1), (cu + o1, cv + o1, z1), (cu - o1, cv + o1, z1)]
        for k in range(4):
            j = (k + 1) % 4
            quad([A[k], A[j], B[j], B[k]], m)
        return B
    for j in range(len(vs) - 1):
        v0, v1 = vs[j], vs[j + 1]
        if j in gr:
            z = TOP - gr[j]
            quad([(-L2, v0, z), (L2, v0, z), (L2, v1, z), (-L2, v1, z)], 0)
            quad([(-L2, v0, TOP), (L2, v0, TOP), (L2, v0, z), (-L2, v0, z)], 0)
            quad([(L2, v1, TOP), (-L2, v1, TOP), (-L2, v1, z), (L2, v1, z)], 0)
            continue
        row = holes_v.get(j)
        if row is None:
            top([(-L2, v0, TOP), (L2, v0, TOP), (L2, v1, TOP), (-L2, v1, TOP)])
            continue
        run = us[0]
        for i in range(len(us) - 1):
            c = holes_u.get(i)
            if c and (row not in C.RAILS or C.rail_ok(c)):
                u = (c - 32) * P
                top([(run, v0, TOP), (us[i], v0, TOP), (us[i], v1, TOP), (run, v1, TOP)])
                run = us[i + 1]
                v = ROWV[row]
                ring(a, TOP, q, TOP - 0.35, u, v, 0)
                b = ring(q, TOP - 0.35, q, TOP - 1.6, u, v, 1)
                quad(b, 2)
        top([(run, v0, TOP), (L2, v0, TOP), (L2, v1, TOP), (run, v1, TOP)])
    # sides
    for x0, y0, x1, y1 in ((-L2, -W2, L2, -W2), (L2, -W2, L2, W2), (L2, W2, -L2, W2), (-L2, W2, -L2, -W2)):
        quad([(x0, y0, 0.4), (x1, y1, 0.4), (x1, y1, TOP), (x0, y0, TOP)], 0)
    new_obj("bb_body", V, F, None, smooth=False, mats=[abs_, dark, clip], face_mat=FM, xf=BOARD)
    uvs = [((TV[k][0] + L2) / (2 * L2), (TV[k][1] + W2) / (2 * W2)) for f in TF for k in f]
    new_obj("bb_top", TV, TF, abs_, smooth=False, xf=BOARD, uvs=uvs)
    for u in (-62, 0, 62):
        bevelled("bb_tab", (7, 2.4, 5), (u, -W2 - 1.0, 4.2), abs_, 0.4, xf=BOARD, seg=2)
    for v in (-15, 15):
        bevelled("bb_tab", (2.4, 5, 5), (L2 + 1.0, v, 4.2), abs_, 0.4, xf=BOARD, seg=2)
    z = TOP + 0.02
    for v, m in ((26.0, red), (19.75, blue), (-19.75, red), (-26.0, blue)):
        new_obj("bb_line", [(-77, v - 0.17, z), (77, v - 0.17, z), (77, v + 0.17, z), (-77, v + 0.17, z)], [(0, 1, 2, 3)], m, xf=BOARD)
    for c in [1] + list(range(5, 64, 5)):
        for v in (16.35, -16.35):
            text("bb_num", str(c), 1.7, BOARD @ Matrix.Translation(((c - 32) * P, v, z)), ink)
    for r in "abcdefghij":
        for s in (-1, 1):
            text("bb_let", r, 1.9, BOARD @ Matrix.Translation((s * 80.8, ROWV[r], z)), ink)
    for v, t, m in ((24.13, "+", red), (21.59, "–", blue), (-21.59, "+", red), (-24.13, "–", blue)):
        for s in (-1, 1):
            text("bb_pm", t, 2.6, BOARD @ Matrix.Translation((s * 80.4, v, z)), m)


# ---------------------------------------------------------------- components
BAND = ["#111111", "#5A2E16", "#B3211C", "#E2661A", "#E3B81B", "#237A3B", "#1F4FA8", "#6C3A9C", "#7A7A7A", "#EDEDED"]


def lead_mat():
    return mat("lead", "#C9CCD0", 0.22, 1.0)


def resistor(ref, a, b, ohm, lift, sag=0.0, key=None, lean=(0, 0)):
    """Quarter-watt carbon-film resistor on bent leads between two holes."""
    a, b = Vector(a), Vector(b)
    d = (b - a); L = d.length; d.normalize()
    mid = (a + b) / 2 + Vector((lean[0], lean[1], lift))
    tilt = random.uniform(-0.05, 0.05)
    ax = (d + Vector((0, 0, tilt))).normalized()
    h, r = 3.15, 1.15
    e0, e1 = mid - ax * h, mid + ax * h
    down = Vector((0, 0, -6))
    for s, (e, p, sgn) in enumerate(((e0, a, -1), (e1, b, 1))):
        reach = max(0.9, (L / 2 - h) * 0.8)
        k = e + ax * sgn * reach
        pts = [e - ax * sgn * 1.0, e, e + ax * sgn * reach * 0.6, k + Vector((0, 0, -0.5)), k * 0.35 + p * 0.65 + Vector((0, 0, (k.z - p.z) * 0.15)), p, p + down * 0.4]
        tube(ref + "_lead", catmull(pts, 7), 0.28, lead_mat(), 10, key=key)
    body = mat("res_body", "#CDB083", 0.38, **{"Coat Weight": 0.5, "Coat Roughness": 0.15})
    digits = C.math.floor(C.math.log10(ohm) + 1e-9) - 1
    sig = round(ohm / 10 ** digits)
    idx = [sig // 10, sig % 10, digits]
    mats = [body] + [mat("band_%d" % k, BAND[k], 0.4) for k in idx] + [mat("band_gold", "#B08A3A", 0.35, 0.6)]

    def rad(t):                             # t in 0..1 along the body
        e = min(t, 1 - t)
        cap = r * (1.0 - 0.13 * (1 / (1 + math.exp((e - 0.27) * -40))))
        return cap * math.sqrt(max(0.0, 1 - max(0.0, 1 - e / 0.09) ** 2)) + 0.02
    edges = sorted(set([0, .01, .025, .045, .07, .10, .135, .20, .24, .27, .30, .34, .37, .44, .47, .54, .60, .66, .70, .73, .76, .80, .865, .90, .93, .955, .975, .99, 1]))
    bandr = [(.135, .20), (.34, .44), (.47, .57), (.80, .865)]
    bandr = [(.135, .20), (.34, .37), (.44, .47), (.80, .865)]
    bandr = [(.135, .20), (.30, .37), (.47, .54), (.80, .865)]
    pm = []
    for i in range(len(edges) - 1):
        c = (edges[i] + edges[i + 1]) / 2
        pm.append(next((k + 1 for k, (x, y) in enumerate(bandr) if x < c < y), 0))
    rot = Vector((0, 0, 1)).rotation_difference(ax).to_matrix().to_4x4()
    lathe(ref, [(rad(t), (t - 0.5) * 2 * h) for t in edges], body, 28, Matrix.Translation(mid) @ rot, key=key, mats=mats, prof_mat=pm)


def transistor(ref, holes, key):
    e, b, c = [Vector(h) for h in holes]
    right = (c - e).normalized()
    up = Vector((0, 0, 1))
    back = up.cross(right)                   # away from the flat face
    base = b + up * 5.5 - back * 0.1
    lean = Matrix.Rotation(math.radians(random.uniform(-4, 4)), 4, right) @ Matrix.Rotation(math.radians(random.uniform(-3, 3)), 4, back)
    M = Matrix((right, back, up)).transposed().to_4x4()
    M = Matrix.Translation(base) @ lean @ M
    blk = mat("epoxy", "#1C1D1F", 0.48)
    bump(blk, 9, 0.12, 0.05) if "epoxy_b" not in MATS else None
    MATS["epoxy_b"] = blk
    R, flat, H = 2.35, -1.35, 4.8
    a0 = math.asin(flat / R)
    sec = [(R * math.cos(t), R * math.sin(t)) for t in np.linspace(a0, math.pi - a0, 34)]
    V, F = [], []
    prof = [(0.86, 0.0), (0.97, 0.1), (1, 0.3), (1, H - 0.35), (0.97, H - 0.1), (0.88, H)]
    n = len(sec)
    for k, z in prof:
        V += [(x * k, y * k, z) for x, y in sec]
    for i in range(len(prof) - 1):
        for j in range(n):
            j2 = (j + 1) % n
            F.append((i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j))
    F += [tuple(range(n - 1, -1, -1)), tuple((len(prof) - 1) * n + j for j in range(n))]
    o = new_obj(ref, V, F, blk, xf=M, key=key)
    es = o.modifiers.new("e", "EDGE_SPLIT"); es.split_angle = math.radians(38)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="e")
    mark = mat("mark", "#B9BDBE", 0.6)
    face = M @ Matrix.Translation((0, flat - 0.012, 2.7)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    text(ref + "_mark", "2N\n3904", 1.25, face, mark, "SemiBold", 1.05, 0.95)
    for k, p in enumerate((e, b, c)):
        top = M @ Vector(((k - 1) * 1.27, -0.1, 0.2))
        z = top.z
        pts = [top, top - up * 0.9, Vector((p.x, p.y, 0)) * 0.6 + Vector((top.x, top.y, 0)) * 0.4 + up * (p.z + (z - p.z) * 0.6),
               p + up * 1.4, p, p - up * 2.4]
        tube(ref + "_leg", catmull(pts, 6), 0.24, lead_mat(), 8, key=key)


LED_POS = {}


def led(ref, k, a, colour, sid, key):
    k, a = Vector(k), Vector(a)
    up = Vector((0, 0, 1))
    c = (k + a) / 2 + up * 8.0 + Vector((random.uniform(-.5, .5), random.uniform(-1.0, .2), 0))
    lean = Matrix.Rotation(math.radians(random.uniform(-6, 6)), 4, "X") @ Matrix.Rotation(math.radians(random.uniform(-6, 6)), 4, "Y")
    M = Matrix.Translation(c) @ lean
    dome = [(0.05, 0.0), (2.75, 0.0), (2.9, 0.12), (2.9, 0.95), (2.78, 1.06), (2.5, 1.08), (2.5, 6.1)]
    dome += [(2.5 * math.cos(t), 6.1 + 2.5 * math.sin(t)) for t in np.linspace(0.12, math.pi / 2 - 0.02, 12)]
    name = f"led_{colour}_{sid}"
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    base = {"green": "#1E8E3C", "blue": "#2B53C4"}[colour]
    b.inputs["Base Color"].default_value = (*lin(base), 1)
    b.inputs["Roughness"].default_value = 0.12
    b.inputs["Transmission Weight"].default_value = 0.75
    b.inputs["IOR"].default_value = 1.5
    MATS[name] = m
    lathe(ref, dome, m, 40, M, key=key)
    LED_POS[sid] = tuple(M @ Vector((0, 0, 5.2)))
    for s, p in ((-1, k), (1, a)):
        t = M @ Vector((s * 1.27, 0, 0.6))
        pts = [t, t - up * 1.4, p + up * 3.0, p, p - up * 2.4]
        tube(ref + "_leg", catmull(pts, 6), 0.25, lead_mat(), 8, key=key)
        post = [M @ Vector((s * 1.05, 0, z)) for z in (0.3, 2.0, 3.6)]
        tube(ref + "_post", post, 0.42 if s > 0 else 0.75, lead_mat(), 8, key=key)


def buzzer(ref, m_, p_, key):
    m_, p_ = Vector(m_), Vector(p_)
    c = (m_ + p_) / 2 + Vector((0, 0, 1.0))
    blk = mat("buzzer", "#17181A", 0.38)
    H = 9.0
    prof = [(0.02, 0), (5.7, 0), (6.0, 0.3), (6.0, H - 0.5), (5.8, H - 0.12), (5.5, H), (1.35, H), (1.2, H - 0.2), (1.2, H - 2.5), (0.02, H - 2.5)]
    M = Matrix.Translation(c) @ BOARD.to_3x3().to_4x4()
    lathe(ref, prof, blk, 72, M, key=key)
    lab = mat("sticker", "#EDEDE8", 0.55)
    # washing seal as on the prototype, with a pull tab
    n = 60
    ring = []
    for k in range(n):
        a = 2 * math.pi * k / n
        r = 5.3 + 1.9 * math.exp(-((a - 1.2) / 0.28) ** 2)
        ring.append((r * math.cos(a), r * math.sin(a), H + 0.05))
    low = [(x, y, H + 0.01) for x, y, z in ring]
    V = ring + low
    F = [tuple(range(n))] + [(n + k, n + (k + 1) % n, (k + 1) % n, k) for k in range(n)]
    new_obj(ref + "_seal", V, F, lab, smooth=False, xf=M, key=key)
    ink = mat("sticker_ink", "#3A3F42", 0.6)
    text(ref + "_t", "REMOVE\nAFTER\nWASHING", 1.55, M @ Matrix.Translation((0, 0.5, H + 0.07)), ink, "SemiBold", 1.0, 0.85)
    text(ref + "_p", "+", 2.6, M @ Matrix.Translation((3.7, -2.9, H + 0.07)), ink, "SemiBold")
    for p in (m_, p_):
        tube(ref + "_pin", [p + Vector((0, 0, 1.2)), p, p - Vector((0, 0, 2.4))], 0.35, lead_mat(), 8, key=key)


WIREC = {"black": "#1B1C1E", "red": "#B7261E", "white": "#E4E1DA", "blue": "#1E4FA3", "green": "#1D7A43"}


def insul():
    if "insulation" not in MATS:
        vertex_colour(mat("insulation", "#FFFFFF", 0.42))
    return MATS["insulation"]


def jumper(name, a, b, colour, lift, side=(0, 0)):
    a, b = Vector(a), Vector(b)
    up = Vector((0, 0, 1))
    s = Vector((*side, 0))
    L = (b - a).length
    pts = [a - up * 2.2, a, a + up * 2.0, a + up * (lift * 0.75) + (b - a) * 0.08 + s * 0.4, (a + b) / 2 + up * lift * 1.12 + s,
           b + up * (lift * 0.75) + (a - b) * 0.08 + s * 0.4, b + up * 2.0, b, b - up * 2.2]
    if L < 9:
        pts = [a - up * 2.2, a, a + up * 1.8, (a + b) / 2 + up * (lift + 2.2) + s, b + up * 1.8, b, b - up * 2.2]
    path = catmull(pts, 9)
    tube(name + "_bare", path, 0.27, lead_mat(), 8)
    ins = [p for p in path if p.z > TOP + 1.2]
    tube(name, ins, 0.62, insul(), 14, colour=lin(WIREC[colour]))


# ---------------------------------------------------------------- probes and bottle
ANG = {0: 128, 1: 168, 2: 201, 3: 231, 4: 262}
PCOL = {0: ("#7A3B1C", None), 1: ("#E9E6DF", "#2C62B8"), 2: ("#E9E6DF", "#2B8A4B"), 3: ("#E9E6DF", "#D9661F"), 4: ("#D9581B", None)}
TIP = {}


def probes():
    copper = mat("copper", "#C9906A", 0.25, 1.0)
    lead = {0: ("a", 59)}
    for i, *_ in C.STAGES:
        lead[i] = ("a", 22 + 8 * (i - 1) - 3)
    up = Vector((0, 0, 1))
    for i, (row, col) in lead.items():
        a = hole(row, col)
        ang = math.radians(ANG[i])
        out = Vector((math.cos(ang), math.sin(ang), 0))
        rim = TANK + out * (R_IN + WALL / 2) + up * (H_TANK + 1.2)
        inn = TANK + out * (R_IN - 6.5)
        far = TANK + out * (R_IN + 13)
        d = Vector((far.x - a.x, far.y - a.y, 0))
        key = f"probe:{i}"
        pts = [a - up * 2.2, a, a + up * 3, a + d * 0.05 + up * (34 + 4 * i), a + d * 0.30 + up * (92 + 7 * i) + Vector((0, 5 - 3 * i, 0)),
               a + d * 0.68 + up * (165 + 5 * i) + Vector((0, 3 - 2 * i, 0)), far + up * (H_TANK - 1), rim - out * 0 + up * 6.5, inn + up * (H_TANK + 1),
               inn + up * (H_TANK - 16)]
        j = Vector((random.uniform(-.8, .8), random.uniform(-.8, .8), 0))
        if i == 0:
            t = Vector((-out.y, out.x, 0))
            zc = FLOOR + C.PROBE["common_h_mm"]
            bare0 = [inn + up * (zc + 5), inn - out * 1.0 + up * (zc + 1.2), inn - out * 4 + up * zc, inn - out * 22 + up * zc, inn - out * 44 + up * zc]
            pts += [inn + j + up * 110, inn + up * 30, bare0[0]]
            bare = catmull(bare0, 10)
            TIP[0] = tuple(bare0[-1])
        else:
            tip = C.STAGES[i - 1][4] + FLOOR
            e = inn + up * tip
            top = e + up * C.PROBE["exposed_mm"]
            mids = (H_TANK - 16 + top.z) / 2
            pts += ([inn + j + up * mids] if H_TANK - 16 - top.z > 30 else []) + [top + up * 1, top]
            bare = [top + up * 1.5, (top + e) / 2, e]
            TIP[i] = tuple(e)
        path = catmull(pts, 16)
        k0 = next(k for k, p in enumerate(path) if p.z > TOP + 2)
        c, st = PCOL[i]
        # split at the rim: the browser draws the part inside the bottle through the water
        k1 = next(k for k, p in enumerate(path) if (Vector((p.x, p.y, 0)) - TANK).length < R_IN - 1)
        for nm, part, ky in (("o", path[k0:k1 + 1], key), ("i", path[k1:], f"wet:{i}")):
            tube(f"probe_{i}{nm}", part, 0.8, insul(), 16, key=ky, colour=lin(c), stripe=lin(st) if st else None, twist=0.35, caps=nm == "i")
        tube(f"probe_{i}_in", path[:k0 + 2], 0.28, copper, 8, key=key)
        tube(f"probe_{i}_tip", bare, 0.5, copper, 12, key=f"wet:{i}")


def bottle_profile():
    """Outer (r, z) profile of the cut PET bottle: foot, waist rings, straight wall."""
    R = R_IN + WALL
    p = [(R - 16, 1.6), (R - 9, 0.5), (R - 5, 0.8), (R - 2.2, 2.6), (R - 0.7, 5.5), (R, 10)]
    z = 14.0
    while z < H_TANK - 0.1:
        dip = 0.0
        for c in (24, 32, 172, 180, 188):
            dip += 1.1 * math.exp(-((z - c) / 1.6) ** 2)
        p.append((R - dip, z))
        z += 1.0 if (18 < z < 38 or 166 < z < 194) else 6.0
    p.append((R, H_TANK))
    return p


def bottle():
    out = bottle_profile()
    inner = [(max(0.01, r - WALL), max(z, FLOOR) if r > 40 else z + WALL) for r, z in out]
    foot = [(0.02, 6.5), (6, 6.3), (12, 5.0), (24, 3.4), (36, 2.6)]
    outer = foot + out
    inn = [(r, z + WALL) for r, z in foot] + [(r - WALL, z + WALL * (1 if z < 8 else 0)) for r, z in out]
    M = Matrix.Translation(TANK)

    def wob(r, z, a):
        if z > H_TANK - 1:                    # hand-cut rim
            z += 0.55 * math.sin(3 * a + 1) + 0.35 * math.sin(11 * a) + 0.2 * math.sin(23 * a + 2)
        if z < 7 and r > 5:                   # moulded ribs in the base
            z += 0.55 * math.cos(12 * a) * min(1, r / 30) * max(0, 1 - r / 58)
        return r, z
    g = clear("pet", (0.97, 0.99, 0.985), 1.45, 0.0, (0.94, 0.965, 0.965))
    lathe("bottle", outer + inn[::-1], g, 160, M, key="tank", wob=wob)


def water(level):
    if level < 0.5:
        return
    w = clear("water", (0.95, 0.99, 1.0), 1.33, 0.0, (0.85, 0.93, 0.95), absorb=(0.55, 0.84, 0.90))
    zt = FLOOR + level
    prof = [(0.02, 6.5 + WALL - .05)]
    inn = [(6, 6.3), (12, 5.0), (24, 3.4), (36, 2.6)]
    prof += [(r, z + WALL - .05) for r, z in inn]
    for r, z in bottle_profile():
        if z + WALL < zt - 1.6:
            prof.append((r - WALL + 0.08, z + (WALL - .05 if z < 8 else 0)))
    r = R_IN + 0.08
    prof += [(r, zt - 1.6), (r, zt + 1.3), (r - .4, zt + .7), (r - 1.2, zt + .2), (r - 3, zt), (r - 20, zt), (0.02, zt)]
    lathe("water", prof, w, 160, Matrix.Translation(TANK), key="tank")


# ---------------------------------------------------------------- supply leads
def croc(name, tip, direction, colour, cable):
    """Insulated crocodile clip gripping a jumper pin, with its cable."""
    d = Vector(direction).normalized()
    up = Vector((0, 0, 1))
    side = d.cross(up).normalized()
    u2 = side.cross(d)
    m = mat("croc_" + name, colour, 0.28, **{"Coat Weight": 0.4})
    M = Matrix((d, side, u2)).transposed().to_4x4()
    M.translation = tip
    # sleeve sections: (x along the clip, half width, half height, height offset)
    sec = [(6, 1.7, 1.5, 0), (8, 3.0, 3.0, 0), (13, 4.0, 5.0, .2), (20, 4.4, 6.2, .5), (27, 4.3, 5.8, .5), (34, 3.7, 4.4, .2), (42, 3.0, 3.3, 0), (50, 2.5, 2.6, 0), (54, 2.2, 2.2, 0), (55, 1.3, 1.3, 0)]
    xs = np.linspace(6, 55, 40)
    A = np.array(sec)
    n = 28
    V, F = [], []
    for x in xs:
        w, h, o = [np.interp(x, A[:, 0], A[:, k]) for k in (1, 2, 3)]
        for k in range(n):
            t = 2 * math.pi * k / n
            c, s = math.cos(t), math.sin(t)
            V.append((x, w * math.copysign(abs(c) ** 0.8, c), o + h * math.copysign(abs(s) ** 0.8, s)))
    for i in range(len(xs) - 1):
        for k in range(n):
            F.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    F += [tuple(range(n - 1, -1, -1)), tuple((len(xs) - 1) * n + k for k in range(n))]
    new_obj("croc_" + name, V, F, m, xf=M, key="battery")
    st = mat("steel", "#B9BDC2", 0.3, 1.0)
    for s in (-1, 1):
        J = [(-3, 0.5, s * 0.5), (-3, -0.5 - 1.0, s * 0.5), (9, -1.9, s * 2.6), (9, 1.9, s * 2.6), (-3, 1.5, s * 0.5)]
        V = [(-3, -1.5, s * 0.35), (-3, 1.5, s * 0.35), (9, 2.1, s * 2.4), (9, -2.1, s * 2.4),
             (-3, -1.5, s * 1.1), (-3, 1.5, s * 1.1), (9, 2.1, s * 3.0), (9, -2.1, s * 3.0)]
        F = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        new_obj("croc_jaw", V, F, st, smooth=False, xf=M, key="battery")
    t = M @ Vector((53, 0, 0))
    tube("cable_" + name, catmull([t, t + d * 14] + [Vector(c) for c in cable], 14), 1.75, m, 16, key="battery")


def supply():
    """Bench-supply leads: crocodile clip -> jumper wire -> board rail."""
    up = Vector((0, 0, 1))
    for pin, colour, off, z in (("+", "red", 0, 3.0), ("-", "black", 1, 3.0)):
        l = next(p for p in C.breadboard_layout()[0] if p["ref"] == "BT1" and p["pin"] == pin)
        a = hole(l["row"], l["col"])
        e = Vector((-214 + 4 * off, -42 - 30 * off, 7.5))
        d0 = Vector((-1, 0.10 - 0.25 * off, 0)).normalized()
        jc = {"red": "blue", "black": "green"}[colour]
        w = catmull([a + up * 9, a + up * 16 + d0 * 2, a + up * 24 + d0 * 14, (a + e) / 2 + up * 17, e - d0 * 16 + up * 2, e - d0 * 9], 14)
        tube("sup_" + pin, w, 0.75, insul(), 14, key="battery", colour=lin(WIREC[jc]))
        h = mat("dupont", "#17181A", 0.5)
        Mb = Matrix.Translation(a) @ BOARD.to_3x3().to_4x4()
        bevelled("dup", (2.4, 2.4, 9.5), (0, 0, 5.4), h, 0.25, xf=Mb, key="battery", seg=2)
        q = d0.to_track_quat("X", "Z").to_matrix().to_4x4()
        bevelled("dup", (12, 2.4, 2.4), (0, 0, 0), h, 0.25, xf=Matrix.Translation(e - d0 * 4) @ q, key="battery", seg=2)
        tube("sup_pin", [e, e + d0 * 5], 0.32, lead_mat(), 8, key="battery")
        croc(colour, e + d0 * 4, d0, {"red": "#B5191B", "black": "#17181A"}[colour],
             [e + d0 * 95 + Vector((0, 8 + 10 * off, -3)), e + d0 * 150 + Vector((0, 26, -5.7)), Vector((-430, 40 - 40 * off, 1.8)), Vector((-640, 100 - 50 * off, 1.8))])


def build(level=0.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    breadboard()
    V = C.VALUES
    place, wires = C.breadboard_layout()
    H = {f"{p['ref']}.{p['pin']}": hole(p["row"], p["col"]) for p in place}
    resistor("RS", H["RS.1"], H["RS.2"], V["R_COM"], 7.0, key="rs:0")
    for i, name, colour, *_ in C.STAGES:
        resistor(f"RB{i}", H[f"RB{i}.1"], H[f"RB{i}.2"], V["R_B"], 6.0 + random.uniform(-.4, 1.4), key=f"rb:{i}")
        resistor(f"RPD{i}", H[f"RPD{i}.1"], H[f"RPD{i}.2"], V["R_PD"], 8.0 + random.uniform(-.6, 1.0), key=f"rpd:{i}")
        resistor(f"RL{i}", H[f"RL{i}.2"], H[f"RL{i}.1"], V["R_LED"], 7.0 + random.uniform(-.6, .8), key=f"rl:{i}")
        transistor(f"Q{i}", [H[f"Q{i}.{k}"] for k in "EBC"], f"q:{i}")
        led(f"D{i}", H[f"D{i}.K"], H[f"D{i}.A"], colour, i, f"led:{i}")
    buzzer("BZ1", H["BZ1.-"], H["BZ1.+"], "buzzer:0")
    look = {"W_E": ("green", 9, (-2, 3)), "W_C": ("white", 5, (0, 0)), "W_BZC": ("blue", 6, (0, -2)), "W_BZ": ("red", 5, (1, 0)),
            "W_RS": ("red", 13, (3, 0)), "W_RAILP": ("red", 13, (7, 0)), "W_RAILN": ("black", 17, (4, 0))}
    for w in wires:
        c, lift, side = look[w["id"].rstrip("1234")]
        jumper(w["id"], hole(*w["from"]), hole(*w["to"]), c, lift, side)
    probes()
    bottle()
    water(level)
    supply()


# ---------------------------------------------------------------- lights
def area(name, loc, target, size, power, colour=(1, 1, 1), size_y=None):
    l = bpy.data.lights.new(name, "AREA")
    l.shape, l.size, l.size_y = "RECTANGLE", size, size_y or size
    l.energy, l.color = power * 1e5, colour
    o = bpy.data.objects.new(name, l)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def studio():
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.75, 0.8, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.10
    area("key", (-260, -180, 520), (-60, 0, 0), 260, 32, (1, 0.965, 0.92))
    area("rim", (190, 420, 330), (0, 10, 60), 90, 17, (0.86, 0.95, 1), 420)
    area("strip", (330, -60, 170), (60, 20, 100), 60, 7, (0.93, 0.98, 1), 380)


def bench():
    m = mat("bench", TEAL, 0.5)
    V, F = [], []
    prof = [(-900, 0), (330, 0)] + [(330 + 260 * math.sin(t), 260 - 260 * math.cos(t)) for t in np.linspace(0.06, math.pi / 2, 24)] + [(590, 1600)]
    for y, z in prof:
        V += [(-1500, y, z), (1500, y, z)]
    F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(prof) - 1)]
    return new_obj("bench", V, F, m)


def led_light(sid, colour, power=1.0):
    l = bpy.data.lights.new(f"L{sid}", "POINT")
    l.energy, l.color, l.shadow_soft_size = power * 1e5, colour, 2.4
    o = bpy.data.objects.new(f"L{sid}", l)
    bpy.context.collection.objects.link(o)
    o.location = LED_POS[sid]
    return o


def light_leds(level):
    for i, name, colour, part, tip in C.STAGES:
        if level < tip:
            continue
        rgb = LEDRGB[colour]
        led_light(i, rgb, 0.17 if colour == "green" else 0.40)
        o = bpy.data.objects[f"D{i}"]
        o.visible_shadow = False
        m = o.data.materials[0]
        nt = m.node_tree
        b = nt.nodes["Principled BSDF"]
        b.inputs["Transmission Weight"].default_value = 0.0
        # hot centre where the lens faces the viewer, saturated colour toward its edge
        lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.inputs[0].default_value = 0.5
        cr = nt.nodes.new("ShaderNodeValToRGB")
        cr.color_ramp.elements[0].position = 0.12
        core = tuple(0.18 + 0.82 * c for c in rgb)
        cr.color_ramp.elements[0].color = (*core, 1)
        cr.color_ramp.elements[1].position = 0.62
        cr.color_ramp.elements[1].color = (*rgb, 1)
        nt.links.new(lw.outputs["Facing"], cr.inputs[0])
        nt.links.new(cr.outputs[0], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = 3.6


def cycles(samples, w=1200, h=800):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.012
    s.cycles.use_denoising = True
    s.cycles.denoiser = "OPENIMAGEDENOISE"
    s.cycles.max_bounces = 16
    s.cycles.transmission_bounces = 16
    s.cycles.transparent_max_bounces = 24
    s.cycles.sample_clamp_indirect = 6
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.view_settings.view_transform = "Standard"
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_depth = "16"


VIEWS = {  # camera, target, focal length on 36 mm film
    "hero": ((-120, -640, 330), (-26, -8, 88), 58),
    "poster": ((-120, -640, 330), (-14, -8, 92), 67),
    "closeup": ((-110, -300, 210), (-62, -66, 20), 57),
    "board": ((-96, -300, 175), (-60, -72, 12), 50),
    "tank": ((10, -520, 190), (70, 40, 104), 85),
}


def camera(view):
    loc, tgt, f = VIEWS[view]
    c = bpy.data.cameras.new("cam")
    c.lens, c.clip_end, c.clip_start = f, 5000, 1
    o = bpy.data.objects.new("cam", c)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = o


def still(out, view, level, w, h, samples):
    build(level)
    studio(); bench(); light_leds(level)
    cycles(samples, w, h)
    camera(view)
    bpy.context.scene.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "still":
        still(a[1], a[2], float(a[3]), int(a[4]), int(a[5]), int(a[6]))
    elif a[0] == "glb":
        import web_export
        web_export.glb(a[1])
    elif a[0] == "bake":
        import web_export
        web_export.pack() if a[1] == "pack" else web_export.bake(a[1])
