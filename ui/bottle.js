// The brown glass bottle. Its label shows what the agents know: a question mark at first, then
// the medicine and batch that the matching cases share.
import { gsap } from "gsap";
import * as THREE from "three";

const LABEL = { wide: 1500, tall: 480 };
const FONT = '"Archivo", sans-serif';

/** A small photo studio around the bottle, so the glass has something to shine with. */
function studio(renderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: 0x74877f, side: THREE.BackSide })));
  const light = (w, h, x, y, z, power) => {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 0.97), side: THREE.DoubleSide }));
    lamp.position.set(x, y, z);
    lamp.lookAt(0, 0, 0);
    room.add(lamp);
  };
  light(3.4, 13, -9, 3, 5, 13);
  light(1.3, 12, 9, 2, 6, 9);
  light(10, 5, 0, 12, 2, 5);
  light(16, 3, 0, -9, 5, 1.2);
  const maker = new THREE.PMREMGenerator(renderer);
  const made = maker.fromScene(room, 0.012).texture;
  maker.dispose();
  return made;
}

export class Bottle {
  constructor(holder, { still = false } = {}) {
    Object.assign(this, { holder, still, spin: 0, pull: 0, time: 0 });
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    holder.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.environment = studio(this.renderer);
    this.camera = new THREE.PerspectiveCamera(20, 1, 1, 60);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
    this.sun.position.set(-3, 5, 7);
    this.alarm = new THREE.PointLight(0xff2a1a, 0, 30, 1.2);
    this.alarm.position.set(-5, 4, 4);
    this.scene.add(this.sun, this.alarm);
    this.body = new THREE.Group();
    this.scene.add(this.body);
    this.build();
    this.write({});
    this.listen();
    this.step = (_, gone) => this.tick(gone / 1000);
    gsap.ticker.add(this.step);
  }

  build() {
    const turn = (spots, material, around = 72) => {
      const mesh = new THREE.Mesh(new THREE.LatheGeometry(spots.map(([x, y]) => new THREE.Vector2(x, y)), around), material);
      this.body.add(mesh);
      return mesh;
    };
    const shape = [[0, 0.05], [0.8, 0.04], [0.94, 0.06], [1, 0.15], [1, 0.3], [1, 2.6], [0.985, 2.74], [0.93, 2.88], [0.8, 3.04], [0.62, 3.17], [0.47, 3.27], [0.41, 3.38], [0.4, 3.5], [0.4, 3.9]];
    // Dark syrup inside, then the far wall of the glass, then the near one.
    const inside = turn([[0, 0.12], [0.9, 0.12], [0.92, 0.3], [0.92, 2.42], [0, 2.42]], new THREE.MeshStandardMaterial({ color: 0x2a0d03, roughness: 0.35 }));
    inside.renderOrder = 0;
    turn(shape, new THREE.MeshStandardMaterial({ color: 0x4a1c06, roughness: 0.12, side: THREE.BackSide, transparent: true, opacity: 0.9 })).renderOrder = 1;
    turn(shape, new THREE.MeshPhysicalMaterial({ color: 0x7c3409, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.66, envMapIntensity: 1.25 })).renderOrder = 2;

    // A white cap with ridges to grip.
    const cap = new THREE.CylinderGeometry(0.53, 0.55, 0.62, 240, 1);
    const spots = cap.attributes.position;
    for (let i = 0; i < spots.count; i += 1) {
      const [x, z] = [spots.getX(i), spots.getZ(i)];
      const far = Math.hypot(x, z);
      if (far > 0.4) {
        const grow = 1 + 0.028 * Math.sign(Math.cos(Math.atan2(z, x) * 40));
        spots.setX(i, x * grow);
        spots.setZ(i, z * grow);
      }
    }
    cap.computeVertexNormals();
    const plastic = new THREE.MeshStandardMaterial({ color: 0xf6f7f5, roughness: 0.42 });
    const top = new THREE.Mesh(cap, plastic);
    top.position.y = 3.95;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.53, 0.53, 0.09, 72), plastic);
    ring.position.y = 3.57;
    this.body.add(top, ring);

    this.paper = document.createElement("canvas");
    this.paper.width = LABEL.wide;
    this.paper.height = LABEL.tall;
    this.print = new THREE.CanvasTexture(this.paper);
    this.print.colorSpace = THREE.SRGBColorSpace;
    this.print.anisotropy = 8;
    const round = Math.PI * 2 * 0.86;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(1.012, 1.012, 1.76, 96, 1, true, -round / 2, round), new THREE.MeshStandardMaterial({ map: this.print, roughness: 0.62, envMapIntensity: 0.75 }));
    label.position.y = 1.42;
    label.renderOrder = 3;
    this.body.add(label);

    const soft = document.createElement("canvas");
    soft.width = soft.height = 128;
    const c = soft.getContext("2d");
    const fade = c.createRadialGradient(64, 64, 6, 64, 64, 64);
    fade.addColorStop(0, "rgba(6, 30, 24, .75)");
    fade.addColorStop(0.45, "rgba(6, 30, 24, .34)");
    fade.addColorStop(1, "rgba(6, 30, 24, 0)");
    c.fillStyle = fade;
    c.fillRect(0, 0, 128, 128);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.7), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(soft), transparent: true, depthWrite: false }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.set(0.12, 0.005, 0);
    shade.renderOrder = -1;
    this.scene.add(shade);
  }

  /** Print the label. `hold` adds the red sticker once a doctor has confirmed. */
  write({ medicine = "", batch = "", hold = false }) {
    const c = this.paper.getContext("2d");
    const { wide, tall } = LABEL;
    const words = (text, x, y, size, { weight = 600, colour = "#12332b", stretch = "normal", most = 0, align = "left" } = {}) => {
      c.font = `${weight} ${size}px ${FONT}`;
      c.fontStretch = stretch;
      c.fillStyle = colour;
      c.textAlign = align;
      const real = c.measureText(text).width;
      const fit = most && real > most ? most / real : 1;
      c.save();
      c.translate(x, y);
      c.scale(fit, 1);
      c.fillText(text, 0, 0);
      c.restore();
    };
    c.fillStyle = "#fbfcf9";
    c.fillRect(0, 0, wide, tall);
    c.fillStyle = "#14493c";
    c.fillRect(0, 0, wide, 26);
    c.fillRect(0, tall - 26, wide, 26);
    const middle = wide / 2;
    if (medicine) {
      // A sticker needs room, so the words move up when the sale is on hold.
      const up = hold ? 44 : 0;
      words(medicine, middle, 190 - up, hold ? 132 : 150, { weight: 800, align: "center", most: 520 });
      if (!hold) {
        words("cough syrup, 60 ml", middle, 254, 46, { align: "center", colour: "#40625a" });
      }
      c.fillStyle = "#ffe07d";
      c.fillRect(middle - 230, hold ? 178 : 296, 460, 88);
      words(batch ? `Batch ${batch}` : "Batch not known", middle, hold ? 241 : 359, 62, { weight: 750, align: "center", most: 430 });
    } else {
      words("?", middle, 318, 330, { weight: 800, colour: "#d8222c", align: "center" });
      words("medicine not known yet", middle, 396, 46, { align: "center", colour: "#40625a", most: 540 });
    }
    // The back of the label, seen when the bottle turns.
    ["An invented medicine,", "made up for this replay.", "Keep the bottle and", "read out the batch."].forEach((line, i) => words(line, 60, 130 + i * 62, 44, { colour: "#40625a", weight: 550 }));
    for (let i = 0; i < 46; i += 1) {
      c.fillStyle = "#12332b";
      c.fillRect(wide - 330 + i * 6, 120, [2, 4, 3, 2, 5][(i * 7) % 5], 190);
    }
    words("0 20726 12424 8", wide - 330, 358, 38, { weight: 550 });
    if (hold) {
      c.save();
      c.translate(middle, 357);
      c.rotate(-0.055);
      c.fillStyle = "#d8222c";
      c.fillRect(-300, -66, 600, 132);
      c.strokeStyle = "#fff";
      c.lineWidth = 7;
      c.strokeRect(-286, -52, 572, 104);
      words("HOLD THE SALE", 0, 28, 78, { weight: 800, colour: "#fff", align: "center", most: 520 });
      c.restore();
    }
    this.print.needsUpdate = true;
    this.stir();
  }

  /** Show new facts: turn the bottle once and change the label while its back is to the reader. */
  show(facts) {
    const wanted = JSON.stringify(facts);
    if (wanted === this.shown) {
      return;
    }
    const first = this.shown === undefined;
    this.shown = wanted;
    if (this.still || first) {
      this.write(facts);
      return;
    }
    gsap.killTweensOf(this, "spin");
    this.spin %= Math.PI * 2;
    gsap.to(this, { spin: Math.PI * 2, duration: 1.7, ease: "power2.inOut", onComplete: () => { this.spin = 0; } });
    gsap.delayedCall(0.85, () => this.write(facts));
  }

  /** The alarm lamp's light on the glass. */
  glow(on) {
    gsap.killTweensOf(this.alarm);
    if (on && !this.still) {
      gsap.fromTo(this.alarm, { intensity: 0 }, { intensity: 150, duration: 0.4, repeat: 7, yoyo: true, ease: "sine.inOut" });
    } else {
      this.alarm.intensity = 0;
    }
    this.stir();
  }

  listen() {
    new ResizeObserver(() => { this.sized = false; this.stir(); }).observe(this.holder);
    new IntersectionObserver((changes) => { this.seen = changes.at(-1).isIntersecting; this.stir(); }).observe(this.holder);
    let held = null;
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", (event) => { held = { x: event.clientX, pull: this.pull }; canvas.setPointerCapture(event.pointerId); gsap.killTweensOf(this, "pull"); });
    canvas.addEventListener("pointermove", (event) => { if (held) { this.pull = held.pull + (event.clientX - held.x) * 0.014; this.stir(); } });
    const drop = () => { if (held) { held = null; gsap.to(this, { pull: 0, duration: 1.8, ease: "elastic.out(1, .6)", onUpdate: () => this.stir() }); } };
    canvas.addEventListener("pointerup", drop);
    canvas.addEventListener("pointercancel", drop);
  }

  stir() {
    this.moving = 3;
  }

  tick(gone) {
    if (!this.seen || document.hidden || (this.still && !(this.moving > 0))) {
      return;
    }
    this.moving -= 1;
    this.time += Math.min(gone, 0.05);
    const box = this.holder.getBoundingClientRect();
    if (!box.width) {
      return;
    }
    if (!this.sized) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(box.width, box.height, false);
      this.camera.aspect = box.width / box.height;
      const far = Math.max(13.4, 7.4 / this.camera.aspect);
      this.camera.position.set(0, 3.5, far);
      this.camera.lookAt(0, 2.02, 0);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      const foot = (new THREE.Vector3(0, 0, 0.9).project(this.camera).y + 1) / 2;
      this.holder.style.setProperty("--foot", `${Math.round(foot * box.height)}px`);
      this.sized = true;
    }
    this.body.rotation.y = this.spin + this.pull + (this.still ? 0 : Math.sin(this.time * 0.7) * 0.16);
    this.renderer.render(this.scene, this.camera);
  }
}
