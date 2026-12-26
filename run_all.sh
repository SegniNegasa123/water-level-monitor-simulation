#!/usr/bin/env bash
# ============================================================================
#  Full regression: design-rule check -> SPICE netlists -> ngspice analyses
#                   -> browser engine vs ngspice -> documentation
#                   -> web build -> browser test
#  Requirements: Python 3 (numpy, matplotlib), ngspice, Node.js + npm;
#                Playwright + Chromium for the browser test (optional)
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")"
step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

step "1. Netlist and breadboard design-rule check"
python3 design/circuit.py

step "2. SPICE netlists"
python3 scripts/spice.py

step "3. ngspice analyses (truth table, ratings, transient, Monte Carlo, ...)"
python3 scripts/analyses.py || echo "Some design checks are not met; see docs/simulation_results.md"

step "4. Browser engine against ngspice"
node tests/test_engine.js

step "5. Documentation (the parts list is embedded in the page)"
python3 scripts/gen_docs.py

step "6. Single-file simulator (three.js bundled with esbuild)"
[ -d node_modules/three ] || npm ci --no-audit --no-fund
python3 scripts/build_web.py

step "7. Simulator in headless Chromium (fill test + screenshots)"
if node -e "require('playwright')" 2>/dev/null || NODE_PATH="$(npm root -g)" node -e "require('playwright')" 2>/dev/null; then
  NODE_PATH="$(npm root -g)" node tests/screenshots.js
else
  echo "skipped: Playwright is not installed"
fi
echo; echo "ALL DONE"
