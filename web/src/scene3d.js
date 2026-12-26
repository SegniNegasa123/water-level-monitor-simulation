/*
 * 3D bench scene: acrylic tank with probes, inlet pump, outlet valve, the
 * indicator board (2N3904 stages, LEDs, buzzer) and the 9 V battery.
 * Units are millimetres; y is up; the tank floor is at y = 0.
 * Bundled with esbuild into an IIFE (global Scene3D).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const BENCH_Y = -45;            // bench top
const R_IN = 60, R_OUT = 63, H_TANK = 210, HOLDER_Y = 216;
const PROBE_X = { 0: -46, 1: -22, 2: 0, 3: 22, 4: 44 };
const WIRE_COL = { 0: 0xd23a2f, 1: 0xe8822a, 2: 0x3a9a4a, 3: 0xd9b31c, 4: 0x7d4fb3 };
const LED_COL = { red: 0xff3b2f, yellow: 0xffc928, green: 0x30d65e, blue: 0x3d7dff };
const WATER = [ // [sigma upper bound, colour, opacity]
  [10, 0xb5e2ff, 0.30], [100, 0x7cc4ff, 0.42], [600, 0x3f97e8, 0.52], [1e9, 0x4f8f9c, 0.62],
];
const BAND = ["#111", "#7b4a24", "#d32f2f", "#f57c00", "#f2c500", "#2e7d32", "#1f4fbf", "#7b3fb3", "#888", "#f5f5f5"];

function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function bandsOf(ohm) {
  const e = Math.floor(Math.log10(ohm) + 1e-9) - 1;
  const sig = Math.round(ohm / Math.pow(10, e));
  return [Math.floor(sig / 10), sig % 10, e].map((k) => BAND[k]).concat(["#c9a227"]);
}
const glowTex = canvasTex(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});

export function create(host, cfg, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: !!opts.preserve });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1220);
  scene.fog = new THREE.Fog(0x0c1220, 1400, 2600);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(34, 1, 5, 5000);
  camera.position.set(-250, 300, 760);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(118, 52, 10);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 260;
  controls.maxDistance = 1500;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  // ---- lights --------------------------------------------------------------
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2030, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-300, 700, 400);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -500, right: 600, top: 500, bottom: -400, near: 100, far: 1600 });
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 0.6);
  rim.position.set(500, 300, -500);
  scene.add(rim);

  const M = {
    bench: new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.85, metalness: 0.05 }),
    benchEdge: new THREE.MeshStandardMaterial({ color: 0x141a25, roughness: 0.9 }),
    stand: new THREE.MeshStandardMaterial({ color: 0x2b3340, roughness: 0.45, metalness: 0.4 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true,
      opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 1.2 }),
    glassEdge: new THREE.MeshPhysicalMaterial({ color: 0xdfeaf5, roughness: 0.1, transparent: true, opacity: 0.55 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xd6dbe1, roughness: 0.28, metalness: 1 }),
    insul: new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.6 }),
    holder: new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.35 }),
    pipe: new THREE.MeshStandardMaterial({ color: 0x9aa6b4, roughness: 0.3, metalness: 0.8 }),
    pump: new THREE.MeshStandardMaterial({ color: 0x2f5fb0, roughness: 0.4, metalness: 0.3 }),
    black: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 }),
    lead: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 1 }),
    body: new THREE.MeshStandardMaterial({ color: 0xd9c39a, roughness: 0.6 }),
    handle: new THREE.MeshStandardMaterial({ color: 0xd4372c, roughness: 0.45 }),
  };
  const shadowed = (o) => { o.castShadow = true; o.receiveShadow = true; return o; };
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = shadowed(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); return m; };
  const pick = []; // meshes that report hover/pick keys

  // ---- bench and stand ---------------------------------------------------------
  const bench = mesh(new THREE.BoxGeometry(1100, 34, 560), M.bench, 140, BENCH_Y - 17, 20);
  bench.castShadow = false;
  scene.add(bench);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x0a0f1a, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = BENCH_Y - 420; floor.receiveShadow = true;
  scene.add(floor);
  scene.add(mesh(new THREE.CylinderGeometry(70, 74, 41, 64), M.stand, 0, BENCH_Y + 20.5, 0));

  // ---- tank ----------------------------------------------------------------------
  const tank = new THREE.Group();
  scene.add(tank);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R_OUT, R_OUT, H_TANK + 4, 96, 1, true), M.glass);
  wall.position.y = H_TANK / 2 - 2; wall.renderOrder = 3;
  tank.add(wall);
  const wallIn = new THREE.Mesh(new THREE.CylinderGeometry(R_IN + 0.5, R_IN + 0.5, H_TANK, 96, 1, true), M.glass);
  wallIn.position.y = H_TANK / 2; wallIn.renderOrder = 3;
  tank.add(wallIn);
  const lip = mesh(new THREE.TorusGeometry(R_OUT - 1.5, 2, 12, 96), M.glassEdge, 0, H_TANK + 1, 0);
  lip.rotation.x = Math.PI / 2;
  tank.add(lip);
  tank.add(mesh(new THREE.CylinderGeometry(R_OUT, R_OUT, 4, 96), M.glassEdge, 0, -2, 0));
  // graduated scale on the front of the wall
  const scaleTex = canvasTex(256, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(235,242,250,.95)";
    g.font = "600 30px ui-monospace, Menlo, Consolas, monospace";
    for (let mm = 0; mm <= 200; mm += 5) {
      const y = h - (mm / 210) * h - 2;
      const big = mm % 50 === 0, mid = mm % 10 === 0;
      g.fillRect(w - (big ? 90 : mid ? 60 : 36), y - (big ? 2 : 1), big ? 90 : mid ? 60 : 36, big ? 4 : 2);
      if (big) { g.textAlign = "right"; g.fillText(String(mm), w - 100, y + 10); }
    }
  });
  const scale = new THREE.Mesh(new THREE.CylinderGeometry(R_OUT + 0.4, R_OUT + 0.4, H_TANK, 48, 1, true, -0.18, 0.36),
    new THREE.MeshBasicMaterial({ map: scaleTex, transparent: true, depthWrite: false, side: THREE.FrontSide }));
  scale.position.y = H_TANK / 2; scale.rotation.y = -0.55; scale.renderOrder = 4;
  tank.add(scale);

  // water: column + animated surface
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x3f97e8, roughness: 0.08, metalness: 0, transparent: true,
    opacity: 0.52, depthWrite: false, clearcoat: 0.6, envMapIntensity: 0.8, side: THREE.DoubleSide });
  const water = new THREE.Mesh(new THREE.CylinderGeometry(R_IN, R_IN, 1, 96, 1, true), waterMat);
  water.renderOrder = 2;
  tank.add(water);
  const surfGeo = new THREE.CircleGeometry(R_IN, 96, 0, Math.PI * 2);
  surfGeo.rotateX(-Math.PI / 2);
  const surfBase = surfGeo.attributes.position.array.slice();
  const surfMat = new THREE.MeshPhysicalMaterial({ color: 0x8cc8ff, roughness: 0.05, transparent: true, opacity: 0.6,
    depthWrite: false, clearcoat: 1, envMapIntensity: 1.4, side: THREE.DoubleSide });
  const surf = new THREE.Mesh(surfGeo, surfMat);
  surf.renderOrder = 2;
  tank.add(surf);
  const bottomWater = new THREE.Mesh(new THREE.CircleGeometry(R_IN, 96), waterMat);
  bottomWater.rotation.x = -Math.PI / 2; bottomWater.position.y = 0.3;
  tank.add(bottomWater);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(R_OUT + 4, R_OUT + 4, H_TANK, 24), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = H_TANK / 2; hit.userData.key = "tank";
  tank.add(hit);
  pick.push(hit);

  // ---- probe holder and probes ------------------------------------------------------
  scene.add(mesh(new THREE.BoxGeometry(150, 8, 22), M.holder, 0, HOLDER_Y, 0));
  const probeTips = {};
  const bare = {};
  function addRod(x, y0, y1, r, mat) {
    const m = mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 20), mat, x, (y0 + y1) / 2, 0);
    scene.add(m);
    return m;
  }
  const exp = cfg.probe.exposed_mm;
  for (const st of cfg.stages) {
    const x = PROBE_X[st.id];
    const ins = addRod(x, st.tip_mm + exp, HOLDER_Y + 10, 2.3, M.insul);
    const b = addRod(x, st.tip_mm, st.tip_mm + exp, 1.4, M.steel.clone());
    const cap = mesh(new THREE.SphereGeometry(1.4, 16, 8), b.material, x, st.tip_mm, 0);
    scene.add(cap);
    ins.userData.key = b.userData.key = "probe:" + st.id;
    pick.push(ins, b);
    bare[st.id] = b;
    probeTips[st.id] = new THREE.Vector3(x, st.tip_mm, 0);
  }
  {
    const x = PROBE_X[0], h = cfg.probe.common_h_mm, L = cfg.probe.common_len_mm * 1.1;
    const ins = addRod(x, h + 3, HOLDER_Y + 10, 2.3, M.insul);
    const run = mesh(new THREE.CylinderGeometry(1.4, 1.4, L, 16), M.steel, x + L / 2, h, 0);
    run.rotation.z = Math.PI / 2;
    scene.add(run);
    const bend = mesh(new THREE.TorusGeometry(3, 1.4, 10, 20, Math.PI / 2), M.steel, x + 3, h + 3, 0);
    bend.rotation.z = Math.PI;
    scene.add(bend);
    ins.userData.key = run.userData.key = "probe:0";
    pick.push(ins, run);
    probeTips[0] = new THREE.Vector3(x + L / 2, h, 0);
  }

  // ---- inlet pump, pipe and stream ------------------------------------------------------
  const PUMP = new THREE.Vector3(-150, BENCH_Y, -70);
  scene.add(mesh(new THREE.BoxGeometry(70, 46, 54), M.pump, PUMP.x, BENCH_Y + 23, PUMP.z));
  const motor = mesh(new THREE.CylinderGeometry(19, 19, 44, 32), M.stand, PUMP.x - 50, BENCH_Y + 22, PUMP.z);
  motor.rotation.z = Math.PI / 2;
  scene.add(motor);
  const pumpLamp = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 12), new THREE.MeshStandardMaterial({ color: 0x0f3d1f, emissive: 0x2bff6a, emissiveIntensity: 0 }));
  pumpLamp.position.set(PUMP.x + 20, BENCH_Y + 46, PUMP.z + 27);
  scene.add(pumpLamp);
  const pumpHit = mesh(new THREE.BoxGeometry(120, 50, 60), new THREE.MeshBasicMaterial({ visible: false }), PUMP.x - 20, BENCH_Y + 25, PUMP.z);
  pumpHit.castShadow = false; pumpHit.userData.key = "pump";
  scene.add(pumpHit); pick.push(pumpHit);
  const INLET = new THREE.Vector3(-34, 236, 34);
  const inPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(PUMP.x + 10, BENCH_Y + 46, PUMP.z), new THREE.Vector3(PUMP.x + 10, 150, PUMP.z),
    new THREE.Vector3(PUMP.x + 20, 250, PUMP.z + 20), new THREE.Vector3(-90, 262, 30),
    new THREE.Vector3(-40, 258, 35), new THREE.Vector3(INLET.x, INLET.y + 6, INLET.z),
  ], false, "catmullrom", 0.2);
  scene.add(shadowed(new THREE.Mesh(new THREE.TubeGeometry(inPath, 120, 5, 16), M.pipe)));
  scene.add(mesh(new THREE.CylinderGeometry(6.5, 6.5, 8, 20), M.pipe, INLET.x, INLET.y, INLET.z));
  const streamTex = canvasTex(32, 256, (g, w, h) => {
    for (let y = 0; y < h; y += 2) {
      const a = 0.55 + 0.45 * Math.sin(y * 0.21) * Math.sin(y * 0.047);
      g.fillStyle = `rgba(170,215,255,${a.toFixed(3)})`;
      g.fillRect(0, y, w, 2);
    }
  });
  streamTex.wrapS = streamTex.wrapT = THREE.RepeatWrapping;
  const streamMat = new THREE.MeshPhysicalMaterial({ map: streamTex, transparent: true, opacity: 0.85, roughness: 0.1,
    depthWrite: false, color: 0xbfe1ff, emissive: 0x2a6fb8, emissiveIntensity: 0.25 });
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 1, 16, 1, true), streamMat);
  stream.renderOrder = 5;
  scene.add(stream);
  const splash = new THREE.Mesh(new THREE.RingGeometry(4, 9, 32), new THREE.MeshBasicMaterial({ color: 0xd8ecff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
  splash.rotation.x = -Math.PI / 2;
  scene.add(splash);

  // ---- outlet pipe, valve, drain -----------------------------------------------------------
  const OUT_Y = 9;
  const outPipe = mesh(new THREE.CylinderGeometry(4.5, 4.5, 70, 20), M.pipe, 0, OUT_Y, R_OUT + 33);
  outPipe.rotation.x = Math.PI / 2;
  scene.add(outPipe);
  scene.add(mesh(new THREE.BoxGeometry(18, 18, 16), M.pipe, 0, OUT_Y, R_OUT + 26));
  const handle = new THREE.Group();
  handle.position.set(0, OUT_Y + 10, R_OUT + 26);
  handle.add(mesh(new THREE.CylinderGeometry(2, 2, 10, 12), M.pipe, 0, 3, 0));
  const lever = mesh(new THREE.BoxGeometry(5, 4, 40), M.handle, 0, 9, 16);
  handle.add(lever);
  scene.add(handle);
  const valveHit = mesh(new THREE.BoxGeometry(50, 40, 60), new THREE.MeshBasicMaterial({ visible: false }), 0, OUT_Y + 10, R_OUT + 35);
  valveHit.castShadow = false; valveHit.userData.key = "valve";
  scene.add(valveHit); pick.push(valveHit);
  const mouth = new THREE.Vector3(0, OUT_Y - 5, R_OUT + 68);
  const elbow = mesh(new THREE.TorusGeometry(6, 4.5, 12, 20, Math.PI / 2), M.pipe, 0, OUT_Y - 6, R_OUT + 62);
  elbow.rotation.y = Math.PI / 2;
  scene.add(elbow);
  const outStream = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 1, 16, 1, true), streamMat);
  outStream.renderOrder = 5;
  scene.add(outStream);
  const drain = mesh(new THREE.CylinderGeometry(26, 22, 30, 40, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }), mouth.x, BENCH_Y + 15, mouth.z + 8);
  drain.castShadow = false;
  scene.add(drain);
  const drainBase = mesh(new THREE.CircleGeometry(22, 40), M.glassEdge, mouth.x, BENCH_Y + 0.5, mouth.z + 8);
  drainBase.rotation.x = -Math.PI / 2;
  scene.add(drainBase);
  const drainWater = mesh(new THREE.CylinderGeometry(23, 22, 1, 40), new THREE.MeshPhysicalMaterial({ color: 0x5aa8ef, transparent: true, opacity: 0.5, depthWrite: false }), mouth.x, BENCH_Y + 1, mouth.z + 8);
  drainWater.castShadow = false;
  scene.add(drainWater);
  // overflow sheet
  const spill = new THREE.Mesh(new THREE.CylinderGeometry(R_OUT + 1.5, R_OUT + 1.5, 1, 32, 1, true, 2.0, 0.7), streamMat);
  spill.renderOrder = 5;
  scene.add(spill);

  // ---- indicator board -------------------------------------------------------------
  const BX = 300, BZ = 20, BW = 250, BD = 150, BY = BENCH_Y + 8;
  const stageX = (i) => BX - 80 + (i - 1) * 46;
  const pcbTex = canvasTex(2000, 1200, (g, w, h) => {
    const sx = w / BW, sz = h / BD, X = (x) => (x - (BX - BW / 2)) * sx, Z = (z) => (z - (BZ - BD / 2)) * sz;
    g.fillStyle = "#0f5132"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#1b6b45"; g.lineWidth = 3;
    for (let x = 30; x < w; x += 40) for (let z = 30; z < h; z += 40) { g.beginPath(); g.arc(x, z, 3, 0, 7); g.stroke(); }
    g.strokeStyle = "#c79b3b"; g.lineCap = "round"; g.lineWidth = 16; g.globalAlpha = 0.9;
    const tr = (pts) => { g.beginPath(); pts.forEach(([x, z], k) => (k ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.stroke(); };
    tr([[BX - 112, BZ - 60], [BX + 118, BZ - 60]]);              // +9 V bus
    tr([[BX - 112, BZ + 66], [BX + 118, BZ + 66]]);              // ground bus
    for (let i = 1; i <= 4; i++) {
      const x = stageX(i);
      tr([[BX - 112, BZ - 40 + i * 9], [x - 14, BZ - 40 + i * 9], [x - 14, BZ - 22]]);
      tr([[x - 14, BZ - 6], [x - 2, BZ + 4]]);
      tr([[x + 6, BZ + 4], [x + 6, BZ + 66]]);
      tr([[x - 2, BZ + 4], [x - 2, BZ + 30]]);
      tr([[x - 2, BZ + 40], [x + 14, BZ + 40], [x + 14, BZ - 60]]);
    }
    g.globalAlpha = 1;
    g.fillStyle = "#e9f2ec"; g.font = "600 46px Helvetica, Arial, sans-serif";
    g.fillText("WATER-LEVEL MONITOR", X(BX - 112), Z(BZ - 66));
    g.font = "600 36px Helvetica, Arial, sans-serif"; g.textAlign = "center";
    ["LOW", "MED", "HIGH", "FULL"].forEach((t, k) => g.fillText(t, X(stageX(k + 1)), Z(BZ + 60)));
    ["Q1", "Q2", "Q3", "Q4"].forEach((t, k) => g.fillText(t, X(stageX(k + 1) + 14), Z(BZ + 12)));
    g.fillText("BZ1", X(BX + 100), Z(BZ + 58)); g.fillText("+9V", X(BX + 108), Z(BZ - 46));
    g.textAlign = "left"; g.font = "500 32px Helvetica, Arial, sans-serif";
    g.fillText("SIT · Group 8 · rev A", X(BX + 30), Z(BZ + 72) + 6);
  });
  const pcb = mesh(new THREE.BoxGeometry(BW, 2, BD), [
    new THREE.MeshStandardMaterial({ color: 0x0c3f27 }), new THREE.MeshStandardMaterial({ color: 0x0c3f27 }),
    new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.55, metalness: 0.05 }), new THREE.MeshStandardMaterial({ color: 0x0c3f27 }),
    new THREE.MeshStandardMaterial({ color: 0x0c3f27 }), new THREE.MeshStandardMaterial({ color: 0x0c3f27 }),
  ], BX, BY, BZ);
  scene.add(pcb);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
    scene.add(mesh(new THREE.CylinderGeometry(4, 4, 7, 12), M.lead, BX + dx * (BW / 2 - 8), BENCH_Y + 3.5, BZ + dz * (BD / 2 - 8)));
  const TOP = BY + 1;
  function resistor(x, z, ohm, along = "z") {
    const g = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(2.2, 2.2, 10, 16), M.body);
    g.add(body);
    bandsOf(ohm).forEach((c, k) => {
      const b = mesh(new THREE.CylinderGeometry(2.3, 2.3, 1.1, 16), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }), 0, -3.4 + k * 2.1 + (k === 3 ? 1 : 0), 0);
      g.add(b);
    });
    const leg = mesh(new THREE.CylinderGeometry(0.45, 0.45, 22, 6), M.lead);
    g.add(leg);
    g.rotation[along === "z" ? "x" : "z"] = Math.PI / 2;
    g.position.set(x, TOP + 3, z);
    scene.add(g);
    return g;
  }
  const ledParts = {};
  const V = cfg.values;
  for (const st of cfg.stages) {
    const x = stageX(st.id);
    resistor(x - 14, BZ - 14, V.R_B, "z").userData.key = "rb:" + st.id;
    resistor(x + 14, BZ - 30, V.R_LED, "z");
    const rpd = resistor(x + 6, BZ + 22, V.R_PD, "z");
    // 2N3904 (TO-92)
    const q = mesh(new THREE.CylinderGeometry(3, 3, 6, 24, 1, false, 0, Math.PI), M.black, x, TOP + 6.5, BZ + 4);
    q.rotation.y = Math.PI / 2;
    q.userData.key = "q:" + st.id;
    scene.add(q); pick.push(q);
    for (const dx of [-1.6, 0, 1.6]) scene.add(mesh(new THREE.CylinderGeometry(0.35, 0.35, 4, 6), M.lead, x + dx, TOP + 2, BZ + 4));
    // LED (5 mm)
    const c = LED_COL[st.colour];
    const ledMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(c).multiplyScalar(0.35), emissive: c, emissiveIntensity: 0,
      roughness: 0.15, transmission: 0, transparent: true, opacity: 0.92, clearcoat: 1 });
    const lx = x - 2, lz = BZ + 38;
    const ledBody = mesh(new THREE.CylinderGeometry(3.2, 3.2, 6, 24), ledMat, lx, TOP + 6, lz);
    const ledDome = mesh(new THREE.SphereGeometry(3.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), ledMat, lx, TOP + 9, lz);
    const ledRim = mesh(new THREE.CylinderGeometry(3.7, 3.7, 1, 24), ledMat, lx, TOP + 3.3, lz);
    [ledBody, ledDome, ledRim].forEach((m) => { m.userData.key = "led:" + st.id; scene.add(m); pick.push(m); });
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.set(lx, TOP + 9, lz); halo.scale.set(46, 46, 1);
    scene.add(halo);
    const light = new THREE.PointLight(c, 0, 140, 1.6);
    light.position.set(lx, TOP + 16, lz);
    scene.add(light);
    ledParts[st.id] = { mat: ledMat, halo, light };
    rpd.userData.key = "rpd:" + st.id;
  }
  // buzzer
  const bzX = BX + 100, bzZ = BZ + 30;
  const buzzer = mesh(new THREE.CylinderGeometry(9.5, 9.5, 9, 40), M.black, bzX, TOP + 4.5, bzZ);
  buzzer.userData.key = "buzzer";
  scene.add(buzzer); pick.push(buzzer);
  scene.add(mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.6, 16), new THREE.MeshStandardMaterial({ color: 0x000000 }), bzX, TOP + 9.2, bzZ));
  const bzRings = [0, 1, 2].map(() => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(12, 0.6, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0, depthWrite: false }));
    r.rotation.x = -Math.PI / 2; r.position.set(bzX, TOP + 10, bzZ);
    scene.add(r);
    return r;
  });
  // probe header on the board edge
  const HX = BX - BW / 2 + 12;
  const headerPts = {};
  for (let k = 0; k <= 4; k++) {
    const z = BZ - 34 + k * 9;
    scene.add(mesh(new THREE.BoxGeometry(7, 8, 7), M.black, HX, TOP + 4, z));
    headerPts[k] = new THREE.Vector3(HX, TOP + 8, z);
  }
  resistor(HX, BZ - 50, V.R_COM, "z");                         // series resistor of the common probe
  // wires from the probe holder to the header
  for (let k = 0; k <= 4; k++) {
    const px = PROBE_X[k], h = headerPts[k];
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px, HOLDER_Y + 10, 0), new THREE.Vector3(px, HOLDER_Y + 32 + k * 2, 0),
      new THREE.Vector3(70 + k * 3, HOLDER_Y + 30 - k, -4 - k * 4), new THREE.Vector3(125, 120, -14 - k * 5),
      new THREE.Vector3(h.x - 40, BENCH_Y + 26, h.z - 6), new THREE.Vector3(h.x - 8, h.y + 2, h.z), h,
    ], false, "catmullrom", 0.35);
    const w = shadowed(new THREE.Mesh(new THREE.TubeGeometry(curve, 140, 1.7, 10),
      new THREE.MeshStandardMaterial({ color: WIRE_COL[k], roughness: 0.45 })));
    w.userData.key = "probe:" + k;
    scene.add(w); pick.push(w);
  }
  // 9 V battery with snap and leads
  const batTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = "#1e2229"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f2b01e"; g.fillRect(0, 0, 120, h);
    g.fillStyle = "#e9edf2"; g.font = "700 110px Helvetica, Arial, sans-serif"; g.fillText("9V", 190, 150);
    g.font = "600 30px Helvetica, Arial, sans-serif"; g.fillStyle = "#9aa3ae"; g.fillText("ALKALINE · PP3", 190, 205);
  });
  const batMat = new THREE.MeshStandardMaterial({ map: batTex, roughness: 0.4, metalness: 0.2 });
  const batSide = new THREE.MeshStandardMaterial({ color: 0x1e2229, roughness: 0.4, metalness: 0.2 });
  const bat = mesh(new THREE.BoxGeometry(48.5, 17.5, 26.5), [batSide, batSide, batMat, batSide, batSide, batSide], BX + 175, BENCH_Y + 8.75, BZ - 10);
  bat.userData.key = "battery";
  scene.add(bat); pick.push(bat);
  scene.add(mesh(new THREE.BoxGeometry(8, 12, 24), M.black, BX + 145, BENCH_Y + 8.75, BZ - 10));
  for (const [dz, col] of [[-5, 0xd23a2f], [5, 0x22262b]]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(BX + 141, BENCH_Y + 9, BZ - 10 + dz), new THREE.Vector3(BX + 132, BENCH_Y + 16, BZ - 30 + dz),
      new THREE.Vector3(BX + 118, TOP + 6, BZ - 60 + dz * 0.6), new THREE.Vector3(BX + 112, TOP + 1, BZ - 60 + dz * 0.6),
    ]);
    scene.add(shadowed(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 1.4, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }))));
  }

  // ---- interaction: hover keys and dragging the water level -------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let dragging = false, hoverKey = null;
  const el = renderer.domElement;
  el.style.touchAction = "none";
  function cast(ev) {
    const r = el.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function levelFromRay() {
    const n = new THREE.Vector3().subVectors(camera.position, controls.target).setY(0).normalize();
    const plane = new THREE.Plane(n, 0);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, p)) return null;
    return p.y;
  }
  el.addEventListener("pointerdown", (ev) => {
    cast(ev);
    const hits = ray.intersectObjects(pick, false);
    const k = hits.length ? hits[0].object.userData.key : null;
    if (k === "tank" && opts.onLevel) {
      dragging = true; controls.enabled = false; el.setPointerCapture(ev.pointerId);
      const y = levelFromRay(); if (y !== null) opts.onLevel(y);
    } else if (k && opts.onPick) opts.onPick(k, ev);
  });
  el.addEventListener("pointermove", (ev) => {
    cast(ev);
    if (dragging) { const y = levelFromRay(); if (y !== null) opts.onLevel(y); return; }
    const hits = ray.intersectObjects(pick, false);
    const k = hits.length ? hits[0].object.userData.key : null;
    el.style.cursor = k === "tank" ? "ns-resize" : k ? "pointer" : "grab";
    hoverKey = k;
    if (opts.onHover) opts.onHover(k, ev);
  });
  const endDrag = () => { if (dragging) { dragging = false; controls.enabled = true; } };
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", endDrag);
  el.addEventListener("pointerleave", () => { if (opts.onHover) opts.onHover(null); });

  // ---- per-frame update ----------------------------------------------------------------
  let w = 0, h = 0;
  function resize() {
    const cw = host.clientWidth, ch = host.clientHeight;
    if (!cw || !ch || (cw === w && ch === h)) return;
    w = cw; h = ch;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);

  const tmp = new THREE.Vector3();
  let phase = 0, drainLevel = 0;
  function update(s, dt) {
    resize();
    phase += dt;
    const lv = Math.max(0, Math.min(s.level, H_TANK - 12));
    // water tint by conductivity
    const wt = WATER.find((x) => s.sigma <= x[0]);
    waterMat.color.setHex(wt[1]); waterMat.opacity = wt[2];
    surfMat.color.setHex(wt[1]).lerp(new THREE.Color(0xffffff), 0.35);
    const show = lv > 0.4;
    water.visible = surf.visible = show;
    water.scale.y = Math.max(lv, 0.01); water.position.y = lv / 2;
    surf.position.y = lv;
    // ripples: stronger while the pump pours in
    const pos = surfGeo.attributes.position, a = pos.array;
    const amp = (s.pump ? 0.9 : 0.25) + (s.valve > 0 ? 0.3 : 0);
    const ix = -34, iz = 34;
    for (let i = 0; i < a.length; i += 3) {
      const x = surfBase[i], z = surfBase[i + 2];
      const d = Math.hypot(x - ix, z - iz);
      a[i + 1] = amp * Math.sin(d * 0.22 - phase * 7) * Math.exp(-d / 70) + 0.25 * Math.sin(x * 0.08 + phase * 1.3) * Math.cos(z * 0.07 + phase);
    }
    pos.needsUpdate = true;
    surfGeo.computeVertexNormals();
    // inlet stream
    const pouring = s.pump && s.qin > 0;
    stream.visible = pouring; splash.visible = pouring && show;
    if (pouring) {
      const top = INLET.y - 4, bot = lv + 0.5, L = Math.max(1, top - bot);
      const r = 0.6 + 0.6 * Math.min(1, s.qin / 2);
      stream.scale.set(r, L, r); stream.position.set(INLET.x, (top + bot) / 2, INLET.z);
      streamTex.offset.y = (streamTex.offset.y - dt * 2.4) % 1; streamTex.repeat.set(1, L / 60);
      splash.position.set(INLET.x, lv + 0.8, INLET.z);
      const sp = 1 + 0.25 * Math.sin(phase * 9);
      splash.scale.set(sp, sp, 1); splash.material.opacity = 0.35 + 0.15 * Math.sin(phase * 13);
    }
    pumpLamp.material.emissiveIntensity = s.pump ? 2.2 : 0;
    motor.rotation.x += s.pump ? dt * 0 : 0;
    // valve and outlet stream
    lever.parent.rotation.y = -s.valve * Math.PI / 2;
    const flowing = s.qout > 1e-7;
    outStream.visible = flowing;
    if (flowing) {
      const top = mouth.y, bot = BENCH_Y + 2 + Math.min(14, drainLevel), L = top - bot;
      const r = 0.5 + 0.8 * Math.min(1, s.valve);
      outStream.scale.set(r, L, r); outStream.position.set(mouth.x, (top + bot) / 2, mouth.z + 8);
      drainLevel = Math.min(26, drainLevel + s.qout * 6e4 * dt * 0.08);
    }
    drainWater.scale.y = Math.max(0.5, drainLevel); drainWater.position.y = BENCH_Y + 0.5 + drainLevel / 2;
    drainWater.visible = drainLevel > 0.3;
    spill.visible = !!s.spilling;
    if (s.spilling) { const L = H_TANK - BENCH_Y - 40; spill.scale.y = L; spill.position.y = H_TANK - L / 2; }
    // probes darken once wet
    for (const st of cfg.stages) bare[st.id].material.color.setHex(lv >= st.tip_mm ? 0x9fb8cf : 0xd6dbe1);
    // LEDs
    for (const st of cfg.stages) {
      const p = ledParts[st.id], on = Math.max(0, Math.min(1, s.led[st.id - 1]));
      p.mat.emissiveIntensity = on * 1.8;
      p.halo.material.opacity = on * 0.9;
      const sc = 34 + 26 * on; p.halo.scale.set(sc, sc, 1);
      p.light.intensity = on * 1300;
    }
    // buzzer rings
    bzRings.forEach((r, k) => {
      if (!s.bz) { r.material.opacity = 0; return; }
      const f = (phase * 1.6 + k / 3) % 1;
      r.scale.setScalar(0.8 + f * 1.6); r.material.opacity = 0.75 * (1 - f);
    });
    stream.material.needsUpdate = false;
    controls.update();
    renderer.render(scene, camera);
  }

  // screen positions for HTML labels
  function project(v) {
    tmp.copy(v).project(camera);
    return { x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h, front: tmp.z < 1 };
  }
  function anchors(level) {
    const out = {};
    for (const st of cfg.stages) out["tip" + st.id] = project(new THREE.Vector3(PROBE_X[st.id] + 6, st.tip_mm + 5, 0));
    out.level = project(new THREE.Vector3(-R_OUT * 0.72, Math.min(level, H_TANK - 12), R_OUT * 0.72));
    out.board = project(new THREE.Vector3(BX, TOP + 30, BZ - 70));
    out.battery = project(new THREE.Vector3(BX + 175, BENCH_Y + 30, BZ - 10));
    return out;
  }
  function view(name) {
    const V = {
      overview: [[-250, 300, 760], [118, 52, 10]],
      tank: [[-190, 250, 520], [10, 95, 0]],
      board: [[300, 230, 260], [300, BENCH_Y, 20]],
    }[name];
    if (!V) return;
    const [p, t] = V, p0 = camera.position.clone(), t0 = controls.target.clone();
    const p1 = new THREE.Vector3(...p), t1 = new THREE.Vector3(...t);
    const start = performance.now();
    (function tween() {
      const k = Math.min(1, (performance.now() - start) / 700), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      camera.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e);
      if (k < 1) requestAnimationFrame(tween);
    })();
  }
  resize();
  return { update, anchors, view, resize, get hover() { return hoverKey; } };
}
