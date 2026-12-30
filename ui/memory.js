// The shared memory: what each datapack holds, who may open it, and what the calls are for.
import { AGENTS, JOBS, USES, icon } from "./agents.js";
import { el, many, row, table } from "./dom.js";

const DISTRICT = "district-signals";

/** Five datapacks and what they hold at this moment of the replay. */
export function packs(view) {
  const holds = (hospital) => view.visits.filter((v) => v.hospital === hospital).length + view.cases.filter((c) => c.serious && c.hospital === hospital).length;
  const signals = view.cases.filter((c) => c.serious).length;
  const decided = view.alarms.filter((a) => a.decidedBy).length;
  const letters = view.alarms.filter((a) => a.state === "confirmed").length;
  return [
    el("ul", { className: "apart" }, Object.entries(view.hospitals).map(([id, name]) => el("li", {}, el("code", {}, `hospital-${id}`), el("b", {}, many(holds(id), "note")), el("span", {}, name)))),
    el("p", { className: "flow" }, el("span", {}, many(signals, "anonymous signal"))),
    el("div", { className: "shared" }, el("code", {}, DISTRICT), el("b", {}, `${many(signals, "signal")}, ${many(decided, "decision")}, ${many(letters, "letter")}`), el("span", {}, "and the WHO alert on contaminated syrups")),
  ];
}

/** Who may open what. A closed cell can be tried, and the server answers. */
export function access({ agents }, view, refused, attempt) {
  const heads = ["Agent", "Its own hospital's notes", "Another hospital's notes", "The district's signals"];
  const made = (agent, ours) => Object.entries(view.calls.by?.[agent] || {}).filter(([pack]) => (pack === DISTRICT) !== ours).reduce((sum, [, n]) => sum + n, 0);
  const closed = (agent, pack, span) => el("td", { colSpan: span }, el("button", { type: "button", className: refused.has(agent + pack) ? "shut refused" : "shut", "aria-label": `Closed to the ${AGENTS[agent].toLowerCase()}. Try to open it.`, onclick: () => attempt(agent, pack) }, refused.has(agent + pack) ? "Refused" : "Closed"));
  const opened = (may, n) => el("td", {}, el("b", {}, may.length > 1 ? "Reads and writes" : may.includes("read") ? "Reads" : "Writes"), " ", el("span", { className: "soft" }, many(n, "call")));
  return table(heads, Object.entries(agents).map(([agent, rules]) => {
    const name = el("th", { scope: "row" }, icon(agent), AGENTS[agent], el("small", {}, JOBS[agent]));
    const district = rules[DISTRICT] ? opened(rules[DISTRICT], made(agent, false)) : closed(agent, DISTRICT);
    return row(rules.own ? heads : [heads[0], "Every hospital's notes", heads[3]], rules.own ? [name, opened(rules.own, made(agent, true)), closed(agent, "hospital-devli"), district] : [name, closed(agent, "hospital-civil", 2), district]);
  }));
}

/** Every kind of call, what it is for, and how often it was made in this replay. */
export function uses(view) {
  const heads = ["Operation", "What it does here", "Calls"];
  const rows = Object.entries(USES).filter(([tool]) => !/^(track|selflearning)_/.test(tool) || view.calls.tools[tool]);
  return table(heads, rows.map(([tool, text]) => row(heads, [el("td", {}, el("code", {}, tool.split(/(?<=_)/).flatMap((part) => [part, el("wbr")]))), text, el("td", { className: "num" }, view.calls.tools[tool] || 0)])));
}
