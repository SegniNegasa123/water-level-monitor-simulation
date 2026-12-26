# Water-Level Monitor

**Live simulator: <https://segninegasa123.github.io/water-level-monitor-simulation/>**

Four-level conductive-probe water-level indicator for storage tanks: four 2N3904 transistor switches, four LEDs
and an active buzzer, with no microcontroller. Electronics project, Department of Electrical Engineering,
Shaggar Institute of Technology, Group 8, 2026.

![3D simulator](docs/figures/simulator_3d.png)

Press **Fill** or **Drain**, or drag the water in the bottle. Three buttons open everything else:

| Button | What it shows |
|---|---|
| **Circuit** | Live schematic; hover a wire for its voltage |
| **Wiring** | Breadboard layout, hole by hole |
| **Readings** | Currents, voltages, water type and supply voltage |

The 3D model follows the prototype's parts and layout. Its bottle is 200 mm tall, taller than the cut bottle on our bench.

Open the live link, or open `web/index.html` in any browser (one file, works offline).

## Component values

| Part | Value |
|---|---|
| Q1-Q4 | 2N3904 (flat face toward you: E, B, C) |
| RB1-RB4 | 10 kΩ |
| RPD1-RPD4 | 100 kΩ |
| RL1-RL4 | 330 Ω |
| RS (common probe) | 330 Ω |
| D1, D2, D4 / D3 | green / blue |
| BZ1 | active buzzer |

## Results

All results are simulated in ngspice with a 9 V supply; they are not measurements on the prototype.

* 15 of 15 water conditions correct (rain, tap and borehole water at five levels)
* each stage switches within 0.4 mm of its probe tip
* 4,999 of 5,000 random tolerance cases correct
* 15 of 21 design checks met. The main limits: the LEDs run at about 20 mA, their usual maximum, and a 1 MΩ
  moisture film can make them glow. See the [design report](docs/design_report.md).

More: [simulation results](docs/simulation_results.md), [wiring](docs/wiring.md), [parts list](docs/bom.csv).

## Build

Requires Python 3 (numpy, matplotlib), ngspice and Node.js. Playwright with Chromium is optional.

```bash
npm ci
```

```bash
./run_all.sh
```

`design/circuit.py` is the single source for the netlists, simulator, 3D model, parts list and wiring sheet.
`model/device.py` builds the 3D model in Blender (`pip install bpy pillow`); run `model/export.sh light` after changing it.
`scripts/publish.sh` publishes `web/index.html` to GitHub Pages.
