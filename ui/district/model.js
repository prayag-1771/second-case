// The parts of the model: the land, the four hospitals, the district office and the villages.
// Shapes and paint only. stage.js decides what they show.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EDGE, PLACES, WATER, bridges, fields, height, hilly, homes, riverX, roads, seeded, toRiver, trees } from "./land.js";

const DEEP = 2.6; // how thick the block of land is
const SCALE = 32; // pixels of ground paint for each unit
const WALL = 0xe3ddcd;
const SLAB = 0xc4c1b4;
const DARK = 0x1c2a28;
const STEEL = 0x8b9c98;
const LAMP = 0xffd8a0;
/** Each building's own colour, for its base, its canopy and its board. */
const COATS = { civil: 0x2f6f62, devli: 0x7d5a38, asha: 0x3c668a, sanj: 0x6a5380, district: 0x4a695e };

/** Collects painted shapes and joins them into one mesh, so a building is one draw. */
class Parts {
  constructor() {
    this.list = [];
  }

  add(geometry, colour, x = 0, y = 0, z = 0, turn = 0) {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry).rotateY(turn).translate(x, y, z);
    g.deleteAttribute("uv");
    const c = new THREE.Color(colour);
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    this.list.push(g);
    return this;
  }

  box(w, h, d, colour, x, y, z) {
    return this.add(new THREE.BoxGeometry(w, h, d), colour, x, y, z);
  }

  done(material, shadow = true) {
    const mesh = new THREE.Mesh(mergeGeometries(this.list), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    return mesh;
  }
}

const painted = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
const glowing = () => new THREE.MeshBasicMaterial({ vertexColors: true });

// ---- the land -------------------------------------------------------------------------------

const CROPS = ["#829878", "#93a67e", "#a7ab84", "#8b805c", "#76917a", "#75694e"];

/** Fields, roads and yards, painted from above. */
function paint() {
  const canvas = document.createElement("canvas");
  canvas.width = EDGE.x * 2 * SCALE;
  canvas.height = EDGE.z * 2 * SCALE;
  const c = canvas.getContext("2d");
  const random = seeded(4);
  c.scale(SCALE, SCALE);
  c.translate(EDGE.x, EDGE.z);
  c.fillStyle = "#798a71";
  c.fillRect(-EDGE.x, -EDGE.z, EDGE.x * 2, EDGE.z * 2);
  const blot = (x, z, r, style) => { c.fillStyle = style; c.beginPath(); c.ellipse(x, z, r * 1.4, r, random() * 3, 0, 7); c.fill(); };
  for (let i = 0; i < 1500; i += 1) {
    const [x, z] = [(random() * 2 - 1) * EDGE.x, (random() * 2 - 1) * EDGE.z];
    blot(x, z, 0.3 + random() * 0.9, hilly(x, z) > 0.3 ? ["#637866", "#6b8069", "#748570"][i % 3] : ["#7e9071", "#72856f", "#859276"][i % 3]);
  }
  for (const f of fields) {
    c.save();
    c.translate(f.x, f.z);
    c.rotate(-f.turn);
    c.fillStyle = CROPS[f.crop];
    c.beginPath();
    c.roundRect(-f.w / 2, -f.d / 2, f.w, f.d, 0.09);
    c.fill();
    c.clip();
    c.strokeStyle = f.crop % 2 ? "rgba(20, 30, 14, .24)" : "rgba(228, 224, 160, .15)";
    c.lineWidth = 0.055;
    for (let v = -f.d / 2 + 0.1; v < f.d / 2; v += 0.17) {
      c.beginPath();
      c.moveTo(-f.w / 2, v);
      c.lineTo(f.w / 2, v);
      c.stroke();
    }
    c.restore();
  }
  // bare earth where people live and along the river
  for (const h of homes) {
    blot(h.x, h.z, 1.05, "rgba(128, 112, 82, .42)");
  }
  for (let z = -EDGE.z; z < EDGE.z; z += 0.12) {
    c.fillStyle = "rgba(142, 126, 92, .5)";
    c.fillRect(riverX(z) - 2.1 + random() * 0.2, z, 4.2, 0.14);
  }
  const stroke = (width, style, dash = []) => {
    Object.assign(c, { lineWidth: width, strokeStyle: style, lineJoin: "round", lineCap: dash.length ? "butt" : "round" });
    c.setLineDash(dash);
    for (const line of roads) {
      c.beginPath();
      line.forEach((p, i) => c[i ? "lineTo" : "moveTo"](p.x, p.z));
      c.stroke();
    }
    c.setLineDash([]);
  };
  stroke(1.62, "#8d8468");
  stroke(1.14, "#3d4644");
  stroke(0.06, "#d5d3c2", [0.5, 0.45]);
  for (const p of Object.values(PLACES)) {
    c.fillStyle = "#3a4a3f";
    c.beginPath();
    c.roundRect(p.x - p.w / 2 - 0.14, p.z - p.d / 2 - 0.14, p.w + 0.28, p.d + 0.28, 0.3);
    c.fill();
    c.fillStyle = "#8b8a7b";
    c.beginPath();
    c.roundRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d, 0.22);
    c.fill();
    c.fillStyle = "#4b5350";
    c.fillRect(p.x - 0.55, p.z + p.d / 2 - 1.2, 1.1, 2.6);
    c.save();
    c.shadowColor = "rgba(8, 16, 12, .85)";
    c.shadowBlur = 0.8 * SCALE;
    c.fillStyle = "#4b5049";
    c.fillRect(p.x - p.w * 0.38, p.z - p.d * 0.4, p.w * 0.76, p.d * 0.5);
    c.restore();
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 14000; i += 1) {
    c.fillStyle = i % 2 ? "rgba(255, 255, 230, .05)" : "rgba(0, 10, 4, .11)";
    c.fillRect(random() * canvas.width, random() * canvas.height, 2, 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The land as one block with cut sides, and the river in it. */
export function land() {
  const [cols, rows] = [204, 100];
  const top = new THREE.PlaneGeometry(EDGE.x * 2, EDGE.z * 2, cols, rows).rotateX(-Math.PI / 2);
  const p = top.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    p.setY(i, height(p.getX(i), p.getZ(i)));
  }
  top.computeVertexNormals();
  const ground = new THREE.Mesh(top, new THREE.MeshStandardMaterial({ map: paint(), roughness: 0.96 }));
  ground.receiveShadow = true;
  // The cut sides: a line of grass, brown soil, then rock.
  const [position, normal, colour] = [[], [], []];
  const layers = [[0, "#849571", "#7f8e68"], [0.14, "#82694a", "#66503a"], [0.75, "#4d463a", "#2c2f2a"]].map(([d, a, b]) => [d, new THREE.Color(a), new THREE.Color(b)]);
  const side = (n, at) => {
    for (let i = 0; i < 200; i += 1) {
      const [a, b] = [at(i / 200), at((i + 1) / 200)].map(([x, z]) => ({ x, z, y: height(x, z) }));
      layers.forEach(([from, high, low], k) => {
        const depth = (s, d) => (d === undefined ? -DEEP : Math.max(-DEEP, s.y - d));
        const next = layers[k + 1]?.[0];
        for (const [s, d, c] of [[a, from, high], [a, next, low], [b, next, low], [a, from, high], [b, next, low], [b, from, high]]) {
          position.push(s.x, depth(s, d), s.z);
          normal.push(...n);
          colour.push(c.r, c.g, c.b);
        }
      });
    }
  };
  const { x: X, z: Z } = EDGE;
  side([0, 0, 1], (t) => [-X + t * X * 2, Z]);
  side([0, 0, -1], (t) => [X - t * X * 2, -Z]);
  side([1, 0, 0], (t) => [X, Z - t * Z * 2]);
  side([-1, 0, 0], (t) => [-X, -Z + t * Z * 2]);
  const cut = new THREE.BufferGeometry();
  cut.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  cut.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  cut.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  const sides = new THREE.Mesh(cut, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));

  const river = new THREE.Mesh(new THREE.PlaneGeometry(14, Z * 2 - 0.02).rotateX(-Math.PI / 2).translate(8.8, WATER, 0), new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: "varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `uniform float uTime; varying vec3 vAt;
      void main() {
        float a = sin(vAt.z * 5.0 - uTime * 1.3 + sin(vAt.x * 4.0) * 1.4) * sin(vAt.x * 7.0 + vAt.z * 1.7 - uTime * 0.5);
        vec3 look = normalize(cameraPosition - vAt);
        vec3 colour = mix(vec3(0.085, 0.20, 0.21), vec3(0.42, 0.57, 0.56), pow(1.0 - look.y, 2.2) * 0.9);
        gl_FragColor = vec4(colour + smoothstep(0.72, 1.0, a) * 0.10, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  const end = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.4).translate(8.8, WATER - 0.7, Z - 0.02), new THREE.MeshBasicMaterial({ color: 0x24494a }));
  const group = new THREE.Group();
  group.add(ground, sides, river, end);
  const deck = new Parts();
  for (const b of bridges) {
    const local = new THREE.Matrix4().makeRotationY(b.turn).setPosition(b.x, 0, b.z);
    for (const [w, h, d, colour, x, y, z] of [[6.2, 0.14, 1.36, 0x4a5350, 0, 0.12, 0], [6.2, 0.2, 0.09, SLAB, 0, 0.3, 0.66], [6.2, 0.2, 0.09, SLAB, 0, 0.3, -0.66], [0.34, 1.1, 1.2, SLAB, -1.1, -0.4, 0], [0.34, 1.1, 1.2, SLAB, 1.1, -0.4, 0]]) {
      deck.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z).applyMatrix4(local), colour);
    }
  }
  group.add(deck.done(painted()));
  return { group, river };
}

/** The dark table under the block, so it does not float. */
export function shade() {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(EDGE.x * 3.4, EDGE.z * 5).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uSize: { value: new THREE.Vector2(EDGE.x, EDGE.z) } },
    vertexShader: "varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `uniform vec2 uSize; varying vec2 vAt;
      void main() { float away = length(max(abs(vAt) - uSize + 2.0, 0.0)); gl_FragColor = vec4(0.004, 0.014, 0.01, 0.8 * exp(-away * 0.27)); }`,
  }));
  mesh.position.y = -DEEP - 0.02;
  mesh.renderOrder = -1;
  return mesh;
}

/** Clouds of a fair morning: how far along, how high, how far away, and how big. They drift by behind
    the hills, so none covers a hospital or a road. */
const CLOUDS = [[0.03, 1.6, 5, 1.05], [0.22, 2.6, 9, 0.8], [0.43, 2, 7, 1.2], [0.63, 2.8, 9, 0.85], [0.85, 1.4, 5, 1.15]];
const BEYOND = 14;
const WIND = 0.28;

/** The clouds, and `drift(time)` to move them. Each is a heap of round puffs with a flat bottom,
    painted a little blue because the low sun is so warm. */
export function clouds() {
  const random = seeded(12);
  const puffs = (size) => Array.from({ length: 9 }, (_, i) => {
    const out = (i - 4) / 4;
    return { x: (out * 2.5 + (random() - 0.5) * 0.4) * size, z: (random() - 0.5) * 1.5 * size, r: (1.25 - 0.72 * out * out + (random() - 0.5) * 0.4) * size };
  });
  const all = CLOUDS.map(([along, y, away, size]) => ({ along, y, z: -EDGE.z - away, size, puffs: puffs(size) }));
  const puff = new THREE.IcosahedronGeometry(1, 4);
  const points = puff.attributes.position;
  for (let i = 0; i < points.count; i += 1) {
    const [x, y, z] = [points.getX(i), points.getY(i), points.getZ(i)];
    const k = 1 + 0.05 * Math.sin(x * 4.3 + 1) * Math.sin(z * 4.9) + 0.04 * Math.sin(y * 5.7 + x * 2);
    points.setXYZ(i, x * k, (y < 0 ? y * 0.3 : y) * k, z * k);
  }
  puff.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(puff, new THREE.MeshStandardMaterial({ color: 0xe3ebff, roughness: 1, emissive: 0xf2f6ff, emissiveIntensity: 0.3 }), all.reduce((sum, c) => sum + c.puffs.length, 0));
  // Under each one, a soft shadow on the table.
  const under = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: "varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vAt; void main() { gl_FragColor = vec4(0.05, 0.12, 0.08, 0.2 * smoothstep(1.0, 0.1, length(vAt))); }",
  }), all.length);
  mesh.frustumCulled = under.frustumCulled = false;
  const group = new THREE.Group();
  group.add(under, mesh);
  const place = new THREE.Object3D();
  const way = 2 * (EDGE.x + BEYOND);
  const drift = (time) => {
    let i = 0;
    for (const [n, cloud] of all.entries()) {
      const gone = (cloud.along * way + time * WIND) % way;
      const x = gone - way / 2;
      // One that leaves at one end shrinks away and comes up at the other.
      const grown = Math.max(0.001, Math.min(1, gone / 5, (way - gone) / 5));
      place.position.set(x + 0.8, -DEEP, cloud.z - 0.6);
      place.scale.set(cloud.size * 4.6 * grown, 1, cloud.size * 2.5 * grown);
      place.updateMatrix();
      under.setMatrixAt(n, place.matrix);
      for (const p of cloud.puffs) {
        place.position.set(x + p.x * grown, cloud.y, cloud.z + p.z * grown);
        place.scale.setScalar(p.r * grown);
        place.updateMatrix();
        mesh.setMatrixAt(i, place.matrix);
        i += 1;
      }
    }
    mesh.instanceMatrix.needsUpdate = under.instanceMatrix.needsUpdate = true;
  };
  drift(0);
  return { group, drift };
}

// ---- buildings --------------------------------------------------------------------------------

/** White letters on a painted board. */
function board(text, wide, tall, colour, plus) {
  const canvas = document.createElement("canvas");
  canvas.height = 128;
  canvas.width = Math.round((wide / tall) * 128);
  const c = canvas.getContext("2d");
  c.fillStyle = `#${new THREE.Color(colour).getHexString()}`;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = "#f3f1e6";
  const left = plus ? 118 : 20;
  if (plus) {
    c.fillRect(50, 26, 24, 76);
    c.fillRect(24, 52, 76, 24);
  }
  let size = 78;
  do {
    size -= 3;
    c.font = `650 ${size}px "Public Sans", sans-serif`;
  } while (c.measureText(text).width > canvas.width - left - 26 && size > 20);
  c.textBaseline = "middle";
  c.textAlign = plus ? "left" : "center";
  c.fillText(text, plus ? left : canvas.width / 2, 68);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.42, roughness: 0.6 }));
}

/** A block with floors, a row of windows on each and a rim around its roof. */
function storeys(parts, lights, random, { x, z, w, d, floors, tall = 0.92, coat, wall = WALL, across, band = true }) {
  const top = 0.16 + floors * tall;
  parts.box(w + 0.16, 0.16, d + 0.16, 0x7d8178, x, 0.08, z);
  parts.add(new RoundedBoxGeometry(w, top - 0.16, d, 2, 0.04), wall, x, (top + 0.16) / 2, z);
  for (let f = 0; f <= floors; f += 1) {
    parts.box(w + 0.13, 0.07, d + 0.13, SLAB, x, 0.16 + f * tall, z);
  }
  for (const side of [-1, 1]) {
    parts.box(0.07, 0.26, d + 0.1, wall, x + (side * w) / 2, top + 0.13, z).box(w + 0.1, 0.26, 0.07, side > 0 && band ? coat : wall, x, top + 0.13, z + (side * d) / 2);
  }
  for (let f = 0; f < floors; f += 1) {
    for (let i = 0; i < across; i += 1) {
      const at = x + ((i + 0.5) / across - 0.5) * (w - 0.3);
      const wide = Math.min(0.5, ((w - 0.3) / across) * 0.62);
      const lit = random() < 0.56;
      const y = 0.16 + f * tall + tall * 0.55;
      parts.box(wide + 0.09, tall * 0.5 + 0.08, 0.04, SLAB, at, y, z + d / 2 + 0.012);
      (lit ? lights : parts).box(wide, tall * 0.5, 0.05, lit ? LAMP : DARK, at, y, z + d / 2 + 0.022);
      parts.box(wide + 0.18, 0.04, 0.2, SLAB, at, y + tall * 0.31, z + d / 2 + 0.1);
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < Math.floor(d / 0.8); i += 1) {
        parts.box(0.04, tall * 0.44, 0.34, DARK, x + side * (w / 2 + 0.012), 0.16 + f * tall + tall * 0.55, z + ((i + 0.5) / Math.floor(d / 0.8) - 0.5) * (d - 0.4));
      }
    }
  }
  return top;
}

const porch = (parts, lights, x, z, w, coat, high = 0.95) => {
  parts.box(w, 0.09, 1, coat, x, high, z + 0.5).box(w - 0.1, 0.08, 1.1, 0x8d8f84, x, 0.04, z + 0.55);
  for (const side of [-1, 1]) {
    parts.box(0.09, high, 0.09, WALL, x + side * (w / 2 - 0.1), high / 2, z + 0.88);
  }
  parts.box(w * 0.42, high * 0.8, 0.05, DARK, x, high * 0.4, z + 0.03);
  lights.box(w * 0.7, 0.03, 0.5, LAMP, x, high - 0.06, z + 0.5);
};

function ambulance(parts, lights, x, z, turn) {
  const put = (w, h, d, colour, dx, y, dz) => (colour === LAMP ? lights : parts).add(new THREE.BoxGeometry(w, h, d).translate(dx, y, dz), colour, x, 0, z, turn);
  put(0.92, 0.36, 0.42, 0xeeeae0, 0.06, 0.32, 0);
  put(0.26, 0.24, 0.4, 0xeeeae0, -0.5, 0.26, 0);
  put(0.93, 0.07, 0.43, 0x2f6f62, 0.06, 0.3, 0);
  put(0.04, 0.12, 0.34, DARK, -0.42, 0.42, 0);
  put(0.12, 0.05, 0.3, LAMP, -0.25, 0.53, 0);
  for (const [dx, dz] of [[-0.4, 0.2], [0.34, 0.2], [-0.4, -0.2], [0.34, -0.2]]) {
    parts.add(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 12).rotateX(Math.PI / 2).translate(dx, 0.1, dz), DARK, x, 0, z, turn);
  }
}

const tank = (parts, x, y, z) => parts.add(new THREE.CylinderGeometry(0.24, 0.24, 0.42, 18), 0x26312f, x, y + 0.24, z).add(new THREE.CylinderGeometry(0.1, 0.24, 0.1, 18), 0x26312f, x, y + 0.5, z);

/** What makes each building its own. Returns how high its roof is. */
const SHAPES = {
  civil(parts, lights, random, coat) {
    const top = storeys(parts, lights, random, { x: 0, z: -1.1, w: 3.7, d: 2, floors: 3, coat, across: 5 });
    for (const side of [-1, 1]) {
      storeys(parts, lights, random, { x: side * 3.05, z: -0.7, w: 2.4, d: 2.7, floors: 2, coat, across: 3 });
      tank(parts, side * 3.4, 2, -1.2);
    }
    porch(parts, lights, 0, -0.1, 1.9, coat);
    ambulance(parts, lights, -1.75, 1.55, 0.25);
    parts.box(0.9, 0.5, 0.8, WALL, 0.9, top + 0.25, -1.4).box(1, 0.06, 0.9, SLAB, 0.9, top + 0.52, -1.4);
    return { top, wide: 3.5, front: -0.1 };
  },
  devli(parts, lights, random, coat) {
    const top = storeys(parts, lights, random, { x: 0, z: -0.6, w: 4.6, d: 1.9, floors: 1, tall: 1.05, coat, across: 6, band: false });
    // a tiled roof on two slopes, and a veranda in front of the rooms
    const gable = new THREE.Shape([[-1.35, 0], [1.35, 0], [0, 0.92]].map(([x, y]) => new THREE.Vector2(x, y)));
    parts.add(new THREE.ExtrudeGeometry(gable, { depth: 5.1, bevelEnabled: false }).translate(0, 0, -2.55).rotateY(Math.PI / 2), 0x9a6148, 0, top + 0.05, -0.6);
    parts.box(5.1, 0.06, 0.07, 0x7f4a31, 0, top + 0.97, -0.6);
    parts.add(new THREE.BoxGeometry(5, 0.06, 1).rotateX(0.2), 0x8d5236, 0, top - 0.02, 0.85);
    for (let i = 0; i <= 5; i += 1) {
      parts.box(0.09, 1.02, 0.09, WALL, (i / 5 - 0.5) * 4.7, 0.51, 1.22);
    }
    ambulance(parts, lights, 2.1, 1.75, Math.PI - 0.3);
    return { top: top + 0.95, wide: 3.4, front: 1.36, low: 1.5 };
  },
  asha(parts, lights, random, coat) {
    const top = storeys(parts, lights, random, { x: 0.5, z: -0.9, w: 4.3, d: 2.1, floors: 2, coat, wall: 0xddd8c6, across: 5 });
    // the round stair tower, with a band of its own colour
    parts.add(new THREE.CylinderGeometry(0.85, 0.85, top + 0.7, 28), 0xddd8c6, -2, (top + 0.7) / 2, -0.35);
    for (const y of [1, 1.95]) {
      parts.add(new THREE.CylinderGeometry(0.875, 0.875, 0.22, 28), coat, -2, y, -0.35);
    }
    parts.add(new THREE.ConeGeometry(1, 0.6, 28), coat, -2, top + 1, -0.35);
    for (const [i, y] of [0.62, 1.5, 2.3].entries()) {
      lights.add(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20).rotateX(Math.PI / 2), LAMP, -2 + (i - 1) * 0.12, y, 0.5);
    }
    porch(parts, lights, 1, 0.15, 1.6, coat);
    tank(parts, 1.9, top + 0.04, -1.3);
    // a swing in the yard
    for (const x of [-2.9, -1.9]) {
      parts.box(0.05, 0.8, 0.05, STEEL, x, 0.4, 1.5);
    }
    parts.box(1.05, 0.05, 0.05, STEEL, -2.4, 0.8, 1.5).box(0.3, 0.03, 0.16, coat, -2.4, 0.24, 1.5).box(0.02, 0.55, 0.02, STEEL, -2.53, 0.52, 1.5).box(0.02, 0.55, 0.02, STEEL, -2.27, 0.52, 1.5);
    return { top: top + 0.55, wide: 3.2, front: 0.15, shift: 0.7 };
  },
  sanj(parts, lights, random, coat) {
    const top = storeys(parts, lights, random, { x: -0.5, z: -0.8, w: 3, d: 2.3, floors: 4, tall: 0.86, coat, across: 4 });
    storeys(parts, lights, random, { x: 1.9, z: -0.6, w: 1.8, d: 2.1, floors: 2, tall: 0.86, coat, across: 2 });
    // a glass stairwell up the front
    parts.box(0.72, top - 0.1, 0.14, 0x2b4144, -1.62, (top + 0.1) / 2, 0.4);
    for (let i = 0; i < 8; i += 1) {
      (i % 3 ? lights : parts).box(0.6, 0.3, 0.03, i % 3 ? 0xd9c394 : 0x3d5a5c, -1.62, 0.34 + i * 0.42, 0.485);
    }
    porch(parts, lights, 0.15, 0.35, 1.7, coat);
    parts.box(0.8, 0.42, 0.7, STEEL, -1, top + 0.22, -1.2).box(0.8, 0.42, 0.7, STEEL, 0.1, top + 0.22, -1.2);
    tank(parts, 2.2, 1.88, -1);
    ambulance(parts, lights, 1.95, 1.6, 0.1);
    return { top, wide: 2.9, front: 0.35, shift: -0.2 };
  },
  district(parts, lights, random, coat) {
    const top = storeys(parts, lights, random, { x: 0, z: -0.7, w: 5.4, d: 2.3, floors: 2, coat, wall: 0xe9e3d3, across: 7 });
    parts.box(3, 0.16, 0.9, SLAB, 0, 0.08, 0.85).box(3.2, 0.14, 1, coat, 0, top - 0.05, 0.88);
    for (let i = 0; i < 5; i += 1) {
      parts.add(new THREE.CylinderGeometry(0.1, 0.12, top - 0.28, 14), 0xf0ebdd, (i / 4 - 0.5) * 2.7, (top + 0.04) / 2, 1.2);
    }
    parts.add(new THREE.CylinderGeometry(0.03, 0.05, 2, 8), STEEL, 2.4, top + 1, -1.4);
    parts.add(new THREE.SphereGeometry(0.34, 20, 8, 0, Math.PI * 2, 0, 1.1).rotateX(1), 0xd9dcd2, 2.4, top + 1.3, -1.35);
    return { top, wide: 3.1, front: 1.38, high: top + 0.28 };
  },
};

/** The four hospitals and the district office: {id: {x, z, top}} and one group. */
export function buildings(names) {
  const [group, coat, glow] = [new THREE.Group(), painted(), glowing()];
  const spots = {};
  for (const [id, place] of Object.entries(PLACES)) {
    const [parts, lights] = [new Parts(), new Parts()];
    const { top, wide, front, shift = 0, low, high } = SHAPES[id](parts, lights, seeded(id.length * 7 + id.charCodeAt(0)), COATS[id]);
    // the wall around the yard, open at the gate
    const [w, d] = [place.w - 0.1, place.d - 0.1];
    for (const side of [-1, 1]) {
      parts.box(0.07, 0.24, d, SLAB, (side * w) / 2, 0.12, 0).box(w / 2 - 0.75, 0.24, 0.07, SLAB, side * (w / 4 + 0.37), 0.12, d / 2);
    }
    parts.box(w, 0.24, 0.07, SLAB, 0, 0.12, -d / 2);
    const own = new THREE.Group();
    const tall = 0.6;
    const y = low ? low : (high ?? (id === "sanj" ? 1.36 : 1.36));
    const sign = board(names[id], wide, tall, COATS[id], id !== "district");
    sign.position.set(shift, y, front + (low || high ? 0.06 : 1.06));
    parts.box(wide + 0.08, tall + 0.08, 0.06, 0xf0ebdd, shift, y, sign.position.z - 0.04);
    own.add(parts.done(coat), lights.done(glow, false), sign);
    own.position.set(place.x, 0.12, place.z);
    group.add(own);
    spots[id] = { x: place.x, z: place.z, top: top + 0.12 };
  }
  return { group, spots };
}

/** The low houses of the villages: flat roofs and tiled ones, with a light on here and there. */
export function villages() {
  const [parts, lights] = [new Parts(), new Parts()];
  const walls = [0xb7ab92, 0xa9ae9f, 0xc2b395, 0xa39c86, 0xbfb8a4, 0x9fa99c];
  homes.forEach((h, i) => {
    const y = height(h.x, h.z);
    const put = (list, geometry, colour) => list.add(geometry, colour, h.x, y, h.z, h.turn);
    put(parts, new THREE.BoxGeometry(h.w, h.h + 0.3, h.d).translate(0, h.h / 2 - 0.15, 0), walls[i % walls.length]);
    if (h.roof < 0.55) {
      const gable = new THREE.Shape([[-h.d / 2 - 0.12, 0], [h.d / 2 + 0.12, 0], [0, 0.36]].map(([x, z]) => new THREE.Vector2(x, z)));
      put(parts, new THREE.ExtrudeGeometry(gable, { depth: h.w + 0.2, bevelEnabled: false }).translate(0, 0, -h.w / 2 - 0.1).rotateY(Math.PI / 2).translate(0, h.h, 0), [0x94634c, 0x865a48, 0x9d6e53][i % 3]);
    } else {
      put(parts, new THREE.BoxGeometry(h.w + 0.1, 0.06, h.d + 0.1).translate(0, h.h + 0.02, 0), SLAB);
      put(parts, new THREE.BoxGeometry(0.28, 0.22, 0.26).translate(h.w * 0.22, h.h + 0.14, -h.d * 0.15), i % 2 ? 0x2a3533 : walls[(i + 2) % walls.length]);
    }
    put(parts, new THREE.BoxGeometry(0.17, 0.32, 0.03).translate(-h.w * 0.22, 0.16, h.d / 2 + 0.01), DARK);
    put(h.lit ? lights : parts, new THREE.BoxGeometry(0.2, 0.17, 0.03).translate(h.w * 0.2, h.h * 0.58, h.d / 2 + 0.01), h.lit ? 0xffcb8a : DARK);
  });
  const group = new THREE.Group();
  group.add(parts.done(painted()), lights.done(glowing(), false));
  return group;
}

/** Every tree of the land. */
export function woods() {
  const crown = new THREE.IcosahedronGeometry(1, 2);
  const bumps = crown.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < bumps.count; i += 1) {
    v.fromBufferAttribute(bumps, i);
    v.multiplyScalar(1 + 0.12 * Math.sin(v.x * 5 + 1) * Math.sin(v.y * 4.7) + 0.09 * Math.sin(v.z * 6 + v.y * 3));
    bumps.setXYZ(i, v.x, v.y, v.z);
  }
  crown.computeVertexNormals();
  const leaves = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ roughness: 0.95 }), trees.length);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.08, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x5a452f, roughness: 1 }), trees.length);
  const place = new THREE.Object3D();
  const tones = [0x6d8c71, 0x7a9b79, 0x5d7c66, 0x889f77].map((c) => new THREE.Color(c));
  trees.forEach((t, i) => {
    const y = height(t.x, t.z);
    place.rotation.set(0, t.turn, 0);
    place.position.set(t.x, y + t.size * 1.35, t.z);
    place.scale.set(t.size, t.size * 1.04, t.size);
    place.updateMatrix();
    leaves.setMatrixAt(i, place.matrix);
    leaves.setColorAt(i, tones[t.tone]);
    place.position.y = y - 0.1;
    place.scale.set(t.size * 1.6, t.size, t.size * 1.6);
    place.updateMatrix();
    trunks.setMatrixAt(i, place.matrix);
  });
  const group = new THREE.Group();
  for (const m of [leaves, trunks]) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

/** A few vehicles that drive along the roads. */
export function traffic() {
  const shape = new Parts().box(0.62, 0.22, 0.32, 0xffffff, 0, 0.18, 0).box(0.34, 0.16, 0.29, 0x2c3a38, -0.02, 0.36, 0);
  const mesh = new THREE.InstancedMesh(mergeGeometries(shape.list), painted(), 7);
  [0xd6d2c4, 0x7d3f35, 0x46667a, 0xb99a58, 0xd6d2c4, 0x7e9683, 0x8d8a80].forEach((c, i) => mesh.setColorAt(i, new THREE.Color(c)));
  mesh.frustumCulled = false;
  const long = roads.map((line) => line.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z) : 0), 0));
  const car = new THREE.Object3D();
  /** Put every vehicle where it is after `time` seconds. */
  const drive = (time) => {
    for (let i = 0; i < 7; i += 1) {
      const line = roads[i % 3];
      const back = i % 2;
      const part = (((time * (0.9 + (i % 3) * 0.16)) / long[i % 3] + i * 0.37) % 1);
      const at = (back ? 1 - part : part) * (line.length - 1.001);
      const [a, b] = [line[Math.floor(at)], line[Math.floor(at) + 1]];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const n = Math.hypot(dx, dz) || 1;
      const lane = back ? 0.27 : -0.27;
      const t = at % 1;
      const [x, z] = [a.x + dx * t - (dz / n) * lane, a.z + dz * t + (dx / n) * lane];
      car.position.set(x, Math.max(0.13, toRiver(x, z) < 3.4 ? 0.2 : height(x, z, 0) + 0.02), z);
      car.rotation.y = Math.atan2(-dz, dx) + (back ? Math.PI : 0);
      car.scale.setScalar(Math.min(1, Math.max(0.001, (EDGE.x - Math.abs(x)) * 2, 0), Math.max(0.001, (EDGE.z - Math.abs(z)) * 2)));
      car.updateMatrix();
      mesh.setMatrixAt(i, car.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, drive };
}

/** The sky of the late afternoon, only to be mirrored in glass and paint. */
export function sky(renderer) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: "varying vec3 vAt; void main() { vAt = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `varying vec3 vAt;
      void main() {
        vec3 air = mix(vec3(0.60, 0.62, 0.54), vec3(0.17, 0.29, 0.29), smoothstep(0.0, 0.8, vAt.y));
        air += vec3(1.0, 0.72, 0.42) * smoothstep(0.55, 0.0, abs(vAt.y - 0.18)) * smoothstep(-0.1, 0.95, dot(normalize(vAt.xz + 1e-4), normalize(vec2(-0.75, 0.65)))) * 0.9;
        gl_FragColor = vec4(mix(vec3(0.06, 0.085, 0.07), air, smoothstep(-0.08, 0.02, vAt.y)), 1.0);
      }`,
  })));
  const maker = new THREE.PMREMGenerator(renderer);
  const { texture } = maker.fromScene(scene, 0.03);
  maker.dispose();
  return texture;
}
