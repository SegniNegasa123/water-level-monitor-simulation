#!/usr/bin/env python3
"""
Documentation generated from design/circuit.py and build/results.json:

  docs/bom.csv              bill of materials
  docs/wiring.md            net list and breadboard build sheet (hole by hole)
  docs/design_report.md     design and simulation report
"""
import csv
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "design"))
import circuit as C  # noqa: E402

DOCS = os.path.join(ROOT, "docs")
R = json.load(open(os.path.join(ROOT, "build", "results.json")))
V = C.VALUES


def k(ohm):
    return f"{ohm / 1e3:g} kΩ" if ohm >= 1e3 else f"{ohm:g} Ω"


# ---------------------------------------------------------------------------
def bom():
    rows = [
        ("BT1", 1, "Supply", "9 V DC, isolated from the mains (battery or bench supply)", "Low-voltage supply"),
        ("Q1-Q4", 4, "NPN transistor", "2N3904, TO-92", "One switching stage per level"),
        ("D1", 1, "LED", "5 mm green", "LOW indicator"),
        ("D2", 1, "LED", "5 mm green", "MEDIUM indicator"),
        ("D3", 1, "LED", "5 mm blue", "HIGH indicator"),
        ("D4", 1, "LED", "5 mm green", "FULL indicator"),
        ("RB1-RB4", 4, "Resistor", k(V["R_B"]), "Base resistor, limits probe current"),
        ("RPD1-RPD4", 4, "Resistor", k(V["R_PD"]), "Base pull-down, holds the stage off when dry"),
        ("RL1-RL4", 4, "Resistor", k(V["R_LED"]), "LED current limit"),
        ("RS", 1, "Resistor", k(V["R_COM"]), "Series resistor of the common probe"),
        ("BZ1", 1, "Active buzzer", "Active type, 12 mm", "FULL alarm"),
        ("P0", 1, "Probe", "Copper wire, stripped end", "Common electrode, +9 V through RS"),
        ("P1-P4", 4, "Probe", "Copper wire, stripped tip", "Level electrodes"),
        ("-", 1, "Breadboard", "830 tie points", "Prototype assembly"),
        ("-", 1, "Jumper wires", "Solid core, assorted colours", "Interconnections"),
        ("-", 1, "Container", "Cut plastic water bottle", "Demonstration tank"),
    ]
    with open(os.path.join(DOCS, "bom.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Reference", "Qty", "Part", "Specification", "Purpose"])
        w.writerows(rows)
    return rows


# ---------------------------------------------------------------------------
def wiring():
    parts = C.components()
    nets = C.nets(parts)
    place, wires = C.breadboard_layout()
    L = ["# Wiring and breadboard build sheet", "",
         "Generated from `design/circuit.py`; the breadboard layout passes the design-rule check "
         "(every net on exactly one breadboard node, no shorts, no hole used twice). It is a tidy reference layout; "
         "the hole positions on the hand-built prototype differ, the connections are the same.", "",
         "## Net list", "", "| Net | Connections |", "|---|---|"]
    for net in sorted(nets, key=lambda n: (n not in ("VCC", "GND"), n)):
        L.append(f"| {net} | {', '.join(nets[net])} |")
    L += ["", "## Breadboard (830 tie points)", "",
          "Columns 1 to 63; rows a-e and f-j are the two banks (each five-hole column strip is one node). "
          "Rails: T+ and T- along the top, B+ and B- along the bottom. 2N3904: flat face toward you, "
          "legs E, B, C from left to right.", "",
          "![Breadboard](figures/simulator_breadboard.png)", "",
          "### Components", "", "| Part | Lead | Hole |", "|---|---|---|"]
    for p in sorted(place, key=lambda q: (q["ref"], q["pin"])):
        hole = f"{p['row']} {p['col']}" if p["row"] not in C.RAILS else f"rail {p['row']}, column {p['col']}"
        if p["ref"].startswith("P"):
            hole += " (probe lead from the tank)"
        if p["ref"] == "BT1":
            hole += " (battery snap)"
        L.append(f"| {p['ref']} | {p['pin']} | {hole} |")
    L += ["", "### Jumper wires", "", "| Wire | From | To | Colour |", "|---|---|---|---|"]
    for w in wires:
        f = " ".join(str(x) for x in w["from"])
        t = " ".join(str(x) for x in w["to"])
        L.append(f"| {w['id']} | {f} | {t} | {w['colour']} |")
    L += ["", "### Probes (simulated tank)", "", "| Probe | Bare part | Height above the floor |", "|---|---|---|",
          f"| P0 COM | {C.PROBE['common_len_mm']:g} mm along the floor | {C.PROBE['common_h_mm']:g} mm |"]
    for i, name, colour, part, tip in C.STAGES:
        L.append(f"| P{i} {name} | {C.PROBE['exposed_mm']:g} mm tip | tip at {tip:g} mm |")
    with open(os.path.join(DOCS, "wiring.md"), "w") as f:
        f.write("\n".join(L) + "\n")


# ---------------------------------------------------------------------------
def report():
    tap = [r for r in R["truth_table"] if r["water"] == "Tap"]
    low = next(r for r in tap if r["condition"] == "LOW probe reached")
    mc, sw, checks = R["monte_carlo"], R["transient"]["switching"], R["checks"]
    leak = R["leakage"]["glow_below_ohm"]
    vf = 2.3                                     # green LED at 20 mA
    i_hand = (V["V_BAT"] - vf - 0.1) / V["R_LED"]
    rw = C.probe_resistance(60, 40, 300)
    ib_hand = (V["V_BAT"] - 0.75) / (V["R_COM"] + rw + V["R_B"]) - 0.75 / V["R_PD"]
    T = []
    a = T.append
    a("# Electronic Water-Level Monitoring System for SIT Water Storage Tanks")
    a("## Design and simulation report\n")
    a("Department of Electrical Engineering, Group 8, Shaggar Institute of Technology, 2026  ")
    a("Tarik Sisay, Yemsrach Mihret, Girma Damoz, Segni Seyoum, Kenenisa Tamene\n")
    a("The simulated circuit uses the component values of the breadboard prototype. **All numbers below are "
      "calculated or simulated in ngspice; none is a measurement on the hardware.** A 9 V supply and the probe "
      "heights of the simulated tank are assumed. Regenerate with `./run_all.sh`.\n")
    a("## 1. Circuit\n")
    a("![Schematic](figures/simulator_schematic.png)\n")
    a(f"The common probe P0 is fed from +9 V through RS ({k(V['R_COM'])}). When water reaches a level probe, a "
      f"small current flows through the water and RB ({k(V['R_B'])}) into the base of a 2N3904, which switches on "
      f"its LED through RL ({k(V['R_LED'])}). RPD ({k(V['R_PD'])}) holds the transistor off while the probe is "
      "dry. The FULL stage also drives the active buzzer.\n")
    a("| Stage | Probe tip (simulated tank) | LED | Transistor |\n|---|---|---|---|")
    for i, name, colour, part, tip in C.STAGES:
        a(f"| {name} | {tip:g} mm | D{i} {colour} | Q{i}{' + BZ1' if i == 4 else ''} |")
    a("\n## 2. Calculation against simulation\n")
    a("Water path: spreading resistance of both electrodes, R = ln(2L/a) / (2\u03c0\u03c3L) each, "
      f"{rw / 1e3:.2f} k\u03a9 in tap water (300 \u00b5S/cm).\n")
    a("| Quantity (LOW stage, tap water) | Calculated | Simulated |\n|---|---|---|")
    a(f"| LED current, (9 \u2212 {vf} \u2212 0.1) / {V['R_LED']:g} | {i_hand * 1e3:.1f} mA | {low['i_led_mA'][0]:.1f} mA |")
    a(f"| Current into the base | {ib_hand * 1e3:.2f} mA | {(low['i_probe_uA'][0] * 1e-3 - 0.757 / V['R_PD'] * 1e3):.2f} mA |")
    a("\n## 3. Results\n")
    a("| Water condition | LOW | MEDIUM | HIGH | FULL | Buzzer | Supply current |\n|---|---|---|---|---|---|---|")
    for r in tap:
        cells = " | ".join(f"{x} ({y:.1f} mA)" if x == "ON" else x for x, y in zip(r["leds"], r["i_led_mA"]))
        a(f"| {r['condition']} ({r['level_mm']:g} mm) | {cells} | {r['buzzer']} | {r['i_bat_mA']:.1f} mA |")
    a(f"\nRain (40 \u00b5S/cm) and borehole water (900 \u00b5S/cm) give the same indication: "
      f"{sum(r['pass'] for r in R['truth_table'])} of {len(R['truth_table'])} conditions correct.\n")
    a("![Fill and drain](figures/fill_drain_transient.png)\n")
    a(f"Each stage switches once each way, within {max(abs(x['on_mm'] - x['tip_mm']) for x in sw):.1f} mm of its probe tip.\n")
    a("![Monte Carlo](figures/monte_carlo.png)\n")
    a(f"Random tolerances: {mc['cases'] - mc['n_fail']:,} of {mc['cases']:,} cases correct "
      f"({mc['boards']:,} circuits at five levels, gain 100 to 450, supply 6.5 to 9.6 V, water 60 to 900 \u00b5S/cm).\n")
    a("## 4. Limits\n")
    a(f"{sum(c['pass'] for c in checks)} of {len(checks)} design checks are met. Not met:\n")
    a("| Check | Simulated |\n|---|---|")
    for c in checks:
        if not c["pass"]:
            a(f"| {c['name']} | {c['detail']} |")
    a("")
    a("* **LED current.** 330 \u03a9 runs the LEDs at about 20 mA, their usual maximum. 1 k\u03a9 gives about 7 mA.")
    a(f"* **Moisture.** With a 100 k\u03a9 pull-down an LED glows when leakage across a dry probe falls below "
      f"{leak['100000'] / 1e6:.2f} M\u03a9; 47 k\u03a9 moves this to {leak['47000'] / 1e6:.2f} M\u03a9.")
    a("* **Electrolysis.** The probes carry direct current, so the common probe corrodes.")
    a("* **No pump control.** The circuit warns a person. Never connect it to the mains or to the pump wiring.")
    a("* **Models.** The water model is a geometric estimate, and the buzzer is modelled as a 390 \u03a9 load.\n")
    a("## References\n")
    a("1. T. Gatkal et al., \"Design and Implementation of Smart Water Level Indicator and Valve Controller,\" "
      "*SSGM Journal of Science and Engineering*, vol. 1, no. 1, pp. 161-165, 2023.")
    a("2. B. Trepak, \"Back to Basics 2: Water Level Detector; Burglar Alarm,\" *Everyday Practical Electronics*, "
      "vol. 34, no. 5, May 2005.")
    a("3. onsemi, *2N3903, 2N3904 General Purpose Transistors*, datasheet.")
    a("4. Holger Vogt et al., *ngspice User's Manual*, version 42.")
    with open(os.path.join(DOCS, "design_report.md"), "w") as f:
        f.write("\n".join(T) + "\n")


if __name__ == "__main__":
    bom()
    wiring()
    report()
    print("wrote docs/bom.csv, docs/wiring.md, docs/design_report.md")
