/*
 * Circuit engine for the water-level monitor.
 *
 * Modified nodal analysis with Newton-Raphson iteration, the same device
 * equations as ngspice (Gummel-Poon DC model of the 2N3904, Shockley diode
 * with series resistance for the LEDs, GMIN shunts, junction voltage
 * limiting). Cross-checked against ngspice by tests/test_engine.js.
 *
 * The water level changes in seconds while the circuit settles in
 * microseconds, so every frame is solved as a DC operating point.
 */
(function (root) {
  "use strict";

  const LOG = Math.log, EXP = Math.exp, SQRT = Math.sqrt;

  // ---- water model (identical to design/circuit.py) -----------------------
  function spreadingResistance(sigma_uS_cm, wet_mm, radius_mm) {
    const sigma = sigma_uS_cm * 1e-4, a = radius_mm * 1e-3;
    const l = wet_mm * 1e-3 + 2 * a;
    return LOG(2 * l / a) / (2 * Math.PI * sigma * l);
  }

  function probeResistance(cfg, level_mm, tip_mm, sigma, foul, leak) {
    const p = cfg.probe;
    let g = 1 / (leak || cfg.r_leak_dry);
    if (level_mm >= tip_mm && sigma > 0) {
      const wet = Math.min(level_mm - tip_mm, p.exposed_mm);
      const r = spreadingResistance(sigma, wet, p.wire_radius_mm) +
        spreadingResistance(sigma, p.common_len_mm, p.wire_radius_mm) + (foul || 0);
      g += 1 / r;
    }
    return 1 / g;
  }

  // ---- junction voltage limiting (ngspice DEVpnjlim) ----------------------
  function pnjlim(vnew, vold, vt, vcrit) {
    if (vnew > vcrit && Math.abs(vnew - vold) > vt + vt) {
      if (vold > 0) {
        const arg = 1 + (vnew - vold) / vt;
        vnew = arg > 0 ? vold + vt * LOG(arg) : vcrit;
      } else {
        vnew = vt * LOG(vnew / vt);
      }
    } else if (vnew < 0) {
      const arg = vold > 0 ? -1 - vold : 2 * vold - 1;
      if (vnew < arg) vnew = arg;
    }
    return vnew;
  }

  // junction current and conductance, ngspice style (exp above -3 vt, cubic tail below)
  function junction(v, isat, vte) {
    if (v >= -3 * vte) {
      const e = EXP(v / vte);
      return [isat * (e - 1), isat * e / vte];
    }
    let arg = 3 * vte / (v * Math.E);
    arg = arg * arg * arg;
    return [-isat * (1 + arg), isat * 3 * arg / v];
  }

  // ---- dense linear solver (partial pivoting) -----------------------------
  function solveLinear(A, b, n) {
    for (let k = 0; k < n; k++) {
      let p = k, m = Math.abs(A[k * n + k]);
      for (let i = k + 1; i < n; i++) {
        const x = Math.abs(A[i * n + k]);
        if (x > m) { m = x; p = i; }
      }
      if (m === 0) throw new Error("singular matrix");
      if (p !== k) {
        for (let j = 0; j < n; j++) {
          const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t;
        }
        const t = b[k]; b[k] = b[p]; b[p] = t;
      }
      const piv = A[k * n + k];
      for (let i = k + 1; i < n; i++) {
        const f = A[i * n + k] / piv;
        if (f === 0) continue;
        for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
        b[i] -= f * b[k];
      }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
      x[i] = s / A[i * n + i];
    }
    return x;
  }

  // ---- circuit ------------------------------------------------------------
  class Engine {
    constructor(cfg) {
      this.cfg = cfg;
      this.vt = cfg.vt;
      this.gmin = cfg.gmin;
      const names = ["vcc", "com"];
      for (let i = 1; i <= 4; i++) names.push("p" + i, "b" + i, "c" + i, "a" + i);
      for (let i = 1; i <= 4; i++) names.push("q" + i + "b", "q" + i + "c", "q" + i + "e", "d" + i + "x");
      this.names = names;
      this.idx = {};
      names.forEach((n, k) => { this.idx[n] = k; });
      this.n = names.length;
      this.x = new Float64Array(this.n);
      this.junc = new Float64Array(12);     // vbe, vbc per BJT, vd per LED (limiting state)
      this.iterations = 0;
    }

    // params: {rw:[4], vbat, rbat, rb, rpd, rled, rbz, bf:[4], ledScale:[4]}
    solve(params, warm) {
      const p = this.fillDefaults(params);
      if (warm === false) this.reset();
      try {
        return this.newton(p, 1.0, 300);
      } catch (e) {
        // source stepping fallback
        this.reset();
        for (let s = 1; s <= 20; s++) this.newton(p, s / 20, 300);
        return this.result(p);
      }
    }

    reset() { this.x.fill(0); this.junc.fill(0); }

    fillDefaults(p) {
      const V = this.cfg.values;
      const q = Object.assign({
        vbat: V.V_BAT, rbat: V.R_BAT, rb: V.R_B, rpd: V.R_PD, rled: V.R_LED, rbz: V.R_BZ,
      }, p);
      const four = (v, d) => (Array.isArray(v) ? v : [d, d, d, d]);
      q.rb = four(q.rb, V.R_B); q.rpd = four(q.rpd, V.R_PD); q.rled = four(q.rled, V.R_LED);
      q.bf = four(q.bf, this.cfg.bjt.BF);
      q.ledScale = four(q.ledScale, 1);
      return q;
    }

    newton(p, srcFactor, maxIter) {
      const n = this.n, I = this.idx, vt = this.vt, gmin = this.gmin;
      const M = this.cfg.bjt;
      const A = new Float64Array(n * n), b = new Float64Array(n);
      const stampG = (i, j, g) => {        // conductance between node i and j (-1 = ground)
        if (i >= 0) A[i * n + i] += g;
        if (j >= 0) A[j * n + j] += g;
        if (i >= 0 && j >= 0) { A[i * n + j] -= g; A[j * n + i] -= g; }
      };
      const v = (k) => (k < 0 ? 0 : this.x[k]);
      for (let it = 0; it < maxIter; it++) {
        A.fill(0); b.fill(0);
        // battery: Norton equivalent of EMF + internal resistance
        stampG(I.vcc, -1, 1 / p.rbat);
        b[I.vcc] += srcFactor * p.vbat / p.rbat;
        stampG(I.vcc, I.com, 1 / this.cfg.values.R_COM);
        for (let s = 0; s < 4; s++) {
          const k = s + 1;
          const P = I["p" + k], B = I["b" + k], Cn = I["c" + k], An = I["a" + k];
          stampG(I.com, P, 1 / p.rw[s]);
          stampG(P, B, 1 / p.rb[s]);
          stampG(B, -1, 1 / p.rpd[s]);
          stampG(I.vcc, An, 1 / p.rled[s]);
          // ---- LED: series resistance to internal node, junction to cathode (collector)
          const led = this.cfg.leds[this.cfg.stages[s].colour];
          const X = I["d" + k + "x"];
          stampG(An, X, 1 / led.RS);
          {
            const isat = led.IS * p.ledScale[s], vte = led.N * vt;
            const vcrit = vte * LOG(vte / (Math.SQRT2 * isat));
            let vd = v(X) - v(Cn);
            vd = pnjlim(vd, this.junc[8 + s], vte, vcrit);
            this.junc[8 + s] = vd;
            let [id, gd] = junction(vd, isat, vte);
            id += gmin * vd; gd += gmin;
            const ieq = id - gd * vd;
            stampG(X, Cn, gd);
            b[X] -= ieq; b[Cn] += ieq;
          }
          // ---- BJT, Gummel-Poon DC
          const Bi = I["q" + k + "b"], Ci = I["q" + k + "c"], Ei = I["q" + k + "e"];
          stampG(B, Bi, 1 / M.RB);
          stampG(Cn, Ci, 1 / M.RC);
          stampG(-1, Ei, 1 / M.RE);
          // substrate junction of a vertical NPN (ISS = 0): only its GMIN shunt, collector to ground
          stampG(Ci, -1, gmin);
          {
            const vtf = M.NF * vt, vtr = M.NR * vt;
            const vcritF = vtf * LOG(vtf / (Math.SQRT2 * M.IS));
            const vcritR = vtr * LOG(vtr / (Math.SQRT2 * M.IS));
            let vbe = v(Bi) - v(Ei), vbc = v(Bi) - v(Ci);
            vbe = pnjlim(vbe, this.junc[2 * s], vtf, vcritF);
            vbc = pnjlim(vbc, this.junc[2 * s + 1], vtr, vcritR);
            this.junc[2 * s] = vbe; this.junc[2 * s + 1] = vbc;
            const [cbe, gbe] = junction(vbe, M.IS, vtf);
            let [cben, gben] = junction(vbe, M.ISE, M.NE * vt);
            cben += gmin * vbe; gben += gmin;
            const [cbc, gbc] = junction(vbc, M.IS, vtr);
            let [cbcn, gbcn] = junction(vbc, M.ISC, M.NC * vt);
            cbcn += gmin * vbc; gbcn += gmin;
            const q1 = 1 / (1 - vbc / M.VAF - vbe / M.VAR);
            const oik = 1 / M.IKF, oikr = 1 / M.IKR;
            const q2 = oik * cbe + oikr * cbc;
            const arg = Math.max(0, 1 + 4 * q2);
            const sq = arg !== 0 ? SQRT(arg) : 1;
            const qb = q1 * (1 + sq) / 2;
            const dqbdve = q1 * (qb / M.VAR + oik * gbe / sq);
            const dqbdvc = q1 * (qb / M.VAF + oikr * gbc / sq);
            const bf = p.bf[s];
            const cc = (cbe - cbc) / qb - cbc / M.BR - cbcn;
            const cb = cbe / bf + cben + cbc / M.BR + cbcn;
            const gpi = gbe / bf + gben;
            const gmu = gbc / M.BR + gbcn;
            const go = (gbc + (cbe - cbc) * dqbdvc / qb) / qb;
            const gm = (gbe - (cbe - cbc) * dqbdve / qb) / qb - go;
            // partial derivatives of the terminal currents
            const dIc_dvbe = gm + go, dIc_dvbc = -go - gmu;
            const dIb_dvbe = gpi, dIb_dvbc = gmu;
            // currents flowing from the external circuit into C' and B'
            const rows = [[Ci, cc, dIc_dvbe, dIc_dvbc], [Bi, cb, dIb_dvbe, dIb_dvbc]];
            const ie = -(cc + cb), dIe_dvbe = -(dIc_dvbe + dIb_dvbe), dIe_dvbc = -(dIc_dvbc + dIb_dvbc);
            rows.push([Ei, ie, dIe_dvbe, dIe_dvbc]);
            for (const [node, i0, dvbe, dvbc] of rows) {
              // i = i0 + dvbe*(VB'-VE' - vbe) + dvbc*(VB'-VC' - vbc)
              A[node * n + Bi] += dvbe + dvbc;
              A[node * n + Ei] -= dvbe;
              A[node * n + Ci] -= dvbc;
              b[node] -= i0 - dvbe * vbe - dvbc * vbc;
            }
          }
        }
        // buzzer: resistive load between vcc and collector 4
        stampG(I.vcc, I.c4, 1 / p.rbz);
        // gmin to ground on every node keeps the matrix regular when probes are dry
        for (let k = 0; k < n; k++) A[k * n + k] += 1e-15;

        // solve for the update (residual form keeps precision on high-impedance nodes)
        const r = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          let s = b[i];
          for (let j = 0; j < n; j++) s -= A[i * n + j] * this.x[j];
          r[i] = s;
        }
        const dx = solveLinear(A, r, n);
        // SPICE-style test (reltol 1e-6, vntol 1 uV). Nodes held only by pA leakage
        // (collector of an off stage) carry ~uV of rounding noise: accept that late on.
        const vntol = it < 100 ? 1e-6 : 2e-5;
        let conv = true;
        for (let k = 0; k < n; k++) {
          const xn = this.x[k] + dx[k];
          if (!Number.isFinite(xn)) throw new Error("diverged");
          if (Math.abs(dx[k]) > 1e-6 * Math.max(Math.abs(xn), Math.abs(this.x[k])) + vntol) conv = false;
          this.x[k] = xn;
        }
        if (it > 0 && conv) {
          this.iterations = it + 1;
          return this.result(p);
        }
      }
      throw new Error("no convergence");
    }

    result(p) {
      const v = { vint: p.vbat };
      for (const nm of ["vcc", "com", "p1", "b1", "c1", "a1", "p2", "b2", "c2", "a2",
        "p3", "b3", "c3", "a3", "p4", "b4", "c4", "a4"]) v[nm] = this.x[this.idx[nm]];
      return { v: v, d: this.derive(v, p), iterations: this.iterations };
    }

    derive(v, p) {
      const d = { vcc: v.vcc, i_bat: (p.vbat - v.vcc) / p.rbat };
      for (let k = 1; k <= 4; k++) {
        const s = k - 1;
        const iLed = (v.vcc - v["a" + k]) / p.rled[s];
        const iRb = (v["p" + k] - v["b" + k]) / p.rb[s];
        const iPd = v["b" + k] / p.rpd[s];
        const iBz = k === 4 ? (v.vcc - v.c4) / p.rbz : 0;
        d["i_led" + k] = iLed;
        d["i_w" + k] = iRb;
        d["i_b" + k] = iRb - iPd;
        d["i_pd" + k] = iPd;
        d["i_c" + k] = iLed + iBz;
        d["v_be" + k] = v["b" + k];
        d["v_ce" + k] = v["c" + k];
        d["v_led" + k] = v["a" + k] - v["c" + k];
        if (k === 4) { d.i_bz = iBz; d.v_bz = v.vcc - v.c4; }
      }
      return d;
    }
  }

  const api = { Engine, probeResistance, spreadingResistance };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WLM = api;
})(typeof window !== "undefined" ? window : globalThis);
