// The red thread between pinned cards. Each piece is a small rope that is pulled from pin to
// pin, falls, swings and comes to rest. Nothing is drawn once it has stopped moving.
const GRAVITY = 2500; // pixels per second, every second
const STEP = 1 / 120;
const SLACK = 1.05;
const PULL = 0.62; // seconds to pull a new piece across
const LINK = 13; // pixels between two points of a rope

const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export class Threads {
  /** With `still`, each change is drawn once, already at rest. */
  constructor(canvas, { still = false } = {}) {
    Object.assign(this, { canvas, still, ropes: new Map(), calm: 0, running: false });
    this.ink = canvas.getContext("2d");
    this.frame = (now) => this.tick(now);
  }

  size(width, height) {
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    if (this.wide !== width || this.high !== height || this.sharp !== sharp) {
      Object.assign(this, { wide: width, high: height, sharp });
      this.canvas.width = Math.round(width * sharp);
      this.canvas.height = Math.round(height * sharp);
      for (const rope of this.ropes.values()) {
        rope.points = null;
      }
    }
  }

  /** `pieces` is [{key, a, b}]: from pin `a` to pin `b`, in pixels. */
  set(pieces, wait = 0) {
    const wanted = new Set(pieces.map((p) => p.key));
    for (const key of this.ropes.keys()) {
      if (!wanted.has(key)) {
        this.ropes.delete(key);
      }
    }
    for (const { key, a, b } of pieces) {
      const old = this.ropes.get(key);
      if (old) {
        Object.assign(old, { a, b });
      } else {
        this.ropes.set(key, { a, b, age: this.still ? PULL : -wait });
      }
    }
    this.wake();
  }

  wake() {
    this.calm = 0;
    if (this.still) {
      for (let i = 0; i < 700; i += 1) {
        this.ropes.forEach((rope) => this.move(rope));
      }
      this.draw();
    } else if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  tick(now) {
    const steps = Math.min(6, Math.max(1, Math.round((now - this.last) / 1000 / STEP)));
    this.last = now;
    let moved = 0;
    for (let i = 0; i < steps; i += 1) {
      this.ropes.forEach((rope) => { moved = Math.max(moved, this.move(rope)); });
    }
    this.draw();
    this.calm = moved < 0.035 ? this.calm + 1 : 0;
    this.running = this.calm < 25;
    if (this.running) {
      requestAnimationFrame(this.frame);
    }
  }

  /** One small step of time for one rope. Returns how far its fastest point moved. */
  move(rope) {
    rope.age += STEP;
    if (rope.age < 0) {
      return 1;
    }
    const { a, b } = rope;
    const pulled = ease(rope.age / PULL);
    const end = { x: a.x + (b.x - a.x) * pulled, y: a.y + (b.y - a.y) * pulled };
    const full = Math.hypot(b.x - a.x, b.y - a.y) * SLACK + 5;
    const long = Math.max(8, Math.hypot(end.x - a.x, end.y - a.y) * SLACK + 5 + 60 * pulled * (1 - pulled));
    const links = Math.max(4, Math.round(full / LINK));
    if (rope.points?.length !== links + 1) {
      rope.points = Array.from({ length: links + 1 }, (_, i) => {
        const [x, y] = [a.x + ((end.x - a.x) * i) / links, a.y + ((end.y - a.y) * i) / links];
        return { x, y, ox: x, oy: y };
      });
    }
    const { points } = rope;
    let fastest = pulled < 1 ? 1 : 0;
    for (const p of points) {
      const [vx, vy] = [(p.x - p.ox) * 0.985, (p.y - p.oy) * 0.985];
      p.ox = p.x;
      p.oy = p.y;
      p.x += vx;
      p.y += vy + GRAVITY * STEP * STEP;
    }
    const each = long / links;
    for (let round = 0; round < 16; round += 1) {
      Object.assign(points[0], { x: a.x, y: a.y });
      Object.assign(points.at(-1), end);
      for (let i = 1; i < points.length; i += 1) {
        const [p, q] = [points[i - 1], points[i]];
        const [dx, dy] = [q.x - p.x, q.y - p.y];
        const now = Math.hypot(dx, dy) || 0.001;
        const fix = (now - each) / now / 2;
        p.x += dx * fix;
        p.y += dy * fix;
        q.x -= dx * fix;
        q.y -= dy * fix;
      }
    }
    Object.assign(points[0], { x: a.x, y: a.y });
    Object.assign(points.at(-1), end);
    for (const p of points) {
      fastest = Math.max(fastest, Math.hypot(p.x - p.ox, p.y - p.oy));
    }
    return fastest;
  }

  /** A pointer brushing past makes the thread swing. */
  brush(x, y, dx, dy) {
    let touched = false;
    for (const { points } of this.ropes.values()) {
      for (const p of points || []) {
        if (Math.hypot(p.x - x, p.y - y) < 24) {
          p.ox -= Math.max(-9, Math.min(9, dx * 0.4));
          p.oy -= Math.max(-9, Math.min(9, dy * 0.4));
          touched = true;
        }
      }
    }
    if (touched && !this.still) {
      this.wake();
    }
  }

  draw() {
    const { ink } = this;
    ink.setTransform(this.sharp, 0, 0, this.sharp, 0, 0);
    ink.clearRect(0, 0, this.wide, this.high);
    ink.lineCap = "round";
    ink.lineJoin = "round";
    const ropes = [...this.ropes.values()].filter((rope) => rope.points && rope.age >= 0);
    const line = (points) => {
      ink.beginPath();
      ink.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length - 1; i += 1) {
        ink.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
      }
      ink.lineTo(points.at(-1).x, points.at(-1).y);
    };
    ink.save();
    ink.translate(3, 8);
    ink.filter = "blur(2.5px)";
    ink.strokeStyle = "rgba(0, 12, 8, .5)";
    ink.lineWidth = 4.6;
    ropes.forEach(({ points }) => { line(points); ink.stroke(); });
    ink.restore();
    for (const { points } of ropes) {
      line(points);
      ink.strokeStyle = "#8d0f17";
      ink.lineWidth = 5.4;
      ink.stroke();
      ink.strokeStyle = "#d8222c";
      ink.lineWidth = 3.8;
      ink.stroke();
      this.twist(points);
    }
  }

  /** The strands of the yarn: short slanted strokes all along it. */
  twist(points) {
    const { ink } = this;
    const gap = 5;
    let left = gap / 2;
    const [light, dark] = [new Path2D(), new Path2D()];
    for (let i = 1; i < points.length; i += 1) {
      const [p, q] = [points[i - 1], points[i]];
      const long = Math.hypot(q.x - p.x, q.y - p.y);
      const [ux, uy] = [(q.x - p.x) / (long || 1), (q.y - p.y) / (long || 1)];
      const [sx, sy] = [ux * 0.75 - uy * 0.66, uy * 0.75 + ux * 0.66];
      while (left <= long) {
        const [x, y] = [p.x + ux * left, p.y + uy * left];
        light.moveTo(x - sx * 1.7, y - sy * 1.7);
        light.lineTo(x + sx * 1.7, y + sy * 1.7);
        dark.moveTo(x + ux * 2.2 - sx * 2, y + uy * 2.2 - sy * 2);
        dark.lineTo(x + ux * 2.2 + sx * 2, y + uy * 2.2 + sy * 2);
        left += gap;
      }
      left -= long;
    }
    ink.lineWidth = 1.1;
    ink.strokeStyle = "rgba(112, 6, 14, .7)";
    ink.stroke(dark);
    ink.lineWidth = 1.3;
    ink.strokeStyle = "rgba(255, 150, 142, .85)";
    ink.stroke(light);
  }
}
