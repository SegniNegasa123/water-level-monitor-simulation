# Water-Level Monitor: interactive circuit simulation

**Live simulator: <https://segninegasa123.github.io/water-level-monitor-simulation/>**

Electronics project, Department of Electrical Engineering, Shaggar Institute of Technology, Group 8, 2026.
A four-level conductive-probe water-level indicator for storage tanks: four BC547B transistor switches,
four LEDs and an active buzzer on a 9 V battery, with no microcontroller. The circuit is designed and verified
in ngspice, and the same equations run live in a 3D browser simulation.

![3D simulator](docs/figures/simulator_3d.png)

## The simulator

Open the live link, or open `web/index.html` from this repository in any browser (one file, works offline).
The page shows one section at a time; switch with the bar at the top or the keys 1 to 5.

| Section | What it shows |
|---|---|
| **Simulator** | 3D bench: acrylic tank, probes, inlet pump, outlet valve, the indicator board and the battery. Drag the tank to set the water level, orbit and zoom the camera, click any part for live readings. Controls for pump flow, valve, water type, battery voltage and two faults; indicator panel, operating point and a level recorder. |
| **Circuit** | Live schematic with animated current flow, node voltages on hover, transistor operating points and probe resistances. |
| **Breadboard** | Verified layout on an 830-point breadboard with the probe harness, build steps and bill of materials. |
| **Analysis** | SPICE results: truth table for three kinds of water, fill and drain transient, margins, Monte Carlo, component ratings, resistor selection and all 21 checks. |
| **Design** | How the circuit works, the design decisions, water as a circuit element, limitations and the project documents. |

Space pauses the simulation, R resets it.

![Live schematic](docs/figures/simulator_schematic.png)

## Results

21 / 21 SPICE checks pass: the truth table for rain, tap and borehole water; fill and drain switching within
0.4 mm of each probe; 5,000 / 5,000 Monte Carlo cases; every part within its rating; no false indication from a
1 MΩ moisture film; correct down to a 5.5 V battery. The browser engine matches ngspice to within 0.1 mV.

| Part | Value | Why |
|---|---|---|
| RB1-RB4 | 22 kΩ | Detects water from about 53 µS/cm; half the probe current (corrosion) of 10 kΩ |
| RPD1-RPD4 | 47 kΩ | Rejects a 1 MΩ moisture film (100 kΩ would give a false LOW) |
| RL1-RL4 | 1.2 kΩ | 4.8 to 5.8 mA per LED |
| Q1-Q4 | BC547B | Saturated with forced gain below 20 |
| BZ1 | 9 V active buzzer | Driven by Q4 together with the blue LED |

Full details: [design and simulation report](docs/design_report.md), [simulation results](docs/simulation_results.md),
[wiring and build sheet](docs/wiring.md), [bill of materials](docs/bom.csv).

## Repository

| Path | Content |
|---|---|
| `design/circuit.py` | Single source of truth: parts, values, nets, device models, probe geometry, breadboard layout, design-rule check |
| `spice/` | ngspice / LTspice netlists (DC and fill-drain transient) |
| `scripts/analyses.py` | Truth table, ratings, transfer curve, transient, design space, leakage, battery, Monte Carlo |
| `web/src/engine.js` | Newton-Raphson circuit solver with the Gummel-Poon BJT and diode models |
| `web/src/scene3d.js` | 3D bench scene (three.js) |
| `web/src/app.js`, `index.html`, `style.css` | Simulator interface |
| `web/index.html` | Built single-file simulator (the page that is published) |
| `tests/` | Engine against ngspice (288 operating points); simulator in headless Chromium |
| `docs/` | Report, results, wiring, BOM, figures |

## Build and verify

Requirements: Python 3 with numpy and matplotlib, ngspice, Node.js with npm. Playwright with Chromium is optional
(browser test).

```bash
npm ci
```

```bash
./run_all.sh
```

This regenerates the netlists, runs every analysis and check, compares the browser engine with ngspice, builds
`web/index.html`, tests it in a headless browser and regenerates the documents.

## Publishing

The live page is served by GitHub Pages from the `gh-pages` branch, which holds the built `web/index.html` as
`index.html`. To update it after a change:

```bash
scripts/publish.sh
```
