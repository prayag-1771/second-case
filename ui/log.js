// The calls the agents made to the shared memory. Either those of this replay, newest first, as the
// server logged them, or those of a whole run on a real Meko server, first to last (eval/real_run.py).
import real from "../data/real_run.json";
import { AGENTS, icon } from "./agents.js";
import { appear, el } from "./dom.js";

const RECORDED = real.log.map(([day, agent, tool, pack, ms]) => ({ day, agent, tool, pack, ms, refused: ms < 0 }));
const ON = new Date(`${real.on}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const [ALARM] = Object.values(real.alarms);

export class Log {
  constructor(table, sum, held, buttons) {
    Object.assign(this, { table, sum, held, buttons, newest: 0, shown: "", chosen: "" });
    buttons.forEach((b) => b.addEventListener("click", () => { this.chosen = b.dataset.calls; this.show(this.view); }));
  }

  /** Until the replay has made a call of its own, or the visitor picks, the recorded run stands here. */
  show(view) {
    this.view = view;
    const which = this.chosen || (view.calls.total ? "now" : "real");
    const turned = which !== this.shown;
    this.shown = which;
    this.buttons.forEach((b) => b.setAttribute("aria-pressed", b.dataset.calls === which));
    this.held.hidden = which !== "real";
    if (which === "now") {
      this.now(view, turned);
    } else if (turned) {
      this.recorded();
    }
    if (turned) {
      this.table.parentElement.scrollTop = 0;
    }
  }

  now({ memory, calls }, turned) {
    const { total, refused = 0, last } = calls;
    this.sum.replaceChildren(el("b", {}, total.toLocaleString("en-IN")), ` so far, on ${memory}`, refused ? el("b", { className: "no" }, `, ${refused} refused`) : "");
    const newest = last[0]?.n ?? 0;
    if (newest === this.newest && !turned) {
      return;
    }
    const lines = this.fill(last, memory === "Meko"); // the stand-in answers in less than a millisecond
    if (newest > this.newest && !turned) {
      appear(lines.slice(0, newest - this.newest));
    }
    this.newest = newest;
  }

  recorded() {
    this.sum.replaceChildren(el("b", {}, real.calls), ` calls in ${real.seconds} seconds, typically ${real.typical} ms, `, el("b", { className: "no" }, `${real.refused} refused`));
    this.held.replaceChildren(`All 24 days, played on ${ON} on a real Meko server (version ${real.meko}, on our own computer). Asked again at the end, Meko still held the ${ALARM.steps} steps behind the alarm for ${ALARM.medicine} batch ${ALARM.batch} and the letter `, el("code", {}, ALARM.letter), ". ",
      el("a", { href: "https://github.com/prayag-1771/second-case/blob/main/data/real_run.json" }, "Read the recording"));
    this.fill(RECORDED, true);
  }

  fill(calls, timed) {
    this.table.classList.toggle("timed", timed);
    const lines = calls.map((c) => el("tr", { className: c.refused ? "refused" : "" }, el("td", {}, c.day || ""), el("td", {}, AGENTS[c.agent] ? icon(c.agent) : "", AGENTS[c.agent] || c.agent), el("td", {}, el("code", {}, c.tool), c.refused ? " refused" : ""), el("td", {}, el("code", {}, c.pack)),
      timed ? el("td", { className: "num" }, c.refused ? "" : `${c.ms} ms`) : ""));
    this.table.replaceChildren(el("thead", {}, el("tr", {}, ["Day", "Agent", "Operation", "Datapack"].map((h) => el("th", { scope: "col" }, h)), timed ? el("th", { scope: "col", className: "num" }, "Time") : "")),
      el("tbody", {}, lines.length ? lines : el("tr", {}, el("td", { colSpan: 5, className: "none" }, "Each call an agent makes will be listed here."))));
    return lines;
  }
}
