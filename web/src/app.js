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
    green: { off: "#4F8A62", on: "#35DB6B" },
    blue: { off: "#4A66B0", on: "#5C9BFF" },
  };
  const WIRE = { LOW: "#2C62B8", MEDIUM: "#2B8A4B", HIGH: "#E8A15F", FULL: "#D9581B", COM: "#7A3B1C" };

  // ---- state ---------------------------------------------------------------
  const tank = CFG.tank;
  const AREA = Math.PI * Math.pow(tank.diameter_mm / 2000, 2);   // m^2
  const ORIFICE = Math.PI * Math.pow(0.002, 2);                   // 4 mm outlet
  const S = {
    t: 0, level: 0, running: true, speed: 8,          // tank time runs 8 times faster than real time
    pump: false, qin: 1.0, valve: 0,
    sigma: CFG.sigma_default, vbat: CFG.values.V_BAT, film: false, foul: false,
    sound: false, view: "sim",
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
    // the supply's internal resistance rises as its voltage falls
    const rbat = CFG.values.R_BAT + Math.max(0, 9.0 - S.vbat) * 2.2;
    sol = eng.solve({ rw: rw, vbat: S.vbat, rbat: rbat });
    sol.rbat = rbat;
  }

  // ---- svg helpers ---------------------------------------------------------
  const pth = (pts) => "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L");
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  // ========================================================================
  //  3D view
  // ========================================================================
  let scene3d = null;
  const LBL = {};
  const LABEL = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", FULL: "Full" };
  function build3D() {
    try {
      scene3d = window.Scene3D.create($("three"), CFG, {
        preserve: !!window.__PRESERVE__,
        onLevel: (y) => setLevel(y),
        onHover: showTip,
        inset: () => [S.view === "data" && innerWidth > 760 ? 350 : 0, innerWidth > 760 ? 64 : 100, innerWidth > 760 ? 96 : 130],
      });
    } catch (e) {
      $("noGl").hidden = false;
      return;
    }
    for (const st of STAGES) {
      const el = document.createElement("div");
      el.className = "lab";
      el.style.setProperty("--c", LEDC[st.colour].on);
      el.textContent = LABEL[st.name];
      $("labels").appendChild(el);
      LBL[st.id] = el;
    }
  }
  let tipKey = null;
  const TIP = {
    probe: (i, d) => i ? [`${LABEL[STAGES[i - 1].name]} probe`, S.level >= STAGES[i - 1].tip_mm ? fI(d["i_w" + i]) : "dry"] : ["Common probe", fI(d.i_w1 + d.i_w2 + d.i_w3 + d.i_w4)],
    led: (i, d) => [`${LABEL[STAGES[i - 1].name]} LED`, fI(d["i_led" + i])],
    q: (i, d) => [`2N3904 · Q${i}`, d["i_c" + i] > 1e-4 ? "on" : "off"],
    rb: () => ["Base resistor", "10 kΩ"], rpd: () => ["Pull-down resistor", "100 kΩ"],
    rl: () => ["LED resistor", "330 Ω"], rs: () => ["Common-probe resistor", "330 Ω"],
    buzzer: (i, d) => ["Buzzer", d.v_bz > BZ_ON ? "sounding" : "silent"],
    battery: () => ["Supply", fV(sol.v.vcc)],
  };
  function tipHtml(k) {
    const [kind, n] = k.split(":"), r = TIP[kind](+n, sol.d);
    return `<b>${r[0]}</b><br>${r[1]}`;
  }
  function showTip(k, ev) {
    const tip = $("tip3");
    tipKey = k && k !== "tank" ? k : null;
    tip.hidden = !tipKey;
    if (!tipKey) return;
    tip.innerHTML = tipHtml(tipKey);
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 16) + "px";
    tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, ev.clientY + 16) + "px";
  }
  function draw3D(dt) {
    if (!scene3d) return;
    const d = sol.d;
    scene3d.update({
      level: S.level, sigma: S.sigma, moving: S.pump || S.valve > 0,
      led: STAGES.map((st) => Math.min(1.1, d["i_led" + st.id] / 18e-3)),
    }, dt);
    const a = scene3d.anchors();
    for (const st of STAGES) {
      const el = LBL[st.id];
      el.style.left = a[st.id].x + "px"; el.style.top = a[st.id].y + "px";
      el.classList.toggle("on", d["i_led" + st.id] >= LED_ON);
    }
    if (tipKey) $("tip3").innerHTML = tipHtml(tipKey);
  }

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
      `<text class="val" x="${cx + 22}" y="${y + 17}">2N3904</text>`;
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
    let s = `<defs><radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`;
    s += `<rect width="880" height="720" fill="var(--sheet)"/>`;
    s += "<!--FLOWS-->";

    // ---- tank block
    const bx0 = 40, bx1 = 220, by0 = SY(205), by1 = 600;
    s += `<rect id="sWater" x="${bx0}" width="${bx1 - bx0}" y="${by1}" height="0" fill="var(--water)" opacity=".55"/>`;
    s += `<line id="sSurf" x1="${bx0}" x2="${bx1}" stroke="var(--water-line)" stroke-width="1" stroke-dasharray="4 3"/>`;
    s += `<rect x="${bx0}" y="${by0}" width="${bx1 - bx0}" height="${by1 - by0}" fill="none" stroke="var(--ink)" stroke-width="1.2" stroke-dasharray="7 4"/>`;
    s += `<text class="ref" x="${bx0 + 8}" y="${by0 + 16}">TANK</text>`;
    s += `<text class="val" x="${bx0 + 8}" y="${by0 + 29}">water path P0 → Pn</text>`;
    // COM electrode, series resistor RS and lead to +9 V
    s += `<path d="M60 590 H200" stroke="#8b939e" stroke-width="4" stroke-linecap="round"/>`;
    s += `<text class="ref" x="64" y="582">P0</text><text class="val" x="84" y="582">COM</text>`;
    s += wire("COM", [[60, 590], [60, 640], [72, 640]]);
    s += resH(72, 152, 640, "RS", "330 Ω", "COM", "VCC");
    s += tag(152, 640, "+9V", "r");
    s += flow("i_com", [[152, 640], [60, 640], [60, 590]]);
    // ---- stages
    for (const st of STAGES) {
      const i = st.id, Y = ROW[i];
      const P = "P" + i, B = "B" + i, Cn = "C" + i, A = "A" + i;
      // electrode inside the tank and its lead
      s += `<path id="sEl${i}" d="M150 ${Y} H176" stroke="#8b939e" stroke-width="4" stroke-linecap="round"/>`;
      s += `<path d="M176 ${Y} H${bx1}" stroke="var(--ink)" stroke-width="2.4"/>`;
      s += `<text class="ref" x="${bx0 + 8}" y="${Y + 4}">P${i}</text>`;
      s += `<text class="val" x="${bx0 + 26}" y="${Y + 4}">${NAMES[st.name]}</text>`;
      s += `<text class="live" id="sRw${i}" x="${bx1 - 8}" y="${Y - 8}" text-anchor="end"></text>`;
      s += flow("i_w" + i, [[200, 590], [163, Y]], "wet");
      // base network
      s += wire(P, [[bx1, Y], [300, Y]]);
      s += resH(300, 380, Y, "RB" + i, "10 kΩ", P, B);
      s += wire(B, [[380, Y], [400, Y]]);
      s += `<circle class="cf" cx="400" cy="${Y}" r="2.6"/>`;
      s += resV(400, Y, Y + 64, "RPD" + i, "100 kΩ", B, "GND");
      s += ground(400, Y + 64);
      s += npn(400, Y, i);
      s += `<rect x="400" y="${Y - 3}" width="7" height="6" fill="transparent"/>`;
      // emitter to ground
      s += ground(434, Y + 36);
      // collector, LED, RL, +9 V
      const yc = Y - 34;
      s += wire(Cn, [[434, yc], [480, yc]]);
      s += ledH(480, 560, yc, st);
      s += resH(560, 660, yc, "RL" + i, "330 Ω", A, "VCC");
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
    s += `<text class="ref" x="${bx + 22}" y="${bt + 2}">BT1</text><text class="val" x="${bx + 22}" y="${bt + 15}">9 V DC</text>`;
    s += `<text class="live" id="sVcc" x="${bx + 22}" y="${bt + 28}"></text>`;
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
    $("sBz").setAttribute("fill", d.v_bz > BZ_ON ? "#F15A25" : "var(--sheet)");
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
    if (net === "VCC") lines.push(`supply ${fI(d.i_bat)}`);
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
  //  Wiring (830 tie-point board, probe leads, water container)
  // ========================================================================
  const BB = { p: 13, x0: 46 };
  const ROWY = { "T+": 308, "T-": 321, a: 350, b: 363, c: 376, d: 389, e: 402,
    f: 438, g: 451, h: 464, i: 477, j: 490, "B+": 519, "B-": 532 };
  const bx = (c) => BB.x0 + (c - 1) * BB.p;
  const railOk = (c) => c >= 2 && c <= 62 && (c - 2) % 6 < 5;
  const BAND = ["#111", "#7b4a24", "#d32f2f", "#f57c00", "#f2c500", "#2e7d32", "#1f4fbf", "#7b3fb3", "#888", "#f5f5f5"];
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
  const WCOL = { black: "#2a2d31", red: "#b7261e", white: "#f4f4f2", blue: "#1E4FA3", green: "#1D7A43" };

  function buildBreadboard() {
    const svg = $("bbSvg"), bb = CFG.breadboard;
    svg.classList.add("sch");
    let s = "";
    // board
    s += `<rect x="24" y="290" width="852" height="262" rx="6" fill="#f8f8f5" stroke="#d3d4d0"/>`;
    s += `<rect x="24" y="414" width="852" height="12" fill="#ececE8"/>`;
    for (const [y, c] of [[299, "#d23a2f"], [330, "#1f4fbf"], [510, "#d23a2f"], [541, "#1f4fbf"]])
      s += `<line x1="40" x2="860" y1="${y}" y2="${y}" stroke="${c}" stroke-width="1.2" opacity=".75"/>`;
    s += `<g font-size="9" fill="#9aa0a7" font-family="var(--ui)">`;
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
    s += bbResistor(...L["RS.1"], ...L["RS.2"], V.R_COM);
    for (const st of STAGES) {
      const i = st.id;
      s += bbResistor(...L["RB" + i + ".1"], ...L["RB" + i + ".2"], V.R_B);
      s += bbResistor(...L["RPD" + i + ".1"], ...L["RPD" + i + ".2"], V.R_PD);
      s += bbResistor(...L["RL" + i + ".2"], ...L["RL" + i + ".1"], V.R_LED);
    }
    // transistors (TO-92 from above, flat face toward the viewer: E B C)
    for (const st of STAGES) {
      const [x, y] = L["Q" + st.id + ".B"];
      s += `<path d="M${x - 12.5} ${y + 4} A12.5 12.5 0 0 1 ${x + 12.5} ${y + 4} Z" fill="#26292e" stroke="#111" stroke-width=".6"/>`;
      s += `<text x="${x + 16}" y="${y - 3}" style="font-size:9px;font-weight:600">Q${st.id}</text>`;
      ["E", "B", "C"].forEach((n, k) => { s += `<text x="${x + (k - 1) * 7.6}" y="${y + 2}" text-anchor="middle" style="font-size:6.5px;font-weight:600;fill:#fff">${n}</text>`; });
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
      s += `<circle id="bBzRing" cx="${x}" cy="${y}" r="24" fill="none" stroke="#F15A25" stroke-width="2" opacity="0"/>`;
      s += `<circle cx="${x}" cy="${y}" r="20" fill="#1f2226" stroke="#0e0f11"/>`;
      s += `<circle cx="${x}" cy="${y}" r="15" fill="none" stroke="#33373d"/>`;
      s += `<circle cx="${x}" cy="${y}" r="3.2" fill="#0b0c0e"/>`;
      s += `<text x="${xp - 4}" y="${y - 9}" font-size="8" fill="#9aa0a7">+</text>`;
    }
    s += `</g>`;
    // 9 V supply leads
    s += bbWire(`M${L["BT1.+"][0]} 96 V${L["BT1.+"][1]}`, WCOL.blue) + end(...L["BT1.+"]);
    s += bbWire(rounded([[L["BT1.-"][0] + 30, 96], [L["BT1.-"][0] + 30, 270], [L["BT1.-"][0] + 6.5, 270], [L["BT1.-"][0] + 6.5, L["BT1.-"][1]], L["BT1.-"]], 5), WCOL.green) + end(...L["BT1.-"]);
    s += `<text x="${L["BT1.+"][0]}" y="84" text-anchor="middle" class="ref" font-size="13">+9 V</text><text x="${L["BT1.-"][0] + 34}" y="84" text-anchor="middle" class="ref" font-size="13">0 V</text>`;
    // tank and probe harness
    const top = bY(205);
    s += `<rect id="bWater" x="${BT.x0}" width="${BT.x1 - BT.x0}" y="${BT.floor}" height="0" fill="var(--water)" opacity=".9"/>`;
    s += `<path d="M${BT.x0 - 3} ${top} V${BT.floor + 3} H${BT.x1 + 3} V${top}" fill="none" stroke="#4a525e" stroke-width="2.6"/>`;
    s += `<rect x="${BT.x0 + 6}" y="${BT.holder}" width="${BT.x1 - BT.x0 - 12}" height="7" rx="1.5" fill="#c9cdd3" stroke="#6b7380"/>`;
    const order = [["COM", "P0.1"], ["LOW", "P1.1"], ["MEDIUM", "P2.1"], ["HIGH", "P3.1"], ["FULL", "P4.1"]];
    order.forEach(([nm, lead], k) => {
      const [hx, hy] = L[lead], px = BPX[nm];
      const yr = 258 + 6 * k, xv = 650 + 11 * k, yt = 12 + 8 * k;
      const d = nm === "COM" ? rounded([[hx, hy], [hx, 270], [882, 270], [882, 36], [px, 36], [px, BT.holder + 2]], 5)
        : rounded([[hx, hy], [hx, yr], [xv, yr], [xv, yt], [px, yt], [px, BT.holder + 2]], 5);
      const net = nm === "COM" ? "COM" : "P" + STAGES.find((q) => q.name === nm).id;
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
  }

  // ========================================================================
  //  Controls and readings
  // ========================================================================
  const fillRange = (el) => el.style.setProperty("--p", (100 * (el.value - el.min) / (el.max - el.min)).toFixed(1) + "%");
  function setFlow(mode) {                                  // "fill", "drain" or null
    S.pump = mode === "fill"; S.valve = mode === "drain" ? 1 : 0;
    $("btnFill").textContent = S.pump ? "Stop" : "Fill";
    $("btnDrain").textContent = S.valve ? "Stop" : "Drain";
  }
  function setLevel(y) { setFlow(null); S.level = Math.max(0, Math.min(tank.overflow_mm, y)); }
  function drawDock() {
    if (S.pump && S.level >= 188 || S.valve && S.level < 0.3) setFlow(null);
    const L = $("lvl");
    if (document.activeElement !== L || S.pump || S.valve) L.value = S.level.toFixed(1);
    fillRange(L);
    $("lvlMm").textContent = Math.round(S.level) + " mm";
  }
  function buildReadings() {
    $("meas").querySelector("tbody").innerHTML = [...STAGES].reverse().map((st) =>
      `<tr style="--c:${LEDC[st.colour].on}"><td><i id="mD${st.id}"></i>${LABEL[st.name]}</td><td id="mL${st.id}"></td><td id="mV${st.id}"></td><td id="mR${st.id}"></td></tr>`).join("");
  }
  let lastTable = -1;
  function drawReadings(now) {
    if (now - lastTable < 120) return;
    lastTable = now;
    const d = sol.d;
    for (const st of STAGES) {
      const i = st.id, on = d["i_led" + i] >= LED_ON;
      $("mD" + i).classList.toggle("on", on);
      $("mL" + i).textContent = (d["i_led" + i] * 1e3).toFixed(1) + " mA";
      $("mV" + i).textContent = d["v_ce" + i].toFixed(2) + " V";
      $("mR" + i).textContent = S.level >= st.tip_mm ? fR(rw[i - 1]) : "dry";
    }
    $("sV").textContent = sol.v.vcc.toFixed(2) + " V";
    $("sI").textContent = (d.i_bat * 1e3).toFixed(1) + " mA";
    $("sB").textContent = d.v_bz > BZ_ON ? "On" : "Off";
  }

  const ICON = {
    snd: `<svg viewBox="0 0 20 20"><path d="M3 8v4h3l4 3.5v-11L6 8zM13 7.5a3.5 3.5 0 0 1 0 5M15.2 5a7 7 0 0 1 0 10"/></svg>`,
    mute: `<svg viewBox="0 0 20 20"><path d="M3 8v4h3l4 3.5v-11L6 8zM13.5 8l4 4M17.5 8l-4 4"/></svg>`,
  };
  const VIEWS = ["sim", "circuit", "build", "data"];
  function setView(v) {
    if (!VIEWS.includes(v)) v = "sim";
    S.view = v;
    document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === v));
    for (const x of VIEWS.slice(1)) $("v-" + x).hidden = x !== v;
    showTip(null);
    history.replaceState(null, "", v === "sim" ? location.pathname + location.search : "#" + v);
    lastTable = -1;
    if (scene3d) scene3d.reframe();
  }
  function bindControls() {
    $("btnFill").onclick = () => setFlow(S.pump ? null : "fill");
    $("btnDrain").onclick = () => setFlow(S.valve ? null : "drain");
    $("lvl").oninput = (e) => setLevel(+e.target.value);
    let near = false;
    $("btnCam").onclick = () => { near = !near; if (scene3d) scene3d.view(near ? "board" : "device"); setView("sim"); $("btnCam").title = near ? "Show the whole device" : "Zoom to the board"; };
    const sound = () => { $("btnSound").innerHTML = S.sound ? ICON.snd : ICON.mute; $("btnSound").setAttribute("aria-pressed", S.sound); };
    $("btnSound").onclick = () => { S.sound = !S.sound; ensureAudio(); sound(); };
    sound();
    const vb = $("vbat");
    vb.oninput = () => { S.vbat = +vb.value; fillRange(vb); $("vbatOut").textContent = S.vbat.toFixed(1) + " V"; };
    vb.oninput();
    const wb = $("water");
    wb.innerHTML = CFG.water_presets.map((w) => `<button data-s="${w.sigma}" title="${w.sigma} µS/cm">${w.label}</button>`).join("");
    const mark = () => wb.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.s === S.sigma));
    wb.onclick = (e) => { if (e.target.dataset.s) { S.sigma = +e.target.dataset.s; mark(); } };
    mark();
    document.querySelectorAll("nav button").forEach((b) => { b.onclick = () => setView(S.view === b.dataset.view ? "sim" : b.dataset.view); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setView("sim"); });
    window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
  }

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
  //  Main loop
  // ========================================================================
  function advance(sec) {
    while (sec > 1e-9) { const h = Math.min(0.05, sec); stepTank(h); S.t += h; sec -= h; }
  }
  let prev = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - prev) / 1000);
    prev = now;
    if (S.running) advance(dt * S.speed);
    solveCircuit();
    drawDock();
    if (S.view === "circuit") drawSchematic(dt);
    else if (S.view === "build") drawBreadboard();
    else draw3D(dt);
    if (S.view === "data") drawReadings(now);
    drawSound();
    requestAnimationFrame(frame);
  }

  buildSchematic();
  buildBreadboard();
  buildReadings();
  bindControls();
  build3D();
  setView(location.hash.slice(1) || "sim");
  if (!location.hash) setFlow("fill");
  window.SIM = {                                            // used by tests/screenshots.js
    state: S, setView, setFlow, solution: () => sol, scene: () => scene3d,
    step: (sec) => { advance(sec); solveCircuit(); },
  };
  requestAnimationFrame(frame);
})();
