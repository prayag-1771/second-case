// The notice board. Each hospital has a lane and its own paper colour. Days run from left to
// right, and from top to bottom on a phone. Matching cases are joined with red thread.
import { gsap } from "gsap";
import { el, steady } from "./dom.js";
import { Threads } from "./thread.js";

export const PAPERS = ["var(--pink)", "var(--yellow)", "var(--blue)", "var(--white)"];

export class Board {
  constructor({ board, felt, tracks }, { still, onOpen }) {
    Object.assign(this, { board, felt, tracks, still, onOpen, slips: new Map() });
    this.canvas = el("canvas", { className: "thread", "aria-hidden": "true" });
    this.list = el("ul", { className: "slips" });
    this.pins = el("div", { className: "pins", "aria-hidden": "true" });
    this.threads = new Threads(this.canvas, { still });
    new ResizeObserver(() => this.view && this.tie()).observe(felt);
    let last = null;
    felt.addEventListener("pointermove", (event) => {
      const box = felt.getBoundingClientRect();
      const now = { x: event.clientX - box.left, y: event.clientY - box.top };
      if (last) {
        this.threads.brush(now.x, now.y, now.x - last.x, now.y - last.y);
      }
      last = now;
    });
    felt.addEventListener("pointerleave", () => { last = null; });
  }

  lay(view) {
    this.lanes = Object.keys(view.hospitals);
    this.names = this.lanes.map((id, lane) => el("p", { className: "name", "--lane": lane, "--paper": PAPERS[lane % 4] }, view.hospitals[id]));
    const days = Array.from({ length: view.lastDay }, (_, i) => el("i", { "--x": i / (view.lastDay - 1) }, i + 1));
    this.today = el("div", { className: "today", "aria-hidden": "true" });
    this.felt.replaceChildren(this.today, el("div", { className: "days", "aria-hidden": "true" }, days), ...this.names, this.canvas, this.list, this.pins);
  }

  show(view) {
    if (!this.lanes) {
      this.lay(view);
    }
    this.view = view;
    const across = (day) => Math.min(1, Math.max(0, day - 1) / (view.lastDay - 1));
    const wanted = new Set();
    const count = {};
    for (const v of view.visits) {
      const spot = `${v.hospital}-${v.day}`;
      count[spot] = (count[spot] || 0) + 1;
      const key = `${spot}-${count[spot]}`;
      wanted.add(key);
      if (!this.slips.has(key)) {
        const node = el("li", { className: "at visit", "--x": across(v.day), "--lane": this.lanes.indexOf(v.hospital), "--paper": this.paper(v.hospital), "--dx": `${(count[spot] - 1) * 5}px`, "aria-label": `Day ${v.day}, ${view.hospitals[v.hospital]}: an ordinary visit` });
        this.add(key, node, steady(key) * 16 - 8);
      }
    }
    const serious = view.cases.filter((c) => c.serious);
    for (const c of serious) {
      wanted.add(c.id);
      const old = this.slips.get(c.id);
      if (old) {
        this.fill(old.node.firstChild, c);
        continue;
      }
      const near = serious.filter((o) => o !== c && this.slips.has(o.id) && o.hospital === c.hospital && Math.abs(o.day - c.day) < 4).length;
      const place = { "--x": across(c.day), "--lane": this.lanes.indexOf(c.hospital), "--dx": `${near * 16}px`, "--dy": `${near * 9}px` };
      const slip = el("button", { type: "button", className: "slip", "--paper": this.paper(c.hospital), onclick: () => this.onOpen(c.id) });
      this.fill(slip, c);
      const pin = el("i", { className: "at pin", ...place });
      this.pins.append(pin);
      this.add(c.id, el("li", { className: "at case", ...place }, slip), steady(c.id) * 7 - 3.5, pin);
    }
    for (const [key, { node, pin }] of this.slips) {
      if (!wanted.has(key)) {
        this.slips.delete(key);
        this.drop(node, pin);
      }
    }
    this.names.forEach((name, i) => name.classList.toggle("mine", view.viewer === this.lanes[i]));
    this.today.style.setProperty("--x", across(view.day));
    this.today.hidden = !view.day;
    this.track(view, across);
    this.tie();
  }

  paper(hospital) {
    return PAPERS[this.lanes.indexOf(hospital) % 4];
  }

  fill(slip, c) {
    const says = [c.medicine, c.batch, c.mine].join("|");
    if (slip.dataset.says === says) {
      return;
    }
    const written = slip.dataset.says !== undefined;
    slip.dataset.says = says;
    slip.classList.toggle("unknown", !c.medicine);
    slip.setAttribute("aria-label", `Day ${c.day}, ${this.view.hospitals[c.hospital]}: ${c.sign}, ${c.medicine ? `after ${c.medicine}${c.batch ? `, batch ${c.batch}` : ""}` : "medicine not known"}. Open this case.`);
    const name = el("b", {}, c.medicine || "Which medicine?");
    slip.replaceChildren(name, c.batch ? el("span", {}, el("i", {}, "batch "), c.batch) : "", el("small", {}, c.sign));
    if (written && !this.still) {
      gsap.fromTo([...slip.querySelectorAll("b, span")], { clipPath: "inset(-10% 100% -10% 0)" }, { clipPath: "inset(-10% -5% -10% 0)", duration: 0.45, stagger: 0.35, ease: "none", clearProps: "clipPath" });
    }
  }

  add(key, node, tilt, pin) {
    this.slips.set(key, { node, pin });
    this.list.append(node);
    const swing = node.firstElementChild || node;
    if (this.still) {
      gsap.set(swing, { rotation: tilt });
      return;
    }
    gsap.set(swing, { rotation: tilt + (steady(`${key}s`) > 0.5 ? 17 : -17) });
    gsap.from(node, { y: -46, opacity: 0, duration: 0.26, ease: "power2.in" });
    gsap.to(swing, { rotation: tilt, duration: 1.7, delay: 0.24, ease: "elastic.out(1.1, .28)" });
    if (pin) {
      gsap.from(pin, { scale: 2.6, opacity: 0, duration: 0.22, delay: 0.12, ease: "power3.in" });
    }
  }

  /** Take a slip off the board: it falls. */
  drop(node, pin) {
    pin?.remove();
    if (this.still) {
      node.remove();
      return;
    }
    const turn = steady(node.outerHTML) * 90 - 45;
    gsap.to(node, { y: 420, rotation: turn, opacity: 0, duration: 0.55, delay: Math.abs(turn) / 200, ease: "power2.in", onComplete: () => node.remove() });
  }

  /** The two ways of looking, on the same days: hospitals together, and each one alone. */
  track(view, across) {
    const first = view.alarms[0];
    const days = `${view.day} ${view.day === 1 ? "day" : "days"}`;
    const row = (name, result, hit, className) => el("div", { className: `track ${className}${hit ? " hit" : ""}` }, el("p", {}, el("span", {}, name), " ", el("strong", {}, result)),
      el("div", { className: "line", "--run": view.day ? across(view.day) : 0 }, hit ? el("i", { "--x": across(hit) }) : ""));
    this.tracks.replaceChildren(
      row("Hospitals sharing signals", first ? `Doctor called on day ${first.day}` : view.day ? `No match in ${days}` : "", first?.day, "together"),
      row("Each hospital alone", view.aloneDay ? `Noticed on day ${view.aloneDay}` : view.day ? `Nothing noticed in ${days}` : "", view.aloneDay, "alone"));
  }

  /** Tie the thread from pin to pin. It runs behind the slips, so it never covers a word. */
  tie() {
    this.threads.size(this.felt.clientWidth, this.felt.clientHeight);
    const at = (id) => {
      const pin = this.slips.get(id)?.pin;
      return pin && { x: pin.offsetLeft + pin.offsetWidth / 2, y: pin.offsetTop + pin.offsetHeight / 2 };
    };
    const pieces = [];
    const tied = new Set();
    for (const alarm of this.view.alarms.filter((a) => a.state !== "turned down")) {
      const ids = alarm.cases.filter((id) => this.slips.has(id));
      ids.forEach((id, i) => {
        tied.add(id);
        if (i) {
          pieces.push({ key: `${ids[i - 1]}-${id}`, a: at(ids[i - 1]), b: at(id) });
        }
      });
    }
    for (const [id, { pin }] of this.slips) {
      pin?.classList.toggle("tied", tied.has(id));
    }
    this.threads.set(pieces, 0.5);
  }
}
