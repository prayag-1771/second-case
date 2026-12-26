// The live model of the district. It draws what the page already knows: which notes a hospital
// kept, which signals went to the shared memory, and which of them match.
import * as THREE from "three";
import { el } from "../dom.js";
import { EDGE, PLACES } from "./land.js";
import { DEEP, buildings, land, shade, morningSky, traffic, villages, woods } from "./model.js";

const FOV = 23;
const COLOURS = { sent: 0x138a62, unknown: 0xd08a14, matched: 0xd8321f, letter: 0xfff3cf };
const GONE = "turned down";
const STEP = 0.62; // between two plates of the shared memory
const radians = THREE.MathUtils.degToRad;
const eased = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
const out = (t) => 1 - (1 - t) ** 3;

/** Seconds of drawing to watch before judging the speed, and the frames a second that are too few. */
const WATCH = 2.2;
const ROUGH = 24;
const STUCK = 9;

export class District {
  /** `box` is the holder to fill. With `still`, every change is drawn once, finished. `onSlow` is
      called when the computer cannot keep up, even with fewer dots, and `onPick` when a hospital's
      label is pressed. */
  constructor(box, names, { still = false, onSlow = () => {}, onPick = () => {} } = {}) {
    Object.assign(this, { box, still, onSlow, time: 0, moving: 40, sharp: 1, stuck: 0, seen: true, turn: 0, pull: 0, jobs: new Set(), signals: new Map(), visits: 0 });
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-hidden", "true");
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 4, 400);
    this.build({ ...names, district: "District Health Office" });
    this.label(names, onPick);
    box.prepend(this.canvas);
    this.listen();
    const step = (now) => {
      this.frame = requestAnimationFrame(step);
      this.tick(Math.min(0.05, (now - (this.last ?? now)) / 1000));
      this.last = now;
    };
    this.frame = requestAnimationFrame(step);
  }

  build(names) {
    const { scene } = this;
    scene.environment = morningSky(this.renderer);
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xe2f2ee, 0xa9a88c, 0.9));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.5);
    sun.position.set(-26, 32, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.set(3072, 2048);
    Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 24, bottom: -24, near: 5, far: 110 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 3;
    scene.add(sun);
    this.land = land();
    const { group, spots } = buildings(names);
    this.spots = spots;
    this.cars = traffic();
    scene.add(this.land.group, group, villages(), woods(), this.cars.mesh, shade());
    this.cars.drive(0);
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    // a ring on the ground around each hospital, for a match or a question
    this.rings = Object.fromEntries(Object.entries(PLACES).filter(([id]) => id !== "district").map(([id, p]) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w + 5, p.d + 5).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uShow: { value: 0 }, uColour: { value: new THREE.Color() }, uSize: { value: new THREE.Vector2(p.w / 2 + 0.3, p.d / 2 + 0.3) } },
        vertexShader: "varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: /* glsl */ `uniform float uTime; uniform float uShow; uniform vec3 uColour; uniform vec2 uSize; varying vec2 vAt;
          void main() {
            vec2 q = abs(vAt) - uSize + 0.6; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.6;
            float line = smoothstep(0.19, 0.07, abs(d));
            float t = fract(uTime * 0.45); float wave = smoothstep(0.24, 0.0, abs(d - t * 1.9)) * (1.0 - t) * 0.7;
            gl_FragColor = vec4(uColour, max(max(line, wave), step(d, 0.0) * 0.2) * uShow);
            #include <colorspace_fragment>
          }`,
      }));
      mesh.position.set(p.x, 0.2, p.z);
      mesh.renderOrder = 1;
      scene.add(mesh);
      return [id, mesh];
    }));
    // The shared memory: a plate for every signal, one above the other over the district office.
    const { x, z, top } = spots.district;
    this.stack = { x, z, y: top + 2.3 };
    this.plate = new THREE.BoxGeometry(4.2, 0.2, 2.5);
    this.rim = new THREE.EdgesGeometry(this.plate);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.5, 2.1, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 0.62), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: "varying float vUp; void main() { vUp = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying float vUp; void main() { gl_FragColor = vec4(0.10, 0.52, 0.38, 0.26 * (1.0 - vUp) + 0.05); }",
    }));
    beam.position.set(x, top + 1.1, z);
    scene.add(beam);
  }

  label(names, onPick) {
    this.layer = el("div", { className: "map-labels" });
    const places = Object.fromEntries(Object.entries(names).map(([id, name]) => {
      const info = el("small");
      const node = el("button", { type: "button", className: "map-label", title: `What ${name} kept and sent`, onclick: () => onPick(id) }, el("b", {}, name.split(",")[0]), info);
      return [id, { node, info }];
    }));
    const info = el("small");
    this.labels = { district: { node: el("a", { className: "map-label memory", href: "#memory", title: "What is shared, and who can open it" }, el("b", {}, "Shared memory"), info), info }, ...places };
    this.layer.append(...Object.values(this.labels).map((l) => l.node));
    this.box.prepend(this.layer);
  }

  // ---- what to show -------------------------------------------------------------------------------

  show(view) {
    const before = this.view;
    this.view = view;
    const serious = view.cases.filter((c) => c.serious).sort((a, b) => a.day - b.day);
    const matched = new Map(view.alarms.filter((a) => a.state !== GONE).flatMap((a) => a.cases.map((id) => [id, a])));
    const fresh = Boolean(before);
    for (const [id, s] of this.signals) {
      if (!serious.some((c) => c.id === id)) {
        s.group.removeFromParent();
        this.signals.delete(id);
      }
    }
    serious.forEach((c, i) => {
      const kind = matched.has(c.id) ? "matched" : c.medicine ? "sent" : "unknown";
      let s = this.signals.get(c.id);
      if (!s) {
        s = this.send(c, fresh);
        this.signals.set(c.id, s);
      }
      const high = this.stack.y + i * STEP;
      if (s.kind !== kind) {
        const wait = s.kind ? 0 : s.wait;
        s.kind = kind;
        this.colour(s, COLOURS[kind], kind === "matched", fresh && s.wait ? wait : 0);
      }
      s.plate.position.y = high;
    });
    // an ordinary note: a sheet of paper that comes down into its hospital and stays there
    const notes = view.visits.length + serious.length;
    if (fresh && notes > this.visits) {
      const last = [...view.visits, ...serious].filter((v) => v.day === view.day).slice(this.visits - notes);
      last.forEach((v) => this.keep(v.hospital));
    }
    this.visits = notes;
    for (const [id, ring] of Object.entries(this.rings)) {
      const mine = serious.filter((c) => c.hospital === id);
      const alarm = mine.some((c) => matched.has(c.id));
      const open = mine.some((c) => !c.medicine);
      const kept = view.visits.filter((v) => v.hospital === id).length + mine.length;
      const { node, info } = this.labels[id];
      node.dataset.state = alarm ? "matched" : open ? "unknown" : "";
      const why = alarm ? mine.find((c) => matched.has(c.id)) : null;
      info.textContent = why ? `${why.medicine}${why.batch ? ` ${why.batch}` : ""}, day ${why.day}` : open ? "Medicine missing" : `${kept} ${kept === 1 ? "note" : "notes"} kept, ${mine.length} sent`;
      ring.material.uniforms.uColour.value.set(COLOURS[alarm ? "matched" : "unknown"]);
      this.to(ring.material.uniforms.uShow, alarm || open ? 1 : 0, 0.7, fresh && alarm ? 1.5 : 0);
    }
    const { node, info } = this.labels.district;
    node.dataset.state = matched.size ? "matched" : "";
    info.textContent = `${serious.length} ${serious.length === 1 ? "signal" : "signals"}${matched.size > 1 ? `, ${matched.size} match` : ""}`;
    const letters = view.alarms.filter((a) => a.state === "confirmed").length;
    if (fresh && letters > before.alarms.filter((a) => a.state === "confirmed").length) {
      Object.keys(this.rings).forEach((id, i) => this.tell(id, i * 0.12));
    }
    this.stir();
  }

  /** Mark the label of the hospital that was looked up. */
  mark(id) {
    Object.entries(this.labels).forEach(([key, { node }]) => node.classList.toggle("me", key === id));
  }

  /** The way from a hospital's roof to the shared memory. */
  way(id, lift = 0) {
    const from = this.spots[id];
    const [a, b] = [new THREE.Vector3(from.x, from.top + 0.4, from.z), new THREE.Vector3(this.stack.x, this.stack.y + 0.2, this.stack.z)];
    const far = a.distanceTo(b);
    return new THREE.QuadraticBezierCurve3(a, a.clone().lerp(b, 0.5).setY(Math.max(a.y, b.y) + 1.2 + far * 0.16 + lift), b);
  }

  line(curve, thick) {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uHead: { value: 0 }, uFade: { value: 1 }, uTime: { value: 0 }, uRun: { value: 0 }, uColour: { value: new THREE.Color(COLOURS.sent) } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `uniform float uHead; uniform float uFade; uniform float uTime; uniform float uRun; uniform vec3 uColour; varying vec2 vUv;
        void main() {
          if (vUv.x > uHead) discard;
          float light = exp(-pow((vUv.x - uHead) * 14.0, 2.0)) * step(uHead, 0.999);
          float run = pow(0.5 + 0.5 * sin((vUv.x * 5.0 - uTime * 0.7) * 6.2832), 6.0) * uRun;
          gl_FragColor = vec4(mix(uColour, vec3(1.0), light * 0.6 + run * 0.3), (0.72 + 0.28 * uRun + light * 0.28) * uFade);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, thick, 8), material);
    mesh.renderOrder = 3;
    return mesh;
  }

  /** One signal leaves its hospital and becomes a plate in the shared memory. */
  send(c, fresh) {
    const group = new THREE.Group();
    const thread = this.line(this.way(c.hospital, [...this.signals.values()].filter((s) => s.hospital === c.hospital).length * 0.9), 0.11);
    const plate = new THREE.Group();
    const face = new THREE.Mesh(this.plate, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.86, roughness: 0.3, emissiveIntensity: 0.35 }));
    plate.add(face, new THREE.LineSegments(this.rim, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })));
    plate.position.set(this.stack.x, this.stack.y, this.stack.z);
    group.add(thread, plate);
    this.scene.add(group);
    const move = fresh && !this.still;
    const wait = move ? 1.5 : 0;
    thread.material.uniforms.uHead.value = move ? 0 : 1.01;
    plate.scale.setScalar(move ? 0.001 : 1);
    if (move) {
      this.job(1.4, (t) => { thread.material.uniforms.uHead.value = eased(t) * 1.01; }, 0.25);
      this.job(0.5, (t) => plate.scale.setScalar(Math.max(0.001, out(t))), wait);
    }
    return { hospital: c.hospital, group, thread, plate, face, wait };
  }

  colour(s, hex, run, wait) {
    const paint = () => {
      s.thread.material.uniforms.uColour.value.set(hex);
      s.face.material.color.set(hex).multiplyScalar(0.75);
      s.face.material.emissive.set(hex);
      s.thread.material.uniforms.uRun.value = run ? 1 : 0;
      s.wait = 0;
    };
    if (wait && run) { // it travels as an ordinary signal, and turns red once it is compared
      s.thread.material.uniforms.uColour.value.set(COLOURS.sent);
      s.face.material.color.set(COLOURS.sent).multiplyScalar(0.75);
      s.face.material.emissive.set(COLOURS.sent);
      this.job(wait + 0.25, (t) => t === 1 && paint());
    } else {
      paint();
    }
  }

  /** The doctor's decision goes out to a hospital. */
  tell(id, wait) {
    if (this.still) {
      return;
    }
    const line = this.line(new THREE.CatmullRomCurve3(this.way(id, 1.6).getPoints(30).reverse()), 0.1);
    line.material.uniforms.uColour.value.set(COLOURS.letter);
    this.scene.add(line);
    this.job(1.5, (t) => { line.material.uniforms.uHead.value = eased(t); }, wait);
    this.job(0.9, (t) => {
      line.material.uniforms.uFade.value = 1 - t;
      if (t === 1) {
        line.removeFromParent();
        line.geometry.dispose();
        line.material.dispose();
      }
    }, wait + 1.7);
  }

  keep(id) {
    if (this.still) {
      return;
    }
    const spot = this.spots[id];
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.03, 1.25), new THREE.MeshStandardMaterial({ color: 0xf6f2e4, emissive: 0xf6f2e4, emissiveIntensity: 0.35, transparent: true }));
    this.scene.add(sheet);
    this.job(1.5, (t) => {
      sheet.position.set(spot.x + Math.sin(t * 5) * 0.4 * (1 - t), spot.top + 3.4 * (1 - t) ** 1.3, spot.z);
      sheet.rotation.set(Math.sin(t * 6) * 0.3 * (1 - t) + 0.5, t * 0.8, Math.cos(t * 5) * 0.25 * (1 - t));
      sheet.material.opacity = Math.min(1, t * 6, (1 - t) * 5);
      if (t === 1) {
        sheet.removeFromParent();
        sheet.geometry.dispose();
        sheet.material.dispose();
      }
    });
  }

  // ---- time ------------------------------------------------------------------------------------------

  /** Call `work` with 0 to 1 over some seconds. The last call is always exactly 1. */
  job(seconds, work, wait = 0) {
    if (this.still) {
      work(1);
      return;
    }
    this.jobs.add({ start: this.time + wait, seconds, work });
    this.stir();
  }

  to(uniform, value, seconds, wait) {
    if (uniform.goal !== value) {
      const from = uniform.value;
      uniform.goal = value;
      this.job(seconds, (t) => { if (uniform.goal === value) { uniform.value = from + (value - from) * t; } }, wait);
    }
  }

  stir() {
    this.moving = 40;
  }

  // ---- looking -----------------------------------------------------------------------------------------

  /** Stand where the whole block fits, with room for the labels above it. */
  fit() {
    const all = this.box.getBoundingClientRect();
    if (!all.width || !all.height) {
      return;
    }
    // The part of the picture the model may use, from the page's own layout.
    const room = this.box.querySelector(".map-room")?.getBoundingClientRect() ?? all;
    const { width, height } = room;
    const narrow = width < 620;
    const [x0, y0] = [room.left - all.left, room.top - all.top];
    this.room = { left: Math.max(6, x0 - 12), right: Math.min(all.width - 6, x0 + width + 12), top: y0 - 4, bottom: Math.min(all.height - 6, y0 + height + 26) };
    this.angle = narrow ? { yaw: 42, pitch: 50 } : { yaw: -31, pitch: 38 };
    const [a, b] = [radians(this.angle.yaw), radians(this.angle.pitch)];
    const back = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
    const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    const up = new THREE.Vector3().crossVectors(back, side);
    const { x: X, z: Z } = EDGE;
    const points = [[-X, 0, -Z], [X, 0, -Z], [-X, -DEEP, Z], [X, -DEEP, Z], [-X, 0, Z], [X, 0, Z], [this.stack.x, this.stack.y + 2.2, this.stack.z]].map((p) => new THREE.Vector3(...p));
    const focal = all.height / 2 / Math.tan(radians(FOV) / 2);
    const [w, h] = [width - (narrow ? 8 : 16), height - (narrow ? 40 : 30)];
    const middle = new THREE.Vector3();
    let far = 90;
    for (let i = 0; i < 6; i += 1) {
      const seen = points.map((p) => { const v = p.clone().sub(middle); return { x: v.dot(side), y: v.dot(up), z: v.dot(back) }; });
      far = Math.max(...seen.flatMap((p) => [(focal * Math.abs(p.x)) / (w / 2) + p.z, (focal * Math.abs(p.y)) / (h / 2) + p.z]));
      const shift = (axis) => { const span = seen.map((p) => p[axis] / (far - p.z)); return ((Math.max(...span) + Math.min(...span)) / 2) * far; };
      middle.addScaledVector(side, shift("x")).addScaledVector(up, shift("y"));
    }
    this.stand = { middle, far, right: room.left + width / 2 - all.left - all.width / 2, down: room.top + height / 2 - all.top - all.height / 2 + 6 };
    this.stir();
  }

  listen() {
    this.watch = new ResizeObserver(() => { this.sized = false; this.fit(); });
    this.watch.observe(this.box);
    this.eye = new IntersectionObserver((changes) => { this.seen = changes.at(-1).isIntersecting; this.stir(); });
    this.eye.observe(this.box);
    let held = null;
    this.canvas.addEventListener("pointerdown", (event) => { held = { x: event.clientX, pull: this.pull }; this.canvas.setPointerCapture(event.pointerId); });
    this.canvas.addEventListener("pointermove", (event) => {
      if (held) {
        this.pull = Math.max(-60, Math.min(60, held.pull - (event.clientX - held.x) * 0.2));
        this.stir();
      }
    });
    for (const kind of ["pointerup", "pointercancel"]) {
      this.canvas.addEventListener(kind, () => { held = null; });
    }
  }

  // ---- drawing --------------------------------------------------------------------------------------------

  tick(gone) {
    if (!this.stand || !this.seen || document.hidden || (this.still && this.moving <= 0)) {
      this.since = null;
      return;
    }
    this.moving -= 1;
    this.time += gone;
    const { width, height } = this.box.getBoundingClientRect();
    if (!this.sized && width) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 700 ? 2 : 1.75) * this.sharp);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.sized = true;
    }
    for (const job of this.jobs) {
      if (this.time >= job.start) {
        const t = Math.min(1, (this.time - job.start) / job.seconds);
        job.work(t);
        if (t === 1) {
          this.jobs.delete(job);
        }
      }
    }
    this.turn += (this.pull - this.turn) * (this.still ? 1 : 0.12);
    const { camera, stand } = this;
    const [yaw, pitch] = [radians(this.angle.yaw + this.turn + (this.still ? 0 : Math.sin(this.time * 0.13) * 2.4)), radians(this.angle.pitch)];
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(stand.far).add(stand.middle);
    camera.lookAt(stand.middle);
    camera.setViewOffset(width, height, -stand.right, -stand.down, width, height);
    camera.updateMatrixWorld();
    if (!this.still) {
      this.cars.drive(this.time);
      this.land.river.material.uniforms.uTime.value = this.time;
    }
    for (const ring of Object.values(this.rings)) {
      ring.material.uniforms.uTime.value = this.time;
      ring.visible = ring.material.uniforms.uShow.value > 0.01;
    }
    for (const { thread } of this.signals.values()) {
      thread.material.uniforms.uTime.value = this.time;
    }
    this.renderer.render(this.scene, camera);
    this.write(width, height);
    this.pace();
  }

  /** The shared memory's label stands over it, and each hospital's label lies in front of its gate, so
      the roofs and the signals stay clear. All of them keep to the room between the page's boxes. */
  write(width, height) {
    const v = new THREE.Vector3();
    const high = Math.max(0, this.signals.size - 1) * STEP;
    const taken = [];
    const { left, top, right, bottom } = this.room;
    for (const [id, label] of Object.entries(this.labels)) {
      const [spot, over] = [this.spots[id], id === "district"];
      v.set(spot.x, over ? this.stack.y + high + 0.4 : 0.1, over ? spot.z : spot.z + PLACES[id].d / 2 + 0.7).project(this.camera);
      const [w, h] = [label.node.offsetWidth, label.node.offsetHeight];
      const [px, py] = [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
      const x = Math.max(left + w / 2, Math.min(right - w / 2, px));
      let y = over ? Math.max(top, py - 10 - h) : py;
      const hit = taken.find((t) => Math.abs(t.x - x) < (t.w + w) / 2 + 4 && y < t.y + t.h + 4 && y + h > t.y - 4);
      y = Math.min(bottom - h, hit ? hit.y + hit.h + 7 : y);
      taken.push({ x, y, w, h });
      label.node.style.transform = `translate(-50%, 0) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    this.layer.classList.add("on");
  }

  /** Slow graphics get fewer dots. When even that is not enough, the page goes on without the model. */
  pace() {
    const now = performance.now() / 1000;
    if (this.still || this.time < 1.5) {
      return;
    }
    if (!this.since) {
      Object.assign(this, { since: now, frames: 0 });
      return;
    }
    this.frames += 1;
    if (now - this.since < WATCH) {
      return;
    }
    const rate = this.frames / (now - this.since);
    this.since = null;
    if (rate < ROUGH && this.sharp > 0.6) {
      this.sharp *= 0.72;
      this.sized = false;
    }
    this.stuck = rate < STUCK ? this.stuck + 1 : 0;
    if (this.stuck > 1) {
      this.onSlow();
    }
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    this.eye.disconnect();
    this.renderer.dispose();
    this.canvas.remove();
    this.layer.remove();
  }
}
