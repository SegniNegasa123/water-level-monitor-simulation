#!/usr/bin/env python3
"""
Water-level monitor: single source of truth.

Every model in this repository is generated from the data in this file:
the SPICE netlists, the browser simulator, the bill of materials and the
breadboard build sheet. Running the file performs a design-rule check
(netlist and breadboard) and writes build/circuit.json.

Circuit (per level stage i = 1..4, LOW, MEDIUM, HIGH, FULL):

    VCC ── RS ── water(COM→Pi) ── Pi ── RBi ── Bi ──┐ Qi 2N3904
                                               RPDi │ (emitter to GND)
                                                GND │
    VCC ── RLi ── Ai ──|>|── Ci (collector)         │
    (stage 4 only) VCC ── BZ1 ── C4

The common probe (P0) is wired to VCC through RS. When water reaches a level probe it
conducts base current through RBi and the transistor sinks the LED current.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# ---------------------------------------------------------------------------
# Physical constants and simulation conditions
# ---------------------------------------------------------------------------
TEMP_C = 27.0
K_B, Q_E = 1.380649e-23, 1.602176634e-19
VT = K_B * (TEMP_C + 273.15) / Q_E          # thermal voltage, 25.865 mV
GMIN = 1e-12                                 # SPICE default junction shunt

# ---------------------------------------------------------------------------
# Component values of the built prototype (read from the resistor colour bands)
# ---------------------------------------------------------------------------
STAGES = [
    # id, name,     LED colour, LED part,           probe tip height (mm)
    (1, "LOW",    "green",  "LED 5 mm green",  40.0),
    (2, "MEDIUM", "green",  "LED 5 mm green" , 90.0),
    (3, "HIGH",   "blue",   "LED 5 mm blue",   140.0),
    (4, "FULL",   "green",  "LED 5 mm green",  180.0),
]

VALUES = {
    "V_BAT": 9.0,         # supply voltage (V)
    "R_BAT": 1.5,         # supply internal resistance (ohm)
    "R_B": 10e3,          # base resistor (ohm)
    "R_PD": 100e3,        # base pull-down (ohm)
    "R_LED": 330.0,       # LED series resistor (ohm)
    "R_COM": 330.0,       # series resistor from +9 V to the common probe (ohm)
    "R_BZ": 390.0,        # active buzzer, equivalent load at 9 V (~23 mA)
}

# Gummel-Poon DC parameters of the 2N3904 (standard SPICE model card).
# Charge-storage parameters are irrelevant for the quasi-static analysis.
BJT_MODEL = {
    "name": "2N3904",
    "IS": 6.734e-15, "NF": 1.0, "ISE": 6.734e-15, "NE": 1.259,
    "BF": 416.4, "IKF": 0.06678, "VAF": 74.03,
    "NR": 1.0, "ISC": 1e-30, "NC": 2.0, "BR": 0.7371,
    "IKR": 1e6, "VAR": 1e6,
    "RB": 10.0, "RE": 1e-3, "RC": 1.0,
}

# LED diode models: fitted to a forward voltage at 5 mA (typical datasheet
# values for 5 mm indicator LEDs) with an emission coefficient N and series
# resistance RS.  IS follows from  Vf = N*VT*ln(I/IS) + I*RS.
LED_FIT = {
    #          Vf@5mA   N     RS
    "red":    (1.95,  2.2,  4.0),
    "yellow": (2.05,  2.3,  4.0),
    "green":  (2.15,  2.5,  5.0),
    "blue":   (3.05,  3.2,  8.0),
}


def led_model(colour):
    vf, n, rs = LED_FIT[colour]
    i = 5e-3
    is_ = i / math.exp((vf - i * rs) / (n * VT))
    return {"name": "LED_" + colour.upper(), "IS": is_, "N": n, "RS": rs}


LED_MODELS = {c: led_model(c) for c in LED_FIT}

# ---------------------------------------------------------------------------
# Tank, probes and water
# ---------------------------------------------------------------------------
TANK = {
    "height_mm": 200.0,        # demonstration container, inner height
    "diameter_mm": 120.0,      # inner diameter
    "overflow_mm": 195.0,      # rim
}

PROBE = {
    "wire_radius_mm": 0.5,     # 1.0 mm stainless-steel wire
    "exposed_mm": 10.0,        # bare tip length of a level probe
    "common_len_mm": 40.0,     # bare length of the common probe, laid on the floor
    "common_h_mm": 5.0,        # height of the common probe above the floor
}

WATER_PRESETS = [
    # label, conductivity (uS/cm at 25 C)
    ("Distilled", 5.0),
    ("Rain", 40.0),
    ("Tap", 300.0),
    ("Borehole", 900.0),
]
SIGMA_DEFAULT = 300.0          # uS/cm
R_LEAK_DRY = 1e9               # clean, dry probe holder (ohm)
R_LEAK_FILM = 1e6              # condensation film on the lid (fault case)


def spreading_resistance(sigma_uS_cm, wet_len_mm, radius_mm):
    """Spreading resistance (ohm) of a partly immersed wire electrode.

    A cylinder of radius a immersed over a length L in a large bath:
        R = ln(2L/a) / (2*pi*sigma*L)
    The tip end adds an effective length of 2a, so a probe that only touches
    the surface still has a finite (large) resistance.
    """
    sigma = sigma_uS_cm * 1e-4                      # uS/cm -> S/m
    a = radius_mm * 1e-3
    l_eff = wet_len_mm * 1e-3 + 2 * a
    return math.log(2 * l_eff / a) / (2 * math.pi * sigma * l_eff)


def probe_resistance(level_mm, tip_mm, sigma_uS_cm, foul_ohm=0.0,
                     leak_ohm=R_LEAK_DRY):
    """Resistance between the common probe and one level probe (ohm)."""
    g = 1.0 / leak_ohm
    if level_mm >= tip_mm and sigma_uS_cm > 0:
        wet = min(level_mm - tip_mm, PROBE["exposed_mm"])
        com_wet = PROBE["common_len_mm"]
        r = (spreading_resistance(sigma_uS_cm, wet, PROBE["wire_radius_mm"])
             + spreading_resistance(sigma_uS_cm, com_wet, PROBE["wire_radius_mm"])
             + foul_ohm)
        g += 1.0 / r
    return 1.0 / g


# ---------------------------------------------------------------------------
# Netlist (component pins -> nets)
# ---------------------------------------------------------------------------
def components():
    v = VALUES
    parts = [
        {"ref": "BT1", "type": "battery", "value": "9 V DC supply",
         "pins": {"+": "VCC", "-": "GND"}, "emf": v["V_BAT"], "rint": v["R_BAT"]},
        {"ref": "P0", "type": "probe", "value": "COM probe",
         "pins": {"1": "COM"}},
        {"ref": "RS", "type": "resistor", "value": v["R_COM"],
         "pins": {"1": "VCC", "2": "COM"}},
    ]
    for i, name, colour, part, tip in STAGES:
        parts += [
            {"ref": f"P{i}", "type": "probe", "value": f"{name} probe",
             "pins": {"1": f"P{i}"}, "tip_mm": tip, "stage": i},
            {"ref": f"RB{i}", "type": "resistor", "value": v["R_B"],
             "pins": {"1": f"P{i}", "2": f"B{i}"}},
            {"ref": f"RPD{i}", "type": "resistor", "value": v["R_PD"],
             "pins": {"1": f"B{i}", "2": "GND"}},
            {"ref": f"Q{i}", "type": "npn", "value": BJT_MODEL["name"],
             "pins": {"C": f"C{i}", "B": f"B{i}", "E": "GND"}},
            {"ref": f"RL{i}", "type": "resistor", "value": v["R_LED"],
             "pins": {"1": "VCC", "2": f"A{i}"}},
            {"ref": f"D{i}", "type": "led", "value": part, "colour": colour,
             "pins": {"A": f"A{i}", "K": f"C{i}"}},
        ]
    parts.append({"ref": "BZ1", "type": "buzzer", "value": "Active buzzer 9 V",
                  "pins": {"+": "VCC", "-": "C4"}, "r_eq": v["R_BZ"]})
    return parts


def nets(parts):
    out = {}
    for p in parts:
        for pin, net in p["pins"].items():
            out.setdefault(net, []).append(f"{p['ref']}.{pin}")
    return out


# ---------------------------------------------------------------------------
# Breadboard layout (830 tie-point board, 63 columns)
#   rows a-e (top bank) and f-j (bottom bank): each 5-hole column strip is one node
#   rails: T+ (outer top), T- (inner top), B+ (inner bottom), B- (outer bottom)
#   rail holes come in groups of five: column c has a rail hole if (c-2)%6 < 5
# 2N3904 (TO-92) seen from the flat face, legs down: E B C from left to right.
# ---------------------------------------------------------------------------
BB_COLS = 63
RAILS = ("T+", "T-", "B+", "B-")


def rail_ok(col):
    return 2 <= col <= 62 and (col - 2) % 6 < 5


def rail_col(col):
    """Nearest valid rail hole to a column."""
    for d in (0, -1, 1, -2, 2):
        if rail_ok(col + d):
            return col + d
    raise ValueError(col)


def breadboard_layout():
    """Placement: each lead goes into one hole (col, row) or (rail, col)."""
    place, wires = [], []

    def lead(ref, pin, row, col):
        return {"ref": ref, "pin": pin, "row": row, "col": col}

    for i, name, colour, part, tip in STAGES:
        x = 22 + 8 * (i - 1)             # stages grouped as on the prototype
        place += [
            lead(f"Q{i}", "E", "c", x), lead(f"Q{i}", "B", "c", x + 1),
            lead(f"Q{i}", "C", "c", x + 2),
            lead(f"RB{i}", "1", "d", x - 3), lead(f"RB{i}", "2", "d", x + 1),
            lead(f"RPD{i}", "1", "b", x + 1), lead(f"RPD{i}", "2", "T-", rail_col(x + 1)),
            lead(f"D{i}", "K", "g", x + 2), lead(f"D{i}", "A", "g", x + 3),
            lead(f"RL{i}", "2", "j", x + 3), lead(f"RL{i}", "1", "B+", rail_col(x + 3)),
            lead(f"P{i}", "1", "a", x - 3),        # probe lead from the tank
        ]
        wires += [
            {"id": f"W_E{i}", "from": ("a", x), "to": ("T-", rail_col(x - 1)), "colour": "green"},
            {"id": f"W_C{i}", "from": ("e", x + 2), "to": ("f", x + 2), "colour": "white"},
        ]
        if i == 4:
            # 12 mm buzzer (7.6 mm pin pitch) beside the LED: collector strip extended by a jumper
            place += [lead("BZ1", "-", "g", x + 5), lead("BZ1", "+", "g", x + 8)]
            wires += [
                {"id": "W_BZC", "from": ("i", x + 2), "to": ("i", x + 5), "colour": "blue"},
                {"id": "W_BZ", "from": ("j", x + 8), "to": ("B+", rail_col(x + 8)), "colour": "red"},
            ]
    place += [
        lead("BT1", "+", "T+", 2), lead("BT1", "-", "T-", 2),
        lead("RS", "1", "c", 56), lead("RS", "2", "c", 59),
        lead("P0", "1", "a", 59),
    ]
    wires += [
        {"id": "W_RS", "from": ("a", 56), "to": ("T+", 56), "colour": "red"},
        {"id": "W_RAILP", "from": ("T+", 62), "to": ("B+", 62), "colour": "red"},
        {"id": "W_RAILN", "from": ("T-", 60), "to": ("B-", 60), "colour": "black"},
    ]
    return place, wires


def bb_node(row, col):
    if row in RAILS:
        return row
    bank = "top" if row in "abcde" else "bot"
    return f"{bank}{col}"


def drc():
    """Design-rule check of the netlist and of the breadboard layout."""
    errors = []
    parts = components()
    n = nets(parts)
    refs = [p["ref"] for p in parts]
    if len(set(refs)) != len(refs):
        errors.append("duplicate reference designators")
    for net, pins in n.items():
        if len(pins) < 2:
            errors.append(f"net {net} has a single connection: {pins}")

    place, wires = breadboard_layout()
    holes = {}
    for p in place:
        key = (p["row"], p["col"])
        if p["row"] in RAILS and not rail_ok(p["col"]):
            errors.append(f"{p['ref']}.{p['pin']}: no rail hole at column {p['col']}")
        if not 1 <= p["col"] <= BB_COLS:
            errors.append(f"{p['ref']}.{p['pin']}: column {p['col']} off the board")
        holes.setdefault(key, []).append(f"{p['ref']}.{p['pin']}")
    for w in wires:
        for end in ("from", "to"):
            row, col = w[end]
            if row in RAILS and not rail_ok(col):
                errors.append(f"{w['id']}: no rail hole at column {col}")
            holes.setdefault((row, col), []).append(w["id"])
    for key, used in holes.items():
        if len(used) > 1:
            errors.append(f"hole {key} used twice: {used}")

    # union-find over breadboard nodes joined by jumper wires
    parent = {}

    def find(a):
        parent.setdefault(a, a)
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for w in wires:
        parent[find(bb_node(*w["from"]))] = find(bb_node(*w["to"]))

    pin_net = {f"{p['ref']}.{pin}": net for p in parts for pin, net in p["pins"].items()}
    node_of_net = {}
    placed = set()
    for p in place:
        name = f"{p['ref']}.{p['pin']}"
        placed.add(name)
        node = find(bb_node(p["row"], p["col"]))
        net = pin_net.get(name)
        if net is None:
            errors.append(f"placed lead {name} is not in the netlist")
            continue
        node_of_net.setdefault(net, set()).add(node)
    for net, nodes in node_of_net.items():
        if len(nodes) != 1:
            errors.append(f"net {net} is split across breadboard nodes {sorted(nodes)}")
    seen = {}
    for net, nodes in node_of_net.items():
        for node in nodes:
            if node in seen and seen[node] != net:
                errors.append(f"nets {seen[node]} and {net} are shorted on node {node}")
            seen[node] = net
    missing = sorted(set(pin_net) - placed)
    if missing:
        errors.append(f"leads not placed on the breadboard: {missing}")
    return errors, n


def breadboard_nets():
    """Net carried by every used breadboard node (strip or rail)."""
    parts = components()
    place, wires = breadboard_layout()
    parent = {}

    def find(a):
        parent.setdefault(a, a)
        while parent[a] != a:
            a = parent[a]
        return a

    for w in wires:
        parent[find(bb_node(*w["from"]))] = find(bb_node(*w["to"]))
    pin_net = {f"{p['ref']}.{pin}": net for p in parts for pin, net in p["pins"].items()}
    root_net = {find(bb_node(p["row"], p["col"])): pin_net[f"{p['ref']}.{p['pin']}"] for p in place}
    nodes = {bb_node(p["row"], p["col"]) for p in place}
    for w in wires:
        nodes |= {bb_node(*w["from"]), bb_node(*w["to"])}
    return {n: root_net.get(find(n)) for n in sorted(nodes) if root_net.get(find(n))}


def export():
    parts = components()
    place, wires = breadboard_layout()
    data = {
        "temp_c": TEMP_C, "vt": VT, "gmin": GMIN,
        "values": VALUES, "stages": [
            {"id": i, "name": nm, "colour": c, "part": pt, "tip_mm": tip}
            for i, nm, c, pt, tip in STAGES],
        "bjt": BJT_MODEL, "leds": LED_MODELS,
        "tank": TANK, "probe": PROBE,
        "water_presets": [{"label": l, "sigma": s} for l, s in WATER_PRESETS],
        "sigma_default": SIGMA_DEFAULT,
        "r_leak_dry": R_LEAK_DRY, "r_leak_film": R_LEAK_FILM,
        "parts": parts, "nets": nets(parts),
        "breadboard": {"cols": BB_COLS, "leads": place,
                       "wires": [dict(w, **{"from": list(w["from"]), "to": list(w["to"])})
                                 for w in wires],
                       "nets": breadboard_nets()},
    }
    os.makedirs(os.path.join(ROOT, "build"), exist_ok=True)
    path = os.path.join(ROOT, "build", "circuit.json")
    with open(path, "w") as f:
        json.dump(data, f, indent=1)
    return path


if __name__ == "__main__":
    errs, n = drc()
    print(f"netlist: {len(components())} parts, {len(n)} nets")
    print(f"breadboard: {len(breadboard_layout()[0])} leads, {len(breadboard_layout()[1])} jumpers")
    if errs:
        print("DRC FAILED")
        for e in errs:
            print("  " + e)
        sys.exit(1)
    print("DRC: 0 errors (netlist and breadboard agree)")
    print("wrote", os.path.relpath(export(), ROOT))
