# Water-Level Monitoring System

**Live simulator: <https://segninegasa123.github.io/water-level-monitor-simulation/>**

Department of Electrical Engineering, Shaggar Institute of Technology, Group 8, 2026.

Four-level water indicator using 2N3904 transistor switches, four green LEDs, active buzzer, and 9V battery.
No microcontroller required. 3D visualization with live circuit simulation.

![3D simulator](docs/figures/simulator_3d.png)

## Simulator

Open the live link or `web/index.html` in any browser (works offline).

| Tab | Content |
|---|---|
| **Simulator** | 3D tank visualization with water level control, circuit operating points, and indicator panel. Drag to set level, click for readings. |
| **Circuit** | Live schematic with component values and node voltages. |
| **Breadboard** | 830-point layout with wiring guide and bill of materials. |
| **Design** | Circuit operation and component specifications. |

Space = pause, R = reset

## Specifications

| Component | Value | Purpose |
|---|---|---|
| Q1-Q4 | 2N3904 | Transistor switch (each stage) |
| RB1-RB4 | 47 kΩ | Base current limiting |
| RPD1-RPD4 | 100 kΩ | Pull-down to ground |
| RL1-RL4 | 1.2 kΩ | LED current limiting (~5.8mA per LED) |
| LED1-LED4 | Green 5mm | Level indicators |
| BZ1 | 9V Buzzer | Full-level alarm |
| Battery | 9V PP3 | Power supply |

**Operating Range:** 9V down to 6V  
**LED Current:** 5-6 mA per stage  
**Response Time:** <50ms  
**Water Conductivity:** 300+ µS/cm (tap water)

Full details: [design and simulation report](docs/design_report.md), [simulation results](docs/simulation_results.md),
[wiring and build sheet](docs/wiring.md), [bill of materials](docs/bom.csv).

## Project Files

| Path | Content |
|---|---|
| `design/circuit.py` | Circuit design and component values |
| `web/src/engine.js` | Circuit solver |
| `web/src/scene3d.js` | 3D visualization |
| `web/index.html` | Live simulator |
| `docs/` | Documentation and schematics |

## Build

```bash
npm ci
./run_all.sh
```

Builds simulator and runs verification checks.

## Publish

```bash
scripts/publish.sh
```

Updates live page via GitHub Pages.
