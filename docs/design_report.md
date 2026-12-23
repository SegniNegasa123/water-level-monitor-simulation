# Electronic Water-Level Monitoring System for SIT Water Storage Tanks
## Circuit design and simulation report

Department of Electrical Engineering, Group 8, Shaggar Institute of Technology, 2026  
Tarik Sisay, Yemsrach Mihret, Girma Damoz, Segni Seyoum, Kenenisa Tamene

This report completes the design and simulation stages that the progress report of 6 December 2026 left pending (Sections III to VII). Every number in it is produced by the scripts in this repository from one circuit description, `design/circuit.py`, and can be reproduced with `./run_all.sh`.

---

## 1. Summary

A four-level conductive-probe indicator built from four BC547B transistor switches, four LEDs and an active buzzer, powered by a 9 V battery. No microcontroller is used. The circuit was simulated in ngspice with the manufacturer's Gummel-Poon transistor model and fitted LED models, and an interactive simulator (`web/index.html`) solves the same equations live in the browser.

| Verification | Result |
|---|---|
| Functional truth table (report Section IV), rain, tap and borehole water | 15 / 15 conditions correct |
| Fill and drain transient | each stage switches within 0.4 mm of its probe tip, once each way |
| Monte Carlo: 1000 boards (tolerances, hFE 200-450, battery 6.5-9.6 V, water 60-900 µS/cm) | 5000 / 5000 cases correct |
| Component ratings at the worst case | all within rating; highest is the buzzer at 24.1 of 30 mA |
| Condensation film (1 MΩ) on dry probes | no false indication |
| Minimum battery voltage | 5.5 V (a PP3 is exhausted at 5.4 V) |
| Browser engine against ngspice | 4,896 node voltages, worst error 93 µV; branch currents within 0.03 % |
| Automated checks | 21 / 21 pass |

## 2. Requirements

From the progress report, Section III-A:

1. Detect four discrete levels: low, medium, high and full.
2. Show each detected level on its own LED.
3. Sound an audible warning when the FULL probe is reached.
4. Run from an isolated low-voltage battery.
5. Use inexpensive, readily available parts and no microcontroller.

Added during design, so that they can be checked in simulation:

* An LED counts as ON above 2 mA and OFF below 10 µA; the buzzer counts as ON above 4 V.
* Correct indication for tap water and for water down to about 50 µS/cm (rain water) once the probe tip is wet.
* No false indication from a 1 MΩ moisture film across a dry probe.
* Every current within the component ratings with a fresh 9.6 V battery.

## 3. Circuit

![Live schematic](figures/simulator_schematic.png)

The common probe P0 lies on the floor of the tank and is wired to +9 V. Each level probe P1 to P4 hangs from the probe holder with a 10 mm bare tip at 40, 90, 140 and 180 mm. When water reaches a tip it closes a path from +9 V through the water and the base resistor RBn (22 kΩ) into the base of Qn. Qn saturates and sinks the current of its LED, limited by RLn (1.2 kΩ). RPDn (47 kΩ) holds the base at 0 V while the probe is dry. The FULL stage also drives the active buzzer BZ1, connected in parallel with LED D4 and RL4.

| Stage | Probe tip | LED | Transistor |
|---|---|---|---|
| LOW | 40 mm | D1 red | Q1 BC547B |
| MEDIUM | 90 mm | D2 yellow | Q2 BC547B |
| HIGH | 140 mm | D3 green | Q3 BC547B |
| FULL | 180 mm | D4 blue | Q4 BC547B + BZ1 |

## 4. Component selection

### 4.1 Water as a circuit element

The water between P0 and a level probe is modelled as the spreading resistance of each electrode into a large bath. For a wire of radius *a* wetted over a length *L*:

$$R = \frac{\ln(2L/a)}{2\pi\sigma L}$$

with the bare tip adding an effective length of 2*a*, so that a probe that only touches the surface still has a finite resistance. The path resistance is the sum for the level probe and the common probe. With 1 mm wire:

| Water | Conductivity (µS/cm) | Tip just touching | Tip fully wet (10 mm) |
|---|---|---|---|
| Distilled | 5 | 480.6 kΩ | 149.08 kΩ |
| Rain | 40 | 60.1 kΩ | 18.64 kΩ |
| Tap | 300 | 8.0 kΩ | 2.48 kΩ |
| Borehole | 900 | 2.7 kΩ | 0.83 kΩ |

Typical drinking water lies between about 50 and 800 µS/cm. Tap water (300 µS/cm) is the reference case.

### 4.2 LED resistor

With a saturated transistor (V<sub>CE</sub> about 0.05 V) and a red LED (V<sub>f</sub> about 1.95 V):

$$I_{LED} = \frac{9 - 1.95 - 0.05}{1200} = 5.83\ \text{mA}$$

ngspice gives 5.82 mA. The four LEDs run at 4.8 to 5.8 mA (the blue LED has the highest forward voltage), clearly lit and well below the usual 20 mA rating. The progress report's 1.2 kΩ estimate is kept.

### 4.3 Base resistor and pull-down

The progress report left R<sub>B</sub> between 10 and 47 kΩ and proposed a 100 kΩ pull-down. The simulation swept both:

| R<sub>B</sub> | R<sub>PD</sub> | Lowest conductivity detected at first touch (µS/cm) | Dry-probe leakage that makes an LED glow | Probe current, tap water |
|---|---|---|---|---|
| 10 kΩ | 47 kΩ | 43 | below 649 kΩ | 0.66 mA |
| 10 kΩ | 100 kΩ | 37 | below 1,433 kΩ | 0.66 mA |
| 10 kΩ | 220 kΩ | 37 | below 2,943 kΩ | 0.66 mA |
| 22 kΩ | 47 kΩ **selected** | 53 | below 649 kΩ | 0.34 mA |
| 22 kΩ | 100 kΩ | 46 | below 1,433 kΩ | 0.34 mA |
| 22 kΩ | 220 kΩ | 43 | below 2,943 kΩ | 0.34 mA |
| 47 kΩ | 47 kΩ | 101 | below 649 kΩ | 0.17 mA |
| 47 kΩ | 100 kΩ | 88 | below 1,334 kΩ | 0.17 mA |
| 47 kΩ | 220 kΩ | 76 | below 2,943 kΩ | 0.17 mA |

* **R<sub>B</sub> = 22 kΩ.** 10 kΩ detects slightly weaker water but doubles the DC current through the probes, which corrodes them (Section 7). 47 kΩ starves the FULL stage, whose transistor must carry the LED and the buzzer: it would need water above about 90 µS/cm. 22 kΩ works from about 53 µS/cm and keeps the probe current at 0.34 mA.
* **R<sub>PD</sub> = 47 kΩ (changed from 100 kΩ).** The pull-down sets how much leakage a dry probe can tolerate. With 100 kΩ a moisture film below about 1.4 MΩ makes the LED glow; the 1 MΩ film case of Section 6 would give a false LOW indication. 47 kΩ moves the limit to about 668 kΩ and costs only a few µS/cm of sensitivity.

Base current when a probe is wet in tap water: 321 µA by hand calculation, 339 µA through RB in ngspice. A BC547B needs about 20 µA for the 5.8 mA LED current, so the transistor is driven hard into saturation (forced gain below 20).

### 4.4 FULL stage and buzzer

Q4 carries the blue LED and the buzzer: 29.4 mA at worst case, under a third of the 100 mA rating. The buzzer is modelled as its rated load at 9 V (390 Ω, about 23 mA). It reaches 90 % of full current for probe resistances below 47 kΩ. Because the buzzer is in parallel with D4, the blue LED only lights once Q4 is well saturated (below 45 kΩ): a partly driven Q4 makes the buzzer sound weakly with D4 dark. This is visible in the transfer characteristic and in the fouled-probe case of the simulator.

## 5. Simulation results

### 5.1 Truth table (progress report, Section IV)

| Water condition | LOW | MEDIUM | HIGH | FULL | Buzzer | Battery current |
|---|---|---|---|---|---|---|
| Below LOW probe (20 mm) | OFF | OFF | OFF | OFF | OFF | 0.0 mA |
| LOW probe reached (60 mm) | ON (5.8 mA) | OFF | OFF | OFF | OFF | 6.2 mA |
| MEDIUM probe reached (110 mm) | ON (5.8 mA) | ON (5.7 mA) | OFF | OFF | OFF | 12.2 mA |
| HIGH probe reached (160 mm) | ON (5.8 mA) | ON (5.7 mA) | ON (5.6 mA) | OFF | OFF | 18.2 mA |
| FULL probe reached (190 mm) | ON (5.8 mA) | ON (5.7 mA) | ON (5.6 mA) | ON (4.8 mA) | ON | 45.8 mA |

The same five conditions were simulated with rain water (40 µS/cm) and borehole water (900 µS/cm), with the same result. This confirms the expected behaviour listed in the progress report.

### 5.2 Fill and drain cycle

![Fill and drain](figures/fill_drain_transient.png)

Transient simulation with the water level as a time-varying input: the tank fills to 192 mm in 120 s, holds for 20 s and drains. Each LED turns on as the water reaches its tip and off as it falls away, with no chatter; the buzzer sounds only while the FULL probe is wet.

| Stage | Probe tip | On at | Off at |
|---|---|---|---|
| LOW | 40 mm | 39.6 mm | 39.6 mm |
| MEDIUM | 90 mm | 89.6 mm | 89.6 mm |
| HIGH | 140 mm | 139.6 mm | 139.6 mm |
| FULL | 180 mm | 179.8 mm | 179.7 mm |

### 5.3 Sensitivity to the probe resistance

![Transfer characteristic](figures/transfer_characteristic.png)

The LED stages are fully on below 224 kΩ and dark above 750 kΩ; the buzzer stage needs less than 47 kΩ. Real water (shaded bands) gives a few kΩ, far inside the on region, and a dry probe is open, far inside the off region, so the indication does not depend on the exact conductivity.

### 5.4 Component tolerances (Monte Carlo)

![Monte Carlo](figures/monte_carlo.png)

1000 simulated boards, each with every resistor within ±5 %, each transistor's gain anywhere in the BC547B range (200 to 450), LED forward voltages spread by 50 mV (one sigma), a battery between 6.5 and 9.6 V with 1.5 to 8 Ω internal resistance, and water between 60 and 900 µS/cm. All 5000 cases give the correct indication; the dimmest LED that should be on still carries 2.57 mA and the weakest buzzer has 6.1 V.

### 5.5 Battery

![Battery](figures/battery_discharge.png)

| Tank state | Battery current | Life of a 550 mAh PP3 |
|---|---|---|
| Below LOW probe | 0.0 mA | no load (shelf life) |
| LOW probe reached | 6.2 mA | 89 h |
| MEDIUM probe reached | 12.2 mA | 45 h |
| HIGH probe reached | 18.2 mA | 30 h |
| FULL probe reached | 45.8 mA | 12 h |

The indication stays correct down to 5.5 V. With the tank above the LOW probe the LEDs drain a PP3 in days, so a permanent installation should use a mains adaptor with an isolating transformer (or a push-to-check switch, Section 7).

### 5.6 Moisture on the probe holder

![Leakage](figures/moisture_leakage.png)

A conductive film of condensation between the probes and the common wire acts as a resistor across a dry probe. With the selected 47 kΩ pull-down a 1 MΩ film leaves every LED off.

## 6. Ratings

Worst case: fresh battery at 9.6 V, borehole water, tank full.

| Quantity | Worst case | Rating | Use |
|---|---|---|---|
| LED current (mA) | 6.26 | 20 | 31 % |
| BC547 collector current (mA) | 29.39 | 100 | 29 % |
| BC547 dissipation (mW) | 3.97 | 500 | 1 % |
| Resistor dissipation (mW) | 46.99 | 250 | 19 % |
| Buzzer current (mA) | 24.10 | 30 | 80 % |
| Battery current (mA) | 49.46 | 100 | 49 % |
| Base current, probe shorted (mA) | 0.40 | 5 | 8 % |

## 7. Limitations and recommendations

* **Electrolysis.** The probes carry DC: 1.34 mA in total with the tank full. The common probe is the anode, so it is the electrode that corrodes. If all of that current dissolved iron, the common probe would lose up to 34 mg a day (stainless steel passivates, so the real loss is lower). Use a thick stainless rod or plate for P0, inspect it, and for a permanent installation either drive the probes with AC (for example from a 555 oscillator through a capacitor) or power them only while a push-to-check button is held.
* **Conductivity.** Below about 50 µS/cm (rain or distilled water) the LEDs still light, but the FULL stage needs the probe tip more deeply immersed before the buzzer sounds at full strength; distilled water (about 5 µS/cm) is detected only once the tips are fully wet.
* **Discrete levels.** The circuit shows four levels, not a continuous percentage.
* **No pump control.** The circuit warns a person. Switching the pump needs a separately designed, isolated control circuit; this prototype must never be connected to mains or to the pump wiring.
* **Model limits.** The water model is a geometric estimate (±50 %); electrode polarisation and temperature are not modelled. The design margins (Section 5.3) are large enough to absorb this.

## 8. Planned tests (progress report, Section VII) and simulated evidence

| Planned hardware test | Simulated evidence |
|---|---|
| 1. All probes dry: all indicators off | Truth table, first row; leakage analysis |
| 2. Raise the level: LEDs light in order | Fill transient; simulator fill test |
| 3. Buzzer at the FULL probe | Truth table, last row; transient |
| 4. Lower the level: indicators go off | Drain half of the transient |
| 5. Repeat for stability | Monte Carlo; single clean transitions in the transient |

On the hardware, measure V<sub>CE</sub> (expect about 0.05 V when lit), the LED current across RL (expect about 5.8 mA, i.e. 7.0 V across 1.2 kΩ) and the battery current (Section 5.5), and compare with this report.

## 9. Files

| File | Content |
|---|---|
| `design/circuit.py` | The circuit: parts, values, nets, models, probe geometry, breadboard layout |
| `spice/water_level_monitor.cir` | DC netlist for ngspice or LTspice |
| `spice/fill_drain_tran.cir` | Transient netlist with level-dependent water resistance |
| `scripts/analyses.py` | All analyses and checks of Section 5 |
| `web/index.html` | Interactive simulator (one file, works offline) |
| `docs/simulation_results.md` | Full numerical results |
| `docs/wiring.md`, `docs/bom.csv` | Net list, breadboard build sheet, bill of materials |

## References

1. T. Gatkal et al., "Design and Implementation of Smart Water Level Indicator and Valve Controller," *SSGM Journal of Science and Engineering*, vol. 1, no. 1, pp. 161-165, 2023.
2. B. Trepak, "Back to Basics 2: Water Level Detector; Burglar Alarm," *Everyday Practical Electronics*, vol. 34, no. 5, May 2005.
3. Philips Semiconductors, BC546; BC547; BC548 NPN general purpose transistors, product data sheet, and BC547B SPICE model.
4. California State Water Resources Control Board, *Electrical Conductivity / Salinity Fact Sheet*, FS-3.1.3.0 (tap water 50-800 µS/cm).
5. Holger Vogt et al., *ngspice User's Manual*, version 42.
