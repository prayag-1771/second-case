// The lie of the land: where the hospitals, roads, river, fields and villages of the invented
// district are, and how high the ground is. Units are only for the model.
export const EDGE = { x: 34, z: 16.5 };
/** Where each building stands. All of them face the front, with a road running past the gate. */
export const PLACES = {
  civil: { x: -22, z: -5, w: 9.4, d: 5.6 }, devli: { x: -12.5, z: 7.6, w: 6.4, d: 4.4 },
  asha: { x: 16.5, z: -8.4, w: 6.6, d: 4.8 }, sanj: { x: 24.5, z: 5.2, w: 6, d: 5 }, district: { x: -1.5, z: -2.6, w: 7.4, d: 4.8 },
};
const VILLAGES = [
  { x: -27, z: 1.6, r: 5, n: 30 }, { x: -15.5, z: -8.5, r: 4.2, n: 20 }, { x: -6.6, z: 11.4, r: 3.8, n: 16 }, { x: -19.5, z: 11.6, r: 3.4, n: 11 }, { x: 0.2, z: 5.4, r: 4.4, n: 20 },
  { x: -5.6, z: -9, r: 3.4, n: 11 }, { x: 22.6, z: -10.6, r: 3.6, n: 15 }, { x: 14, z: -1.6, r: 3.2, n: 12 }, { x: 28.8, z: 0.4, r: 3.4, n: 14 }, { x: 17.4, z: 11.8, r: 4, n: 16 },
];
const ROADS = [
  [[-35, -0.8], [-29, -1.6], [-22, -1.4], [-14.5, -0.4], [-8, 0.6], [-1.5, 0.8], [5, 0.2], [10.5, -2.6], [16.5, -5], [23.5, -6.6], [35, -7.6]],
  [[-13.5, -0.2], [-15.4, 4], [-14.6, 8.6], [-12.5, 10.7], [-8.8, 12.6], [-7.6, 17.5]],
  [[3.4, 0.5], [8.6, 3.4], [14.5, 7], [20, 8.6], [26, 8.8], [35, 7.4]],
];

/** The same numbers on every visit, so the district always looks the same. */
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A soft line through a few points. */
function curve(points) {
  const line = [];
  for (let i = 1; i < points.length; i += 1) {
    const [p0, p1, p2, p3] = [points[Math.max(0, i - 2)], points[i - 1], points[i], points[Math.min(points.length - 1, i + 1)]];
    const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.4));
    for (let k = 0; k < n; k += 1) {
      const t = k / n;
      const at = (c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t);
      line.push({ x: at(0), z: at(1) });
    }
  }
  line.push({ x: points.at(-1)[0], z: points.at(-1)[1] });
  return line;
}
export const roads = ROADS.map(curve);
const roadSpots = roads.flat();

export const riverX = (z) => 8.6 + 2.6 * Math.sin(z * 0.17 + 0.9) + 0.9 * Math.sin(z * 0.41);
const slope = (z) => (riverX(z + 0.1) - riverX(z - 0.1)) / 0.2;
export const toRiver = (x, z) => Math.abs(x - riverX(z)) / Math.hypot(1, slope(z));
export const toRoad = (x, z) => Math.sqrt(roadSpots.reduce((least, p) => Math.min(least, (p.x - x) ** 2 + (p.z - z) ** 2), 1e9));
/** How far a spot is from the plot of the nearest building; 0 inside it. */
export const toPlace = (x, z) => Math.min(...Object.values(PLACES).map((p) => Math.hypot(Math.max(0, Math.abs(x - p.x) - p.w / 2), Math.max(0, Math.abs(z - p.z) - p.d / 2))));

function noise(x, z) {
  const spot = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const [i, k] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, z - k)];
  return (spot(i, k) * (1 - u) + spot(i + 1, k) * u) * (1 - v) + (spot(i, k + 1) * (1 - u) + spot(i + 1, k + 1) * u) * v;
}
/** Where the land rises into wooded hills, from 0 to 1. */
export const hilly = (x, z) => Math.max(smooth(-9.5, -15.5, z + 2.2 * noise(x * 0.16, 3)), 0.8 * smooth(27, 34, Math.abs(x) + 2 * noise(4, z * 0.2)) * smooth(9, 14, Math.abs(z)));

export const WATER = -0.34;
export function height(x, z, road = toRoad(x, z)) {
  const rough = noise(x * 0.22, z * 0.22) * 0.65 + noise(x * 0.55 + 9, z * 0.55) * 0.35;
  const rise = hilly(x, z) * (0.6 + 3.6 * rough) + 0.45 * rough;
  const calm = smooth(1, 4.6, road) * smooth(0.4, 4, toPlace(x, z));
  return 0.1 + rise * calm - smooth(2.5, 1, toRiver(x, z)) * (0.95 + rise * calm * 0.9);
}

/** Where each road crosses the river, and in which direction. */
export const bridges = roads.map((line) => {
  const i = line.findIndex((p, k) => k && (p.x - riverX(p.z)) * (line[k - 1].x - riverX(line[k - 1].z)) <= 0);
  return i < 0 ? null : { x: (line[i].x + line[i - 1].x) / 2, z: (line[i].z + line[i - 1].z) / 2, turn: Math.atan2(-(line[i + 1].z - line[i - 2].z), line[i + 1].x - line[i - 2].x) };
}).filter(Boolean);

/** The houses of the villages: {x, z, w, d, h, turn, roof, lit}. */
export const homes = (() => {
  const random = seeded(23);
  const list = [];
  for (const v of VILLAGES) {
    for (let tries = 0, made = 0; tries < 400 && made < v.n; tries += 1) {
      const [a, r] = [random() * Math.PI * 2, Math.sqrt(random()) * v.r];
      const [x, z] = [v.x + Math.cos(a) * r, v.z + Math.sin(a) * r * 0.72];
      if (Math.abs(x) > EDGE.x - 1 || Math.abs(z) > EDGE.z - 0.9 || toRoad(x, z) < 1.25 || toRiver(x, z) < 3 || toPlace(x, z) < 0.9 || list.some((h) => Math.hypot(h.x - x, h.z - z) < 1.42)) {
        continue;
      }
      list.push({ x, z, w: 0.8 + random() * 0.5, d: 0.7 + random() * 0.35, h: 0.46 + random() * 0.42, turn: (random() - 0.5) * 0.7, roof: random(), lit: random() < 0.42 });
      made += 1;
    }
  }
  return list;
})();

/** Fields: patches of land, each ploughed in its own direction. */
export const fields = (() => {
  const random = seeded(8);
  const patches = Array.from({ length: 13 }, () => ({ x: (random() * 2 - 1) * EDGE.x, z: (random() * 2 - 1) * EDGE.z, turn: (random() - 0.5) * 1.5 }));
  const list = [];
  patches.forEach((p, own) => {
    const [cos, sin] = [Math.cos(p.turn), Math.sin(p.turn)];
    for (let i = -9; i <= 9; i += 1) {
      for (let k = -9; k <= 9; k += 1) {
        const [u, v] = [i * 3.3 + (k % 2) * 1.2, k * 2.1];
        const [x, z] = [p.x + u * cos + v * sin, p.z - u * sin + v * cos];
        const nearest = patches.reduce((best, q, n) => (Math.hypot(q.x - x, q.z - z) < Math.hypot(patches[best].x - x, patches[best].z - z) ? n : best), 0);
        if (nearest !== own || Math.abs(x) > EDGE.x + 1 || Math.abs(z) > EDGE.z + 1 || hilly(x, z) > 0.25 || toRiver(x, z) < 2.6) {
          continue;
        }
        list.push({ x, z, w: 3.05, d: 1.85, turn: p.turn, crop: Math.floor(random() * 6) });
      }
    }
  });
  return list;
})();

/** Trees: woods on the hills, lines along the fields, and a few in the villages. */
export const trees = (() => {
  const random = seeded(61);
  const list = [];
  const add = (x, z, size) => {
    if (Math.abs(x) < EDGE.x - 0.4 && Math.abs(z) < EDGE.z - 0.4 && toRoad(x, z) > 0.95 && toRiver(x, z) > 1.7 && toPlace(x, z) > 0.35 && !homes.some((h) => Math.hypot(h.x - x, h.z - z) < 0.85)) {
      list.push({ x, z, size, turn: random() * 6, tone: Math.floor(random() * 4) });
    }
  };
  for (let i = 0; i < 900; i += 1) {
    const [x, z] = [(random() * 2 - 1) * EDGE.x, (random() * 2 - 1) * EDGE.z];
    if (random() < hilly(x, z) * 0.95) {
      add(x, z, 0.5 + random() * 0.42);
    }
  }
  for (const f of fields) {
    if (random() < 0.34) {
      const [cos, sin] = [Math.cos(f.turn), Math.sin(f.turn)];
      for (let u = -1.4; u < 1.5; u += 0.75 + random() * 0.6) {
        add(f.x + u * cos + 1.02 * sin, f.z - u * sin + 1.02 * cos, 0.28 + random() * 0.24);
      }
    }
  }
  for (const h of homes) {
    if (random() < 0.4) {
      add(h.x + 1.1 * (random() - 0.5) * 2, h.z + 0.95, 0.3 + random() * 0.2);
    }
  }
  for (const p of Object.values(PLACES)) {
    for (const side of [-1, 1]) {
      add(p.x + side * (p.w / 2 + 0.6), p.z + 1.2, 0.5);
      add(p.x + side * (p.w / 2 + 0.7), p.z - 1.1, 0.58);
    }
  }
  return list;
})();
