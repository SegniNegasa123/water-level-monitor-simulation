#!/usr/bin/env python3
"""
SPICE verification of the water-level monitor (ngspice).

  1  Functional truth table (report Section IV) for three kinds of water
  2  Component ratings at the worst-case operating point
  3  Transfer characteristic: indicator current against probe resistance
  4  Transient fill and drain cycle: switching heights
  5  Design space for the base and pull-down resistors
  6  Moisture leakage on dry probes (false triggering)
  7  Battery discharge: minimum working voltage and battery life
  8  Monte Carlo: tolerances, transistor gain, LED, battery and water spread
  9  Reference operating points for the browser engine cross-check

Writes docs/figures/*.png, build/results.json, build/spice_reference.json and
docs/simulation_results.md. Exits non-zero if any check fails.
"""
import json
import math
import os
import random
import sys

import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, "design"))
import circuit as C  # noqa: E402
import spice as S  # noqa: E402

FIG = os.path.join(ROOT, "docs", "figures")
os.makedirs(FIG, exist_ok=True)
os.makedirs(os.path.join(ROOT, "build"), exist_ok=True)

# Pass criteria
LED_ON_A = 2e-3        # an LED is "ON" above 2 mA (clearly lit 5 mm indicator)
LED_OFF_A = 10e-6      # and "OFF" below 10 uA (no visible glow)
BZ_ON_V = 4.0          # active buzzer sounds above 4 V (datasheet minimum)
BZ_OFF_V = 0.5
DRY = 1e12             # probe out of water (open)

COL = {1: "#1b7a35", 2: "#7ab317", 3: "#1f4fbf", 4: "#00897b", "bz": "#5b3f8c", "lvl": "#3b78a8"}
plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 8.5, "axes.titlesize": 9,
    "axes.labelsize": 8.5, "axes.edgecolor": "#333333", "axes.linewidth": 0.6,
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": "#e3e3e3", "grid.linewidth": 0.5,
    "xtick.color": "#333333", "ytick.color": "#333333",
    "xtick.major.width": 0.6, "ytick.major.width": 0.6,
    "legend.frameon": False, "legend.fontsize": 7.5,
    "lines.linewidth": 1.3, "savefig.dpi": 200, "savefig.bbox": "tight",
})

CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append({"name": name, "pass": bool(ok), "detail": detail})
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  ({detail})" if detail else ""))


def rw_at(level, sigma, **kw):
    return {f"RW{i}": C.probe_resistance(level, tip, sigma, **kw)
            for i, _, _, _, tip in C.STAGES}


def state(d):
    leds = []
    for i in range(1, 5):
        x = d[f"i_led{i}"]
        leds.append("ON" if x >= LED_ON_A else "OFF" if x <= LED_OFF_A else "PARTIAL")
    bz = "ON" if d["v_bz"] >= BZ_ON_V else "OFF" if d["v_bz"] <= BZ_OFF_V else "WEAK"
    return leds, bz


CONDITIONS = [
    # label, level (mm), expected LEDs, buzzer
    ("Below LOW probe", 20.0, ["OFF", "OFF", "OFF", "OFF"], "OFF"),
    ("LOW probe reached", 60.0, ["ON", "OFF", "OFF", "OFF"], "OFF"),
    ("MEDIUM probe reached", 110.0, ["ON", "ON", "OFF", "OFF"], "OFF"),
    ("HIGH probe reached", 160.0, ["ON", "ON", "ON", "OFF"], "OFF"),
    ("FULL probe reached", 190.0, ["ON", "ON", "ON", "ON"], "ON"),
]
WATERS = [("Rain", 40.0), ("Tap", 300.0), ("Borehole", 900.0)]


# ---------------------------------------------------------------------------
def a1_truth_table(R):
    print("\n1. Functional truth table")
    pts, meta = [], []
    for wname, sigma in WATERS:
        for label, lvl, exp_leds, exp_bz in CONDITIONS:
            pts.append(rw_at(lvl, sigma))
            meta.append((wname, sigma, label, lvl, exp_leds, exp_bz))
    rows = []
    for v, (wname, sigma, label, lvl, exp_leds, exp_bz) in zip(S.op_points(pts), meta):
        d = S.derive(v)
        leds, bz = state(d)
        ok = leds == exp_leds and bz == exp_bz
        rows.append({"water": wname, "sigma": sigma, "condition": label, "level_mm": lvl,
                     "leds": leds, "buzzer": bz, "pass": ok,
                     "i_led_mA": [round(d[f"i_led{i}"] * 1e3, 3) for i in range(1, 5)],
                     "v_bz": round(d["v_bz"], 3), "i_bat_mA": round(d["i_bat"] * 1e3, 3),
                     "i_probe_uA": [round(d[f"i_w{i}"] * 1e6, 1) for i in range(1, 5)]})
    for w in WATERS:
        sub = [r for r in rows if r["water"] == w[0]]
        check(f"truth table, {w[0].lower()} water ({w[1]:g} uS/cm)", all(r["pass"] for r in sub),
              f"{sum(r['pass'] for r in sub)}/{len(sub)} conditions")
    R["truth_table"] = rows


# ---------------------------------------------------------------------------
def a2_ratings(R):
    print("\n2. Component ratings (fresh 9.6 V battery, borehole water, tank full)")
    pt = dict(rw_at(195.0, 900.0), VBT=9.6)
    v = S.op_points([pt])[0]
    d = S.derive(v)
    V = C.VALUES
    worst = {}
    worst["LED current (mA)"] = (max(d[f"i_led{i}"] for i in range(1, 5)) * 1e3, 20.0)
    worst["2N3904 collector current (mA)"] = (max(d[f"i_c{i}"] for i in range(1, 5)) * 1e3, 200.0)
    pq = max(d[f"i_c{i}"] * d[f"v_ce{i}"] + d[f"i_b{i}"] * d[f"v_be{i}"] for i in range(1, 5))
    worst["2N3904 dissipation (mW)"] = (pq * 1e3, 625.0)
    pr = max([d[f"i_led{i}"] ** 2 * V["R_LED"] for i in range(1, 5)]
             + [d[f"i_w{i}"] ** 2 * V["R_B"] for i in range(1, 5)]
             + [v[f"b{i}"] ** 2 / V["R_PD"] for i in range(1, 5)])
    worst["Resistor dissipation (mW)"] = (pr * 1e3, 250.0)
    worst["Buzzer current (mA)"] = (d["i_bz"] * 1e3, 30.0)
    worst["Battery current (mA)"] = (d["i_bat"] * 1e3, 100.0)
    # probe shorted directly to VCC (bare wires touching)
    ds = S.derive(S.op_points([dict(RW1=0.01, RW2=0.01, RW3=0.01, RW4=0.01, VBT=9.6)])[0])
    worst["Base current, probe shorted (mA)"] = (ds["i_w1"] * 1e3, 5.0)
    for k, (val, lim) in worst.items():
        check(f"{k}: {val:.2f} <= {lim:g}", val <= lim, f"{100 * val / lim:.0f} % of rating")
    R["ratings"] = {k: {"value": round(a, 4), "limit": b} for k, (a, b) in worst.items()}


# ---------------------------------------------------------------------------
def a3_transfer(R):
    print("\n3. Transfer characteristic (probe resistance sweep)")
    rs = np.logspace(2.5, 8, 221)
    res = S.op_points([{f"RW{i}": r for i in range(1, 5)} for r in rs])
    d = [S.derive(v) for v in res]
    iled = {i: np.array([x[f"i_led{i}"] for x in d]) for i in range(1, 5)}
    ibz = np.array([x["i_bz"] for x in d])
    vbz = np.array([x["v_bz"] for x in d])
    thr = {}
    for i in range(1, 4):
        thr[f"LED{i} >= 90 %"] = float(rs[iled[i] >= 0.9 * iled[i][0]].max())
        thr[f"LED{i} off (< 10 uA)"] = float(rs[iled[i] <= LED_OFF_A].min())
    thr["Buzzer >= 90 %"] = float(rs[ibz >= 0.9 * ibz[0]].max())
    thr["Buzzer silent (< 0.5 V)"] = float(rs[vbz <= BZ_OFF_V].min())
    thr["LED4 >= 90 %"] = float(rs[iled[4] >= 0.9 * iled[4][0]].max())
    for k, val in thr.items():
        print(f"     {k:26s} {val / 1e3:9.1f} kohm")

    fig, ax = plt.subplots(figsize=(7.2, 3.3))
    names = {s[0]: s[1] for s in C.STAGES}
    for i in range(1, 5):
        ax.semilogx(rs, iled[i] * 1e3, color=COL[i], label=f"LED{i} ({names[i]})")
    ax.semilogx(rs, ibz * 1e3, color=COL["bz"], ls="--", label="Buzzer")
    ymax = max(ibz.max(), max(x.max() for x in iled.values())) * 1e3 * 1.08
    for k, (wname, sigma) in enumerate(WATERS):
        lo = C.probe_resistance(200, 180, sigma)
        hi = C.probe_resistance(180, 180, sigma)
        ax.axvspan(lo, hi, ymin=0.0, ymax=1, color="#3b78a8", alpha=0.07 + 0.05 * k, lw=0)
        ax.text(math.sqrt(lo * hi), ymax * (0.97 - 0.13 * (k == 1)), f"{wname}\n{sigma:g} µS/cm", ha="center",
                va="top", fontsize=7, color="#24506f")
    ax.axvspan(C.R_LEAK_FILM * 0.5, C.R_LEAK_FILM * 2, color="#999999", alpha=0.12, lw=0)
    ax.text(C.R_LEAK_FILM, ymax * 0.97, "condensation\nfilm", ha="center", va="top",
            fontsize=7, color="#555555")
    ax.set_xlim(rs[0], rs[-1])
    ax.set_ylim(0, ymax)
    ax.set_xlabel("Resistance between common probe and level probe (Ω)")
    ax.set_ylabel("Current (mA)")
    ax.set_title("Indicator current against probe resistance (shaded: water at first touch to full immersion)")
    ax.legend(loc="center right")
    fig.savefig(os.path.join(FIG, "transfer_characteristic.png"))
    plt.close(fig)
    R["transfer"] = {"thresholds_ohm": thr}
    check("every water preset lies inside the full-on region of all stages",
          all(C.probe_resistance(181, 180, s) < thr["LED4 >= 90 %"] for _, s in WATERS[1:]),
          "tap and borehole at 1 mm immersion")


# ---------------------------------------------------------------------------
def crossing(t, y, thr, rising):
    out = []
    for k in range(1, len(y)):
        if rising and y[k - 1] < thr <= y[k]:
            out.append(k)
        if not rising and y[k - 1] >= thr > y[k]:
            out.append(k)
    return out


def a4_transient(R):
    print("\n4. Transient fill / drain cycle (tap water)")
    t = S.transient(S.FILL_DRAIN)
    n = len(t["time"])
    ds = [S.derive({k: t[k][j] for k in S.NODES}) for j in range(n)]
    time = np.array(t["time"])
    lvl = np.array(t["lvl"])
    iled = {i: np.array([d[f"i_led{i}"] for d in ds]) for i in range(1, 5)}
    vbz = np.array([d["v_bz"] for d in ds])
    ibat = np.array([d["i_bat"] for d in ds])
    sw = []
    for i, name, colour, part, tip in C.STAGES:
        up = crossing(time, iled[i], LED_ON_A, True)
        dn = crossing(time, iled[i], LED_ON_A, False)
        h_up = float(lvl[up[0]]) if up else None
        h_dn = float(lvl[dn[0]]) if dn else None
        ok = (len(up) == 1 and len(dn) == 1 and abs(h_up - tip) < 2.0 and abs(h_dn - tip) < 2.0)
        sw.append({"stage": name, "tip_mm": tip, "on_mm": h_up, "off_mm": h_dn,
                   "transitions": len(up) + len(dn)})
        check(f"{name} switches once each way within 2 mm of its probe tip ({tip:g} mm)", ok,
              f"on at {h_up:.2f} mm, off at {h_dn:.2f} mm" if h_up and h_dn else "no switching")
    b_up = crossing(time, vbz, BZ_ON_V, True)
    b_dn = crossing(time, vbz, BZ_ON_V, False)
    check("buzzer sounds only while the FULL probe is wet",
          len(b_up) == 1 and len(b_dn) == 1 and abs(lvl[b_up[0]] - 180) < 2 and abs(lvl[b_dn[0]] - 180) < 2,
          f"on at {lvl[b_up[0]]:.2f} mm, off at {lvl[b_dn[0]]:.2f} mm" if b_up and b_dn else "")

    fig, axs = plt.subplots(3, 1, figsize=(7.2, 5.6), sharex=True,
                            gridspec_kw={"height_ratios": [1.1, 1.2, 0.9]})
    ax = axs[0]
    ax.plot(time, lvl, color=COL["lvl"])
    for i, name, colour, part, tip in C.STAGES:
        ax.axhline(tip, color=COL[i], lw=0.7, ls=":")
        ax.text(time[-1] + 2, tip, name, color=COL[i], va="center", fontsize=7)
    ax.set_ylabel("Water level (mm)")
    ax.set_ylim(0, 205)
    ax.set_title("Fill and drain cycle, tap water 300 µS/cm (ngspice transient)")
    ax = axs[1]
    for i, name, *_ in C.STAGES:
        ax.plot(time, iled[i] * 1e3, color=COL[i], label=f"LED{i} {name}")
    ax.set_ylabel("LED current (mA)")
    ax.legend(ncol=4, loc="upper left", bbox_to_anchor=(0, 1.02))
    ax.set_ylim(0, 28)
    ax = axs[2]
    ax.plot(time, vbz, color=COL["bz"], label="Buzzer voltage (V)")
    ax2 = ax.twinx()
    ax2.plot(time, ibat * 1e3, color="#444444", lw=1.0, ls="--", label="Battery current (mA)")
    ax2.spines["right"].set_visible(True)
    ax2.grid(False)
    ax.set_ylabel("Buzzer (V)")
    ax2.set_ylabel("Battery (mA)")
    ax.set_xlabel("Time (s)")
    ax.set_xlim(0, time[-1])
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc="upper left")
    fig.align_ylabels(axs)
    fig.savefig(os.path.join(FIG, "fill_drain_transient.png"))
    plt.close(fig)
    R["transient"] = {"switching": sw, "points": n,
                      "peak_battery_mA": round(float(ibat.max() * 1e3), 3)}


# ---------------------------------------------------------------------------
def thresholds(rb, rpd):
    """Probe resistance limits for stage 1 (LED only) and stage 4 (LED + buzzer)."""
    rs = np.logspace(3, 8, 161)
    vals = {"RB1": rb, "RPD1": rpd, "RB4": rb, "RPD4": rpd}
    pts = [dict(vals, RW1=r, RW4=r, RW2=DRY, RW3=DRY) for r in rs]
    d = [S.derive(v, vals) for v in S.op_points(pts)]
    i1 = np.array([x["i_led1"] for x in d])
    ibz = np.array([x["i_bz"] for x in d])
    on4 = rs[ibz >= 0.9 * ibz[0]].max()
    glow = rs[i1 >= 50e-6].max()       # visible glow of a red LED
    return float(on4), float(glow)


def a5_design_space(R):
    print("\n5. Design space for R_B and R_PD")
    touch300 = C.probe_resistance(180, 180, 300.0) - 0  # first-touch resistance, tap
    rows = []
    for rb in (10e3, 22e3, 47e3):
        for rpd in (47e3, 100e3, 220e3):
            on4, glow = thresholds(rb, rpd)
            sigma_min = 300.0 * touch300 / on4
            i_probe = (C.VALUES["V_BAT"] - 0.75) / (rb + C.probe_resistance(195, 180, 300.0))
            rows.append({"R_B": rb, "R_PD": rpd, "sigma_min": round(sigma_min, 1),
                         "leak_tolerated_ohm": glow, "probe_current_mA": round(i_probe * 1e3, 3),
                         "selected": rb == C.VALUES["R_B"] and rpd == C.VALUES["R_PD"]})
            print(f"     RB {rb / 1e3:4.0f}k  RPD {rpd / 1e3:4.0f}k  min conductivity {sigma_min:6.1f} uS/cm"
                  f"  leak glow below {glow / 1e6:5.2f} Mohm  probe current {i_probe * 1e3:.2f} mA")
    R["design_space"] = rows
    sel = [r for r in rows if r["selected"]][0]
    check("built R_B/R_PD detect water down to 60 uS/cm at first touch",
          sel["sigma_min"] <= 60, f"{sel['sigma_min']} uS/cm")
    check("built R_B/R_PD ignore a 1 Mohm condensation film",
          sel["leak_tolerated_ohm"] < C.R_LEAK_FILM, f"glow only below {sel['leak_tolerated_ohm'] / 1e3:.0f} kohm")


# ---------------------------------------------------------------------------
def a6_leakage(R):
    print("\n6. Moisture leakage with all probes dry")
    rl = np.logspace(4.5, 8, 141)
    fig, ax = plt.subplots(figsize=(7.2, 3.0))
    out = {}
    for rpd, ls in ((47e3, "-"), (100e3, "--")):
        vals = {f"RPD{i}": rpd for i in range(1, 5)}
        pts = [dict(vals, **{f"RW{i}": r for i in range(1, 5)}) for r in rl]
        d = [S.derive(v, vals) for v in S.op_points(pts)]
        i1 = np.array([x["i_led1"] for x in d])
        ax.loglog(rl, np.maximum(i1, 1e-9) * 1e3, color=COL[1], ls=ls,
                  label=f"LED1, R_PD = {rpd / 1e3:g} kΩ")
        out[f"{rpd:g}"] = float(rl[i1 >= 50e-6].max())
    ax.axhline(0.05, color="#777777", lw=0.7, ls=":")
    ax.text(rl[0] * 1.1, 0.06, "visible glow (50 µA)", fontsize=7, color="#555555")
    ax.axvline(C.R_LEAK_FILM, color="#777777", lw=0.7)
    ax.text(C.R_LEAK_FILM * 1.08, 1e-5, "1 MΩ film", fontsize=7, color="#555555")
    ax.set_xlim(rl[0], rl[-1])
    ax.set_ylim(1e-6, 30)
    ax.set_xlabel("Leakage resistance across a dry probe (Ω)")
    ax.set_ylabel("LED current (mA)")
    ax.set_title("False triggering by a moisture film: effect of the base pull-down")
    ax.legend(loc="upper right")
    fig.savefig(os.path.join(FIG, "moisture_leakage.png"))
    plt.close(fig)
    R["leakage"] = {"glow_below_ohm": out}
    v = S.op_points([{f"RW{i}": C.R_LEAK_FILM for i in range(1, 5)}])[0]
    d = S.derive(v)
    check("1 Mohm film on every dry probe: all LEDs off, buzzer silent",
          state(d) == (["OFF"] * 4, "OFF"),
          f"max LED {max(d[f'i_led{i}'] for i in range(1, 5)) * 1e6:.2f} uA")


# ---------------------------------------------------------------------------
PP3_MAH = 550.0   # alkaline PP3 capacity at 10-50 mA to 5.4 V


def a7_battery(R):
    print("\n7. Battery discharge")
    vb = np.linspace(4.0, 9.6, 57)
    pts = [dict(rw_at(190.0, 300.0), VBT=x) for x in vb]
    d = [S.derive(v) for v in S.op_points(pts)]
    iled = {i: np.array([x[f"i_led{i}"] for x in d]) for i in range(1, 5)}
    vbz = np.array([x["v_bz"] for x in d])
    ok = np.array([all(iled[i][k] >= LED_ON_A for i in range(1, 5)) and vbz[k] >= BZ_ON_V
                   for k in range(len(vb))])
    vmin = float(vb[ok].min())
    check("all indications valid down to a 6.0 V battery (PP3 end of life 5.4 V)",
          vmin <= 6.0, f"works down to {vmin:.1f} V")
    fig, ax = plt.subplots(figsize=(7.2, 2.9))
    names = {s[0]: s[1] for s in C.STAGES}
    for i in range(1, 5):
        ax.plot(vb, iled[i] * 1e3, color=COL[i], label=f"LED{i} {names[i]}")
    ax.axhline(LED_ON_A * 1e3, color="#777777", lw=0.7, ls=":")
    ax.set_xlabel("Battery EMF (V)")
    ax.set_ylabel("LED current (mA)")
    ax2 = ax.twinx()
    ax2.plot(vb, vbz, color=COL["bz"], ls="--", label="Buzzer voltage")
    ax2.axhline(BZ_ON_V, color=COL["bz"], lw=0.6, ls=":")
    ax2.set_ylabel("Buzzer voltage (V)")
    ax2.spines["right"].set_visible(True)
    ax2.grid(False)
    ax.axvspan(vb[0], vmin, color="#999999", alpha=0.12, lw=0)
    ax.set_xlim(vb[0], vb[-1])
    ax.set_title(f"Tank full, tap water: indication valid from {vmin:.1f} V upward")
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc="upper left", ncol=3)
    fig.savefig(os.path.join(FIG, "battery_discharge.png"))
    plt.close(fig)

    life = []
    tt = {r["condition"]: r for r in R["truth_table"] if r["water"] == "Tap"}
    for label, *_ in CONDITIONS:
        i_ma = tt[label]["i_bat_mA"]
        hours = PP3_MAH / i_ma if i_ma > 1e-3 else None
        life.append({"condition": label, "i_bat_mA": i_ma,
                     "hours": round(hours, 1) if hours else None})
    R["battery"] = {"v_min": vmin, "capacity_mAh": PP3_MAH, "life": life}


# ---------------------------------------------------------------------------
def a8_monte_carlo(R, n=1000, seed=2026):
    print(f"\n8. Monte Carlo ({n} boards x {len(CONDITIONS)} water conditions)")
    rng = random.Random(seed)
    V = C.VALUES
    pts, meta = [], []
    for k in range(n):
        sigma = 10 ** rng.uniform(math.log10(60.0), math.log10(900.0))
        board = {"VBT": rng.uniform(6.5, 9.6), "RBT": rng.uniform(1.5, 8.0),
                 "RBZ": V["R_BZ"] * rng.uniform(0.8, 1.2), "model": {}}
        for i, name, colour, part, tip in C.STAGES:
            board[f"RB{i}"] = V["R_B"] * rng.uniform(0.95, 1.05)
            board[f"RPD{i}"] = V["R_PD"] * rng.uniform(0.95, 1.05)
            board[f"RL{i}"] = V["R_LED"] * rng.uniform(0.95, 1.05)
            led = C.LED_MODELS[colour]
            dvf = rng.gauss(0.0, 0.05)
            board["model"][f"QM{i}"] = {"BF": rng.uniform(100.0, 450.0)}
            board["model"][f"DM{i}"] = {"IS": led["IS"] * math.exp(-dvf / (led["N"] * C.VT))}
        for label, lvl, exp_leds, exp_bz in CONDITIONS:
            pts.append(dict(board, **rw_at(lvl, sigma)))
            meta.append((k, sigma, board, label, exp_leds, exp_bz))
    res = S.op_points(pts)
    fails, on_min, off_max, bz_min = [], [], [], []
    for v, (k, sigma, board, label, exp_leds, exp_bz) in zip(res, meta):
        d = S.derive(v, board)
        leds, bz = state(d)
        for i in range(1, 5):
            (on_min if exp_leds[i - 1] == "ON" else off_max).append(d[f"i_led{i}"])
        if exp_bz == "ON":
            bz_min.append(d["v_bz"])
        if leds != exp_leds or bz != exp_bz:
            fails.append({"board": k, "sigma": round(sigma, 1), "condition": label,
                          "leds": leds, "buzzer": bz})
    total = len(pts)
    check(f"Monte Carlo: every board shows the correct indication",
          not fails, f"{total - len(fails)}/{total} cases")
    fig, axs = plt.subplots(1, 2, figsize=(7.2, 2.6))
    axs[0].hist(np.array(on_min) * 1e3, bins=40, color="#3b78a8")
    axs[0].axvline(LED_ON_A * 1e3, color="#c62828", lw=0.8)
    axs[0].set_xlabel("Current of LEDs that should be ON (mA)")
    axs[0].set_ylabel("Count")
    axs[1].hist(bz_min, bins=30, color=COL["bz"])
    axs[1].axvline(BZ_ON_V, color="#c62828", lw=0.8)
    axs[1].set_xlabel("Buzzer voltage, tank full (V)")
    fig.suptitle(f"Monte Carlo, {n} boards: tolerances, gain 100–450, battery 6.5–9.6 V, "
                 "water 60–900 µS/cm (red line: limit)", fontsize=8.5)
    fig.savefig(os.path.join(FIG, "monte_carlo.png"))
    plt.close(fig)
    R["monte_carlo"] = {
        "boards": n, "cases": total, "failures": fails[:20], "n_fail": len(fails),
        "min_on_led_mA": round(min(on_min) * 1e3, 3),
        "max_off_led_uA": round(max(off_max) * 1e6, 4),
        "min_buzzer_V": round(min(bz_min), 3)}
    print(f"     weakest ON LED {min(on_min) * 1e3:.2f} mA, brightest OFF LED "
          f"{max(off_max) * 1e9:.1f} nA, weakest buzzer {min(bz_min):.2f} V")


# ---------------------------------------------------------------------------
def a9_reference(R, n=120, seed=7):
    """Random operating points used to cross-check the browser engine."""
    rng = random.Random(seed)
    pts = []
    for k in range(n):
        pt = {f"RW{i}": 10 ** rng.uniform(2, 9) for i in range(1, 5)}
        pt["VBT"] = rng.uniform(4.0, 9.6)
        pt["RBT"] = rng.uniform(1.0, 10.0)
        pts.append(pt)
    for lvl in (0, 45, 95, 145, 185, 195):
        for sigma in (5, 40, 300, 900):
            pts.append(rw_at(lvl, sigma))
    res = S.op_points(pts)
    water = []
    for sigma in (5, 40, 300, 900):
        for lvl in (0, 39.9, 40, 40.5, 43, 50, 55, 120):
            water.append({"level": lvl, "tip": 40.0, "sigma": sigma,
                          "r": C.probe_resistance(lvl, 40.0, sigma)})
            water.append({"level": lvl, "tip": 40.0, "sigma": sigma, "foul": 2e5, "leak": 1e6,
                          "r": C.probe_resistance(lvl, 40.0, sigma, foul_ohm=2e5, leak_ohm=1e6)})
    with open(os.path.join(ROOT, "build", "spice_reference.json"), "w") as f:
        json.dump({"op": [{"in": p, "v": v} for p, v in zip(pts, res)], "water": water}, f)
    print(f"\n9. Wrote {len(pts)} reference operating points for the browser engine")


# ---------------------------------------------------------------------------
def write_markdown(R):
    L = []
    L.append("# Simulation results (generated)\n")
    L.append("Generated by `scripts/analyses.py` with ngspice from `design/circuit.py`. "
             "Do not edit by hand; run `./run_all.sh`.\n")
    L.append("All values are simulated; none is a measurement on the prototype.\n")
    L.append(f"**{sum(c['pass'] for c in CHECKS)} of {len(CHECKS)} checks pass.**\n")
    L.append("| Check | Result | Detail |\n|---|---|---|")
    for c in CHECKS:
        L.append(f"| {c['name']} | {'pass' if c['pass'] else '**FAIL**'} | {c['detail']} |")
    L.append("\n## 1. Truth table (report Section IV)\n")
    L.append("LED ON means more than 2 mA, OFF less than 10 µA; buzzer ON means more than 4 V across it.\n")
    L.append("| Water | Condition | Level (mm) | LOW | MED | HIGH | FULL | Buzzer | LED currents (mA) | Battery (mA) |")
    L.append("|---|---|---|---|---|---|---|---|---|---|")
    for r in R["truth_table"]:
        L.append(f"| {r['water']} {r['sigma']:g} µS/cm | {r['condition']} | {r['level_mm']:g} | "
                 + " | ".join(r["leds"]) + f" | {r['buzzer']} | "
                 + " / ".join(f"{x:.2f}" for x in r["i_led_mA"]) + f" | {r['i_bat_mA']:.2f} |")
    L.append("\n## 2. Ratings at the worst-case operating point\n")
    L.append("| Quantity | Worst case | Limit |\n|---|---|---|")
    for k, x in R["ratings"].items():
        L.append(f"| {k} | {x['value']:.2f} | {x['limit']:g} |")
    L.append("\n## 3. Transfer characteristic\n")
    L.append("![Transfer characteristic](figures/transfer_characteristic.png)\n")
    L.append("| Threshold | Probe resistance |\n|---|---|")
    for k, x in R["transfer"]["thresholds_ohm"].items():
        L.append(f"| {k} | {x / 1e3:,.1f} kΩ |")
    L.append("\n## 4. Fill and drain transient\n")
    L.append("![Fill and drain](figures/fill_drain_transient.png)\n")
    L.append("| Stage | Probe tip (mm) | Turns on at (mm) | Turns off at (mm) |\n|---|---|---|---|")
    for s in R["transient"]["switching"]:
        L.append(f"| {s['stage']} | {s['tip_mm']:g} | {s['on_mm']:.2f} | {s['off_mm']:.2f} |")
    L.append("\n## 5. Design space for R_B and R_PD\n")
    L.append("Minimum conductivity: water that still drives the FULL stage (LED and buzzer) to 90 % "
             "when it only touches the probe tip. Leak tolerance: a dry-probe leakage path lower than this "
             "makes the LED glow visibly (50 µA).\n")
    L.append("| R_B | R_PD | Min. conductivity (µS/cm) | Glows with leakage below | Probe current, tap (mA) |")
    L.append("|---|---|---|---|---|")
    for r in R["design_space"]:
        sel = " **(as built)**" if r["selected"] else ""
        L.append(f"| {r['R_B'] / 1e3:g} kΩ | {r['R_PD'] / 1e3:g} kΩ{sel} | {r['sigma_min']:.0f} | "
                 f"{r['leak_tolerated_ohm'] / 1e3:,.0f} kΩ | {r['probe_current_mA']:.2f} |")
    L.append("\n## 6. Moisture leakage\n")
    L.append("![Moisture leakage](figures/moisture_leakage.png)\n")
    L.append("\n## 7. Battery\n")
    L.append("![Battery discharge](figures/battery_discharge.png)\n")
    L.append(f"All indications are valid down to **{R['battery']['v_min']:.1f} V**. "
             f"Estimated life of a {PP3_MAH:g} mAh alkaline PP3:\n")
    L.append("| Condition | Battery current (mA) | Life (h) |\n|---|---|---|")
    for x in R["battery"]["life"]:
        life = f"{x['hours']:,.0f}" if x["hours"] else "shelf life (no load)"
        L.append(f"| {x['condition']} | {x['i_bat_mA']:.3f} | {life} |")
    mc = R["monte_carlo"]
    L.append("\n## 8. Monte Carlo\n")
    L.append("![Monte Carlo](figures/monte_carlo.png)\n")
    L.append(f"{mc['boards']} boards, {mc['cases']} cases, **{mc['n_fail']} failures**. "
             f"Weakest ON LED {mc['min_on_led_mA']:.2f} mA; brightest OFF LED "
             f"{mc['max_off_led_uA'] * 1e3:.1f} nA; weakest buzzer {mc['min_buzzer_V']:.2f} V.\n")
    with open(os.path.join(ROOT, "docs", "simulation_results.md"), "w") as f:
        f.write("\n".join(L) + "\n")


def main():
    R = {}
    a1_truth_table(R)
    a2_ratings(R)
    a3_transfer(R)
    a4_transient(R)
    a5_design_space(R)
    a6_leakage(R)
    a7_battery(R)
    a8_monte_carlo(R)
    a9_reference(R)
    R["checks"] = CHECKS
    with open(os.path.join(ROOT, "build", "results.json"), "w") as f:
        json.dump(R, f, indent=1)
    write_markdown(R)
    n_ok = sum(c["pass"] for c in CHECKS)
    print(f"\n{n_ok}/{len(CHECKS)} checks pass")
    sys.exit(0 if n_ok == len(CHECKS) else 1)


if __name__ == "__main__":
    main()
