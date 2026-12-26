/*
 * 3D view of the prototype. The geometry and the light maps come from
 * model/device.py (Blender/Cycles); the water, the LEDs and the camera are live.
 * Units are millimetres, y is up, the bench is y = 0. Bundled with esbuild (global Scene3D).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const LED_POWER = { green: 0.17, blue: 0.40 };          // same as the offline renders
const WATER = [[10, 0xe4f3f7], [100, 0xc9e6ec], [600, 0xb4dbe3], [1e9, 0xb9d2bf]];   // tint by conductivity

const vec = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const rgb = (a) => new THREE.Color().setRGB(a[0], a[1], a[2], THREE.LinearSRGBColorSpace);

/** Surface lit by a baked studio map plus four LED maps that follow the live LED current. */
function litSurface(opts) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({
      map: { value: opts.map }, leds: { value: opts.leds }, albedo: { value: opts.albedo },
      kMap: { value: opts.kMap }, kLed: { value: opts.kLed }, on: opts.on, col: opts.col,
      area: { value: opts.area || new THREE.Vector4() }, bg: { value: opts.bg || new THREE.Color() },
    }),
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D map, leds; uniform vec3 albedo, bg; uniform float kMap, kLed; uniform float on[4]; uniform vec3 col[4]; uniform vec4 area;
      varying vec2 vUv; varying vec3 vW;
      void main() {
        ${opts.area ? "vec2 q = vec2((vW.x - area.x) / (area.z - area.x), (-vW.z - area.y) / (area.w - area.y));" : "vec2 q = vec2(vUv.x, 1.0 - vUv.y);"}
        vec2 c = clamp(q, 0.004, 0.996);
        vec3 L = texture2D(map, c).rgb * kMap;
        for (int i = 0; i < 4; i++) { float v = texture2D(leds, vec2(c.x, (c.y + 3.0 - float(i)) / 4.0)).r; L += v * v * kLed * on[i] * col[i]; }
        vec3 o = albedo * L;
        ${opts.area ? "vec3 V = normalize(cameraPosition - vW); o += L * (0.017 + 0.12 * pow(1.0 - max(V.y, 0.0), 3.0));" : ""}
        ${opts.area ? "o = mix(o, bg, smoothstep(230.0, 760.0, length(vW.xz - vec2(-20.0, 20.0))));" : ""}
        gl_FragColor = vec4(o, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The softboxes of the studio, as an environment for reflections. */
function studio(renderer, teal) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0.055, 0.075, 0.08);
  const box = (x, y, z, tx, ty, tz, w, h, r, g, b) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y, z); m.lookAt(tx, ty, tz); s.add(m);
  };
  box(-260, 520, 180, -60, 0, 0, 260, 260, 15, 14.5, 13.8);
  box(190, 330, -420, 0, 60, -10, 90, 420, 12.3, 13.6, 14.3);
  box(330, 170, 60, 60, 100, -20, 60, 380, 9.1, 9.6, 9.8);
  box(-430, 170, 120, 60, 100, -20, 46, 420, 5.5, 5.8, 6);
  box(0, 260, 1000, 0, 60, 0, 1300, 620, 0.55, 0.6, 0.62);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshBasicMaterial({ color: teal.clone().multiplyScalar(0.35).add(new THREE.Color(0.02, 0.022, 0.022)), toneMapped: false }));
  f.rotation.x = -Math.PI / 2; f.position.y = -60; s.add(f);
  const p = new THREE.PMREMGenerator(renderer);
  return p.fromScene(s, 0.012, 1, 5000).texture;
}

export function create(host, cfg, opts) {
  const D = window.DEVICE, G = D.meta;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!opts.preserve, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.28;
  host.appendChild(renderer.domElement);

  const teal = rgb(G.teal);
  const bg = teal.clone().multiplyScalar(0.86).add(new THREE.Color(0.012, 0.012, 0.012));
  const scene = new THREE.Scene();
  scene.background = bg;
  scene.environment = studio(renderer, teal);

  const camera = new THREE.PerspectiveCamera(24, 1, 10, 4000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 170; controls.maxDistance = 2600; controls.maxPolarAngle = Math.PI * 0.485;

  // ---- live light state shared by all lit surfaces
  const on = { value: [0, 0, 0, 0] };
  const col = { value: cfg.stages.map((s) => rgb(G.led_rgb[s.colour]).multiplyScalar(LED_POWER[s.colour])) };
  const loadTex = (src, srgb) => { const t = new THREE.TextureLoader().load(src); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
  const ledTex = (src) => { const t = loadTex(src, false); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; };

  const bench = new THREE.Mesh(new THREE.CircleGeometry(3000, 64), litSurface({
    map: loadTex(D.bench, true), leds: ledTex(D.bench_led), kMap: G.light.bench, kLed: G.light.bench_led, albedo: teal, on, col,
    area: new THREE.Vector4(...G.bench), bg,
  }));
  bench.rotation.x = -Math.PI / 2;
  scene.add(bench);

  // ---- LEDs: point lights for the parts around them, halo for the lens glare
  const halo = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [p, a] of [[0, 0.9], [0.12, 0.5], [0.3, 0.17], [0.6, 0.045], [1, 0]]) r.addColorStop(p, `rgba(255,255,255,${a})`);
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const leds = cfg.stages.map((s, i) => {
    const c = rgb(G.led_rgb[s.colour]);
    const light = new THREE.PointLight(c, 0, 220, 2); light.position.copy(vec(G.led[s.id])); scene.add(light);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    sp.position.copy(light.position); sp.scale.setScalar(46); sp.renderOrder = 6; scene.add(sp);
    return { c, light, sp, lens: null, k: s.colour === "blue" ? 1.6 : 1 };
  });

  // ---- water: the inside of the bottle up to the live level, with a moving surface
  const T = vec(G.tank), SEG = 96;
  const wmat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, metalness: 0, transmission: 1, ior: 1.33, thickness: 9, attenuationDistance: 60, attenuationColor: new THREE.Color(0xb4dbe3), specularIntensity: 1, envMapIntensity: 0.8 });
  const prof = [[0.1, 7.1], [24, 4.0]].concat(G.profile).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
  const side = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), SEG);
  const base = side.attributes.position.array.slice();
  const water = new THREE.Mesh(side, wmat); water.position.copy(T); water.frustumCulled = false; scene.add(water);
  const RINGS = 26, sv = [], si = [];
  for (let r = 0; r <= RINGS; r++) for (let k = 0; k <= SEG; k++) { const a = k / SEG * 2 * Math.PI, q = r / RINGS; sv.push(q * Math.sin(a), 0, q * Math.cos(a)); }
  for (let r = 0; r < RINGS; r++) for (let k = 0; k < SEG; k++) { const a = r * (SEG + 1) + k, b = a + SEG + 1; si.push(a, b, a + 1, b, b + 1, a + 1); }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(sv, 3)); sg.setIndex(si);
  const s0 = Float32Array.from(sv);
  const surf = new THREE.Mesh(sg, wmat); surf.position.copy(T); surf.frustumCulled = false; scene.add(surf);
  // scattered light: makes the body, the surface and the meniscus of the water readable against the dark bench
  const veil = (kind) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { tint: { value: new THREE.Color(0xa9dfe8) }, rad: { value: 1 } },
    vertexShader: "varying vec3 N, V; varying float R; void main() { vec4 q = modelViewMatrix * vec4(position, 1.0); N = normalize(normalMatrix * normal); V = normalize(-q.xyz); R = length(position.xz); gl_Position = projectionMatrix * q; }",
    fragmentShader: "uniform vec3 tint; uniform float rad; varying vec3 N, V; varying float R; void main() { float f = 1.0 - abs(dot(normalize(N), normalize(V))); float a = " +
      (kind === "side" ? "0.17 + 0.5 * f * f * f" : "0.16 + 0.6 * smoothstep(0.955, 0.995, R / rad)") + "; gl_FragColor = vec4(tint, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }",
  });
  const vSide = new THREE.Mesh(side, veil("side")), vSurf = new THREE.Mesh(sg, veil("surf"));
  for (const v of [vSide, vSurf]) { v.frustumCulled = false; v.renderOrder = 4; scene.add(v); }
  vSide.position.copy(T); vSurf.position.copy(T);
  const radiusAt = (y) => { for (let i = 1; i < prof.length; i++) if (prof[i][1] >= y) { const a = prof[i - 1], b = prof[i]; return a[0] + (b[0] - a[0]) * (y - a[1]) / Math.max(1e-6, b[1] - a[1]); } return G.r_in; };
  let shaped = -1, surfR = G.r_in;
  function shapeWater(level) {
    const y = G.floor + level;
    if (Math.abs(y - shaped) < 0.02) return;
    shaped = y;
    const p = side.attributes.position, r = radiusAt(y);
    for (let i = 0; i < p.count; i++) {
      const by = base[3 * i + 1];
      if (by <= y) { p.array[3 * i] = base[3 * i]; p.array[3 * i + 1] = by; p.array[3 * i + 2] = base[3 * i + 2]; } else {
        const l = Math.hypot(base[3 * i], base[3 * i + 2]);
        p.array[3 * i] = base[3 * i] / l * r; p.array[3 * i + 1] = y; p.array[3 * i + 2] = base[3 * i + 2] / l * r;
      }
    }
    p.needsUpdate = true; side.computeVertexNormals();
    surfR = r; vSurf.material.uniforms.rad.value = r; surf.position.y = T.y + y; vSurf.position.y = surf.position.y;
  }

  // ---- device geometry
  const pick = [];
  const tankHit = new THREE.Mesh(new THREE.CylinderGeometry(G.r_in, G.r_in, G.height, 24), new THREE.MeshBasicMaterial({ visible: false }));
  tankHit.position.set(T.x, G.height / 2, T.z); tankHit.userData.key = "tank"; scene.add(tankHit); pick.push(tankHit);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, ior: 1.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.85 });
  const bytes = Uint8Array.from(atob(D.glb), (c) => c.charCodeAt(0));
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const tint = { hole: 0.35, clip: 0.35, abs: 1.5, epoxy: 0.9 };
  loader.parse(bytes.buffer, "", (gltf) => {
    const topMat = litSurface({ map: loadTex(D.board, true), leds: ledTex(D.board_led), kMap: G.light.board, kLed: G.light.board_led, albedo: new THREE.Color(0xe9e9e4), on, col });
    const items = [];
    gltf.scene.traverse((o) => { if (o.isMesh) items.push(o); });
    for (const o of items) {
      let n = o; while (n && !/^n_/.test(n.name)) n = n.parent;
      const id = n ? n.name.slice(2) : "static", m = /^(lens|probe|q|rs|rb|rpd|rl|led|buzzer|battery|wet)(?:_(\d))?/.exec(id);
      if (id === "bb_top") o.material = topMat;
      else if (id === "bottle") { o.material = glass; o.renderOrder = 5; } else {
        const k = tint[o.material.name];
        if (k !== undefined) o.material.envMapIntensity = k;
      }
      if (m) {
        if (m[1] === "lens") {
          const i = +m[2] - 1, c = leds[i].c;
          leds[i].lens = o.material = new THREE.MeshPhysicalMaterial({ color: cfg.stages[i].colour === "blue" ? 0x3a62d8 : 0x2fa551, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.78, emissive: c.clone().lerp(new THREE.Color(1, 1, 1), 0.07), emissiveIntensity: 0 });
          o.renderOrder = 2;
        }
        if (m[1] === "probe") { o.material = o.material.clone(); o.material.transparent = true; o.renderOrder = 7; }   // in front of the bottle: keep out of the refraction
        o.userData.key = ({ lens: "led", wet: "probe" }[m[1]] || m[1]) + ":" + (m[2] || 0);
        pick.push(o);
      }
    }
    scene.add(gltf.scene);
    ready = true;
    if (opts.onReady) opts.onReady();
  }, (e) => { throw e; });
  let ready = false;

  // ---- pointer: hover a part, drag the bottle to set the level
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), el = renderer.domElement;
  let dragging = false, last = null;
  el.style.touchAction = "none";
  const cast = (ev) => {
    const r = el.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const hit = () => { const h = ray.intersectObjects(pick, false); const part = h.find((x) => x.object !== tankHit); return part ? part.object.userData.key : h.length ? "tank" : null; };
  const setLevel = () => {
    const n = new THREE.Vector3().subVectors(camera.position, controls.target).setY(0).normalize(), p = new THREE.Vector3();
    if (ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, T), p)) opts.onLevel(p.y - G.floor);
  };
  el.addEventListener("pointerdown", (ev) => {
    cast(ev); const k = hit();
    if (k === "tank") { dragging = true; controls.enabled = false; el.setPointerCapture(ev.pointerId); setLevel(); } else if (ev.pointerType !== "mouse") opts.onHover(k, ev);
  });
  el.addEventListener("pointermove", (ev) => { last = ev; });
  const end = () => { if (dragging) { dragging = false; controls.enabled = true; } };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  el.addEventListener("pointerleave", () => { last = null; opts.onHover(null); });
  function pointer() {
    if (!last) return;
    const ev = last; last = null;
    cast(ev);
    if (dragging) { setLevel(); return; }
    if (ev.buttons) return;
    const k = hit();
    el.style.cursor = k === "tank" ? "ns-resize" : k ? "pointer" : "grab";
    opts.onHover(k, ev);
  }

  // ---- camera
  const VIEW = {
    device: [[-120, 330, 640], [-14, 88, -4], 400, 300],      // position, target, width and height to keep in view
    board: [[-104, 200, 262], [-70, 14, 72], 200, 112],
  };
  let current = "device", w = 0, h = 0, tween = null;
  function place(name) {
    const [p, t, fw, fh] = VIEW[name], P0 = vec(p), t1 = vec(t);
    const k = Math.tan(camera.fov * Math.PI / 360) * 2;
    const [side, top, bottom] = opts.inset();
    const dist = Math.max(fh / (k * Math.max(0.4, 1 - (top + bottom) / h)), fw / (k * camera.aspect * Math.max(0.5, 1 - side / w)));
    return [P0.sub(t1).normalize().multiplyScalar(dist).add(t1), t1];
  }
  function view(name, now) {
    current = name;
    const [p, t] = place(name);
    if (now) { camera.position.copy(p); controls.target.copy(t); controls.update(); tween = null; return; }
    tween = { p0: camera.position.clone(), t0: controls.target.clone(), p, t, s: performance.now() };
  }
  function frameFree() {                                     // centre the scene in the free part of the window
    const [side, top, bottom] = opts.inset();
    camera.aspect = w / h;
    camera.setViewOffset(w, h, side / 2, (bottom - top) / 2, w, h);
  }
  function resize() {
    const cw = host.clientWidth, ch = host.clientHeight;
    if (!cw || !ch || (cw === w && ch === h)) return;
    const first = !w; w = cw; h = ch;
    renderer.setSize(w, h, false);
    frameFree();
    if (first || !touched) view(current, true);
  }
  let touched = false;
  controls.addEventListener("start", () => { touched = true; tween = null; });
  new ResizeObserver(resize).observe(host);

  let phase = 0;
  function update(s, dt) {
    resize();
    pointer();
    phase += dt;
    const show = s.level > 0.6;
    water.visible = surf.visible = vSide.visible = vSurf.visible = show;
    if (show) {
      shapeWater(s.level);
      const p = sg.attributes.position.array, amp = s.moving ? 0.55 : 0.05;
      for (let i = 0; i < p.length; i += 3) {
        const x = s0[i], z = s0[i + 2], q = x * x + z * z;
        p[i] = x * surfR; p[i + 2] = z * surfR;
        p[i + 1] = amp * (Math.sin(9 * x + phase * 3.1) * Math.cos(7 * z - phase * 2.3) + 0.6 * Math.sin(14 * (x + 0.6 * z) - phase * 4.2)) * (1 - 0.6 * q) + (q > 0.93 ? (q - 0.93) * 14 : 0);
      }
      sg.attributes.position.needsUpdate = true; sg.computeVertexNormals();
      wmat.attenuationColor.setHex(WATER.find((x) => s.sigma <= x[0])[1]);
    }
    leds.forEach((L, i) => {
      const a = s.led[i];
      on.value[i] = a; L.light.intensity = a * 520 * L.k; L.sp.material.opacity = 0.85 * a;
      if (L.lens) { L.lens.emissiveIntensity = 1.15 * a; L.lens.opacity = 0.78 + 0.2 * a; L.lens.color.setHex(L.k > 1 ? 0x3a62d8 : 0x2fa551).multiplyScalar(1 - 0.93 * Math.min(1, a)); }
    });
    if (tween) {
      const k = Math.min(1, (performance.now() - tween.s) / 900), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.p0, tween.p, e); controls.target.lerpVectors(tween.t0, tween.t, e);
      if (k === 1) tween = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }
  const tmp = new THREE.Vector3();
  function anchors() {
    const out = {};
    for (const s of cfg.stages) {
      tmp.copy(vec(G.tip[s.id])).project(camera);
      out[s.id] = { x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h };
    }
    return out;
  }
  resize();
  return { update, anchors, view: (n) => { touched = false; view(n || current); }, reframe: () => { frameFree(); if (!touched) view(current); }, get ready() { return ready; }, info: () => renderer.info.render };
}
