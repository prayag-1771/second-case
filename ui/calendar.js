// A tear-off calendar. The old day is torn away and falls when a new one begins.
import { gsap } from "gsap";
import { el } from "./dom.js";

export class Calendar {
  constructor(holder, { still }) {
    Object.assign(this, { holder, still });
    this.pad = el("div", { className: "pad" });
    holder.append(el("i", { className: "nail" }), this.pad, el("div", { className: "binder" }, el("i"), el("i")));
  }

  show(day) {
    const number = String(day || 1);
    const old = this.sheet;
    if (old?.lastChild.textContent === number) {
      return;
    }
    const sheet = this.sheet = el("div", { className: "sheet" }, el("span", {}, "Day"), el("b", {}, number));
    this.holder.setAttribute("aria-label", `Day ${number}`);
    if (old && !this.still) {
      this.pad.prepend(sheet);
      gsap.timeline({ onComplete: () => old.remove() })
        .to(old, { rotationX: 38, y: -5, duration: 0.18, ease: "power2.out" })
        .to(old, { rotationX: -28, rotation: 13, x: 30, y: 230, opacity: 0, duration: 0.62, ease: "power2.in" });
    } else {
      this.pad.replaceChildren(sheet);
    }
  }
}
