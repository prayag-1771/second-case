// The calls the agents made to the shared memory, newest first, exactly as the server logged them.
import { AGENTS, icon } from "./agents.js";
import { appear, el } from "./dom.js";

export class Log {
  constructor(table, sum) {
    Object.assign(this, { table, sum, newest: 0 });
  }

  show({ memory, calls }) {
    const { total, refused = 0, last } = calls;
    this.sum.replaceChildren(el("b", {}, total.toLocaleString("en-IN")), memory ? ` so far, on ${memory}` : " so far. A Meko server is starting", refused ? el("b", { className: "no" }, `, ${refused} refused`) : "");
    const newest = last[0]?.n ?? 0;
    if (newest === this.newest && this.table.tBodies.length) {
      return;
    }
    const timed = memory === "Meko"; // the stand-in answers in less than a millisecond
    this.table.classList.toggle("timed", timed);
    const lines = last.map((c) => el("tr", { className: c.refused ? "refused" : "" }, el("td", {}, c.day || ""), el("td", {}, AGENTS[c.agent] ? icon(c.agent) : "", AGENTS[c.agent] || c.agent), el("td", {}, el("code", {}, c.tool), c.refused ? " refused" : ""), el("td", {}, el("code", {}, c.pack)),
      timed ? el("td", { className: "num" }, c.refused ? "" : `${c.ms} ms`) : ""));
    this.table.replaceChildren(el("thead", {}, el("tr", {}, ["Day", "Agent", "Operation", "Datapack"].map((h) => el("th", { scope: "col" }, h)), timed ? el("th", { scope: "col", className: "num" }, "Time") : "")),
      el("tbody", {}, lines.length ? lines : el("tr", {}, el("td", { colSpan: 5, className: "none" }, "Each call an agent makes will be listed here."))));
    if (newest > this.newest) {
      appear(lines.slice(0, newest - this.newest));
    }
    this.newest = newest;
  }
}
