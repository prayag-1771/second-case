// What the watcher compared, step by step, as the auditor read it back from the shared memory.
import { el, many, row, table, upper } from "./dom.js";

const UNKNOWN = "medicine not known yet";

/** The new case, the cases that counted, and the ones that were left out with the reason. All of them
    have the same sign, so the desk shows the patient's age group in its place. */
export function comparison(view, { case: fresh, counted = [], left_out: out = [] }, ages = false) {
  const find = (id) => view.cases.find((c) => c.id === id);
  const why = new Map(out.map((o) => [o.case, o.why]));
  const cases = [...new Set([...counted, ...why.keys()])].map(find).filter(Boolean).sort((a, b) => a.day - b.day);
  const now = find(fresh) || cases.at(-1);
  const heads = ["Day", "Hospital", ages ? "Patient" : "Serious sign", "Medicine", "Batch", "Result"];
  const field = (c, key) => {
    const value = why.get(c.id) === UNKNOWN ? "" : c[key];
    return value && now[key] && value !== now[key] ? el("td", { className: "differs" }, el("i", { "aria-hidden": "true" }, "≠ "), value) : value || "Not known";
  };
  return el("table", { className: "compare" }, table(heads, cases.map((c) => row(heads, [c.day, view.hospitals[c.hospital], upper(ages ? c.age : c.sign), field(c, "medicine"), field(c, "batch"),
    why.has(c.id) ? `Left out: ${why.get(c.id)}` : c === now ? "New case, counted" : "Counted"], why.has(c.id) ? "out" : ""))));
}

/** The step that called a doctor: the last one in which cases counted. */
export const calling = (steps) => steps.findLast((s) => s.metadata?.counted?.length > 1) || steps.findLast((s) => s.metadata?.counted?.length);

export function trail(view, steps) {
  const open = calling(steps);
  return steps.map((s) => {
    const m = s.metadata || {};
    const decided = m.level === "decision";
    return el("li", {}, el("details", { open: s === open || null, className: "step" },
      el("summary", {}, el("span", { className: "when" }, m.day ? `Day ${m.day}` : ""), el("b", {}, decided ? `The doctor decided: ${s.output.replace(/^./, (c) => c.toLowerCase())}` : s.output)),
      el("div", { className: "step-body" },
        el("div", {}, m.counted?.length ? comparison(view, m) : "",
          m.lesson ? [el("h4", {}, "Now shared with every hospital's agents"), el("p", {}, m.lesson.replace(/ Replay \w+\.$/, ""))] : "",
          m.letter ? [el("h4", {}, "The letter's hash"), el("p", { className: "data hash" }, m.letter)] : ""),
        el("div", {}, el("h4", {}, "Reason"), el("p", {}, s.reasoning), s.plan?.length ? [el("h4", {}, `${upper(many(s.plan.length, "step"))}`), el("ol", { className: "plan" }, s.plan.map((p) => el("li", {}, p)))] : ""))));
  });
}
