// Renders the simulator in headless Chromium, checks it runs without errors and
// saves screenshots. Usage: node tests/screenshots.js [outdir] [scale]
"use strict";
const path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "..");
const out = process.argv[2] || path.join(ROOT, "docs", "figures");
const scale = +(process.argv[3] || 2);

(async () => {
  // software WebGL so the 3D view renders on machines without a GPU
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("file://" + path.join(ROOT, "web", "index.html"));
  await page.waitForTimeout(300);
  // fill from empty: run 150 s of simulated time with the pump on
  // fill test on a static section, so the software 3D renderer does not slow it down
  await page.evaluate(() => { SIM.state.running = false; SIM.setView("analysis"); });
  const states = [];
  for (let k = 0; k < 600; k++) {
    await page.evaluate(() => SIM.step(0.25));
    const r = await page.evaluate(() => {
      const d = SIM.solution().d;
      return { h: SIM.state.level, led: [1, 2, 3, 4].map((i) => d["i_led" + i] > 2e-3), bz: d.v_bz > 4 };
    });
    states.push(r);
  }
  const onAt = [0, 1, 2, 3].map((i) => (states.find((s) => s.led[i]) || {}).h);
  const bzAt = (states.find((s) => s.bz) || {}).h;
  console.log("fill test: LEDs switch on at", onAt.map((x) => x && x.toFixed(1)).join(", "),
    "mm; buzzer at", bzAt && bzAt.toFixed(1), "mm");
  // one screenshot per section
  const shot = async (view, name, level, wait) => {
    await page.evaluate(([v, h]) => { SIM.setView(v); SIM.state.level = h; SIM.state.pump = true; SIM.state.running = true; }, [view, level]);
    await page.waitForTimeout(wait);
    await page.screenshot({ path: path.join(out, name) });
  };
  await shot("sim", "simulator_3d.png", 186, 2500);
  await shot("circuit", "simulator_schematic.png", 162, 1200);
  await shot("build", "simulator_breadboard.png", 186, 1000);
  await shot("analysis", "simulator_analysis.png", 186, 800);
  const has3d = await page.evaluate(() => !!document.querySelector("#three canvas"));
  if (!has3d) errors.push("3D view did not start");
  await browser.close();
  const tipsOk = onAt.every((h, i) => h !== undefined && Math.abs(h - [40, 90, 140, 180][i]) < 2);
  if (errors.length) console.log("page errors:\n  " + errors.join("\n  "));
  const ok = !errors.length && tipsOk && bzAt !== undefined && Math.abs(bzAt - 180) < 2;
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
})();
