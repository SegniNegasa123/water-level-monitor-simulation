# Wiring and breadboard build sheet

Generated from `design/circuit.py`; the breadboard layout passes the design-rule check (every net on exactly one breadboard node, no shorts, no hole used twice). It is a tidy reference layout; the hole positions on the hand-built prototype differ, the connections are the same.

## Net list

| Net | Connections |
|---|---|
| GND | BT1.-, RPD1.2, Q1.E, RPD2.2, Q2.E, RPD3.2, Q3.E, RPD4.2, Q4.E |
| VCC | BT1.+, RS.1, RL1.1, RL2.1, RL3.1, RL4.1, BZ1.+ |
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
| COM | P0.1, RS.2 |
| P1 | P1.1, RB1.1 |
| P2 | P2.1, RB2.1 |
| P3 | P3.1, RB3.1 |
| P4 | P4.1, RB4.1 |

## Breadboard (830 tie points)

Columns 1 to 63; rows a-e and f-j are the two banks (each five-hole column strip is one node). Rails: T+ and T- along the top, B+ and B- along the bottom. 2N3904: flat face toward you, legs E, B, C from left to right.

![Breadboard](figures/simulator_breadboard.png)

### Components

| Part | Lead | Hole |
|---|---|---|
| BT1 | + | rail T+, column 2 (supply lead) |
| BT1 | - | rail T-, column 2 (supply lead) |
| BZ1 | + | g 54 |
| BZ1 | - | g 51 |
| D1 | A | g 25 |
| D1 | K | g 24 |
| D2 | A | g 33 |
| D2 | K | g 32 |
| D3 | A | g 41 |
| D3 | K | g 40 |
| D4 | A | g 49 |
| D4 | K | g 48 |
| P0 | 1 | a 59 (probe lead from the tank) |
| P1 | 1 | a 19 (probe lead from the tank) |
| P2 | 1 | a 27 (probe lead from the tank) |
| P3 | 1 | a 35 (probe lead from the tank) |
| P4 | 1 | a 43 (probe lead from the tank) |
| Q1 | B | c 23 |
| Q1 | C | c 24 |
| Q1 | E | c 22 |
| Q2 | B | c 31 |
| Q2 | C | c 32 |
| Q2 | E | c 30 |
| Q3 | B | c 39 |
| Q3 | C | c 40 |
| Q3 | E | c 38 |
| Q4 | B | c 47 |
| Q4 | C | c 48 |
| Q4 | E | c 46 |
| RB1 | 1 | d 19 |
| RB1 | 2 | d 23 |
| RB2 | 1 | d 27 |
| RB2 | 2 | d 31 |
| RB3 | 1 | d 35 |
| RB3 | 2 | d 39 |
| RB4 | 1 | d 43 |
| RB4 | 2 | d 47 |
| RL1 | 1 | rail B+, column 24 |
| RL1 | 2 | j 25 |
| RL2 | 1 | rail B+, column 33 |
| RL2 | 2 | j 33 |
| RL3 | 1 | rail B+, column 41 |
| RL3 | 2 | j 41 |
| RL4 | 1 | rail B+, column 48 |
| RL4 | 2 | j 49 |
| RPD1 | 1 | b 23 |
| RPD1 | 2 | rail T-, column 23 |
| RPD2 | 1 | b 31 |
| RPD2 | 2 | rail T-, column 30 |
| RPD3 | 1 | b 39 |
| RPD3 | 2 | rail T-, column 39 |
| RPD4 | 1 | b 47 |
| RPD4 | 2 | rail T-, column 47 |
| RS | 1 | c 56 |
| RS | 2 | c 59 |

### Jumper wires

| Wire | From | To | Colour |
|---|---|---|---|
| W_E1 | a 22 | T- 21 | green |
| W_C1 | e 24 | f 24 | white |
| W_E2 | a 30 | T- 29 | green |
| W_C2 | e 32 | f 32 | white |
| W_E3 | a 38 | T- 36 | green |
| W_C3 | e 40 | f 40 | white |
| W_E4 | a 46 | T- 45 | green |
| W_C4 | e 48 | f 48 | white |
| W_BZC | i 48 | i 51 | blue |
| W_BZ | j 54 | B+ 54 | red |
| W_RS | a 56 | T+ 56 | red |
| W_RAILP | T+ 62 | B+ 62 | red |
| W_RAILN | T- 60 | B- 60 | black |

### Probes (simulated tank)

| Probe | Bare part | Height above the floor |
|---|---|---|
| P0 COM | 40 mm along the floor | 5 mm |
| P1 LOW | 10 mm tip | tip at 40 mm |
| P2 MEDIUM | 10 mm tip | tip at 90 mm |
| P3 HIGH | 10 mm tip | tip at 140 mm |
| P4 FULL | 10 mm tip | tip at 180 mm |
