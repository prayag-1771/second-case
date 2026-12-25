// Everything below the wall: what leaves a hospital, the trail, the lockers and the proof.
import { gsap } from "gsap";
import { PAPERS } from "./board.js";
import { el } from "./dom.js";
import { stroke } from "./ink.js";

export const AGENTS = { note_reader: "Note reader", medicine_checker: "Medicine checker", signal_sharer: "Signal sharer", watcher: "Watcher", auditor: "Auditor" };
const JOBS = { note_reader: "Reads the doctor's note", medicine_checker: "Asks when the medicine is missing", signal_sharer: "Sends the anonymous signal", watcher: "Compares signals, calls a doctor", auditor: "Shows why a doctor was called" };
const upper = (text) => text.replace(/^./, (c) => c.toUpperCase());
const paperOf = (view, hospital) => PAPERS[Object.keys(view.hospitals).indexOf(hospital) % 4];
const slipOf = (view, c, extra, className = "") => el("li", { className: `mini ${className}`, "--paper": paperOf(view, c.hospital) }, el("b", {}, `Day ${c.day}`), " ", view.hospitals[c.hospital], extra ? el("span", {}, extra) : "");

// What leaves a hospital ------------------------------------------------------------------

/** The note of day 4, as it lies in its own hospital: what was crossed out, and what was read. */
export const sample = () => [stroke("Name: xxxx"), " ", stroke("xxxxx"), " ", el("mark", {}, "4y"), " F, ", stroke("ph 00000"), " ", stroke("00000"), " Fever 3 days ago, now vomiting. ", el("mark", {}, "Nil urine output"),
  " since yesterday morning, puffy face. Mother gave ", el("mark", {}, "zukovinn"), " syrup, batch ", el("mark", {}, "ZK-207"), ", from local shop."];

// The trail -------------------------------------------------------------------------------

export function trail(view, steps) {
  const known = (id) => view.cases.find((c) => c.id === id);
  return steps.map((s) => {
    const m = s.metadata || {};
    const counted = (m.counted || []).map(known).filter(Boolean).sort((a, b) => a.day - b.day);
    const out = (m.left_out || []).map((o) => [known(o.case), o.why]).filter(([c]) => c);
    return el("li", { className: "step", "data-level": m.level || "" }, el("i", { className: "pin", "aria-hidden": "true" }),
      el("div", { className: "said" }, m.day ? el("p", { className: "when" }, `Day ${m.day}`) : "", el("h3", {}, m.level === "decision" ? `The doctor decided: ${s.output.replace(/^./, (c) => c.toLowerCase())}` : s.output), el("p", {}, s.reasoning),
        s.plan?.length ? el("details", {}, el("summary", {}, "Every step it took"), el("ol", {}, s.plan.map((p) => el("li", {}, p)))) : ""),
      el("div", { className: "evidence" },
        counted.length ? [el("h4", {}, "Counted"), el("ul", { className: "minis" }, counted.map((c) => slipOf(view, c, [c.medicine, c.batch && `batch ${c.batch}`].filter(Boolean).join(", "))))] : "",
        out.length ? [el("h4", {}, "Left out"), el("ul", { className: "minis" }, out.map(([c, why]) => slipOf(view, c, upper(why), "out")))] : "",
        m.lesson ? [el("h4", {}, "Now shared with every hospital's agents"), el("p", { className: "lesson" }, m.lesson.replace(/ Replay \w+\.$/, ""))] : ""));
  });
}

// The lockers -----------------------------------------------------------------------------

export function lockers({ packs, agents }, attempt, say) {
  const door = (agent, pack) => {
    const button = el("button", { type: "button", className: "door", "aria-label": `Closed. Try to open ${pack.name} as the ${AGENTS[agent].toLowerCase()}`, onclick: async () => {
      gsap.fromTo(button, { x: 0 }, { keyframes: { x: [0, -6, 6, -5, 4, -2, 0] }, duration: 0.42 });
      const { refused } = await attempt(agent, pack.id);
      button.classList.add("refused");
      say(refused ? `Refused. The ${AGENTS[agent].toLowerCase()} may not open "${pack.name}". The attempt was recorded.` : "It opened.");
    } }, el("i"), el("span", {}, "Refused"));
    return button;
  };
  const rows = Object.entries(agents).map(([agent, rules]) => el("tr", {}, el("th", { scope: "row" }, AGENTS[agent], el("small", {}, JOBS[agent])), packs.map((pack) => {
    const own = pack.id.startsWith("hospital-") && rules.own;
    const may = rules[pack.id] || (own ? rules.own : null);
    const short = pack.name.split(/[ :]/)[0];
    if (!may) {
      return el("td", { "data-pack": short }, door(agent, pack));
    }
    const words = may.length > 1 ? "Reads and writes" : may.includes("read") ? "Reads" : "Writes";
    return el("td", { "data-pack": short }, el("div", { className: "opened" }, words, own ? el("small", {}, "at its own hospital") : ""));
  })));
  return [el("thead", {}, el("tr", {}, el("td"), packs.map((p) => el("th", { scope: "col" }, p.name.replace(/: notes$/, ""), el("small", {}, p.id.startsWith("hospital-") ? "patient notes" : "anonymous"))))), el("tbody", {}, rows)];
}

// What we measured ------------------------------------------------------------------------

export function proof() {
  const dots = (count) => {
    const spots = Array.from({ length: 400 }, (_, i) => `<circle cx="${(i % 40) * 10 + 5}" cy="${Math.floor(i / 40) * 10 + 5}" r="3.700"${i < count ? "" : " class=\"missed\""}/>`);
    const holder = el("div", { className: "dots", role: "img", "aria-label": `${count} of 400 noticed` });
    holder.innerHTML = `<svg viewBox="0 0 400 100">${spots.join("")}</svg>`;
    return holder;
  };
  const panel = (name, count, className) => el("div", { className }, el("h3", {}, el("b", {}, count), ` of 400, ${name}`), dots(count));
  const bar = (name, value, share, className) => el("div", { className: `bar ${className}` }, el("span", {}, name), el("i", { "--share": share }), el("b", {}, value));
  return [
    el("div", { className: "head" }, el("h2", { id: "proof-title" }, "Together, hospitals notice twice as many outbreaks"), el("p", {}, "We simulated 400 districts. Each has 12 hospitals and one bad product. Every dot is one district, and a filled dot means someone noticed.")),
    el("div", { className: "panels" }, panel("hospitals sharing signals", 397, "together"), panel("each hospital alone", 171, "alone")),
    el("div", { className: "facts" },
      el("div", {}, el("h3", {}, "The watcher reads 30 times less"), bar("Meko search", "292 tokens", 292 / 8635, "together"), bar("All signals", "8,635 tokens", 1, "alone"), el("p", {}, "Per question, on a Meko server holding 300 signals.")),
      el("div", {}, el("h3", {}, "200 of 200 right"), el("p", {}, "Every search result had the sign and the medicine that was asked for. One search takes about 0.17 seconds.")),
      el("div", {}, el("h3", {}, "A warning at the third patient"), el("p", {}, "That is the median with sharing. It costs about four false calls a year in a district, and a doctor checks each one."))),
    el("p", { className: "method" }, "The rates in the simulation are assumptions, listed in the code. ", el("a", { href: "https://github.com/prayag-1771/second-case#what-the-tests-show" }, "How we measured it")),
  ];
}

// One case, up close ----------------------------------------------------------------------

export function closeUp(view, c) {
  const name = view.hospitals[c.hospital];
  return el("article", { className: "sheet", "--paper": paperOf(view, c.hospital) }, el("form", { method: "dialog" }, el("button", { className: "close", "aria-label": "Close" }, "Close")),
    el("h2", { id: "case-title" }, c.medicine || "Which medicine?"), el("dl", {}, [["Sign", c.sign], ["Batch", c.batch || "not known"], ["Patient", c.age], ["Day", c.day]].map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))),
    c.mine ? [el("h3", {}, "The note, kept only here"), el("p", { className: "hand" }, c.note), el("p", {}, "Name, phone and record number were crossed out before it was kept.")]
      : [el("p", {}, `This is all that left ${name}. The note stays there, and no other hospital's agent can open it.`), el("a", { className: "open", href: `/desk/?at=${c.hospital}` }, `Read the note at ${name}`)]);
}
