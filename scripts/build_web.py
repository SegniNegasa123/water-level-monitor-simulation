#!/usr/bin/env python3
"""Assemble the single-file simulator web/index.html.

Inlines the stylesheet, the circuit description (build/circuit.json), the 3D
model, the circuit engine, the 3D scene (bundled with three.js by esbuild) and
the application script, so the page works offline and can be published as one file.
"""
import base64
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "web", "src")


def read(*p):
    with open(os.path.join(*p), encoding="utf-8") as f:
        return f.read()


def bundle_scene():
    out = os.path.join(ROOT, "build", "scene3d.js")
    esbuild = os.path.join(ROOT, "node_modules", ".bin", "esbuild")
    if not os.path.exists(esbuild):
        raise SystemExit("run `npm install` first (three.js and esbuild)")
    subprocess.run([esbuild, os.path.join(SRC, "scene3d.js"), "--bundle", "--minify", "--format=iife",
                    "--global-name=Scene3D", "--target=es2019", "--log-level=warning", "--outfile=" + out], check=True)
    return read(out)


def b64(*p):
    with open(os.path.join(ROOT, *p), "rb") as f:
        return base64.b64encode(f.read()).decode()


def device():
    """The 3D model and its light maps (exported by model/device.py)."""
    meta = json.loads(read(ROOT, "web", "model", "device.json"))
    meta["light"] = json.loads(read(ROOT, "web", "model", "light.json"))
    d = {"meta": meta, "glb": b64("web", "model", "device.glb")}
    for k in ("board", "board_led", "bench", "bench_led"):
        d[k] = "data:image/jpeg;base64," + b64("web", "model", k + ".jpg")
    return d


def style():
    css = "".join(
        f"@font-face{{font-family:Poppins;font-weight:{w};src:url(data:font/woff2;base64,{b64('web', 'src', 'fonts', f'Poppins-{n}.woff2')}) format('woff2')}}\n"
        for w, n in ((400, "Regular"), (500, "Medium"), (600, "SemiBold")))
    return css + read(SRC, "style.css")


def main():
    html = read(SRC, "index.html")
    circuit = json.loads(read(ROOT, "build", "circuit.json"))
    parts = {
        "/*@STYLE@*/": style(),
        "/*@CIRCUIT@*/": "window.CIRCUIT = " + json.dumps(circuit, separators=(",", ":")) + ";",
        "/*@DEVICE@*/": "window.DEVICE = " + json.dumps(device(), separators=(",", ":")) + ";",
        "/*@ENGINE@*/": read(SRC, "engine.js"),
        "/*@SCENE@*/": bundle_scene(),
        "/*@APP@*/": read(SRC, "app.js"),
    }
    for key, val in parts.items():
        assert key in html, key
        html = html.replace(key, val.replace("</script", "<\\/script"))
    out = os.path.join(ROOT, "web", "index.html")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"wrote web/index.html ({len(html) / 1024:.0f} KiB, self-contained)")


if __name__ == "__main__":
    main()
