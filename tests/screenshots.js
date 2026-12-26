// Runs the simulator in headless Chromium: fill test, every section, page errors.
// Saves the screenshots used in the README. Usage: node tests/screenshots.js [outdir] [scale]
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
  await page.goto("file://" + path.join(ROOT, "web", "index.html") + "#build");
  await page.waitForFunction(() => window.SIM && SIM.scene() && SIM.scene().ready, null, { timeout: 60000 })
    .catch(() => errors.push("the 3D model did not load"));

  // fill from empty at 1 L/min and note the level at which each output switches on
  const at = await page.evaluate(() => {
    SIM.state.running = false; SIM.state.level = 0; SIM.setFlow("fill");
    const led = [], r = { led, bz: null };
    for (let k = 0; k < 600 && SIM.state.level < 187; k++) {
      SIM.step(0.25);
      const d = SIM.solution().d, h = SIM.state.level;
      for (let i = 0; i < 4; i++) if (led[i] === undefined && d["i_led" + (i + 1)] > 2e-3) led[i] = h;
      if (r.bz === null && d.v_bz > 4) r.bz = h;
    }
    SIM.setFlow(null); SIM.state.running = true;
    return r;
  });
  console.log("fill test: LEDs switch on at", at.led.map((x) => x && x.toFixed(1)).join(", "), "mm; buzzer at", at.bz && at.bz.toFixed(1), "mm");

  const shot = async (view, name, level, wait, cam) => {
    await page.evaluate(([v, h, c]) => { SIM.setView(v); SIM.state.level = h; if (c) SIM.scene().view(c); }, [view, level, cam]);
    await page.waitForTimeout(wait);
    await page.screenshot({ path: path.join(out, name), timeout: 60000 });
  };
  await shot("circuit", "simulator_schematic.png", 162, 700);
  await shot("build", "simulator_breadboard.png", 186, 500);
  await shot("sim", "simulator_3d.png", 186, 3500, "device");
  await shot("data", "simulator_readings.png", 150, 3500);
  await browser.close();

  const ok = !errors.length && [40, 90, 140, 180].every((h, i) => Math.abs((at.led[i] || 0) - h) < 2) && Math.abs((at.bz || 0) - 180) < 2;
  if (errors.length) console.log("page errors:\n  " + errors.join("\n  "));
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
})();
