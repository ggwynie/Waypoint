/* WebGL miniature city for CityMap. Buildings, roads, parks and clouds are illustrative decoration;
 * the origin, campus, radius and listing venues are placed by real distance (km) from the map anchor. */
import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";

export const CITY_TOKENS = [
  "grass", "grass-side", "soil", "soil-dark", "pad", "road", "lane", "water", "sand", "park",
  "tree-1", "tree-2", "tree-3", "trunk",
  "wall-1", "wall-2", "wall-3", "wall-4", "wall-5", "wall-6", "wall-7", "wall-8",
  "roof-1", "roof-2", "roof-3", "roof-4", "roof-5", "roof-6",
  "flat-roof", "ac", "fountain", "cloud", "fade", "window", "window-2", "glass", "lamp",
  "venue-wall", "venue-grey", "campus", "campus-tower", "flag", "pole", "home-wall", "sky-light", "ground-light", "sun",
] as const;
export type CityToken = (typeof CITY_TOKENS)[number];
export type CityPalette = Record<CityToken, string> & { ring: string; route: string; home: string };

export type Km = { x: number; z: number };
export type SceneVenue = Km & { id: string; color: string; grey: boolean; height: number; visible: boolean };
export type SceneInput = {
  palette: CityPalette;
  dark: boolean;
  origin: Km;
  home: Km | null;
  campus: Km | null;
  /** Radius in map units (km divided by the map scale). */
  radius: number;
  venues: SceneVenue[];
  selectedId: string | null;
};
export type Project = (x: number, y: number, z: number) => [number, number];
export type CityScene = {
  update(input: SceneInput): void;
  onFrame(cb: (project: Project, routeMid: THREE.Vector3 | null) => void): void;
  onPick(cb: (id: string) => void): void;
  zoomBy(f: number): void;
  rotateBy(rad: number): void;
  recenter(): void;
  flyTo(p: Km): void;
  dispose(): void;
};

/** Half-width of the diorama in map units; one city block is 9 units. */
export const CITY_EXTENT = 36;
const VIEW = 21;
const START_ZOOM = 0.78;
const WALL_H = 2.4;
const AZ = Math.PI / 4;
const POLAR = 0.92;

const rnd = (i: number, j: number) => {
  const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeOutBack = (t: number) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);
const pick = <T,>(arr: readonly T[], r: number) => arr[Math.floor(r * arr.length) % arr.length];

type Inst = { x: number; z: number; y?: number; sx: number; sy: number; sz: number; ry?: number; color: string; cx?: number; cz?: number; delay?: number };
type Venue = { g: THREE.Group; body: THREE.Mesh; roof: THREE.Mesh; awn: THREE.Mesh; decal: THREE.Mesh; outline: THREE.Mesh; beam: THREE.Mesh; v: SceneVenue };

const boxGeo = () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/** One glass band per floor. With `lit`, only `share` of the floors glow, and only part of each band. */
function windowTex(rows: number, base: string, lit: string[] | null, glass: string, seed = 1, share = 0.22) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 32 * rows;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = base;
  g.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < rows; r++) {
    if (!lit) {
      g.fillStyle = glass;
      g.fillRect(5, r * 32 + 11, 54, 10);
      continue;
    }
    if (rnd(r * 7 + seed, rows) > share) continue;
    const start = 5 + Math.floor(rnd(r, seed) * 20), len = 14 + Math.floor(rnd(seed, r) * 26);
    g.fillStyle = pick(lit, rnd(r + seed, 3));
    g.fillRect(start, r * 32 + 12, Math.min(len, 59 - start), 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function gradientMaterial(color: string, power: number, alpha: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: alpha }, uT: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uColor; uniform float uA; uniform float uT; varying vec2 vUv;
      void main(){ float a = pow(1.0 - vUv.y, ${power.toFixed(1)}) * uA; gl_FragColor = vec4(uColor, a); }`,
  });
}

/** Throws when WebGL is not available; the caller shows the list fallback. */
export function createCityScene(canvas: HTMLCanvasElement, box: HTMLElement): CityScene {
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, -400, 800);
  const place = (t: THREE.Vector3, az: number, polar: number) => {
    camera.position.set(t.x + Math.sin(polar) * Math.sin(az) * 140, Math.cos(polar) * 140, t.z + Math.sin(polar) * Math.cos(az) * 140);
    camera.lookAt(t);
  };
  place(new THREE.Vector3(), AZ, POLAR);
  camera.zoom = reduce ? START_ZOOM : 0.6;
  const controls = new MapControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, screenSpacePanning: false, minZoom: 0.55, maxZoom: 4, minPolarAngle: 0.62, maxPolarAngle: 1.08, zoomToCursor: true, keyPanSpeed: 24 });
  controls.listenToKeyEvents(canvas);

  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.position.set(-28, 60, 22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 200 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  // Night only: a warm fill from the opposite side, so the shaded faces of the blocks still read.
  const fill = new THREE.DirectionalLight("#ffc58a", 0);
  fill.position.set(30, 26, -24);
  scene.add(hemi, sun, sun.target, fill);

  const geo = { box: boxGeo(), roof: new THREE.ConeGeometry(0.72, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0), crown: new THREE.IcosahedronGeometry(0.5, 0).translate(0, 0.5, 0), trunk: new THREE.CylinderGeometry(0.07, 0.1, 1, 5).translate(0, 0.5, 0), cyl: new THREE.CylinderGeometry(1, 1, 1, 24).translate(0, 0.5, 0), lamp: new THREE.SphereGeometry(0.6, 8, 6).translate(0, 0.6, 0), cloud: new THREE.IcosahedronGeometry(1, 0) };

  const rig = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.12, depthWrite: false }));
  disc.position.y = 0.16;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.972, 1, 192).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false }));
  ring.position.y = 0.18;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 192, 1, true).translate(0, 0.5, 0), gradientMaterial("#ffffff", 1.8, 0.42));
  disc.renderOrder = 2;
  ring.renderOrder = 3;
  wall.renderOrder = 4;
  rig.add(disc, ring, wall);
  scene.add(rig);
  let rigR = 25;

  const route = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color() }, uT: { value: 0 }, uN: { value: 20 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 uColor; uniform float uT; uniform float uN; varying vec2 vUv; void main(){ gl_FragColor = vec4(uColor, step(0.45, fract(vUv.x * uN - uT)) * 0.95); }",
    }),
  );
  route.renderOrder = 6;
  route.visible = false;
  scene.add(route);
  let routeMid: THREE.Vector3 | null = null;

  let city: THREE.Group | null = null;
  let tinted: THREE.InstancedMesh[] = [];
  let risers: THREE.InstancedMesh[] = [];
  let clouds: THREE.Group[] = [];
  const venues = new Map<string, Venue>();
  let input: SceneInput | null = null;
  let layoutKey = "";
  let introStart = -1;
  const tmp = new THREE.Object3D();
  const tmpC = new THREE.Color();

  function writeMatrices(m: THREE.InstancedMesh, t: number) {
    const items = m.userData.items as Inst[];
    items.forEach((it, i) => {
      let s = 1;
      if (t < 1 && m.userData.rise) s = easeOutBack(clamp((t * 1500 - (it.delay ?? 0)) / 520, 0, 1));
      s = Math.max(0.001, s);
      tmp.position.set(it.x, (it.y ?? 0) * s, it.z);
      tmp.rotation.set(0, it.ry ?? 0, 0);
      tmp.scale.set(it.sx, it.sy * s, it.sz);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }

  function disposeCity() {
    if (!city) return;
    scene.remove(city);
    city.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry && !Object.values(geo).includes(mesh.geometry as never)) mesh.geometry.dispose();
      const mats = mesh.material ? ([] as THREE.Material[]).concat(mesh.material) : [];
      mats.forEach((mt) => {
        const sm = mt as THREE.MeshStandardMaterial;
        sm.map?.dispose();
        sm.emissiveMap?.dispose();
        mt.dispose();
      });
    });
    city = null;
  }

  function build(inp: SceneInput) {
    disposeCity();
    const P = inp.palette;
    const dark = inp.dark;
    const root = new THREE.Group();
    city = root;
    tinted = [];
    risers = [];
    clouds = [];
    venues.clear();
    hemi.color.set(P["sky-light"]);
    hemi.groundColor.set(P["ground-light"]);
    hemi.intensity = dark ? 1.9 : 1.15;
    sun.color.set(P.sun);
    sun.intensity = dark ? 2.3 : 2.9;
    fill.intensity = dark ? 0.9 : 0;
    const std = (c: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0, ...extra });
    const walls = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => P[`wall-${n}` as CityToken]);
    const roofs = [1, 2, 3, 4, 5, 6].map((n) => P[`roof-${n}` as CityToken]);
    const trees = [P["tree-1"], P["tree-2"], P["tree-3"]];
    const blocked: Km[] = [inp.origin, ...(inp.home ? [inp.home] : []), ...(inp.campus ? [inp.campus] : []), ...inp.venues];
    const isBlocked = (x: number, z: number, r: number) => blocked.some((b) => Math.hypot(b.x - x, b.z - z) < r);

    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], o: { cast?: boolean; rise?: boolean; tint?: boolean } = {}) => {
      if (!items.length) return null;
      const m = new THREE.InstancedMesh(g, mat, items.length);
      m.castShadow = o.cast ?? true;
      m.receiveShadow = true;
      m.userData = { items, rise: o.rise ?? true };
      items.forEach((it, i) => m.setColorAt(i, tmpC.set(it.color)));
      writeMatrices(m, 1);
      root.add(m);
      if (o.rise ?? true) risers.push(m);
      if (o.tint ?? true) tinted.push(m);
      return m;
    };

    const E = CITY_EXTENT + 1;
    const top = new THREE.Mesh(new THREE.BoxGeometry(E * 2, 0.8, E * 2), [std(P["grass-side"]), std(P["grass-side"]), std(P.grass), std(P.grass), std(P["grass-side"]), std(P["grass-side"])]);
    top.position.y = -0.4;
    top.receiveShadow = true;
    const soil = new THREE.Mesh(new THREE.BoxGeometry(E * 2 - 0.2, 3.2, E * 2 - 0.2), std(P.soil));
    soil.position.y = -2.4;
    const soil2 = new THREE.Mesh(new THREE.BoxGeometry(E * 2 - 1.4, 1.4, E * 2 - 1.4), std(P["soil-dark"]));
    soil2.position.y = -4.6;
    // Bay in the far corner. A shape point (sx, sy) lands at (sx, 0, -sy) after rotateX(-90°).
    const tri = (o: number) => new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-E, -o), new THREE.Vector2(-E, E), new THREE.Vector2(o, E)])).rotateX(-Math.PI / 2);
    const beach = new THREE.Mesh(tri(1.6), std(P.sand));
    beach.position.y = 0.015;
    beach.receiveShadow = true;
    const sea = new THREE.Mesh(tri(0), std(P.water, { roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 }));
    sea.position.y = 0.03;
    root.add(top, soil, soil2, beach, sea);

    const roads: Inst[] = [], dashes: Inst[] = [], zebra: Inst[] = [], pads: Inst[] = [];
    for (let k = -3; k <= 3; k++) {
      const c = k * 9;
      const s0 = Math.max(-E, -36 - c + 0.8);
      const len = E - s0;
      roads.push({ x: c, z: s0 + len / 2, sx: 0.95, sy: 0.04, sz: len, color: P.road }, { x: s0 + len / 2, z: c, sx: len, sy: 0.04, sz: 0.95, color: P.road });
      for (let t = s0 + 0.8; t < E - 0.5; t += 1.4) {
        const m9 = ((t % 9) + 9) % 9;
        if (m9 < 0.7 || m9 > 8.3) continue;
        dashes.push({ x: c, z: t, sx: 0.07, sy: 0.05, sz: 0.55, color: P.lane }, { x: t, z: c, sx: 0.55, sy: 0.05, sz: 0.07, color: P.lane });
      }
      for (let j = -3; j <= 3; j++) {
        const d = j * 9;
        if (c + d < -35) continue;
        for (let s = -0.36; s <= 0.37; s += 0.18) zebra.push({ x: c + s, z: d + 0.75, sx: 0.09, sy: 0.05, sz: 0.4, color: P.lane }, { x: d + 0.75, z: c + s, sx: 0.4, sy: 0.05, sz: 0.09, color: P.lane });
      }
    }
    for (let gx = -36; gx < 36; gx += 9)
      for (let gz = -36; gz < 36; gz += 9) {
        const cx = gx + 4.5, cz = gz + 4.5;
        if (cx + cz >= -35) pads.push({ x: cx, z: cz, sx: 7.9, sy: 0.1, sz: 7.9, color: P.pad, cx, cz });
      }
    inst(geo.box, std(P.road), roads, { cast: false, rise: false, tint: false });
    inst(geo.box, std(P.lane, { emissive: dark ? P.lane : "#000000", emissiveIntensity: dark ? 0.4 : 0 }), dashes, { cast: false, rise: false, tint: false });
    inst(geo.box, std(P.lane), zebra, { cast: false, rise: false, tint: false });
    inst(geo.box, std(P.pad), pads, { cast: false, rise: false, tint: false });

    // White and black below are neutral multipliers (no tint, no glow), not theme colours: walls take their colour per instance.
    const cls = [2, 4, 7].map((rows, i) => ({ rows, items: [] as Inst[], tex: windowTex(rows, "#ffffff", null, dark ? P.glass : P.window), emi: dark ? windowTex(rows, P.glass, [P.window, P["window-2"]], P.glass, i * 5 + 1, 0.5) : null }));
    const rounds: Inst[] = [], tanks: Inst[] = [];
    const flatRoofs: Inst[] = [], acs: Inst[] = [], houses: Inst[] = [], hroofs: Inst[] = [], grassPads: Inst[] = [], trunks: Inst[] = [], crowns: Inst[] = [], plazas: Inst[] = [], fountains: Inst[] = [];
    const add = (arr: Inst[], o: Inst) => arr.push({ ...o, delay: Math.hypot(o.x - inp.origin.x, o.z - inp.origin.z) * 14 });
    const tree = (tx: number, tz: number, s: number, y: number, cx: number, cz: number) => {
      add(trunks, { x: tx, z: tz, y, sx: s, sy: 0.42 * s, sz: s, color: P.trunk, cx, cz });
      add(crowns, { x: tx, z: tz, y: y + 0.36 * s, sx: s, sy: 1.12 * s, sz: s, ry: tx, color: pick(trees, rnd(tz, tx)), cx, cz });
    };
    for (const p of pads)
      for (const e of [-3.65, 3.65])
        for (const t of [-1.5, 1.5])
          for (const [tx, tz] of [[p.x + t, p.z + e], [p.x + e, p.z + t]]) {
            if (rnd(tx * 1.7, tz * 2.1) < 0.7 || isBlocked(tx, tz, 1.8)) continue;
            tree(tx, tz, 0.55 + rnd(tx, tz) * 0.3, 0.1, tx, tz);
          }
    const offs = [1.5, 4.5, 7.5];
    for (let gx = -36; gx < 36; gx += 9)
      for (let gz = -36; gz < 36; gz += 9) {
        if (gx + gz + 9 < -35) continue;
        for (const ox of offs)
          for (const oz of offs) {
            const x = gx + ox, z = gz + oz, d = Math.hypot(x, z), r = rnd(x * 3.1, z * 1.7), r2 = rnd(z * 1.3, x * 2.9);
            if (isBlocked(x, z, 2.3)) continue;
            const cbd = Math.max(0, 1 - Math.hypot(x - 11, z + 12) / 12);
            const park = r < 0.14 || (d > 30 && rnd(z, x * 2.3) < (d - 30) / 7);
            if (park) {
              add(grassPads, { x, z, sx: 2.5, sy: 0.14, sz: 2.5, y: 0.1, color: P.park, cx: x, cz: z });
              const n = 1 + Math.floor(r2 * 2);
              for (let i = 0; i < n; i++) {
                const tx = x + (rnd(x + i, z) - 0.5) * 1.9, tz = z + (rnd(z - i, x) - 0.5) * 1.9;
                tree(tx, tz, 0.7 + rnd(tx, tz) * 0.6, 0.2, x, z);
              }
            } else if (r > 0.93) {
              add(plazas, { x, z, sx: 2.3, sy: 0.14, sz: 2.3, y: 0.1, color: P.sand, cx: x, cz: z });
              add(fountains, { x, z, sx: 0.55, sy: 0.3, sz: 0.55, y: 0.24, color: P.fountain, cx: x, cz: z });
            } else if (cbd <= 0.15 && r <= 0.62) {
              const w = 1.0 + r2 * 0.4, h = 0.75 + r * 0.35, ry = r2 > 0.5 ? 0 : Math.PI / 2;
              add(houses, { x, z, y: 0.1, sx: w, sy: h, sz: w * 0.82, ry, color: pick(walls, r2 * 3.7), cx: x, cz: z });
              add(hroofs, { x, z, y: 0.1 + h, sx: w * 1.05, sy: 0.55 + r2 * 0.25, sz: w * 0.9, ry, color: pick(roofs, r * 5.3), cx: x, cz: z });
              if (r2 > 0.85) tree(x + 0.9, z - 0.9, 0.85, 0.1, x, z);
            } else {
              const h = 1.2 + r2 * 1.6 + cbd * 3.4 + (r > 0.85 ? 1.2 : 0);
              const w = 1.45 + rnd(x, z) * 0.55, dd = 1.45 + rnd(z, x) * 0.55;
              const wall = pick(walls, r * 7.1);
              // Coloured roofs on about a third of the blocks: from above, the roof is what separates one block from the next.
              const cap = rnd(x * 2.2, z * 3.3) < 0.35 ? pick(roofs, r2 * 4.1) : P["flat-roof"];
              const form = rnd(x * 5.3, z * 0.7);
              const klass = (hh: number) => (hh < 1.55 ? 0 : hh < 2.9 ? 1 : 2);
              if (form < 0.2 && h > 2) {
                add(rounds, { x, z, y: 0.1, sx: w * 0.5, sy: h, sz: w * 0.5, color: wall, cx: x, cz: z });
                add(tanks, { x, z, y: 0.1 + h, sx: w * 0.52, sy: 0.14, sz: w * 0.52, color: cap, cx: x, cz: z });
              } else if (form < 0.45 && h > 2.4) {
                const h1 = h * 0.6;
                add(cls[klass(h1)].items, { x, z, y: 0.1, sx: w, sy: h1, sz: dd, color: wall, cx: x, cz: z });
                add(flatRoofs, { x, z, y: 0.1 + h1, sx: w + 0.12, sy: 0.12, sz: dd + 0.12, color: P["flat-roof"], cx: x, cz: z });
                add(cls[klass(h - h1)].items, { x: x - w * 0.12, z: z - dd * 0.12, y: 0.22 + h1, sx: w * 0.6, sy: h - h1, sz: dd * 0.6, color: wall, cx: x, cz: z });
                add(flatRoofs, { x: x - w * 0.12, z: z - dd * 0.12, y: 0.22 + h, sx: w * 0.6 + 0.1, sy: 0.12, sz: dd * 0.6 + 0.1, color: cap, cx: x, cz: z });
              } else if (form > 0.8 && h < 2.2) {
                const lh = Math.max(0.8, h * 0.6);
                add(cls[0].items, { x, z, y: 0.1, sx: w * 1.25, sy: lh, sz: dd * 0.8, color: wall, cx: x, cz: z });
                add(flatRoofs, { x, z, y: 0.1 + lh, sx: w * 1.25 + 0.12, sy: 0.12, sz: dd * 0.8 + 0.12, color: cap, cx: x, cz: z });
                add(tanks, { x: x + w * 0.3, z, y: 0.22 + lh, sx: 0.28, sy: 0.45, sz: 0.28, color: P.ac, cx: x, cz: z });
              } else {
                add(cls[klass(h)].items, { x, z, y: 0.1, sx: w, sy: h, sz: dd, color: wall, cx: x, cz: z });
                add(flatRoofs, { x, z, y: 0.1 + h, sx: w + 0.12, sy: 0.12, sz: dd + 0.12, color: cap, cx: x, cz: z });
                if (r2 > 0.3) add(acs, { x: x + (r - 0.5) * 0.6, z: z + (r2 - 0.5) * 0.6, y: 0.22 + h, sx: 0.35, sy: 0.22, sz: 0.3, color: P.ac, cx: x, cz: z });
              }
            }
          }
      }
    const white = "#ffffff";
    cls.forEach((c) => inst(geo.box, std(white, { map: c.tex, emissive: c.emi ? "#ffffff" : "#000000", emissiveMap: c.emi, emissiveIntensity: c.emi ? 1.1 : 0 }), c.items));
    inst(geo.cyl, std(white, { map: cls[1].tex, emissive: cls[1].emi ? "#ffffff" : "#000000", emissiveMap: cls[1].emi, emissiveIntensity: cls[1].emi ? 1.1 : 0 }), rounds);
    inst(geo.cyl, std(white), tanks);
    inst(geo.box, std(white), flatRoofs);
    inst(geo.box, std(white), acs);
    inst(geo.box, std(white), houses);
    inst(geo.roof, std(white, { flatShading: true }), hroofs);
    inst(geo.box, std(white), grassPads, { cast: false });
    inst(geo.trunk, std(white), trunks);
    inst(geo.crown, std(white, { flatShading: true }), crowns);
    inst(geo.box, std(white), plazas, { cast: false });
    inst(geo.cyl, std(white, { roughness: 0.3 }), fountains);
    if (dark) {
      const lp: Inst[] = [];
      for (let k = -3; k <= 3; k++)
        for (let j = -4; j <= 4; j += 2) {
          const a = k * 9 + 0.62, b = j * 9 + 4.5;
          if (a + b > -35) lp.push({ x: a, z: b, y: 0.1, sx: 0.09, sy: 0.09, sz: 0.09, color: P.lamp }, { x: b, z: a, y: 0.1, sx: 0.09, sy: 0.09, sz: 0.09, color: P.lamp });
        }
      inst(geo.lamp, new THREE.MeshBasicMaterial({ color: "#ffffff" }), lp, { cast: false, tint: false });
    }

    if (inp.home) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(geo.box, std(P["home-wall"]));
      b.scale.set(1.3, 0.95, 1.1);
      b.castShadow = true;
      const r = new THREE.Mesh(geo.roof, std(inp.palette.home, { flatShading: true }));
      r.scale.set(1.4, 0.75, 1.2);
      r.position.y = 0.95;
      r.castShadow = true;
      g.add(b, r);
      g.position.set(inp.home.x, 0.1, inp.home.z);
      root.add(g);
    }
    if (inp.campus) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(geo.box, std(P.campus));
      b.scale.set(3.4, 2.2, 2.1);
      b.castShadow = b.receiveShadow = true;
      const t = new THREE.Mesh(geo.box, std(P["campus-tower"]));
      t.scale.set(1.2, 3.4, 1.2);
      t.position.x = -0.9;
      t.castShadow = true;
      const pole = new THREE.Mesh(geo.trunk, std(P.pole));
      pole.scale.set(0.5, 2, 0.5);
      pole.position.set(-0.9, 3.4, 0);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), std(P.flag, { side: THREE.DoubleSide }));
      flag.position.set(-0.45, 5.1, 0);
      g.add(b, t, pole, flag);
      g.position.set(inp.campus.x, 0.1, inp.campus.z);
      root.add(g);
    }

    for (const v of inp.venues) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(geo.box, std(P["venue-wall"], { map: cls[1].tex, emissive: dark ? "#ffffff" : "#000000", emissiveMap: cls[1].emi, emissiveIntensity: dark ? 0.8 : 0 }));
      body.scale.set(2, v.height, 2);
      body.castShadow = body.receiveShadow = true;
      const roof = new THREE.Mesh(geo.box, std("#ffffff"));
      roof.scale.set(2.2, 0.28, 2.2);
      roof.position.y = v.height;
      roof.castShadow = true;
      const awn = new THREE.Mesh(geo.box, std("#ffffff"));
      awn.scale.set(2.1, 0.18, 0.5);
      awn.position.set(0, 0.75, 1.15);
      const decal = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false }));
      decal.position.y = 0.13;
      const outline = new THREE.Mesh(geo.box, new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
      outline.scale.set(2.25, v.height + 0.5, 2.25);
      outline.position.y = -0.05;
      outline.visible = false;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 16, 32, 1, true).translate(0, 8, 0), gradientMaterial("#ffffff", 2.2, 0.5));
      beam.visible = false;
      g.add(decal, body, roof, awn, outline, beam);
      g.position.set(v.x, 0.1, v.z);
      body.userData.id = roof.userData.id = v.id;
      root.add(g);
      venues.set(v.id, { g, body, roof, awn, decal, outline, beam, v });
    }

    // Drifting clouds; their shadows cross the city in the day theme.
    for (let i = 0; i < 6; i++) {
      const cg = new THREE.Group();
      const mat = std(P.cloud, { flatShading: true, transparent: dark, opacity: dark ? 0.28 : 1 });
      for (let k = 0; k < 4; k++) {
        const s = new THREE.Mesh(geo.cloud, mat);
        s.scale.setScalar(1.2 + rnd(i, k) * 1.3);
        s.position.set(k * 1.5 - 2, rnd(k, i) * 0.6, rnd(i * 2, k) * 1.2);
        s.castShadow = !dark;
        cg.add(s);
      }
      cg.position.set(-50 + i * 19, 13 + rnd(i, 9) * 4, -30 + rnd(9, i) * 60);
      cg.userData.v = 0.6 + rnd(i, 3) * 0.6;
      clouds.push(cg);
      root.add(cg);
    }
    scene.add(root);

    (ring.material as THREE.MeshBasicMaterial).color.set(P.ring);
    (disc.material as THREE.MeshBasicMaterial).color.set(P.ring);
    const wm = wall.material as THREE.ShaderMaterial;
    wm.uniforms.uColor.value.set(P.ring);
    wm.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    (route.material as THREE.ShaderMaterial).uniforms.uColor.value.set(P.route);
    introStart = reduce ? -1 : performance.now();
  }

  function restyle(inp: SceneInput) {
    const P = inp.palette;
    const fade = new THREE.Color(P.fade);
    const o = inp.origin;
    for (const m of tinted) {
      (m.userData.items as Inst[]).forEach((it, i) => {
        tmpC.set(it.color);
        if (Math.hypot((it.cx ?? it.x) - o.x, (it.cz ?? it.z) - o.z) > inp.radius) tmpC.lerp(fade, inp.dark ? 0.45 : 0.32);
        m.setColorAt(i, tmpC);
      });
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (const v of inp.venues) {
      const ven = venues.get(v.id);
      if (!ven) continue;
      ven.v = v;
      const col = v.grey ? P["venue-grey"] : v.color;
      ven.g.visible = v.visible;
      (ven.roof.material as THREE.MeshStandardMaterial).color.set(col);
      (ven.awn.material as THREE.MeshStandardMaterial).color.set(col);
      const dm = ven.decal.material as THREE.MeshBasicMaterial;
      dm.color.set(v.grey ? P.fade : v.color);
      dm.opacity = v.grey ? 0.18 : 0.32;
      (ven.outline.material as THREE.MeshBasicMaterial).color.set(v.grey ? P["venue-grey"] : v.color);
      (ven.beam.material as THREE.ShaderMaterial).uniforms.uColor.value.set(v.color);
      const on = inp.selectedId === v.id && v.visible;
      ven.outline.visible = on;
      ven.beam.visible = on && !reduce;
    }
    rig.position.set(o.x, 0, o.z);
    const sel = inp.venues.find((v) => v.id === inp.selectedId && v.visible);
    route.visible = !!sel;
    routeMid = null;
    if (sel) {
      const a = new THREE.Vector3(o.x, 0.3, o.z), b = new THREE.Vector3(sel.x, 0.3, sel.z);
      const d = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y = Math.max(2, d * 0.32);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      route.geometry.dispose();
      route.geometry = new THREE.TubeGeometry(curve, 96, 0.09, 8, false);
      (route.material as THREE.ShaderMaterial).uniforms.uN.value = Math.max(8, d * 1.6);
      routeMid = curve.getPoint(0.5);
    }
  }

  let anim: { from: { t: THREE.Vector3; z: number; az: number }; to: { t: THREE.Vector3; z: number; az: number }; start: number } | null = null;
  const applyView = (t: THREE.Vector3, z: number, az: number) => {
    controls.target.copy(t);
    place(t, az, controls.getPolarAngle());
    camera.zoom = z;
    camera.updateProjectionMatrix();
    controls.update();
  };
  const flyView = (t: THREE.Vector3, z: number, az?: number) => {
    const from = { t: controls.target.clone(), z: camera.zoom, az: controls.getAzimuthalAngle() };
    const to = { t: t.clone(), z: clamp(z, controls.minZoom, controls.maxZoom), az: az ?? from.az };
    if (reduce) applyView(to.t, to.z, to.az);
    else anim = { from, to, start: performance.now() };
  };

  // Picking venues with a click (not a drag).
  let pickCb: ((id: string) => void) | null = null;
  let down: { x: number; y: number } | null = null;
  const ray = new THREE.Raycaster();
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || !pickCb) return;
    const rc = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1), camera);
    const targets = [...venues.values()].filter((v) => v.g.visible).flatMap((v) => [v.body, v.roof]);
    const hit = ray.intersectObjects(targets)[0];
    if (hit) pickCb(hit.object.userData.id as string);
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);

  const resize = () => {
    const w = box.clientWidth || 1, h = box.clientHeight || 1;
    renderer.setSize(w, h, false);
    const a = w / h;
    camera.left = -VIEW * a;
    camera.right = VIEW * a;
    camera.top = VIEW;
    camera.bottom = -VIEW;
    camera.updateProjectionMatrix();
  };
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  ro?.observe(box);
  resize();

  // Render only while the map is on screen and the tab is visible.
  let visible = true;
  const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(([e]) => (visible = e.isIntersecting)) : null;
  io?.observe(box);

  let frameCb: ((p: Project, mid: THREE.Vector3 | null) => void) | null = null;
  const v3 = new THREE.Vector3();
  const project: Project = (x, y, z) => {
    v3.set(x, y, z).project(camera);
    return [((v3.x + 1) / 2) * box.clientWidth, ((1 - v3.y) / 2) * box.clientHeight];
  };
  let raf = 0;
  let last = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible || document.hidden || !input) return;
    if (anim) {
      const k = clamp((now - anim.start) / 650, 0, 1), e = 1 - Math.pow(1 - k, 3);
      applyView(anim.from.t.clone().lerp(anim.to.t, e), anim.from.z + (anim.to.z - anim.from.z) * e, anim.from.az + (anim.to.az - anim.from.az) * e);
      if (k >= 1) anim = null;
    }
    controls.update();
    const lim = CITY_EXTENT - 4;
    const cx = clamp(controls.target.x, -lim, lim) - controls.target.x, cz = clamp(controls.target.z, -lim, lim) - controls.target.z;
    if (cx || cz) {
      controls.target.x += cx;
      controls.target.z += cz;
      camera.position.x += cx;
      camera.position.z += cz;
    }
    if (introStart > 0) {
      const k = clamp((now - introStart) / 1600, 0, 1);
      risers.forEach((m) => writeMatrices(m, k));
      if (k >= 1) introStart = -1;
    }
    rigR += (input.radius - rigR) * (reduce ? 1 : Math.min(1, dt * 10));
    disc.scale.set(rigR, 1, rigR);
    ring.scale.set(rigR, 1, rigR);
    wall.scale.set(rigR, WALL_H, rigR);
    if (!reduce) {
      (route.material as THREE.ShaderMaterial).uniforms.uT.value = now / 700;
      clouds.forEach((c) => {
        c.position.x += (c.userData.v as number) * dt;
        if (c.position.x > 52) c.position.x = -52;
      });
      venues.forEach((v) => {
        if (v.beam.visible) (v.beam.material as THREE.ShaderMaterial).uniforms.uA.value = 0.38 + Math.sin(now / 380) * 0.12;
      });
    }
    renderer.render(scene, camera);
    frameCb?.(project, routeMid);
  };
  raf = requestAnimationFrame(frame);
  if (!reduce) flyView(new THREE.Vector3(), START_ZOOM);

  return {
    update(inp) {
      const key = [inp.dark, Object.values(inp.palette).join(","), inp.origin.x, inp.origin.z, inp.home?.x, inp.home?.z, inp.campus?.x, inp.campus?.z, inp.venues.map((v) => `${v.id}:${v.x.toFixed(2)},${v.z.toFixed(2)},${v.height.toFixed(2)}`).join("|")].join(";");
      const first = !input;
      input = inp;
      if (key !== layoutKey) {
        layoutKey = key;
        build(inp);
      }
      restyle(inp);
      if (first) {
        rigR = inp.radius;
        const t = new THREE.Vector3(inp.origin.x, 0, inp.origin.z);
        if (reduce) applyView(t, START_ZOOM, AZ);
        else flyView(t, START_ZOOM, AZ);
      }
    },
    onFrame(cb) {
      frameCb = cb;
    },
    onPick(cb) {
      pickCb = cb;
    },
    zoomBy(f) {
      flyView(controls.target, camera.zoom * f);
    },
    rotateBy(rad) {
      flyView(controls.target, camera.zoom, controls.getAzimuthalAngle() + rad);
    },
    recenter() {
      if (input) flyView(new THREE.Vector3(input.origin.x, 0, input.origin.z), START_ZOOM, AZ);
    },
    flyTo(p) {
      flyView(new THREE.Vector3(p.x, 0, p.z), Math.max(camera.zoom, 1.25));
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      io?.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      controls.dispose();
      disposeCity();
      Object.values(geo).forEach((g) => g.dispose());
      route.geometry.dispose();
      renderer.dispose();
    },
  };
}
