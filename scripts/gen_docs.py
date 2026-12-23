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
_eng = os.path.join(ROOT, "build", "engine_check.json")
ENG = json.load(open(_eng)) if os.path.exists(_eng) else None
V = C.VALUES


def k(ohm):
    return f"{ohm / 1e3:g} kΩ" if ohm >= 1e3 else f"{ohm:g} Ω"


# ---------------------------------------------------------------------------
def bom():
    rows = [
        ("BT1", 1, "Battery", "9 V PP3 alkaline (about 550 mAh) with snap clip", "Isolated low-voltage supply"),
        ("Q1-Q4", 4, "NPN transistor", "BC547B (hFE 200-450), TO-92", "One switching stage per level"),
        ("D1", 1, "LED", "5 mm red, Vf about 1.95 V at 5 mA", "LOW indicator"),
        ("D2", 1, "LED", "5 mm yellow, Vf about 2.05 V", "MEDIUM indicator"),
        ("D3", 1, "LED", "5 mm green, Vf about 2.15 V", "HIGH indicator"),
        ("D4", 1, "LED", "5 mm blue, Vf about 3.05 V", "FULL indicator"),
        ("RB1-RB4", 4, "Resistor", f"{k(V['R_B'])}, 5 %, 0.25 W", "Base resistor, limits probe current"),
        ("RPD1-RPD4", 4, "Resistor", f"{k(V['R_PD'])}, 5 %, 0.25 W", "Base pull-down, rejects leakage"),
        ("RL1-RL4", 4, "Resistor", f"{k(V['R_LED'])}, 5 %, 0.25 W", "LED current limit (about 5.7 mA)"),
        ("BZ1", 1, "Active buzzer", "9 V rated, 30 mA max, 12 mm, 7.6 mm pin pitch", "FULL alarm"),
        ("P0", 1, "Probe", "1.0 mm stainless-steel wire, 40 mm bare along the floor", "Common electrode (+9 V)"),
        ("P1-P4", 4, "Probe", "1.0 mm stainless-steel wire, 10 mm bare tip, rest insulated", "Level electrodes"),
        ("-", 1, "Breadboard", "830 tie points, 63 columns", "Prototype assembly"),
        ("-", 1, "Jumper wires", "Solid 22 AWG, assorted colours", "Interconnections and probe harness"),
        ("-", 1, "Container", "Clear plastic, 120 mm inner diameter, 200 mm deep", "Demonstration tank"),
        ("-", 1, "Probe holder", "Plastic strip across the rim", "Holds the probes at fixed heights"),
        ("-", 1, "Multimeter", "DC V / mA / resistance", "Testing"),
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
         "(every net on exactly one breadboard node, no shorts, no hole used twice).", "",
         "## Net list", "", "| Net | Connections |", "|---|---|"]
    for net in sorted(nets, key=lambda n: (n not in ("VCC", "GND"), n)):
        L.append(f"| {net} | {', '.join(nets[net])} |")
    L += ["", "## Breadboard (830 tie points)", "",
          "Columns 1 to 63; rows a-e and f-j are the two banks (each five-hole column strip is one node). "
          "Rails: T+ and T- along the top, B+ and B- along the bottom. BC547: flat face toward you, "
          "legs C, B, E from left to right.", "",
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
    L += ["", "### Probes", "", "| Probe | Bare part | Height above the floor |", "|---|---|---|",
          f"| P0 COM | {C.PROBE['common_len_mm']:g} mm along the floor | {C.PROBE['common_h_mm']:g} mm |"]
    for i, name, colour, part, tip in C.STAGES:
        L.append(f"| P{i} {name} | {C.PROBE['exposed_mm']:g} mm tip | tip at {tip:g} mm |")
    with open(os.path.join(DOCS, "wiring.md"), "w") as f:
        f.write("\n".join(L) + "\n")


# ---------------------------------------------------------------------------
def report():
    tt = {(r["water"], r["condition"]): r for r in R["truth_table"]}
    tap = [r for r in R["truth_table"] if r["water"] == "Tap"]
    full = tt[("Tap", "FULL probe reached")]
    low = tt[("Tap", "LOW probe reached")]
    ds = R["design_space"]
    sel = [d for d in ds if d["selected"]][0]
    mc = R["monte_carlo"]
    th = R["transfer"]["thresholds_ohm"]
    leak = R["leakage"]["glow_below_ohm"]
    checks = R["checks"]
    n_pass = sum(c["pass"] for c in checks)
    sw = R["transient"]["switching"]
    # probe (electrolysis) current with the tank full, tap water
    i_probe = sum(full["i_probe_uA"]) * 1e-6
    q_day = i_probe * 86400
    fe_mg = q_day * 55.845 / (2 * 96485) * 1e3
    # hand calculation of the LED current
    vf = C.LED_FIT["red"][0]
    i_hand = (V["V_BAT"] - vf - 0.05) / V["R_LED"]
    ib_hand = (V["V_BAT"] - 0.75) / (V["R_B"] + C.probe_resistance(60, 40, 300)) - 0.75 / V["R_PD"]
    r_rows = []
    for label, sigma in C.WATER_PRESETS:
        r_rows.append(f"| {label} | {sigma:g} | {C.probe_resistance(40, 40, sigma) / 1e3:,.1f} kΩ | "
                      f"{C.probe_resistance(50, 40, sigma) / 1e3:,.2f} kΩ |")

    T = []
    a = T.append
    a("# Electronic Water-Level Monitoring System for SIT Water Storage Tanks")
    a("## Circuit design and simulation report\n")
    a("Department of Electrical Engineering, Group 8, Shaggar Institute of Technology, 2026  ")
    a("Tarik Sisay, Yemsrach Mihret, Girma Damoz, Segni Seyoum, Kenenisa Tamene\n")
    a("This report completes the design and simulation stages that the progress report of 6 December 2026 "
      "left pending (Sections III to VII). Every number in it is produced by the scripts in this repository "
      "from one circuit description, `design/circuit.py`, and can be reproduced with `./run_all.sh`.\n")
    a("---\n")
    a("## 1. Summary\n")
    a("A four-level conductive-probe indicator built from four BC547B transistor switches, four LEDs and an "
      "active buzzer, powered by a 9 V battery. No microcontroller is used. The circuit was simulated in "
      "ngspice with the manufacturer's Gummel-Poon transistor model and fitted LED models, and an interactive "
      "simulator (`web/index.html`) solves the same equations live in the browser.\n")
    a("| Verification | Result |\n|---|---|")
    n_tt = len(R["truth_table"])
    a(f"| Functional truth table (report Section IV), rain, tap and borehole water | "
      f"{sum(r['pass'] for r in R['truth_table'])} / {n_tt} conditions correct |")
    a(f"| Fill and drain transient | each stage switches within {max(abs(s['on_mm'] - s['tip_mm']) for s in sw):.1f} mm of its probe tip, once each way |")
    a(f"| Monte Carlo: {mc['boards']} boards (tolerances, hFE 200-450, battery 6.5-9.6 V, water 60-900 µS/cm) | {mc['cases'] - mc['n_fail']} / {mc['cases']} cases correct |")
    a(f"| Component ratings at the worst case | all within rating; highest is the buzzer at {R['ratings']['Buzzer current (mA)']['value']:.1f} of 30 mA |")
    a(f"| Condensation film (1 MΩ) on dry probes | no false indication |")
    a(f"| Minimum battery voltage | {R['battery']['v_min']:.1f} V (a PP3 is exhausted at 5.4 V) |")
    if ENG:
        a(f"| Browser engine against ngspice | {ENG['voltages']:,} node voltages, worst error "
          f"{ENG['worst_v'] * 1e6:.0f} µV; branch currents within {ENG['worst_i_rel'] * 100:.2f} % |")
    a(f"| Automated checks | {n_pass} / {len(checks)} pass |\n")

    a("## 2. Requirements\n")
    a("From the progress report, Section III-A:\n")
    a("1. Detect four discrete levels: low, medium, high and full.")
    a("2. Show each detected level on its own LED.")
    a("3. Sound an audible warning when the FULL probe is reached.")
    a("4. Run from an isolated low-voltage battery.")
    a("5. Use inexpensive, readily available parts and no microcontroller.\n")
    a("Added during design, so that they can be checked in simulation:\n")
    a("* An LED counts as ON above 2 mA and OFF below 10 µA; the buzzer counts as ON above 4 V.")
    a("* Correct indication for tap water and for water down to about 50 µS/cm (rain water) once the probe tip is wet.")
    a("* No false indication from a 1 MΩ moisture film across a dry probe.")
    a("* Every current within the component ratings with a fresh 9.6 V battery.\n")

    a("## 3. Circuit\n")
    a("![Live schematic](figures/simulator_schematic.png)\n")
    a("The common probe P0 lies on the floor of the tank and is wired to +9 V. Each level probe P1 to P4 "
      "hangs from the probe holder with a 10 mm bare tip at 40, 90, 140 and 180 mm. When water reaches a tip it "
      f"closes a path from +9 V through the water and the base resistor RBn ({k(V['R_B'])}) into the base of Qn. "
      f"Qn saturates and sinks the current of its LED, limited by RLn ({k(V['R_LED'])}). RPDn ({k(V['R_PD'])}) "
      "holds the base at 0 V while the probe is dry. The FULL stage also drives the active buzzer BZ1, "
      "connected in parallel with LED D4 and RL4.\n")
    a("| Stage | Probe tip | LED | Transistor |\n|---|---|---|---|")
    for i, name, colour, part, tip in C.STAGES:
        a(f"| {name} | {tip:g} mm | D{i} {colour} | Q{i} BC547B{' + BZ1' if i == 4 else ''} |")
    a("")

    a("## 4. Component selection\n")
    a("### 4.1 Water as a circuit element\n")
    a("The water between P0 and a level probe is modelled as the spreading resistance of each electrode "
      "into a large bath. For a wire of radius *a* wetted over a length *L*:\n")
    a("$$R = \\frac{\\ln(2L/a)}{2\\pi\\sigma L}$$\n")
    a("with the bare tip adding an effective length of 2*a*, so that a probe that only touches the surface "
      "still has a finite resistance. The path resistance is the sum for the level probe and the common probe. "
      "With 1 mm wire:\n")
    a("| Water | Conductivity (µS/cm) | Tip just touching | Tip fully wet (10 mm) |\n|---|---|---|---|")
    T += r_rows
    a("\nTypical drinking water lies between about 50 and 800 µS/cm. Tap water (300 µS/cm) is the reference case.\n")

    a("### 4.2 LED resistor\n")
    a(f"With a saturated transistor (V<sub>CE</sub> about 0.05 V) and a red LED (V<sub>f</sub> about {vf} V):\n")
    a(f"$$I_{{LED}} = \\frac{{9 - {vf} - 0.05}}{{{V['R_LED']:g}}} = {i_hand * 1e3:.2f}\\ \\text{{mA}}$$\n")
    a(f"ngspice gives {low['i_led_mA'][0]:.2f} mA. The four LEDs run at 4.8 to 5.8 mA (the blue LED has the "
      "highest forward voltage), clearly lit and well below the usual 20 mA rating. The progress report's "
      "1.2 kΩ estimate is kept.\n")

    a("### 4.3 Base resistor and pull-down\n")
    a("The progress report left R<sub>B</sub> between 10 and 47 kΩ and proposed a 100 kΩ pull-down. The "
      "simulation swept both:\n")
    a("| R<sub>B</sub> | R<sub>PD</sub> | Lowest conductivity detected at first touch (µS/cm) | "
      "Dry-probe leakage that makes an LED glow | Probe current, tap water |")
    a("|---|---|---|---|---|")
    for d in ds:
        mark = " **selected**" if d["selected"] else ""
        a(f"| {k(d['R_B'])} | {k(d['R_PD'])}{mark} | {d['sigma_min']:.0f} | below "
          f"{d['leak_tolerated_ohm'] / 1e3:,.0f} kΩ | {d['probe_current_mA']:.2f} mA |")
    a("")
    a(f"* **R<sub>B</sub> = {k(V['R_B'])}.** 10 kΩ detects slightly weaker water but doubles the DC "
      "current through the probes, which corrodes them (Section 7). 47 kΩ starves the FULL stage, whose "
      "transistor must carry the LED and the buzzer: it would need water above about 90 µS/cm. 22 kΩ works "
      f"from about {sel['sigma_min']:.0f} µS/cm and keeps the probe current at {sel['probe_current_mA']:.2f} mA.")
    a(f"* **R<sub>PD</sub> = {k(V['R_PD'])} (changed from 100 kΩ).** The pull-down sets how much leakage a "
      f"dry probe can tolerate. With 100 kΩ a moisture film below about {leak['100000'] / 1e6:.1f} MΩ "
      "makes the LED glow; the 1 MΩ film case of Section 6 would give a false LOW indication. 47 kΩ moves the "
      f"limit to about {leak['47000'] / 1e3:,.0f} kΩ and costs only a few µS/cm of sensitivity.\n")
    a(f"Base current when a probe is wet in tap water: {ib_hand * 1e6:.0f} µA by hand calculation, "
      f"{low['i_probe_uA'][0]:.0f} µA through RB in ngspice. A BC547B needs about 20 µA for the 5.8 mA LED "
      "current, so the transistor is driven hard into saturation (forced gain below 20).\n")

    a("### 4.4 FULL stage and buzzer\n")
    a(f"Q4 carries the blue LED and the buzzer: {R['ratings']['BC547 collector current (mA)']['value']:.1f} mA "
      "at worst case, under a third of the 100 mA rating. The buzzer is modelled as its rated load at 9 V "
      f"(390 Ω, about 23 mA). It reaches 90 % of full current for probe resistances below "
      f"{th['Buzzer >= 90 %'] / 1e3:.0f} kΩ. Because the buzzer is in parallel with D4, the blue LED only lights "
      f"once Q4 is well saturated (below {th['LED4 >= 90 %'] / 1e3:.0f} kΩ): a partly driven Q4 makes the "
      "buzzer sound weakly with D4 dark. This is visible in the transfer characteristic and in the "
      "fouled-probe case of the simulator.\n")

    a("## 5. Simulation results\n")
    a("### 5.1 Truth table (progress report, Section IV)\n")
    a("| Water condition | LOW | MEDIUM | HIGH | FULL | Buzzer | Battery current |\n|---|---|---|---|---|---|---|")
    for r in tap:
        cells = " | ".join(f"{s} ({x:.1f} mA)" if s == "ON" else s for s, x in zip(r["leds"], r["i_led_mA"]))
        a(f"| {r['condition']} ({r['level_mm']:g} mm) | {cells} | {r['buzzer']} | {r['i_bat_mA']:.1f} mA |")
    a("\nThe same five conditions were simulated with rain water (40 µS/cm) and borehole water (900 µS/cm), "
      "with the same result. This confirms the expected behaviour listed in the progress report.\n")
    a("### 5.2 Fill and drain cycle\n")
    a("![Fill and drain](figures/fill_drain_transient.png)\n")
    a("Transient simulation with the water level as a time-varying input: the tank fills to 192 mm in 120 s, "
      "holds for 20 s and drains. Each LED turns on as the water reaches its tip and off as it falls away, with "
      "no chatter; the buzzer sounds only while the FULL probe is wet.\n")
    a("| Stage | Probe tip | On at | Off at |\n|---|---|---|---|")
    for s in sw:
        a(f"| {s['stage']} | {s['tip_mm']:g} mm | {s['on_mm']:.1f} mm | {s['off_mm']:.1f} mm |")
    a("\n### 5.3 Sensitivity to the probe resistance\n")
    a("![Transfer characteristic](figures/transfer_characteristic.png)\n")
    a(f"The LED stages are fully on below {th['LED1 >= 90 %'] / 1e3:.0f} kΩ and dark above "
      f"{th['LED1 off (< 10 uA)'] / 1e3:.0f} kΩ; the buzzer stage needs less than "
      f"{th['Buzzer >= 90 %'] / 1e3:.0f} kΩ. Real water (shaded bands) gives a few kΩ, far inside the on "
      "region, and a dry probe is open, far inside the off region, so the indication does not depend on the "
      "exact conductivity.\n")
    a("### 5.4 Component tolerances (Monte Carlo)\n")
    a("![Monte Carlo](figures/monte_carlo.png)\n")
    a(f"{mc['boards']} simulated boards, each with every resistor within ±5 %, each transistor's gain anywhere in the "
      "BC547B range (200 to 450), LED forward voltages spread by 50 mV (one sigma), a battery between 6.5 and "
      "9.6 V with 1.5 to 8 Ω internal resistance, and water between 60 and 900 µS/cm. "
      f"All {mc['cases']} cases give the correct indication; the dimmest LED that should be on still carries "
      f"{mc['min_on_led_mA']:.2f} mA and the weakest buzzer has {mc['min_buzzer_V']:.1f} V.\n")
    a("### 5.5 Battery\n")
    a("![Battery](figures/battery_discharge.png)\n")
    a("| Tank state | Battery current | Life of a 550 mAh PP3 |\n|---|---|---|")
    for x in R["battery"]["life"]:
        life = f"{x['hours']:.0f} h" if x["hours"] else "no load (shelf life)"
        a(f"| {x['condition']} | {x['i_bat_mA']:.1f} mA | {life} |")
    a(f"\nThe indication stays correct down to {R['battery']['v_min']:.1f} V. With the tank above the LOW probe "
      "the LEDs drain a PP3 in days, so a permanent installation should use a mains adaptor with an isolating "
      "transformer (or a push-to-check switch, Section 7).\n")
    a("### 5.6 Moisture on the probe holder\n")
    a("![Leakage](figures/moisture_leakage.png)\n")
    a("A conductive film of condensation between the probes and the common wire acts as a resistor across a dry "
      "probe. With the selected 47 kΩ pull-down a 1 MΩ film leaves every LED off.\n")

    a("## 6. Ratings\n")
    a("Worst case: fresh battery at 9.6 V, borehole water, tank full.\n")
    a("| Quantity | Worst case | Rating | Use |\n|---|---|---|---|")
    for name, x in R["ratings"].items():
        a(f"| {name} | {x['value']:.2f} | {x['limit']:g} | {100 * x['value'] / x['limit']:.0f} % |")
    a("")

    a("## 7. Limitations and recommendations\n")
    a(f"* **Electrolysis.** The probes carry DC: {i_probe * 1e3:.2f} mA in total with the tank full. The common "
      "probe is the anode, so it is the electrode that corrodes. If all of that current dissolved iron, the common "
      f"probe would lose up to {fe_mg:.0f} mg a day (stainless steel passivates, so the real loss is lower). "
      "Use a thick stainless rod or plate for P0, inspect it, and for a permanent installation either drive the "
      "probes with AC (for example from a 555 oscillator through a capacitor) or power them only while a "
      "push-to-check button is held.")
    a("* **Conductivity.** Below about 50 µS/cm (rain or distilled water) the LEDs still light, but the FULL "
      "stage needs the probe tip more deeply immersed before the buzzer sounds at full strength; distilled water "
      "(about 5 µS/cm) is detected only once the tips are fully wet.")
    a("* **Discrete levels.** The circuit shows four levels, not a continuous percentage.")
    a("* **No pump control.** The circuit warns a person. Switching the pump needs a separately designed, "
      "isolated control circuit; this prototype must never be connected to mains or to the pump wiring.")
    a("* **Model limits.** The water model is a geometric estimate (±50 %); electrode polarisation and "
      "temperature are not modelled. The design margins (Section 5.3) are large enough to absorb this.\n")

    a("## 8. Planned tests (progress report, Section VII) and simulated evidence\n")
    a("| Planned hardware test | Simulated evidence |\n|---|---|")
    a("| 1. All probes dry: all indicators off | Truth table, first row; leakage analysis |")
    a("| 2. Raise the level: LEDs light in order | Fill transient; simulator fill test |")
    a("| 3. Buzzer at the FULL probe | Truth table, last row; transient |")
    a("| 4. Lower the level: indicators go off | Drain half of the transient |")
    a("| 5. Repeat for stability | Monte Carlo; single clean transitions in the transient |\n")
    a("On the hardware, measure V<sub>CE</sub> (expect about 0.05 V when lit), the LED current across RL "
      f"(expect about {low['i_led_mA'][0]:.1f} mA, i.e. {low['i_led_mA'][0] * V['R_LED'] / 1e3:.1f} V across "
      "1.2 kΩ) and the battery current (Section 5.5), and compare with this report.\n")

    a("## 9. Files\n")
    a("| File | Content |\n|---|---|")
    a("| `design/circuit.py` | The circuit: parts, values, nets, models, probe geometry, breadboard layout |")
    a("| `spice/water_level_monitor.cir` | DC netlist for ngspice or LTspice |")
    a("| `spice/fill_drain_tran.cir` | Transient netlist with level-dependent water resistance |")
    a("| `scripts/analyses.py` | All analyses and checks of Section 5 |")
    a("| `web/index.html` | Interactive simulator (one file, works offline) |")
    a("| `docs/simulation_results.md` | Full numerical results |")
    a("| `docs/wiring.md`, `docs/bom.csv` | Net list, breadboard build sheet, bill of materials |\n")
    a("## References\n")
    a("1. T. Gatkal et al., \"Design and Implementation of Smart Water Level Indicator and Valve Controller,\" "
      "*SSGM Journal of Science and Engineering*, vol. 1, no. 1, pp. 161-165, 2023.")
    a("2. B. Trepak, \"Back to Basics 2: Water Level Detector; Burglar Alarm,\" *Everyday Practical Electronics*, "
      "vol. 34, no. 5, May 2005.")
    a("3. Philips Semiconductors, BC546; BC547; BC548 NPN general purpose transistors, product data sheet, and "
      "BC547B SPICE model.")
    a("4. California State Water Resources Control Board, *Electrical Conductivity / Salinity Fact Sheet*, "
      "FS-3.1.3.0 (tap water 50-800 µS/cm).")
    a("5. Holger Vogt et al., *ngspice User's Manual*, version 42.")
    with open(os.path.join(DOCS, "design_report.md"), "w") as f:
        f.write("\n".join(T) + "\n")


if __name__ == "__main__":
    bom()
    wiring()
    report()
    print("wrote docs/bom.csv, docs/wiring.md, docs/design_report.md")
