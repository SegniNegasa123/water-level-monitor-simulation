// Cross-check of the browser engine (web/src/engine.js) against ngspice.
// Reference data: build/spice_reference.json, written by scripts/analyses.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const { Engine, probeResistance } = require(path.join(ROOT, "web", "src", "engine.js"));
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "build", "circuit.json")));
const ref = JSON.parse(fs.readFileSync(path.join(ROOT, "build", "spice_reference.json")));

const eng = new Engine(cfg);
let worstV = 0, worstI = 0, worstW = 0, cmp = 0, iters = 0, maxIt = 0;
const nodes = ["vcc", "p1", "b1", "c1", "a1", "p2", "b2", "c2", "a2", "p3", "b3", "c3", "a3",
  "p4", "b4", "c4", "a4"];
const order = ref.op.map((_, k) => k);
// solve once from cold start and once warm, in shuffled order: both must agree with SPICE
for (const warm of [false, true]) {
  for (let k = order.length - 1; k > 0; k--) {
    const j = (k * 7919) % (k + 1);
    [order[k], order[j]] = [order[j], order[k]];
  }
  for (const k of order) {
    const { in: inp, v: sv } = ref.op[k];
    const p = { rw: [inp.RW1, inp.RW2, inp.RW3, inp.RW4] };
    if (inp.VBT !== undefined) p.vbat = inp.VBT;
    if (inp.RBT !== undefined) p.rbat = inp.RBT;
    const r = eng.solve(p, warm);
    iters += r.iterations; maxIt = Math.max(maxIt, r.iterations);
    for (const n of nodes) {
      worstV = Math.max(worstV, Math.abs(r.v[n] - sv[n]));
      cmp++;
    }
    // every branch current (LED, buzzer, probe/base, pull-down, battery), from the
    // SPICE node voltages through the same resistors: error relative to 1 nA + value,
    // limit 0.1 % (the default SPICE reltol)
    const spd = eng.derive(Object.assign({}, sv), eng.fillDefaults(p));
    for (const key of Object.keys(spd)) {
      if (!key.startsWith("i_")) continue;
      const e = Math.abs(r.d[key] - spd[key]) / (1e-9 + Math.abs(spd[key]));
      worstI = Math.max(worstI, e);
    }
  }
}
for (const w of ref.water) {
  const r = probeResistance(cfg, w.level, w.tip, w.sigma, w.foul || 0, w.leak || cfg.r_leak_dry);
  worstW = Math.max(worstW, Math.abs(r - w.r) / w.r);
}
const n = ref.op.length * 2;
console.log(`engine vs ngspice: ${n} operating points, ${cmp} node voltages`);
console.log(`  worst node-voltage error  ${(worstV * 1e6).toFixed(3)} uV`);
console.log(`  worst branch-current error ${(worstI * 100).toExponential(2)} % (of value + 1 nA)`);
console.log(`  water model vs Python     ${(worstW * 100).toExponential(2)} % (${ref.water.length} points)`);
console.log(`  Newton iterations: mean ${(iters / n).toFixed(1)}, max ${maxIt}`);
const ok = worstV < 1e-3 && worstI < 1e-3 && worstW < 1e-9;
fs.writeFileSync(path.join(ROOT, "build", "engine_check.json"), JSON.stringify({
  points: n, voltages: cmp, worst_v: worstV, worst_i_rel: worstI, worst_water_rel: worstW,
  mean_iterations: iters / n, max_iterations: maxIt, pass: ok }, null, 1));
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
