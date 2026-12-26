"""Exports the device model for the browser: geometry (GLB) and light maps."""
import json
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image
import __main__ as D

ROOT = D.ROOT
OUT = os.path.join(ROOT, "web", "model")
BENCH = (-520, -340, 400, 300)               # bench area covered by the light map: x0, y0, x1, y1


def meta():
    g = lambda v: [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]     # z-up to y-up
    return {
        "led": {k: g(v) for k, v in D.LED_POS.items()}, "tip": {k: g(v) for k, v in D.TIP.items()},
        "tank": g(D.TANK), "floor": D.FLOOR, "r_in": D.R_IN, "height": D.H_TANK,
        "board": g(D.on_board(0, 0, D.TOP)), "buzzer": g(D.on_board((52.5 - 32) * D.P, D.ROWV["g"], D.TOP + 10)),
        "profile": [[round(r - D.WALL + .05, 3), round(z + (D.WALL if z < 8 else 0), 3)] for r, z in D.bottle_profile()],
        "bench": BENCH, "led_rgb": D.LEDRGB, "teal": D.lin(D.TEAL),
    }


def glb(path):
    D.build(0)
    groups = {}
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        n = o.name.split(".")[0]
        key = "lens:" + n[1:] if n[0] == "D" and n[1:].isdigit() else n if n in ("bb_top", "bottle") else o.get("key", "static")
        groups.setdefault(key, []).append(o)
    for key, obs in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        obs[0].name = "n_" + key.replace(":", "_")
        obs[0].data.name = obs[0].name
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_apply=True, export_texcoords=True,
                              export_vertex_color="MATERIAL", export_extras=False, export_animations=False, export_cameras=False, export_lights=False)
    json.dump(meta(), open(os.path.join(OUT, "device.json"), "w"), separators=(",", ":"))
    print("tris", sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons))


def ortho(kind):
    c = bpy.data.cameras.new("o")
    c.type, c.clip_end = "ORTHO", 3000
    o = bpy.data.objects.new("o", c)
    bpy.context.collection.objects.link(o)
    if kind == "board":
        w, h, z = 165.1, 54.6, D.TOP + 0.03
        o.matrix_world = D.BOARD @ Matrix.Translation((0, 0, 400))
        xf = D.BOARD
        V = [(-w / 2, -h / 2, z), (w / 2, -h / 2, z), (w / 2, h / 2, z), (-w / 2, h / 2, z)]
    else:
        x0, y0, x1, y1 = BENCH
        w, h, z = x1 - x0, y1 - y0, 0.05
        o.matrix_world = Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, 800))
        xf = None
        V = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    c.ortho_scale = max(w, h)
    white = bpy.data.materials.new("white")
    white.use_nodes = True
    b = white.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (.8, .8, .8, 1)
    b.inputs["Specular IOR Level"].default_value = 0
    b.inputs["Roughness"].default_value = 1
    p = D.new_obj("proxy", V, [(0, 1, 2, 3)], white, smooth=False, xf=xf)
    for q in bpy.data.objects:
        if q.type == "MESH" and q is not p:
            q.visible_camera = False
    bpy.context.scene.camera = o
    return w, h


def bake(which):
    """which = board|bench followed by :0 for studio light or :1..4 for one LED."""
    kind, k = which.split(":")
    k = int(k)
    D.build(0)
    D.studio()
    D.bench()
    if k:
        for o in bpy.data.objects:
            if o.type == "LIGHT":
                o.hide_render = True
        bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0
        D.led_light(k, (1, 1, 1), 1.0)
        bpy.data.objects[f"D{k}"].visible_shadow = False
        for o in bpy.data.objects:                       # the LED's own frame would shade the light inside it
            if o.name.startswith(f"D{k}_post"):
                o.hide_render = True
        bpy.data.objects[f"D{k}"].hide_render = True
    elif kind == "bench":
        bpy.data.objects["strip"].hide_render = True     # stands just outside the baked area
    w, h = ortho(kind)
    W = {("board", 0): 2048, ("bench", 0): 1536}.get((kind, min(k, 1)), 640)
    D.cycles(96 if k == 0 else 128, W, round(W * h / w))
    f = os.path.join(ROOT, "build", f"lm_{kind}_{k}.exr")
    bpy.context.scene.render.filepath = f
    bpy.ops.render.render(write_still=True)


def pack():
    """Tone the light maps to 8 bits: studio maps in colour, LED maps as one grey atlas."""
    import grade
    os.makedirs(OUT, exist_ok=True)
    scale = {}
    enc = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - .055)
    for kind in ("board", "bench"):
        a = grade.load(os.path.join(ROOT, "build", f"lm_{kind}_0.exr")) / .8
        s = float(np.percentile(a, 99.8)); scale[kind] = s
        Image.fromarray((enc(np.clip(a / s, 0, 1)) * 255).round().astype(np.uint8)).save(os.path.join(OUT, f"{kind}.jpg"), quality=90, subsampling=0)
        L = np.concatenate([grade.load(os.path.join(ROOT, "build", f"lm_{kind}_{k}.exr")).mean(2) / .8 for k in range(1, 5)])
        s = float(np.percentile(L, 99.93)); scale[kind + "_led"] = s
        Image.fromarray((np.sqrt(np.clip(L / s, 0, 1)) * 255).round().astype(np.uint8)).save(os.path.join(OUT, f"{kind}_led.jpg"), quality=90)
    json.dump(scale, open(os.path.join(OUT, "light.json"), "w"))
    print(scale)
