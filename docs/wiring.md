# Wiring and breadboard build sheet

Generated from `design/circuit.py`; the breadboard layout passes the design-rule check (every net on exactly one breadboard node, no shorts, no hole used twice).

## Net list

| Net | Connections |
|---|---|
| GND | BT1.-, RPD1.2, Q1.E, RPD2.2, Q2.E, RPD3.2, Q3.E, RPD4.2, Q4.E |
| VCC | BT1.+, P0.1, RL1.1, RL2.1, RL3.1, RL4.1, BZ1.+ |
| A1 | RL1.2, D1.A |
| A2 | RL2.2, D2.A |
| A3 | RL3.2, D3.A |
| A4 | RL4.2, D4.A |
| B1 | RB1.2, RPD1.1, Q1.B |
| B2 | RB2.2, RPD2.1, Q2.B |
| B3 | RB3.2, RPD3.1, Q3.B |
| B4 | RB4.2, RPD4.1, Q4.B |
| C1 | Q1.C, D1.K |
| C2 | Q2.C, D2.K |
| C3 | Q3.C, D3.K |
| C4 | Q4.C, D4.K, BZ1.- |
| P1 | P1.1, RB1.1 |
| P2 | P2.1, RB2.1 |
| P3 | P3.1, RB3.1 |
| P4 | P4.1, RB4.1 |

## Breadboard (830 tie points)

Columns 1 to 63; rows a-e and f-j are the two banks (each five-hole column strip is one node). Rails: T+ and T- along the top, B+ and B- along the bottom. BC547: flat face toward you, legs C, B, E from left to right.

![Breadboard](figures/simulator_breadboard.png)

### Components

| Part | Lead | Hole |
|---|---|---|
| BT1 | + | rail T+, column 2 (battery snap) |
| BT1 | - | rail T-, column 2 (battery snap) |
| BZ1 | + | g 53 |
| BZ1 | - | g 50 |
| D1 | A | g 9 |
| D1 | K | g 8 |
| D2 | A | g 22 |
| D2 | K | g 21 |
| D3 | A | g 35 |
| D3 | K | g 34 |
| D4 | A | g 48 |
| D4 | K | g 47 |
| P0 | 1 | rail T+, column 4 (probe lead from the tank) |
| P1 | 1 | a 5 (probe lead from the tank) |
| P2 | 1 | a 18 (probe lead from the tank) |
| P3 | 1 | a 31 (probe lead from the tank) |
| P4 | 1 | a 44 (probe lead from the tank) |
| Q1 | B | c 9 |
| Q1 | C | c 8 |
| Q1 | E | c 10 |
| Q2 | B | c 22 |
| Q2 | C | c 21 |
| Q2 | E | c 23 |
| Q3 | B | c 35 |
| Q3 | C | c 34 |
| Q3 | E | c 36 |
| Q4 | B | c 48 |
| Q4 | C | c 47 |
| Q4 | E | c 49 |
| RB1 | 1 | d 5 |
| RB1 | 2 | d 9 |
| RB2 | 1 | d 18 |
| RB2 | 2 | d 22 |
| RB3 | 1 | d 31 |
| RB3 | 2 | d 35 |
| RB4 | 1 | d 44 |
| RB4 | 2 | d 48 |
| RL1 | 1 | rail B+, column 9 |
| RL1 | 2 | j 9 |
| RL2 | 1 | rail B+, column 22 |
| RL2 | 2 | j 22 |
| RL3 | 1 | rail B+, column 35 |
| RL3 | 2 | j 35 |
| RL4 | 1 | rail B+, column 48 |
| RL4 | 2 | j 48 |
| RPD1 | 1 | b 9 |
| RPD1 | 2 | rail T-, column 9 |
| RPD2 | 1 | b 22 |
| RPD2 | 2 | rail T-, column 22 |
| RPD3 | 1 | b 35 |
| RPD3 | 2 | rail T-, column 35 |
| RPD4 | 1 | b 48 |
| RPD4 | 2 | rail T-, column 48 |

### Jumper wires

| Wire | From | To | Colour |
|---|---|---|---|
| W_E1 | a 10 | T- 10 | black |
| W_C1 | e 8 | f 8 | white |
| W_E2 | a 23 | T- 23 | black |
| W_C2 | e 21 | f 21 | white |
| W_E3 | a 36 | T- 36 | black |
| W_C3 | e 34 | f 34 | white |
| W_E4 | a 49 | T- 50 | black |
| W_C4 | e 47 | f 47 | white |
| W_BZC | i 47 | i 50 | white |
| W_BZ | j 53 | B+ 53 | red |
| W_RAILP | T+ 62 | B+ 62 | red |
| W_RAILN | T- 60 | B- 60 | black |

### Probes

| Probe | Bare part | Height above the floor |
|---|---|---|
| P0 COM | 40 mm along the floor | 5 mm |
| P1 LOW | 10 mm tip | tip at 40 mm |
| P2 MEDIUM | 10 mm tip | tip at 90 mm |
| P3 HIGH | 10 mm tip | tip at 140 mm |
| P4 FULL | 10 mm tip | tip at 180 mm |
