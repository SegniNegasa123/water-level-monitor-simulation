# Electronic Water-Level Monitoring System for SIT Water Storage Tanks
## Design and simulation report

Department of Electrical Engineering, Group 8, Shaggar Institute of Technology, 2026  
Tarik Sisay, Yemsrach Mihret, Girma Damoz, Segni Seyoum, Kenenisa Tamene

The simulated circuit uses the component values of the breadboard prototype. **All numbers below are calculated or simulated in ngspice; none is a measurement on the hardware.** A 9 V supply and the probe heights of the simulated tank are assumed. Regenerate with `./run_all.sh`.

## 1. Circuit

![Schematic](figures/simulator_schematic.png)

The common probe P0 is fed from +9 V through RS (330 Ω). When water reaches a level probe, a small current flows through the water and RB (10 kΩ) into the base of a 2N3904, which switches on its LED through RL (330 Ω). RPD (100 kΩ) holds the transistor off while the probe is dry. The FULL stage also drives the active buzzer.

| Stage | Probe tip (simulated tank) | LED | Transistor |
|---|---|---|---|
| LOW | 40 mm | D1 green | Q1 |
| MEDIUM | 90 mm | D2 green | Q2 |
| HIGH | 140 mm | D3 blue | Q3 |
| FULL | 180 mm | D4 green | Q4 + BZ1 |

## 2. Calculation against simulation

Water path: spreading resistance of both electrodes, R = ln(2L/a) / (2πσL) each, 2.48 kΩ in tap water (300 µS/cm).

| Quantity (LOW stage, tap water) | Calculated | Simulated |
|---|---|---|
| LED current, (9 − 2.3 − 0.1) / 330 | 20.0 mA | 19.8 mA |
| Current into the base | 0.64 mA | 0.63 mA |

## 3. Results

| Water condition | LOW | MEDIUM | HIGH | FULL | Buzzer | Supply current |
|---|---|---|---|---|---|---|
| Below LOW probe (20 mm) | OFF | OFF | OFF | OFF | OFF | 0.0 mA |
| LOW probe reached (60 mm) | ON (19.8 mA) | OFF | OFF | OFF | OFF | 20.4 mA |
| MEDIUM probe reached (110 mm) | ON (19.7 mA) | ON (19.7 mA) | OFF | OFF | OFF | 40.6 mA |
| HIGH probe reached (160 mm) | ON (19.6 mA) | ON (19.6 mA) | ON (16.8 mA) | OFF | OFF | 57.8 mA |
| FULL probe reached (190 mm) | ON (19.4 mA) | ON (19.4 mA) | ON (16.6 mA) | ON (19.2 mA) | ON | 99.2 mA |

Rain (40 µS/cm) and borehole water (900 µS/cm) give the same indication: 15 of 15 conditions correct.

![Fill and drain](figures/fill_drain_transient.png)

Each stage switches once each way, within 0.4 mm of its probe tip.

![Monte Carlo](figures/monte_carlo.png)

Random tolerances: 4,999 of 5,000 cases correct (1,000 circuits at five levels, gain 100 to 450, supply 6.5 to 9.6 V, water 60 to 900 µS/cm).

## 4. Limits

15 of 21 design checks are met. Not met:

| Check | Simulated |
|---|---|
| LED current (mA): 21.16 <= 20 | 106 % of rating |
| Battery current (mA): 108.19 <= 100 | 108 % of rating |
| built R_B/R_PD detect water down to 60 uS/cm at first touch | 125.8 uS/cm |
| built R_B/R_PD ignore a 1 Mohm condensation film | glow only below 1241 kohm |
| 1 Mohm film on every dry probe: all LEDs off, buzzer silent | max LED 235.38 uA |
| Monte Carlo: every board shows the correct indication | 4999/5000 cases |

* **LED current.** 330 Ω runs the LEDs at about 20 mA, their usual maximum. 1 kΩ gives about 7 mA.
* **Moisture.** With a 100 kΩ pull-down an LED glows when leakage across a dry probe falls below 1.26 MΩ; 47 kΩ moves this to 0.63 MΩ.
* **Electrolysis.** The probes carry direct current, so the common probe corrodes.
* **No pump control.** The circuit warns a person. Never connect it to the mains or to the pump wiring.
* **Models.** The water model is a geometric estimate, and the buzzer is modelled as a 390 Ω load.

## References

1. T. Gatkal et al., "Design and Implementation of Smart Water Level Indicator and Valve Controller," *SSGM Journal of Science and Engineering*, vol. 1, no. 1, pp. 161-165, 2023.
2. B. Trepak, "Back to Basics 2: Water Level Detector; Burglar Alarm," *Everyday Practical Electronics*, vol. 34, no. 5, May 2005.
3. onsemi, *2N3903, 2N3904 General Purpose Transistors*, datasheet.
4. Holger Vogt et al., *ngspice User's Manual*, version 42.
