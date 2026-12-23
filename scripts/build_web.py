#!/usr/bin/env python3
"""Assemble the single-file simulator web/index.html.

Inlines the stylesheet, the circuit description (build/circuit.json), the SPICE
results and figures for the Analysis section, the circuit engine, the 3D scene
(bundled with three.js by esbuild) and the application script, so the page
works offline and can be published as one file.
"""
import base64
import csv
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "web", "src")
REPO = "https://github.com/SegniNegasa123/water-level-monitor-simulation"
FIGS = ["fill_drain_transient", "transfer_characteristic", "monte_carlo", "moisture_leakage", "battery_discharge"]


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


def data():
    d = {"repo": REPO, "results": json.loads(read(ROOT, "build", "results.json"))}
    eng = os.path.join(ROOT, "build", "engine_check.json")
    if os.path.exists(eng):
        d["engine"] = json.loads(read(eng))
    d["figs"] = {}
    for k in FIGS:
        p = os.path.join(ROOT, "docs", "figures", k + ".png")
        if os.path.exists(p):
            d["figs"][k] = "data:image/png;base64," + base64.b64encode(open(p, "rb").read()).decode()
    bom = os.path.join(ROOT, "docs", "bom.csv")
    if os.path.exists(bom):
        with open(bom, encoding="utf-8") as f:
            rows = list(csv.reader(f))[1:]
        d["bom"] = [[r[0], r[1], r[2], r[3]] for r in rows if r[0] != "-"]
    return d


def main():
    html = read(SRC, "index.html")
    circuit = json.loads(read(ROOT, "build", "circuit.json"))
    parts = {
        "/*@STYLE@*/": read(SRC, "style.css"),
        "/*@CIRCUIT@*/": "window.CIRCUIT = " + json.dumps(circuit, separators=(",", ":")) + ";",
        "/*@DATA@*/": "window.DATA = " + json.dumps(data(), separators=(",", ":")) + ";",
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
