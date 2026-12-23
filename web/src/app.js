/*
 * Water-level monitor: interactive simulator.
 * The tank model integrates the water level; every frame the circuit engine
 * solves the full nonlinear operating point and all views are redrawn from it.
 */
(function () {
  "use strict";
  const CFG = window.CIRCUIT;
  const { Engine, probeResistance } = window.WLM;
  const eng = new Engine(CFG);
  const $ = (id) => document.getElementById(id);
  const STAGES = CFG.stages;                       // LOW, MEDIUM, HIGH, FULL
  const NAMES = { LOW: "LOW", MEDIUM: "MED", HIGH: "HIGH", FULL: "FULL" };
  const LED_ON = 2e-3, BZ_ON = 4.0;

  // LED colours: dome when dark, emitted light when lit
  const LEDC = {
    red: { off: "#5b2220", on: "#ff4436", ink: "#c62828" },
    yellow: { off: "#5d4d18", on: "#ffd23f", ink: "#b8860b" },
    green: { off: "#21482b", on: "#3ddc6a", ink: "#2e7d32" },
    blue: { off: "#1d2c55", on: "#4d8dff", ink: "#1f4fbf" },
  };
  const WIRE = { LOW: "#e8822a", MEDIUM: "#3a9a4a", HIGH: "#d9b31c", FULL: "#7d4fb3", COM: "#d23a2f" };

  // ---- state ---------------------------------------------------------------
  const tank = CFG.tank;
  const AREA = Math.PI * Math.pow(tank.diameter_mm / 2000, 2);   // m^2
  const ORIFICE = Math.PI * Math.pow(0.002, 2);                   // 4 mm outlet
  const S = {
    t: 0, level: 0, running: true, speed: 5,
    pump: true, qin: 1.0, valve: 0,
    sigma: CFG.sigma_default, vbat: CFG.values.V_BAT, film: false, foul: false,
    sound: true, view: "sim",
  };
  let sol = null, rw = [0, 0, 0, 0], qout = 0, spilling = false;

  // ---- formatting ------------------------------------------------------------
  const fI = (a) => {
    const x = Math.abs(a);
    if (x < 1e-9) return "0 nA";
    if (x < 1e-6) return (a * 1e9).toFixed(1) + " nA";
    if (x < 1e-3) return (a * 1e6).toFixed(1) + " µA";
    return (a * 1e3).toFixed(2) + " mA";
  };
  const fR = (r) => {
    if (r >= 0.5e9) return "open";
    if (r >= 1e6) return (r / 1e6).toFixed(2) + " MΩ";
    if (r >= 1e3) return (r / 1e3).toFixed(r >= 1e5 ? 0 : r >= 1e4 ? 1 : 2) + " kΩ";
    return r.toFixed(0) + " Ω";
  };
  const fV = (v) => v.toFixed(Math.abs(v) < 1 ? 3 : 2) + " V";

  // ---- physics -------------------------------------------------------------
  function stepTank(dt) {
    const qin = S.pump ? S.qin / 60000 : 0;                          // m^3/s
    const h = S.level / 1000;
    qout = S.valve * 0.62 * ORIFICE * Math.sqrt(2 * 9.81 * Math.max(h, 0));
    let lv = S.level + (qin - qout) / AREA * 1000 * dt;
    spilling = false;
    if (lv >= tank.overflow_mm) { lv = tank.overflow_mm; spilling = qin > qout; }
    S.level = Math.max(0, lv);
  }

  function solveCircuit() {
    const leak = S.film ? CFG.r_leak_film : CFG.r_leak_dry;
    rw = STAGES.map((st) => probeResistance(CFG, S.level, st.tip_mm, S.sigma,
      S.foul && st.id === 4 ? 2e5 : 0, leak));
    // a PP3's internal resistance rises as it discharges
    const rbat = CFG.values.R_BAT + Math.max(0, 9.0 - S.vbat) * 2.2;
    sol = eng.solve({ rw: rw, vbat: S.vbat, rbat: rbat });
    sol.rbat = rbat;
  }

  // ---- svg helpers ---------------------------------------------------------
  const pth = (pts) => "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L");
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  // ========================================================================
  //  3D bench (Simulator section)
  // ========================================================================
  let scene3d = null;
  const LBL = {};
  function build3D() {
    try {
      scene3d = window.Scene3D.create($("three"), CFG, {
        preserve: !!window.__PRESERVE__,
        onLevel: (y) => { S.level = Math.max(0, Math.min(tank.overflow_mm, y)); },
        onHover: (k, ev) => show3dTip(k, ev),
        onPick: (k, ev) => show3dTip(k, ev, true),
      });
    } catch (e) {
      scene3d = null;
      $("noGl").hidden = false;
      return;
    }
    const lab = $("labels");
    for (const st of STAGES) {
      const el = document.createElement("div");
      el.className = "lab";
      el.style.setProperty("--c", LEDC[st.colour].on);
      el.textContent = `${NAMES[st.name]} · ${st.tip_mm} mm`;
      lab.appendChild(el);
      LBL["tip" + st.id] = el;
    }
    const lv = document.createElement("div");
    lv.className = "lab lvlab";
    lab.appendChild(lv);
    LBL.level = lv;
    $("camv").querySelectorAll("button").forEach((b) => {
      b.onclick = () => {
        scene3d.view(b.dataset.cam);
        $("camv").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      };
    });
  }
  let tipKey = null, tipPinned = false;
  function tipHtml(k) {
    if (!k || !sol) return "";
    const d = sol.d;
    const [kind, n] = k.split(":"), i = +n;
    const st = STAGES[i - 1];
    if (kind === "tank") return `<b>Tank</b><br>level ${S.level.toFixed(1)} mm · ${Math.round(S.level / 2)} %<br>drag up or down to set the level`;
    if (kind === "probe" && i === 0) return `<b>Common probe P0</b><br>+9 V · bare along the floor<br>total probe current ${fI(d.i_w1 + d.i_w2 + d.i_w3 + d.i_w4)}`;
    if (kind === "probe") return `<b>Probe P${i} · ${st.name}</b><br>tip at ${st.tip_mm} mm · ${S.level >= st.tip_mm ? "wet" : "dry"}<br>water path ${fR(rw[i - 1])} · ${fI(d["i_w" + i])}`;
    if (kind === "led") return `<b>D${i} · ${st.colour} LED</b><br>I<sub>LED</sub> ${fI(d["i_led" + i])} · ${d["i_led" + i] >= LED_ON ? "ON" : "OFF"}`;
    if (kind === "q") return `<b>Q${i} · BC547B</b><br>I<sub>B</sub> ${fI(d["i_b" + i])} · I<sub>C</sub> ${fI(d["i_c" + i])}<br>V<sub>CE</sub> ${fV(d["v_ce" + i])}`;
    if (kind === "rb" || kind === "rpd") return `<b>${kind === "rb" ? "R<sub>B</sub>" : "R<sub>PD</sub>"}${i} · ${kind === "rb" ? "22 kΩ" : "47 kΩ"}</b><br>${kind === "rb" ? "base resistor" : "base pull-down"}`;
    if (kind === "buzzer") return `<b>BZ1 · active buzzer</b><br>${fV(d.v_bz)} · ${d.v_bz > BZ_ON ? "sounding" : "silent"}`;
    if (kind === "battery") return `<b>BT1 · 9 V PP3</b><br>EMF ${S.vbat.toFixed(1)} V · terminal ${fV(sol.v.vcc)}<br>current ${fI(d.i_bat)}`;
    if (kind === "pump") return `<b>Inlet pump</b><br>${S.pump ? S.qin.toFixed(2) + " L/min" : "off"} · click to toggle`;
    if (kind === "valve") return `<b>Outlet valve</b><br>${S.valve ? Math.round(S.valve * 100) + " % open" : "closed"} · click to cycle`;
    return "";
  }
  function show3dTip(k, ev, click) {
    if (click && k === "pump") { $("pump").click(); }
    if (click && k === "valve") { const v = $("valve"); v.value = S.valve >= 1 ? 0 : Math.min(100, Math.round(S.valve * 100) + 25); v.oninput(); }
    const tip = $("tip3");
    if (click) tipPinned = !!k && k !== "tank";
    if (!k) { if (!tipPinned) { tip.hidden = true; tipKey = null; } return; }
    if (tipPinned && !click) return;
    tipKey = k;
    tip.innerHTML = tipHtml(k);
    tip.hidden = false;
    const r = $("v-sim").getBoundingClientRect();
    let x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 16;
    if (x + tip.offsetWidth > r.width - 8) x = ev.clientX - r.left - tip.offsetWidth - 12;
    if (y + tip.offsetHeight > r.height - 8) y = ev.clientY - r.top - tip.offsetHeight - 12;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function draw3D(dt) {
    if (!scene3d) return;
    const d = sol.d;
    scene3d.update({
      level: S.level, sigma: S.sigma, pump: S.pump, qin: S.qin, valve: S.valve, qout, spilling,
      led: STAGES.map((st) => Math.min(1, d["i_led" + st.id] / 5e-3)), bz: d.v_bz > BZ_ON,
    }, S.running ? dt : 0);
    const a = scene3d.anchors(S.level);
    for (const st of STAGES) {
      const el = LBL["tip" + st.id], p = a["tip" + st.id];
      el.style.left = p.x + "px"; el.style.top = p.y + "px";
      el.classList.toggle("on", S.level >= st.tip_mm);
    }
    const p = a.level;
    LBL.level.style.left = (p.x - 8) + "px"; LBL.level.style.top = p.y + "px";
    LBL.level.textContent = S.level.toFixed(0) + " mm";
    LBL.level.style.display = S.level > 2 ? "" : "none";
    if (tipKey && !$("tip3").hidden) $("tip3").innerHTML = tipHtml(tipKey);
  }
  function drawLevel() {
    $("lvlMm").textContent = S.level.toFixed(1);
    $("lvlPct").textContent = Math.round(S.level / 2) + " %";
    const L = $("lvl");
    if (document.activeElement !== L) L.value = S.level.toFixed(1);
    fillRange(L);
  }
  const fillRange = (el) => el.style.setProperty("--p", (100 * (el.value - el.min) / (el.max - el.min)).toFixed(1) + "%");

  // ========================================================================
  //  Schematic
  // ========================================================================
  const SY = (h) => 600 - 2.5 * h;                  // tank block: 2.5 px/mm
  const ROW = {};                                   // stage id -> row y
  STAGES.forEach((st) => { ROW[st.id] = SY(st.tip_mm); });
  const flows = [];                                 // {el, key}
  const NETV = {};                                  // net -> () => voltage

  function wire(net, pts, extra) {
    return `<g><path class="hit" data-net="${net}" d="${pth(pts)}"/>` +
      `<path class="w" data-net="${net}" d="${pth(pts)}" ${extra || ""}/></g>`;
  }
  let flowLayer = "";
  function flow(key, pts, cls) {                // drawn in a layer beneath the symbols
    flows.push({ key: key, d: pth(pts) });
    flowLayer += `<path class="flow ${cls || ""}" data-flow="${flows.length - 1}" d="${pth(pts)}" opacity="0"/>`;
    return "";
  }
  function resH(x1, x2, y, ref, val, net1, net2) {     // IEC resistor, horizontal
    const m = (x1 + x2) / 2;
    return wire(net1, [[x1, y], [m - 20, y]]) + wire(net2, [[m + 20, y], [x2, y]]) +
      `<rect class="c" x="${m - 20}" y="${y - 6}" width="40" height="12"/>` +
      `<text class="ref" x="${m}" y="${y - 11}" text-anchor="middle">${ref}</text>` +
      `<text class="val" x="${m}" y="${y + 20}" text-anchor="middle">${val}</text>`;
  }
  function resV(x, y1, y2, ref, val, net1, net2) {
    const m = (y1 + y2) / 2;
    return wire(net1, [[x, y1], [x, m - 18]]) + wire(net2, [[x, m + 18], [x, y2]]) +
      `<rect class="c" x="${x - 6}" y="${m - 18}" width="12" height="36"/>` +
      `<text class="ref" x="${x - 11}" y="${m - 2}" text-anchor="end">${ref}</text>` +
      `<text class="val" x="${x - 11}" y="${m + 11}" text-anchor="end">${val}</text>`;
  }
  function ground(x, y) {
    return `<path class="w" d="M${x} ${y} v6 M${x - 9} ${y + 6} h18 M${x - 5.5} ${y + 10} h11 M${x - 2} ${y + 14} h4"/>`;
  }
  function tag(x, y, text, dir) {                // net label flag; (x,y) = connection point
    const w = 34, h = 15, s = dir === "l" ? -1 : 1;
    const p = [[x, y], [x + s * 7, y - h / 2], [x + s * w, y - h / 2], [x + s * w, y + h / 2], [x + s * 7, y + h / 2]];
    return `<path class="c" d="${pth(p)}Z"/><text x="${x + s * (w + 7) / 2}" y="${y + 3.8}" text-anchor="middle" font-size="10" font-weight="600">${text}</text>`;
  }
  function npn(bx, y, id) {                       // base lead end at (bx, y); returns svg
    const cx = bx + 26;
    return `<circle class="c" cx="${cx}" cy="${y}" r="19"/>` +
      `<path class="w" d="M${bx} ${y} H${cx - 7} M${cx - 7} ${y - 11} V${y + 11}" stroke-width="2"/>` +
      `<path class="w" d="M${cx - 7} ${y - 5} L${cx + 8} ${y - 15} V${y - 34}"/>` +
      `<path class="w" d="M${cx - 7} ${y + 5} L${cx + 8} ${y + 15} V${y + 36}"/>` +
      `<path class="cf" d="M${cx + 8} ${y + 15} l-8.5 -1.2 l3.6 -5.4 Z"/>` +
      `<text class="ref" x="${cx + 22}" y="${y + 4}">Q${id}</text>` +
      `<text class="val" x="${cx + 22}" y="${y + 17}">BC547B</text>`;
  }
  function ledH(x1, x2, y, st) {                  // cathode at x1 (left), anode at x2
    const m = (x1 + x2) / 2, k = m - 9, a = m + 9;
    const net = "A" + st.id, netc = "C" + st.id;
    return wire(netc, [[x1, y], [k, y]]) + wire(net, [[a, y], [x2, y]]) +
      `<path id="sLed${st.id}" d="M${a} ${y - 9} L${k} ${y} L${a} ${y + 9} Z" fill="var(--sheet)" stroke="var(--ink)" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path class="w" d="M${k} ${y - 9} V${y + 9}" stroke-width="2"/>` +
      `<path class="w" d="M${m - 2} ${y - 12} l-6 -9 M${m + 5} ${y - 12} l-6 -9" stroke-width="1.2"/>` +
      `<path class="cf" d="M${m - 8} ${y - 21} l0.8 4.2 l2.8 -2 Z M${m - 1} ${y - 21} l0.8 4.2 l2.8 -2 Z"/>` +
      `<text class="ref" x="${m}" y="${y + 23}" text-anchor="middle">D${st.id}</text>` +
      `<text class="val" x="${m}" y="${y + 35}" text-anchor="middle">${st.colour}</text>`;
  }

  function buildSchematic() {
    const svg = $("schSvg");
    svg.classList.add("sch");
    flows.length = 0;
    flowLayer = "";
    let s = `<defs><pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="10" cy="10" r=".8" fill="#d4d7dc"/></pattern>
      <radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`;
    s += `<rect width="880" height="720" fill="url(#dots)"/>`;
    s += `<rect x="8" y="8" width="864" height="704" fill="none" stroke="#c9cdd3" stroke-width="1"/>`;
    s += "<!--FLOWS-->";

    // ---- tank block
    const bx0 = 40, bx1 = 220, by0 = SY(205), by1 = 600;
    s += `<rect id="sWater" x="${bx0}" width="${bx1 - bx0}" y="${by1}" height="0" fill="var(--water)" opacity=".55"/>`;
    s += `<line id="sSurf" x1="${bx0}" x2="${bx1}" stroke="var(--water-line)" stroke-width="1" stroke-dasharray="4 3"/>`;
    s += `<rect x="${bx0}" y="${by0}" width="${bx1 - bx0}" height="${by1 - by0}" fill="none" stroke="var(--ink)" stroke-width="1.2" stroke-dasharray="7 4"/>`;
    s += `<text class="ref" x="${bx0 + 8}" y="${by0 + 16}">TANK</text>`;
    s += `<text class="val" x="${bx0 + 8}" y="${by0 + 29}">water path P0 → Pn</text>`;
    // COM electrode and lead to +9 V
    s += `<path d="M60 590 H200" stroke="#8b939e" stroke-width="4" stroke-linecap="round"/>`;
    s += `<text class="ref" x="64" y="582">P0</text><text class="val" x="84" y="582">COM</text>`;
    s += wire("VCC", [[60, 590], [60, 640], [96, 640]]);
    s += tag(96, 640, "+9V", "r");
    s += flow("i_com", [[96, 640], [60, 640], [60, 590]]);
    // ---- stages
    for (const st of STAGES) {
      const i = st.id, Y = ROW[i];
      const P = "P" + i, B = "B" + i, Cn = "C" + i, A = "A" + i;
      // electrode inside the tank and its lead
      s += `<path id="sEl${i}" d="M150 ${Y} H176" stroke="#8b939e" stroke-width="4" stroke-linecap="round"/>`;
      s += `<path d="M176 ${Y} H${bx1}" stroke="var(--ink)" stroke-width="2.4"/>`;
      s += `<text class="ref" x="${bx0 + 8}" y="${Y + 4}" fill="${LEDC[st.colour].ink}">P${i}</text>`;
      s += `<text class="val" x="${bx0 + 26}" y="${Y + 4}">${NAMES[st.name]}</text>`;
      s += `<text class="live" id="sRw${i}" x="${bx1 - 8}" y="${Y - 8}" text-anchor="end"></text>`;
      s += flow("i_w" + i, [[200, 590], [163, Y]], "wet");
      // base network
      s += wire(P, [[bx1, Y], [300, Y]]);
      s += resH(300, 380, Y, "RB" + i, "22 kΩ", P, B);
      s += wire(B, [[380, Y], [400, Y]]);
      s += `<circle class="cf" cx="400" cy="${Y}" r="2.6"/>`;
      s += resV(400, Y, Y + 64, "RPD" + i, "47 kΩ", B, "GND");
      s += ground(400, Y + 64);
      s += npn(400, Y, i);
      s += `<rect x="400" y="${Y - 3}" width="7" height="6" fill="transparent"/>`;
      // emitter to ground
      s += ground(434, Y + 36);
      // collector, LED, RL, +9 V
      const yc = Y - 34;
      s += wire(Cn, [[434, yc], [480, yc]]);
      s += ledH(480, 560, yc, st);
      s += resH(560, 660, yc, "RL" + i, "1.2 kΩ", A, "VCC");
      s += tag(660, yc, "+9V", "r");
      // flows
      s += flow("i_w" + i, [[bx1, Y], [400, Y]]);
      s += flow("i_pd" + i, [[400, Y], [400, Y + 64]]);
      s += flow("i_b" + i, [[400, Y], [426, Y]]);
      s += flow("i_led" + i, [[660, yc], [434, yc], [434, Y - 15]]);
      s += flow("i_e" + i, [[434, Y + 15], [434, Y + 36]]);
      if (i === 4) {
        const yb = yc - 48;
        s += wire(Cn, [[456, yc], [456, yb], [540, yb]]);
        s += `<circle class="cf" cx="456" cy="${yc}" r="2.6"/>`;
        s += `<rect class="c" x="540" y="${yb - 10}" width="32" height="20" rx="2"/>`;
        s += `<path id="sBz" d="M550 ${yb - 10} v-6 a6 6 0 0 1 12 0 v6" fill="var(--sheet)" stroke="var(--ink)" stroke-width="1.6"/>`;
        s += `<text x="556" y="${yb + 4}" text-anchor="middle" font-size="9" font-weight="600">BZ</text>`;
        s += `<text class="ref" x="580" y="${yb - 12}">BZ1</text><text class="val" x="580" y="${yb + 22}">active buzzer</text>`;
        s += wire("VCC", [[572, yb], [660, yb]]);
        s += tag(660, yb, "+9V", "r");
        s += flow("i_bz", [[660, yb], [456, yb], [456, yc]]);
      }
      // live annotations
      s += `<g class="live-block" transform="translate(722 ${Y - 22})">
        <text class="val" x="0" y="0">I<tspan font-size="8" dy="2">B</tspan></text><text class="live" id="sIb${i}" x="120" y="0" text-anchor="end"></text>
        <text class="val" x="0" y="15">I<tspan font-size="8" dy="2">C</tspan></text><text class="live" id="sIc${i}" x="120" y="15" text-anchor="end"></text>
        <text class="val" x="0" y="30">V<tspan font-size="8" dy="2">CE</tspan></text><text class="live" id="sVce${i}" x="120" y="30" text-anchor="end"></text>
      </g>`;
    }
    // ---- battery
    const bx = 300, bt = 642;
    s += tag(bx, 622, "+9V", "r");
    s += wire("VCC", [[bx, 622], [bx, bt]]);
    s += `<path class="w" d="M${bx - 14} ${bt} h28" stroke-width="2.2"/><path class="w" d="M${bx - 8} ${bt + 7} h16" stroke-width="3.2"/>`;
    s += wire("GND", [[bx, bt + 7], [bx, 672]]);
    s += ground(bx, 672);
    s += `<text class="ref" x="${bx + 22}" y="${bt + 2}">BT1</text><text class="val" x="${bx + 22}" y="${bt + 15}">9 V PP3</text>`;
    s += `<text class="live" id="sVcc" x="${bx + 22}" y="${bt + 28}"></text>`;
    // ---- title block
    const tx = 540, ty = 634;
    s += `<g class="tb"><rect x="${tx}" y="${ty}" width="324" height="72" fill="var(--sheet)" stroke="#9aa1ab"/>
      <line x1="${tx}" x2="${tx + 324}" y1="${ty + 26}" y2="${ty + 26}" stroke="#c9cdd3"/>
      <line x1="${tx}" x2="${tx + 324}" y1="${ty + 49}" y2="${ty + 49}" stroke="#c9cdd3"/>
      <line x1="${tx + 254}" x2="${tx + 254}" y1="${ty}" y2="${ty + 72}" stroke="#c9cdd3"/>
      <text class="t1" x="${tx + 10}" y="${ty + 18}">WATER-LEVEL MONITOR</text>
      <text x="${tx + 10}" y="${ty + 41}">Shaggar Institute of Technology · Electrical Eng.</text>
      <text x="${tx + 10}" y="${ty + 64}">Group 8 · 4-level probe indicator · 9 V</text>
      <text x="${tx + 264}" y="${ty + 18}">REV A</text>
      <text x="${tx + 264}" y="${ty + 41}">2026-12</text>
      <text x="${tx + 264}" y="${ty + 64}">SHEET 1/1</text></g>`;
    s = s.replace("<!--FLOWS-->", `<g>${flowLayer}</g>`);
    svg.innerHTML = s;
    svg.querySelectorAll(".flow").forEach((el) => { flows[+el.dataset.flow].el = el; });
    attachProbe(svg);
  }

  let flowOffset = new Float64Array(64);
  function drawSchematic(dtReal) {
    const d = sol.d, v = sol.v;
    const yl = SY(Math.min(S.level, 205));
    $("sWater").setAttribute("y", yl);
    $("sWater").setAttribute("height", 600 - yl);
    $("sSurf").setAttribute("y1", yl); $("sSurf").setAttribute("y2", yl);
    $("sSurf").setAttribute("opacity", S.level > 0.3 ? 1 : 0);
    const cur = Object.assign({}, d);
    cur.i_com = d.i_w1 + d.i_w2 + d.i_w3 + d.i_w4;
    for (const st of STAGES) {
      const i = st.id;
      cur["i_e" + i] = d["i_c" + i] + d["i_b" + i];
      $("sRw" + i).textContent = fR(rw[i - 1]);
      $("sEl" + i).setAttribute("stroke", S.level >= st.tip_mm ? "#5f84a8" : "#8b939e");
      $("sIb" + i).textContent = fI(d["i_b" + i]);
      $("sIc" + i).textContent = fI(d["i_c" + i]);
      $("sVce" + i).textContent = fV(d["v_ce" + i]);
      const on = Math.min(1, d["i_led" + i] / 5e-3);
      const el = $("sLed" + i);
      el.setAttribute("fill", on > 0.02 ? LEDC[st.colour].on : "var(--sheet)");
      el.setAttribute("fill-opacity", on > 0.02 ? 0.25 + 0.75 * on : 1);
    }
    $("sBz").setAttribute("fill", d.v_bz > BZ_ON ? "#f0b429" : "var(--sheet)");
    $("sVcc").textContent = fV(v.vcc);
    // moving dots: speed follows the logarithm of the branch current
    for (let k = 0; k < flows.length; k++) {
      const f = flows[k], a = Math.abs(cur[f.key] || 0);
      if (a < 2e-6 || !S.running) { f.el.setAttribute("opacity", a < 2e-6 ? 0 : 0.9); continue; }
      const sp = 6 + 9 * Math.log10(a / 1e-6);
      flowOffset[k] = (flowOffset[k] - sp * dtReal) % 1100;
      f.el.setAttribute("opacity", 0.9);
      f.el.setAttribute("stroke-dashoffset", flowOffset[k].toFixed(1));
    }
  }

  // node voltage lookup for hover probing
  function netVoltage(net) {
    if (net === "GND") return 0;
    if (net === "VCC") return sol.v.vcc;
    return sol.v[net.toLowerCase()];
  }
  function netInfo(net) {
    const d = sol.d;
    const lines = [`<b>${net === "VCC" ? "+9V" : net}</b>  ${fV(netVoltage(net))}`];
    const m = /^([PBCA])(\d)$/.exec(net);
    if (m) {
      const i = +m[2];
      if (m[1] === "P") lines.push(`water ${fR(rw[i - 1])} · ${fI(d["i_w" + i])}`);
      if (m[1] === "B") lines.push(`I_B ${fI(d["i_b" + i])} · I_RPD ${fI(d["i_pd" + i])}`);
      if (m[1] === "C") lines.push(`I_C ${fI(d["i_c" + i])}`);
      if (m[1] === "A") lines.push(`I_LED ${fI(d["i_led" + i])}`);
    }
    if (net === "VCC") lines.push(`battery ${fI(d.i_bat)}`);
    return lines.join("<br>");
  }
  function attachProbe(svg) {
    const stage = svg.parentElement, tip = stage.querySelector(".tip");
    svg.addEventListener("pointermove", (e) => {
      const net = e.target.dataset && e.target.dataset.net;
      if (!net || !sol) { tip.hidden = true; return; }
      tip.innerHTML = netInfo(net);
      const r = stage.getBoundingClientRect();
      tip.hidden = false;
      let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
      if (x + tip.offsetWidth > r.width - 6) x = e.clientX - r.left - tip.offsetWidth - 10;
      if (y + tip.offsetHeight > r.height - 6) y = e.clientY - r.top - tip.offsetHeight - 10;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
  }

  // ========================================================================
  //  Breadboard (assembly view: 830 tie-point board, probe harness, tank)
  // ========================================================================
  const BB = { p: 13, x0: 46 };
  const ROWY = { "T+": 308, "T-": 321, a: 350, b: 363, c: 376, d: 389, e: 402,
    f: 438, g: 451, h: 464, i: 477, j: 490, "B+": 519, "B-": 532 };
  const bx = (c) => BB.x0 + (c - 1) * BB.p;
  const railOk = (c) => c >= 2 && c <= 62 && (c - 2) % 6 < 5;
  const BAND = ["#111", "#7b4a24", "#d32f2f", "#f57c00", "#f2c500", "#2e7d32", "#1f4fbf", "#7b3fb3", "#888", "#f5f5f5"];
  const BAND_NAME = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];
  function bandIdx(ohm) {
    const e = Math.floor(Math.log10(ohm) + 1e-9) - 1;
    const sig = Math.round(ohm / Math.pow(10, e));
    return [Math.floor(sig / 10), sig % 10, e];
  }
  const bands = (ohm) => bandIdx(ohm).map((k) => BAND[k]).concat(["#c9a227"]);
  // tank above the board, probes hang from a holder on the rim
  const BT = { x0: 712, x1: 862, floor: 250, k: 0.9, holder: 52 };
  const bY = (h) => BT.floor - h * BT.k;
  const BPX = { COM: 846, LOW: 818, MEDIUM: 793, HIGH: 768, FULL: 743 };

  function rounded(pts, r) {                        // polyline with rounded corners
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let k = 1; k < pts.length - 1; k++) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], [x2, y2] = pts[k + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
      const q = Math.min(r, l1 / 2, l2 / 2);
      d += ` L${x1 - (x1 - x0) / l1 * q} ${y1 - (y1 - y0) / l1 * q} Q${x1} ${y1} ${x1 + (x2 - x1) / l2 * q} ${y1 + (y2 - y1) / l2 * q}`;
    }
    const e = pts[pts.length - 1];
    return d + ` L${e[0]} ${e[1]}`;
  }
  function bbResistor(x1, y1, x2, y2, ohm) {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
    const bl = Math.min(26, L - 8), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    let s = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9ba1a8" stroke-width="1.6"/>`;
    s += `<g transform="translate(${mx} ${my}) rotate(${ang})"><rect x="${-bl / 2}" y="-4.2" width="${bl}" height="8.4" rx="3.6" fill="#dcc79d" stroke="#ad986d" stroke-width=".8"/>`;
    const pos = [-0.32, -0.15, 0.02, 0.3];
    bands(ohm).forEach((c, k) => { s += `<rect x="${pos[k] * bl - 1.2}" y="-4.2" width="2.4" height="8.4" fill="${c}"/>`; });
    return s + `</g>`;
  }
  function bbWire(d, col) {
    const under = col === "#f4f4f2" ? "#9da3ab" : "rgba(0,0,0,.35)";
    return `<path d="${d}" stroke="${under}" stroke-width="4.4" fill="none" stroke-linecap="round"/>` +
      `<path d="${d}" stroke="${col}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  }
  const end = (x, y) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#b8bec5"/>`;
  const WCOL = { black: "#2a2d31", red: "#d23a2f", white: "#f4f4f2" };

  function buildBreadboard() {
    const svg = $("bbSvg"), bb = CFG.breadboard;
    svg.classList.add("sch");
    let s = "";
    // board
    s += `<rect x="24" y="290" width="852" height="262" rx="6" fill="#f8f8f5" stroke="#d3d4d0"/>`;
    s += `<rect x="24" y="414" width="852" height="12" fill="#ececE8"/>`;
    for (const [y, c] of [[299, "#d23a2f"], [330, "#1f4fbf"], [510, "#d23a2f"], [541, "#1f4fbf"]])
      s += `<line x1="40" x2="860" y1="${y}" y2="${y}" stroke="${c}" stroke-width="1.2" opacity=".75"/>`;
    s += `<g font-size="9" fill="#9aa0a7" font-family="var(--mono)">`;
    for (const r of "abcdefghij")
      s += `<text x="34" y="${ROWY[r] + 3}" text-anchor="middle">${r}</text><text x="866" y="${ROWY[r] + 3}" text-anchor="middle">${r}</text>`;
    for (let c = 1; c <= 63; c++) if (c === 1 || c % 5 === 0)
      s += `<text x="${bx(c)}" y="340" text-anchor="middle">${c}</text><text x="${bx(c)}" y="505" text-anchor="middle">${c}</text>`;
    s += `<text x="34" y="311" text-anchor="middle" fill="#d23a2f">+</text><text x="34" y="324" text-anchor="middle" fill="#1f4fbf">−</text>`;
    s += `<text x="34" y="522" text-anchor="middle" fill="#d23a2f">+</text><text x="34" y="535" text-anchor="middle" fill="#1f4fbf">−</text></g>`;
    // hover areas: strips and rails
    const nets = bb.nets;
    for (let c = 1; c <= 63; c++) for (const bank of ["top", "bot"]) {
      const net = nets[bank + c];
      if (net) s += `<rect data-net="${net}" x="${bx(c) - 6}" y="${(bank === "top" ? ROWY.a : ROWY.f) - 6}" width="12" height="64" rx="3" fill="transparent"/>`;
    }
    for (const r of ["T+", "T-", "B+", "B-"])
      s += `<rect data-net="${nets[r]}" x="40" y="${ROWY[r] - 6}" width="820" height="12" fill="transparent"/>`;
    s += `<g fill="#44484e" pointer-events="none">`;
    for (let c = 1; c <= 63; c++) {
      for (const r of "abcdefghij") s += `<rect x="${bx(c) - 2.4}" y="${ROWY[r] - 2.4}" width="4.8" height="4.8" rx=".8"/>`;
      if (railOk(c)) for (const r of ["T+", "T-", "B+", "B-"])
        s += `<rect x="${bx(c) - 2.4}" y="${ROWY[r] - 2.4}" width="4.8" height="4.8" rx=".8"/>`;
    }
    s += `</g><g pointer-events="none">`;

    const L = {};
    for (const l of bb.leads) L[l.ref + "." + l.pin] = [bx(l.col), ROWY[l.row]];
    const V = CFG.values;
    // jumpers
    for (const w of bb.wires) {
      const x1 = bx(w.from[1]), y1 = ROWY[w.from[0]], x2 = bx(w.to[1]), y2 = ROWY[w.to[0]];
      let d = `M${x1} ${y1} L${x2} ${y2}`;
      if (Math.abs(y2 - y1) > 120) d = rounded([[x1, y1], [x1 + 8, y1 + 10], [x2 + 8, y2 - 10], [x2, y2]], 8);
      s += bbWire(d, WCOL[w.colour]) + end(x1, y1) + end(x2, y2);
    }
    // resistors
    for (const st of STAGES) {
      const i = st.id;
      s += bbResistor(...L["RB" + i + ".1"], ...L["RB" + i + ".2"], V.R_B);
      s += bbResistor(...L["RPD" + i + ".1"], ...L["RPD" + i + ".2"], V.R_PD);
      s += bbResistor(...L["RL" + i + ".2"], ...L["RL" + i + ".1"], V.R_LED);
    }
    // transistors (TO-92 from above, flat face toward the viewer: C B E)
    for (const st of STAGES) {
      const [x, y] = L["Q" + st.id + ".B"];
      s += `<path d="M${x - 12.5} ${y + 4} A12.5 12.5 0 0 1 ${x + 12.5} ${y + 4} Z" fill="#26292e" stroke="#111" stroke-width=".6"/>`;
      s += `<text x="${x}" y="${y + 1.5}" text-anchor="middle" font-size="6.5" font-weight="600" fill="#c9ced4" font-family="var(--mono)">Q${st.id}</text>`;
    }
    // LEDs
    for (const st of STAGES) {
      const [xk, y] = L["D" + st.id + ".K"], [xa] = L["D" + st.id + ".A"];
      const x = (xk + xa) / 2, c = LEDC[st.colour];
      s += `<line x1="${xk}" y1="${y}" x2="${x - 2}" y2="${y - 5}" stroke="#9ba1a8" stroke-width="1.4"/>`;
      s += `<line x1="${xa}" y1="${y}" x2="${x + 2}" y2="${y - 5}" stroke="#9ba1a8" stroke-width="1.4"/>`;
      s += `<circle id="bGlow${st.id}" cx="${x}" cy="${y - 7}" r="24" fill="${c.on}" opacity="0"/>`;
      s += `<circle id="bLed${st.id}" cx="${x}" cy="${y - 7}" r="7.4" fill="${c.off}" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>`;
      s += `<path d="M${x - 5.2} ${y - 12} a7.4 7.4 0 0 0 0 10" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/>`;
    }
    // buzzer (12 mm, 7.6 mm pin pitch)
    {
      const [xm, y] = L["BZ1.-"], [xp] = L["BZ1.+"], x = (xm + xp) / 2;
      s += `<circle id="bBzRing" cx="${x}" cy="${y}" r="24" fill="none" stroke="#f0b429" stroke-width="2" opacity="0"/>`;
      s += `<circle cx="${x}" cy="${y}" r="20" fill="#1f2226" stroke="#0e0f11"/>`;
      s += `<circle cx="${x}" cy="${y}" r="15" fill="none" stroke="#33373d"/>`;
      s += `<circle cx="${x}" cy="${y}" r="3.2" fill="#0b0c0e"/>`;
      s += `<text x="${xp - 4}" y="${y - 9}" font-size="8" fill="#9aa0a7">+</text>`;
    }
    s += `</g>`;
    // 9 V battery lying on the bench, snap wires to the top rails
    s += `<g transform="translate(70 168)">
      <rect x="0" y="0" width="128" height="58" rx="5" fill="#2b2f35"/>
      <rect x="0" y="0" width="34" height="58" rx="5" fill="#3a3f46"/><rect x="24" y="0" width="10" height="58" fill="#3a3f46"/>
      <rect x="-11" y="8" width="12" height="15" rx="2" fill="#b7bcc2"/><rect x="-10" y="34" width="11" height="17" rx="2" fill="#b7bcc2"/>
      <text x="80" y="36" text-anchor="middle" font-size="20" font-weight="700" fill="#e6e8eb" font-family="var(--sans)">9V</text>
      <text x="80" y="50" text-anchor="middle" font-size="7" fill="#9aa0a7" font-family="var(--mono)">PP3 ALKALINE</text></g>`;
    s += bbWire(rounded([[60, 184], [48, 184], [48, 250], ...[L["BT1.+"]]], 10), WCOL.red);
    s += bbWire(rounded([[61, 211], [54, 211], [54, 262], [L["BT1.-"][0] + 8, 262], L["BT1.-"]], 8), WCOL.black);
    s += end(...L["BT1.+"]) + end(...L["BT1.-"]);
    s += `<text class="live" id="bVcc" x="134" y="244" text-anchor="middle"></text>`;
    // assembly notes
    const bi = (ohm) => bandIdx(ohm).map((k) => BAND_NAME[k]).join("–") + "–gold";
    s += `<g font-size="10.5" fill="#4b5563" font-family="var(--sans)">
      <text x="250" y="60" font-weight="600" fill="#1b1f24" font-size="11.5">Assembly</text>
      <text x="250" y="80">Q1–Q4  BC547B, flat face toward you: C · B · E (left to right)</text>
      <text x="250" y="98">RB1–RB4  ${V.R_B / 1e3} kΩ  ${bi(V.R_B)}</text>
      <text x="250" y="116">RPD1–RPD4  ${V.R_PD / 1e3} kΩ  ${bi(V.R_PD)}</text>
      <text x="250" y="134">RL1–RL4  ${V.R_LED / 1e3} kΩ  ${bi(V.R_LED)}</text>
      <text x="250" y="152">LED long leg (anode) toward the resistor RL</text>
      <text x="250" y="170">Probe leads: <tspan fill="${WIRE.COM}">COM</tspan> · <tspan fill="${WIRE.LOW}">LOW</tspan> · <tspan fill="${WIRE.MEDIUM}">MED</tspan> · <tspan fill="#a8870f">HIGH</tspan> · <tspan fill="${WIRE.FULL}">FULL</tspan></text>
      <text x="250" y="188">Battery-powered only: never connect to mains or the pump</text></g>`;
    // tank and probe harness
    const top = bY(205);
    s += `<rect id="bWater" x="${BT.x0}" width="${BT.x1 - BT.x0}" y="${BT.floor}" height="0" fill="var(--water)" opacity=".9"/>`;
    s += `<path d="M${BT.x0 - 3} ${top} V${BT.floor + 3} H${BT.x1 + 3} V${top}" fill="none" stroke="#4a525e" stroke-width="2.6"/>`;
    s += `<rect x="${BT.x0 + 6}" y="${BT.holder}" width="${BT.x1 - BT.x0 - 12}" height="7" rx="1.5" fill="#c9cdd3" stroke="#6b7380"/>`;
    const order = [["COM", "P0.1"], ["LOW", "P1.1"], ["MEDIUM", "P2.1"], ["HIGH", "P3.1"], ["FULL", "P4.1"]];
    order.forEach(([nm, lead], k) => {
      const [hx, hy] = L[lead], px = BPX[nm];
      const yr = 258 + 6 * k, xv = 650 + 11 * k, yt = 12 + 8 * k;
      const d = rounded([[hx, hy], [hx, yr], [xv, yr], [xv, yt], [px, yt], [px, BT.holder + 2]], 5);
      const net = nm === "COM" ? "VCC" : "P" + STAGES.find((q) => q.name === nm).id;
      s += `<path d="${d}" stroke="rgba(0,0,0,.3)" stroke-width="4.2" fill="none" stroke-linecap="round"/>`;
      s += `<path d="${d}" stroke="${WIRE[nm]}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`;
      s += `<path d="${d}" stroke="transparent" stroke-width="9" fill="none" data-net="${net}"/>`;
      s += end(hx, hy);
    });
    const cy = bY(CFG.probe.common_h_mm);
    s += `<path d="M${BPX.COM} ${BT.holder + 7} V${cy}" stroke="#30363e" stroke-width="2.2"/>`;
    s += `<path d="M${BPX.COM} ${cy} H${BPX.COM - CFG.probe.common_len_mm * 1.25}" stroke="#9aa3ae" stroke-width="2.8" stroke-linecap="round"/>`;
    for (const st of STAGES) {
      const x = BPX[st.name], yt = bY(st.tip_mm), yb = bY(st.tip_mm + CFG.probe.exposed_mm);
      s += `<path d="M${x} ${BT.holder + 7} V${yb}" stroke="#30363e" stroke-width="2.2"/>`;
      s += `<path d="M${x} ${yb} V${yt}" stroke="#9aa3ae" stroke-width="2.8" stroke-linecap="round"/>`;
    }
    svg.setAttribute("viewBox", "0 0 900 572");
    svg.innerHTML = s;
    attachProbe(svg);
  }

  function drawBreadboard() {
    const d = sol.d;
    for (const st of STAGES) {
      const i = st.id, a = d["i_led" + i], on = Math.min(1, a / 5e-3), c = LEDC[st.colour];
      $("bLed" + i).setAttribute("fill", on > 0.02 ? c.on : c.off);
      $("bLed" + i).setAttribute("fill-opacity", on > 0.02 ? 0.55 + 0.45 * on : 1);
      $("bGlow" + i).setAttribute("opacity", (0.35 * on).toFixed(3));
    }
    const bzOn = d.v_bz > BZ_ON;
    $("bBzRing").setAttribute("opacity", bzOn ? (0.4 + 0.5 * Math.abs(Math.sin(S.t * 12))).toFixed(2) : 0);
    const y = bY(Math.min(S.level, 205));
    $("bWater").setAttribute("y", y);
    $("bWater").setAttribute("height", Math.max(0, BT.floor - y));
    $("bVcc").textContent = fV(sol.v.vcc);
  }

  // ========================================================================
  //  Indicator panel, measurements, supply
  // ========================================================================
  function buildPanel() {
    let s = `<div class="leds">`;
    for (const st of [...STAGES].reverse()) {
      const c = LEDC[st.colour];
      s += `<div class="led"><span class="dome" id="fLed${st.id}" style="--off:${c.off};--on:${c.on}"><i></i></span>${st.name}<em id="fI${st.id}"></em></div>`;
    }
    s += `</div><div class="bz"><div class="grille" id="fBz"></div><span id="fBzTxt">ALARM</span></div>`;
    $("front").innerHTML = s;
    const dot = (st) => `<i style="background:${LEDC[st.colour].on}"></i>${NAMES[st.name]}`;
    $("meas").querySelector("tbody").innerHTML = STAGES.map((st) =>
      `<tr><td>${dot(st)}</td><td id="mR${st.id}"></td><td id="mL${st.id}"></td><td id="mV${st.id}"></td><td class="mode" id="mM${st.id}"></td></tr>`).join("");
    $("meas2").querySelector("tbody").innerHTML = STAGES.map((st) =>
      `<tr><td>${dot(st)}</td><td id="nB${st.id}"></td><td id="nC${st.id}"></td><td id="nV${st.id}"></td><td class="mode" id="nM${st.id}"></td></tr>`).join("");
    $("supply").innerHTML = `<div><dt>Supply</dt><dd id="sV"></dd></div><div><dt>Current</dt><dd id="sI"></dd></div><div><dt>Battery life</dt><dd id="sL"></dd></div>`;
    $("rwBars").innerHTML = STAGES.map((st) =>
      `<div class="rwb"><b style="color:${LEDC[st.colour].on}">${NAMES[st.name]}</b><span class="tr"><i id="rb${st.id}" style="background:${LEDC[st.colour].on}"></i></span><span id="rv${st.id}"></span></div>`).join("");
  }

  function drawPanel() {
    const d = sol.d;
    let nOn = 0;
    for (const st of STAGES) {
      const i = st.id, a = d["i_led" + i], on = Math.min(1, a / 5e-3);
      const el = $("fLed" + i);
      el.style.setProperty("--lit", on < 0.01 ? 0 : (0.3 + 0.7 * on).toFixed(3));
      el.style.setProperty("--glow", (0.85 * on).toFixed(3));
      $("fI" + i).textContent = a >= 1e-4 ? (a * 1e3).toFixed(1) + " mA" : "";
      if (a >= LED_ON) nOn++;
    }
    const bz = d.v_bz > BZ_ON;
    $("fBz").classList.toggle("on", bz);
    $("fBzTxt").classList.toggle("on", bz);
    const st = $("sysState");
    st.textContent = bz ? "FULL · alarm" : ["Below LOW probe", "LOW", "MEDIUM", "HIGH", "FULL"][nOn];
    st.classList.toggle("alarm", bz);
  }

  let lastTable = -1;
  const modeOf = (ic, vce) => (ic < 1e-6 ? "OFF" : vce < 0.2 ? "SAT" : "ACT");
  function setMode(el, mode) { el.textContent = mode; el.className = "mode " + (mode === "SAT" ? "sat" : mode === "ACT" ? "act" : ""); }
  function drawTable(now) {
    if (now - lastTable < 120) return;
    lastTable = now;
    const d = sol.d;
    for (const st of STAGES) {
      const i = st.id, ic = d["i_c" + i], vce = d["v_ce" + i], mode = modeOf(ic, vce);
      if (S.view === "sim") {
        $("mR" + i).textContent = fR(rw[i - 1]);
        $("mL" + i).textContent = fI(d["i_led" + i]);
        $("mV" + i).textContent = vce.toFixed(2);
        setMode($("mM" + i), mode);
      } else if (S.view === "circuit") {
        $("nB" + i).textContent = fI(d["i_b" + i]);
        $("nC" + i).textContent = fI(ic);
        $("nV" + i).textContent = vce.toFixed(2);
        setMode($("nM" + i), mode);
        // log scale 100 Ω .. 1 GΩ, shorter bar = lower resistance (better contact)
        const r = rw[i - 1], f = Math.max(0, Math.min(1, (Math.log10(r) - 2) / 7));
        $("rb" + i).style.width = (100 * (1 - f)).toFixed(1) + "%";
        $("rv" + i).textContent = fR(r);
      }
    }
    const ib = d.i_bat;
    $("sV").innerHTML = sol.v.vcc.toFixed(2) + " <small>V</small>";
    $("sI").innerHTML = (ib * 1e3).toFixed(ib < 0.01 ? 3 : 1) + " <small>mA</small>";
    const h = 550 / Math.max(ib * 1e3, 1e-9);
    $("sL").innerHTML = ib < 1e-6 ? "idle" : h > 999 ? ">999 <small>h</small>" : h.toFixed(h < 10 ? 1 : 0) + " <small>h</small>";
  }

  // ========================================================================
  //  Recorder: level trace and indicator lanes
  // ========================================================================
  const REC = { span: 180, dt: 0.25, buf: [], last: -1 };
  function record() {
    if (S.t - REC.last < REC.dt) return;
    REC.last = S.t;
    const d = sol.d;
    REC.buf.push({ t: S.t, h: S.level, led: STAGES.map((st) => d["i_led" + st.id]), bz: d.v_bz });
    while (REC.buf.length && REC.buf[0].t < S.t - REC.span - 5) REC.buf.shift();
  }
  function buildLegend() {
    let s = `<span><i style="background:#38bdf8"></i>Level</span>`;
    for (const st of STAGES) s += `<span><i style="background:${LEDC[st.colour].on}"></i>${NAMES[st.name]}</span>`;
    s += `<span><i style="background:#fbbf24"></i>Buzzer</span>`;
    $("legend").innerHTML = s;
  }
  function drawScope() {
    const cv = $("scope"), dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const L = 50, R = 8, T = 4, B = 16;
    const pw = W - L - R, ph = H - T - B;
    const laneH = 9, lanes = 5, gap = 3;
    const ah = ph - lanes * (laneH + gap) - 6;
    const t1 = Math.max(S.t, REC.span), t0 = t1 - REC.span;
    const xt = (t) => L + (t - t0) / REC.span * pw;
    g.font = "10px ui-monospace, Menlo, Consolas, monospace";
    g.textBaseline = "middle";
    g.strokeStyle = "rgba(148,163,184,.12)"; g.lineWidth = 1; g.fillStyle = "#6f7a8c";
    for (let h = 0; h <= 200; h += 100) {
      const y = T + ah - h / 200 * ah;
      g.beginPath(); g.moveTo(L, y + 0.5); g.lineTo(L + pw, y + 0.5); g.stroke();
      g.textAlign = "right"; g.fillText(h + " mm", L - 6, y);
    }
    for (let t = Math.ceil(t0 / 30) * 30; t <= t1; t += 30) {
      const x = Math.round(xt(t)) + 0.5;
      g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke();
      g.textAlign = "center";
      const m = Math.floor(t / 60), s = Math.round(t % 60);
      g.fillText(m + ":" + String(s).padStart(2, "0"), x, H - 6);
    }
    g.setLineDash([3, 4]);
    for (const st of STAGES) {
      const y = Math.round(T + ah - st.tip_mm / 200 * ah) + 0.5;
      g.strokeStyle = LEDC[st.colour].on; g.globalAlpha = 0.35;
      g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;
    const buf = REC.buf;
    // filled level area
    const grad = g.createLinearGradient(0, T, 0, T + ah);
    grad.addColorStop(0, "rgba(56,189,248,.35)"); grad.addColorStop(1, "rgba(56,189,248,0)");
    g.beginPath();
    let first = true, lastX = L;
    for (const p of buf) {
      if (p.t < t0) continue;
      const x = xt(p.t), y = T + ah - p.h / 200 * ah;
      if (first) { g.moveTo(x, T + ah); g.lineTo(x, y); first = false; } else g.lineTo(x, y);
      lastX = x;
    }
    if (!first) { g.lineTo(lastX, T + ah); g.closePath(); g.fillStyle = grad; g.fill(); }
    g.strokeStyle = "#38bdf8"; g.lineWidth = 1.8;
    g.beginPath(); first = true;
    for (const p of buf) {
      if (p.t < t0) continue;
      const x = xt(p.t), y = T + ah - p.h / 200 * ah;
      if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y);
    }
    g.stroke();
    const names = STAGES.map((st) => NAMES[st.name]).concat(["BUZZ"]);
    for (let k = 0; k < lanes; k++) {
      const y = T + ah + 6 + k * (laneH + gap);
      g.fillStyle = "rgba(255,255,255,.04)"; g.fillRect(L, y, pw, laneH);
      g.fillStyle = "#6f7a8c"; g.textAlign = "right"; g.fillText(names[k], L - 6, y + laneH / 2);
      g.fillStyle = k < 4 ? LEDC[STAGES[k].colour].on : "#fbbf24";
      let run = null;
      for (let j = 0; j < buf.length; j++) {
        const p = buf[j];
        if (p.t < t0) continue;
        const on = k < 4 ? p.led[k] >= LED_ON : p.bz >= BZ_ON;
        if (on && run === null) run = xt(p.t);
        const end = j === buf.length - 1;
        if (run !== null && (!on || end)) { g.fillRect(run, y + 1.5, xt(p.t) - run, laneH - 3); run = null; }
      }
    }
    g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1;
    const xn = Math.round(xt(S.t)) + 0.5;
    g.beginPath(); g.moveTo(xn, T); g.lineTo(xn, T + ph); g.stroke();
  }

  // ========================================================================
  //  Analysis and Design sections (static pages built from SPICE results)
  // ========================================================================
  const D = window.DATA || {};
  const R = D.results || {};
  const fig = (key, cap) => D.figs && D.figs[key]
    ? `<figure><img src="${D.figs[key]}" alt="${esc(cap)}" loading="lazy"><figcaption>${cap}</figcaption></figure>` : "";
  function pill(state, colour) {
    return `<span class="pill ${state === "ON" ? "on" : "off"}" style="--c:${colour}">${state}</span>`;
  }
  function buildAnalysis() {
    const checks = R.checks || [], mc = R.monte_carlo || {}, sw = (R.transient || {}).switching || [], eng = D.engine || {};
    const nPass = checks.filter((c) => c.pass).length;
    const worstSw = sw.length ? Math.max(...sw.map((s) => Math.abs(s.on_mm - s.tip_mm))) : 0;
    let s = `<div class="hero"><div><h1>Every number on this page comes from <em>ngspice</em></h1>
      <p>The circuit was simulated with the manufacturer's BC547B transistor model, fitted LED models and a physical model of the water between the probes. The same equations run live in the Simulator and Circuit sections.</p></div>
      <div class="kpis">
        <div class="kpi ok"><b>${nPass}<small>/ ${checks.length}</small></b><span>automated checks pass</span></div>
        <div class="kpi"><b>${(mc.cases || 0).toLocaleString("en-US")}</b><span>Monte Carlo cases, ${mc.n_fail || 0} wrong</span></div>
        <div class="kpi"><b>${worstSw.toFixed(1)}<small>mm</small></b><span>worst switching error</span></div>
        <div class="kpi"><b>${eng.worst_v ? (eng.worst_v * 1e6).toFixed(0) : "–"}<small>µV</small></b><span>browser engine vs ngspice</span></div>
      </div></div>`;
    // truth table with water selector
    s += `<h2>Truth table</h2><p class="lead">The five conditions of the progress report, simulated with three kinds of water. Currents are LED currents at a fresh 9 V battery.</p>
      <div class="panel"><div class="row" style="margin:0 0 10px"><span class="muted">Water</span><div class="seg" id="ttWater">` +
      ["Rain", "Tap", "Borehole"].map((w) => `<button data-w="${w}" class="${w === "Tap" ? "on" : ""}">${w}</button>`).join("") +
      `</div></div><table class="t" id="ttTable"></table></div>`;
    s += `<h2>Fill and drain</h2><p class="lead">Transient simulation with the water level as an input: the tank fills to 192 mm in two minutes, holds, then drains. Each stage switches exactly once each way.</p>
      <div class="grid2">${fig("fill_drain_transient", "Water level, LED currents and buzzer voltage against time (ngspice transient).")}
      <div class="panel"><h4>Switching heights</h4><p>Where each output turns on while filling and off while draining.</p>
      <table class="t"><thead><tr><th>Stage</th><th class="n">Probe tip</th><th class="n">On at</th><th class="n">Off at</th></tr></thead><tbody>` +
      sw.map((x) => `<tr><td>${x.stage}</td><td class="n mono">${x.tip_mm} mm</td><td class="n mono">${x.on_mm.toFixed(1)} mm</td><td class="n mono">${x.off_mm.toFixed(1)} mm</td></tr>`).join("") +
      `</tbody></table></div></div>`;
    s += `<h2>Margins</h2><p class="lead">Real water gives a few kilohms between the probes, far inside the region where the stages switch fully; a dry probe is open circuit. The indication therefore does not depend on the exact water quality.</p>
      <div class="grid2">${fig("transfer_characteristic", "LED current and buzzer voltage against the probe resistance, with the ranges of real water shaded.")}
      ${fig("monte_carlo", `${(mc.boards || 0).toLocaleString("en-US")} simulated boards with real part tolerances, battery 6.5–9.6 V and water 60–900 µS/cm.`)}</div>`;
    s += `<div class="grid2" style="margin-top:14px">${fig("moisture_leakage", "A condensation film across a dry probe: with the 47 kΩ pull-down a 1 MΩ film leaves the LEDs dark.")}
      ${fig("battery_discharge", "Indication against battery voltage: correct down to 5.5 V.")}</div>`;
    // ratings
    s += `<h2>Component ratings</h2><p class="lead">Worst case: fresh 9.6 V battery, borehole water, tank full.</p><div class="panel">` +
      Object.entries(R.ratings || {}).map(([k, x]) => `<div class="meter"><span>${esc(k.replace(/ \(.*\)/, ""))}</span><span class="tr"><i style="width:${Math.min(100, 100 * x.value / x.limit).toFixed(1)}%"></i></span><span>${x.value.toFixed(x.value < 10 ? 2 : 1)} / ${x.limit} ${(/\((.*)\)/.exec(k) || [, ""])[1]}</span></div>`).join("") +
      `</div>`;
    // design space
    s += `<h2>Choosing the resistors</h2><p class="lead">Nine combinations of base resistor and pull-down were simulated. The selected pair detects weak water, ignores moisture on the probe holder and keeps the probe current (and corrosion) low.</p>
      <div class="panel"><table class="t"><thead><tr><th>R<sub>B</sub></th><th>R<sub>PD</sub></th><th class="n">Weakest water detected</th><th class="n">Moisture tolerated</th><th class="n">Probe current</th><th></th></tr></thead><tbody>` +
      (R.design_space || []).map((x) => `<tr${x.selected ? ' style="background:rgba(79,140,255,.10)"' : ""}><td class="mono">${x.R_B / 1e3} kΩ</td><td class="mono">${x.R_PD / 1e3} kΩ</td><td class="n mono">${x.sigma_min.toFixed(0)} µS/cm</td><td class="n mono">${(x.leak_tolerated_ohm / 1e3).toFixed(0)} kΩ</td><td class="n mono">${x.probe_current_mA.toFixed(2)} mA</td><td>${x.selected ? '<span class="pass">SELECTED</span>' : ""}</td></tr>`).join("") +
      `</tbody></table></div>`;
    s += `<h2>All checks</h2><div class="panel"><table class="t"><tbody>` +
      checks.map((c) => `<tr><td>${esc(c.name)}</td><td class="mono muted">${esc(c.detail || "")}</td><td class="n">${c.pass ? '<span class="pass">PASS</span>' : '<span class="fail">FAIL</span>'}</td></tr>`).join("") +
      `</tbody></table></div>`;
    s += `<footer class="doc-foot">Reproduce everything with <span class="mono">./run_all.sh</span> (Python, ngspice, Node.js). Click a figure to enlarge it.</footer>`;
    $("analysis").innerHTML = s;
    const tt = (w) => {
      const rows = (R.truth_table || []).filter((r) => r.water === w);
      $("ttTable").innerHTML = `<thead><tr><th>Water condition</th><th class="n">Level</th>${STAGES.map((st) => `<th>${st.name}</th>`).join("")}<th>Buzzer</th><th class="n">Battery</th><th></th></tr></thead><tbody>` +
        rows.map((r) => `<tr><td>${esc(r.condition)}</td><td class="n mono">${r.level_mm} mm</td>` +
          r.leds.map((x, k) => `<td>${pill(x, LEDC[STAGES[k].colour].on)} <span class="mono muted">${x === "ON" ? r.i_led_mA[k].toFixed(1) + " mA" : ""}</span></td>`).join("") +
          `<td>${pill(r.buzzer, "#fbbf24")}</td><td class="n mono">${r.i_bat_mA.toFixed(1)} mA</td><td class="n">${r.pass ? '<span class="pass">✓</span>' : '<span class="fail">✗</span>'}</td></tr>`).join("") + `</tbody>`;
    };
    tt("Tap");
    $("ttWater").querySelectorAll("button").forEach((b) => { b.onclick = () => { tt(b.dataset.w); $("ttWater").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); }; });
  }
  function buildDesign() {
    const V = CFG.values;
    const chain = [
      ["#38bdf8", "Water", "conducts between the common probe (+9 V) and a level probe"],
      ["#a3adbd", "Probe", `bare 10 mm stainless tip at ${STAGES.map((s) => s.tip_mm).join(", ")} mm`],
      ["#fbbf24", "Base resistor", `${V.R_B / 1e3} kΩ limits the current; ${V.R_PD / 1e3} kΩ pull-down rejects leakage`],
      ["#a78bfa", "BC547B", "saturates (V<sub>CE</sub> ≈ 0.05 V) and sinks the LED current"],
      ["#34d399", "LED + buzzer", `${V.R_LED / 1e3} kΩ sets about 5.7 mA; the FULL stage sounds the buzzer`],
    ];
    const rows = CFG.water_presets.map((w) => {
      const r1 = probeResistance(CFG, 40, 40, w.sigma, 0, CFG.r_leak_dry), r2 = probeResistance(CFG, 50, 40, w.sigma, 0, CFG.r_leak_dry);
      return `<tr><td>${w.label}</td><td class="n mono">${w.sigma}</td><td class="n mono">${fR(r1)}</td><td class="n mono">${fR(r2)}</td></tr>`;
    }).join("");
    const repo = D.repo || "";
    let s = `<div class="hero"><div><h1>A four-level indicator from <em>four transistors</em></h1>
      <p>Conductive probes in the tank switch four BC547B stages. Each stage lights one LED as the water rises past its probe, and the FULL stage sounds an active buzzer. Everything runs from an isolated 9 V battery, with no microcontroller.</p></div>
      <div class="kpis"><div class="kpi"><b>4</b><span>levels: 40 · 90 · 140 · 180 mm</span></div><div class="kpi"><b>9<small>V</small></b><span>PP3 battery</span></div>
      <div class="kpi"><b>${(V.R_B / 1e3)}<small>kΩ</small></b><span>base resistor</span></div><div class="kpi"><b>${(V.R_PD / 1e3)}<small>kΩ</small></b><span>pull-down</span></div></div></div>`;
    s += `<h2>Signal path</h2><p class="lead">One stage, from the water to the light. The four stages are identical apart from the probe height and LED colour.</p><div class="flowchain">` +
      chain.map(([c, a, b]) => `<div><i style="background:${c}"></i><b>${a}</b><span>${b}</span></div>`).join("") + `</div>`;
    s += `<h2>Design decisions</h2><div class="grid2">
      <div class="panel"><h4>Base resistor ${V.R_B / 1e3} kΩ</h4><p>10 kΩ detects slightly weaker water but doubles the DC current through the probes, which corrodes them. 47 kΩ starves the FULL stage, whose transistor carries the LED and the buzzer. 22 kΩ works from about 53 µS/cm.</p></div>
      <div class="panel"><h4>Pull-down ${V.R_PD / 1e3} kΩ (changed from 100 kΩ)</h4><p>With 100 kΩ a moisture film below about 1.4 MΩ on a dry probe lights the LED, so condensation would give a false LOW. 47 kΩ moves the limit to about 650 kΩ.</p></div>
      <div class="panel"><h4>LED resistor ${V.R_LED / 1e3} kΩ</h4><p>(9 − V<sub>f</sub> − 0.05 V) / 1.2 kΩ gives 4.8 to 5.8 mA: clearly lit and far below the 20 mA rating.</p></div>
      <div class="panel"><h4>Buzzer on the FULL stage</h4><p>The buzzer is in parallel with the blue LED and RL4. Q4 carries up to 29 mA, under a third of its 100 mA rating.</p></div></div>`;
    s += `<h2>Water as a circuit element</h2><p class="lead">The water between two probes is modelled as the spreading resistance of each wire electrode, R = ln(2L/a) / (2πσL).</p>
      <div class="grid2"><div class="panel"><table class="t"><thead><tr><th>Water</th><th class="n">µS/cm</th><th class="n">Tip just touching</th><th class="n">Tip fully wet</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="panel"><h4>Limitations</h4><p><b>Electrolysis.</b> The probes carry DC, and the common probe is the anode that corrodes. Use a thick stainless rod for it, or drive the probes with AC or a push-to-check button in a permanent installation.</p>
      <p><b>No pump control.</b> The circuit warns a person. It must never be connected to mains or to the pump wiring.</p>
      <p><b>Discrete levels.</b> Four steps, not a continuous percentage.</p></div></div>`;
    s += `<h2>Project</h2><div class="grid2"><div class="panel"><h4>Electronic Water-Level Monitoring System for SIT Water Storage Tanks</h4>
      <p>Department of Electrical Engineering, Group 8, Shaggar Institute of Technology, 2026.<br>Tarik Sisay, Yemsrach Mihret, Girma Damoz, Segni Seyoum, Kenenisa Tamene.</p></div>
      <div class="panel links"><h4>Documents</h4><p>` + [["Design and simulation report", "docs/design_report.md"], ["Wiring and build sheet", "docs/wiring.md"], ["Bill of materials", "docs/bom.csv"], ["Full simulation results", "docs/simulation_results.md"], ["SPICE netlist", "spice/water_level_monitor.cir"], ["Source code", ""]]
        .map(([t, p]) => `<a href="${repo}${p ? "/blob/main/" + p : ""}" target="_blank" rel="noopener">${t}</a>`).join("<br>") + `</p></div></div>`;
    $("design").innerHTML = s;
    $("bomT").innerHTML = (D.bom || []).map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[3])}</td></tr>`).join("");
  }
  document.addEventListener("click", (e) => {
    const img = e.target.closest && e.target.closest("figure img");
    if (img) {
      const lb = document.createElement("div");
      lb.className = "lightbox";
      lb.innerHTML = `<img src="${img.src}" alt="">`;
      lb.onclick = () => lb.remove();
      document.body.appendChild(lb);
    }
  });

  // ========================================================================
  //  Buzzer sound (an active buzzer: fixed tone when powered)
  // ========================================================================
  let ac = null, osc = null, gain = null;
  function ensureAudio() {
    if (ac) return;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      osc = ac.createOscillator(); gain = ac.createGain();
      osc.type = "square"; osc.frequency.value = 2400;
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800;
      osc.connect(lp); lp.connect(gain); gain.connect(ac.destination);
      gain.gain.value = 0; osc.start();
    } catch (e) { ac = null; }
  }
  function drawSound() {
    if (!ac) return;
    const v = sol.d.v_bz;
    const target = S.sound && S.running && v > BZ_ON ? 0.035 * Math.min(1, v / 9) : 0;
    gain.gain.setTargetAtTime(target, ac.currentTime, 0.015);
  }

  // ========================================================================
  //  Controls and navigation
  // ========================================================================
  const ICON = {
    pause: `<svg viewBox="0 0 16 16"><rect x="3.5" y="2.5" width="3" height="11" rx=".6" fill="currentColor"/><rect x="9.5" y="2.5" width="3" height="11" rx=".6" fill="currentColor"/></svg>`,
    play: `<svg viewBox="0 0 16 16"><path d="M4 2.6 L13 8 L4 13.4 Z" fill="currentColor"/></svg>`,
    snd: `<svg viewBox="0 0 16 16"><path d="M2.5 6 H5 L8.5 3 V13 L5 10 H2.5 Z" fill="currentColor"/><path d="M10.6 5.4 a3.6 3.6 0 0 1 0 5.2 M12.4 3.6 a6 6 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
    mute: `<svg viewBox="0 0 16 16"><path d="M2.5 6 H5 L8.5 3 V13 L5 10 H2.5 Z" fill="currentColor"/><path d="M11 6 l4 4 M15 6 l-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  };
  function syncButtons() {
    $("btnRun").innerHTML = S.running ? ICON.pause : ICON.play;
    $("btnRun").title = S.running ? "Pause (Space)" : "Run (Space)";
    $("btnSound").innerHTML = S.sound ? ICON.snd : ICON.mute;
  }
  const VIEWS = ["sim", "circuit", "build", "analysis", "design"];
  function setView(v) {
    if (!VIEWS.includes(v)) v = "sim";
    S.view = v;
    document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
    VIEWS.forEach((x) => $("v-" + x).classList.toggle("on", x === v));
    document.querySelectorAll(".tip").forEach((t) => { t.hidden = true; });
    if (location.hash.slice(1) !== v) history.replaceState(null, "", "#" + v);
    lastTable = -1;
  }
  function bindControls() {
    document.addEventListener("pointerdown", ensureAudio, { once: true });
    document.addEventListener("keydown", ensureAudio, { once: true });
    $("btnRun").onclick = () => { S.running = !S.running; syncButtons(); };
    $("btnSound").onclick = () => { S.sound = !S.sound; syncButtons(); };
    $("btnReset").onclick = () => {
      S.t = 0; S.level = 0; REC.buf.length = 0; REC.last = -1; S.running = true; syncButtons();
    };
    $("speed").querySelectorAll("button").forEach((b) => {
      b.onclick = () => {
        S.speed = +b.dataset.v;
        $("speed").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      };
    });
    $("pump").onchange = (e) => { S.pump = e.target.checked; };
    const bindRange = (id, fn) => { const el = $(id); el.oninput = () => { fillRange(el); fn(+el.value); }; el.oninput(); };
    bindRange("lvl", (v) => { S.level = v; });
    bindRange("qin", (v) => { S.qin = v; $("qinOut").textContent = v.toFixed(2) + " L/min"; });
    bindRange("valve", (v) => { S.valve = v / 100; $("valveOut").textContent = v === 0 ? "closed" : Math.round(v) + " % open"; });
    bindRange("vbat", (v) => { S.vbat = v; $("vbatOut").textContent = v.toFixed(1) + " V"; });
    $("film").onchange = (e) => { S.film = e.target.checked; };
    $("foul").onchange = (e) => { S.foul = e.target.checked; };
    const wb = $("water");
    wb.innerHTML = CFG.water_presets.map((w) =>
      `<button data-s="${w.sigma}" class="${w.sigma === S.sigma ? "on" : ""}" title="${w.sigma} µS/cm">${w.label}</button>`).join("");
    wb.querySelectorAll("button").forEach((b) => {
      b.onclick = () => {
        S.sigma = +b.dataset.s;
        $("sigmaOut").textContent = S.sigma + " µS/cm";
        wb.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      };
    });
    document.querySelectorAll("#nav button").forEach((b) => { b.onclick = () => setView(b.dataset.view); });
    window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.code === "Space") { e.preventDefault(); $("btnRun").click(); }
      if (e.key === "r" || e.key === "R") $("btnReset").click();
      const k = "12345".indexOf(e.key);
      if (k >= 0) setView(VIEWS[k]);
    });
    syncButtons();
  }

  // ========================================================================
  //  Main loop
  // ========================================================================
  let prev = performance.now();
  function frame(now) {
    const dtReal = Math.min(0.1, (now - prev) / 1000);
    prev = now;
    if (S.running) {
      let dt = dtReal * S.speed;
      while (dt > 1e-9) {
        const h = Math.min(0.05, dt);
        stepTank(h); S.t += h; dt -= h;
      }
      flowPhase += dtReal * 8;
    }
    solveCircuit();
    if (S.running) record();
    if (S.view === "sim") { draw3D(dtReal); drawLevel(); drawPanel(); drawScope(); }
    else if (S.view === "circuit") drawSchematic(dtReal);
    else if (S.view === "build") drawBreadboard();
    drawTable(now);
    drawSound();
    const m = Math.floor(S.t / 60), sec = S.t % 60;
    $("clock").textContent = String(m).padStart(2, "0") + ":" + sec.toFixed(1).padStart(4, "0");
    requestAnimationFrame(frame);
  }

  let flowPhase = 0;
  buildSchematic();
  buildBreadboard();
  buildPanel();
  buildLegend();
  buildAnalysis();
  buildDesign();
  bindControls();
  build3D();
  setView(location.hash.slice(1) || "sim");
  solveCircuit();
  // expose for automated checks
  window.SIM = { state: S, setView, solution: () => sol, step: (sec) => {
    for (let t = 0; t < sec; t += 0.05) { stepTank(0.05); S.t += 0.05; }
    solveCircuit(); record();
  } };
  requestAnimationFrame(frame);
})();
