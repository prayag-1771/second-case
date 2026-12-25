// Everything below the wall: the desk, what leaves a hospital, the trail, the lockers and the proof.
import { gsap } from "gsap";
import { PAPERS } from "./board.js";
import { el } from "./dom.js";

export const AGENTS = { note_reader: "Note reader", medicine_checker: "Medicine checker", signal_sharer: "Signal sharer", watcher: "Watcher", auditor: "Auditor" };
const JOBS = { note_reader: "Reads the doctor's note", medicine_checker: "Asks when the medicine is missing", signal_sharer: "Sends the anonymous signal", watcher: "Compares signals, calls a doctor", auditor: "Shows why a doctor was called" };
const EXAMPLES = [
  "Name: Rohan Demo, 5y M, ph 99999 00027. Nil urine since last night, swelling of face. Zukovin syrup for cough, batch ZK 207.",
  "Name: Kavita Demo, 32y F, ph 99999 00028. Khansi aur bukhar 2 din se. Febzano diya. Peshab theek.",
  "नाम: इमरान डेमो, बच्चा 6 साल, फोन 99999 00029। उल्टी, कल से पेशाब नहीं हुआ। ज़ुकोविन सिरप, बैच ZK-207।",
];
const upper = (text) => text.replace(/^./, (c) => c.toUpperCase());
const paperOf = (view, hospital) => PAPERS[Object.keys(view.hospitals).indexOf(hospital) % 4];
const slipOf = (view, c, extra, className = "") => el("li", { className: `mini ${className}`, "--paper": paperOf(view, c.hospital) }, el("b", {}, `Day ${c.day}`), " ", view.hospitals[c.hospital], extra ? el("span", {}, extra) : "");

// The district doctor's desk --------------------------------------------------------------

export function doctorDesk(view, alarm, decide, stamp) {
  const cases = alarm.cases.map((id) => view.cases.find((c) => c.id === id)).filter(Boolean);
  const helps = /What helps:([^\n]*)/.exec(alarm.guide || "")?.[1].trim();
  const source = /https:\/\/www\.who\.int\/\S+/.exec(alarm.guide || "")?.[0];
  const what = `${alarm.medicine}${alarm.batch ? ` batch ${alarm.batch}` : ""}`;
  let left;
  if (alarm.state === "waiting for a doctor") {
    const why = el("input", { id: "why", placeholder: "For example: same family, same food" });
    left = el("article", { className: "sheet" }, el("h2", {}, "Only a doctor can decide"),
      el("p", {}, `Call the hospitals and look at the patients. If ${what} fits, confirm it, and a letter asks the Drugs Control Officer to hold the sale. Nothing is sent by itself.`),
      el("ul", { className: "minis" }, cases.map((c) => slipOf(view, c, `Patient ${c.age}, ${c.sign}${c.batch ? `, batch ${c.batch}` : ""}`))),
      el("button", { type: "button", className: "main", onclick: () => decide(true, "") }, "Confirm and write the letter"),
      el("form", { className: "no", onsubmit: (e) => { e.preventDefault(); decide(false, why.value); } }, el("label", { htmlFor: "why" }, "Or turn it down, with a reason"), el("div", { className: "row" }, why, el("button", {}, "Turn it down"))));
  } else if (alarm.letter) {
    const copy = el("button", { type: "button", onclick: async () => { await navigator.clipboard.writeText(alarm.letter); copy.textContent = "Copied"; } }, "Copy the letter");
    const mark = el("p", { className: "stamp" }, el("b", {}, "Confirmed"), `by the district doctor, day ${alarm.day}`);
    const [first, ...rest] = alarm.letter.trim().split("\n\n");
    left = el("article", { className: "sheet letter" }, el("div", { className: "typed" }, el("p", {}, first), rest.map((part) => {
      const lines = part.split("\n");
      const list = lines.filter((l) => l.startsWith("- "));
      return [el("p", { className: part.startsWith("Subject:") ? "subject" : "" }, lines.filter((l) => !l.startsWith("- ")).join(" ")), list.length ? el("ul", {}, list.map((l) => el("li", {}, l.slice(2)))) : ""];
    }).flat()), mark, copy);
    if (stamp) {
      gsap.fromTo(mark, { scale: 2.8, opacity: 0, rotation: 4 }, { scale: 1, opacity: 1, rotation: -9, duration: 0.32, delay: 0.7, ease: "power4.in" });
    }
  } else {
    left = el("article", { className: "sheet" }, el("h2", {}, "Turned down"), el("p", {}, alarm.why ? `Reason: ${alarm.why}` : "No reason was given."), el("p", {}, "The district remembers this too. It takes a third hospital to call a doctor about this medicine again."));
  }
  const bottles = alarm.shops.reduce((sum, s) => sum + s.packs, 0);
  return [left, el("div", { className: "side" },
    alarm.shops.length ? el("article", { className: "sheet register" }, el("h3", {}, `${bottles} bottles of ${what} went to these shops`),
      el("table", {}, el("thead", {}, el("tr", {}, ["Shop", "Area", "Bottles"].map((t) => el("th", { scope: "col" }, t)))),
        el("tbody", {}, alarm.shops.map((s) => el("tr", {}, el("td", {}, s.shop), el("td", {}, s.area), el("td", {}, s.packs)))))) : "",
    helps ? el("article", { className: "sheet guide" }, el("h3", {}, "What helps, from the shared guide"), el("p", {}, upper(helps)), source ? el("a", { href: source, target: "_blank", rel: "noopener" }, "WHO alert, 13 October 2025") : "") : "")];
}

// A hospital's own desk -------------------------------------------------------------------

/** The typed words that were not kept, so the page can cross them out. */
export function crossed(typed, kept) {
  const [a, b] = [typed.split(/(\s+)/).filter((w) => w.trim()), kept.split(/\s+/)];
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  const parts = [];
  for (let i = 0, j = 0; i < a.length; i += 1) {
    const stays = j < b.length && a[i] === b[j] && best[i][j] === best[i + 1][j + 1] + 1;
    if (!stays && j < b.length && best[i][j] === best[i][j + 1] && best[i][j] !== best[i + 1][j]) {
      j += 1;
      i -= 1;
      continue;
    }
    j += stays ? 1 : 0;
    const last = parts.at(-1);
    if (last && last.out === !stays) {
      last.text += ` ${a[i]}`;
    } else {
      parts.push({ out: !stays, text: a[i] });
    }
  }
  return parts;
}

/** Crossed-out words are not hidden in the page: only a black stroke of the same length is left. */
const stroke = (word) => el("s", {}, "\u00a0".repeat(word.length));
export const inked = (parts) => parts.flatMap(({ out, text }) => (out ? [...text.split(" ").flatMap((word) => [stroke(word), " "])] : [text, " "]));

/** The note of day 4, as it lies in its own hospital: what was crossed out, and what was read. */
export const sample = () => [stroke("Name: xxxx"), " ", stroke("xxxxx"), " ", el("mark", {}, "4y"), " F, ", stroke("ph 00000"), " ", stroke("00000"), " Fever 3 days ago, now vomiting. ", el("mark", {}, "Nil urine output"),
  " since yesterday morning, puffy face. Mother gave ", el("mark", {}, "zukovinn"), " syrup, batch ", el("mark", {}, "ZK-207"), ", from local shop."];

let example = 0;

export function hospitalDesk(view, send, typed, still) {
  const paper = paperOf(view, view.viewer);
  const text = el("textarea", { id: "note", rows: 5, maxLength: 2000, required: true, placeholder: "4y F, no urine since last night, swelling of face. Zukovin syrup, batch ZK 207" });
  const mine = view.cases.filter((c) => c.mine).slice(-5).reverse();
  const newest = typed && mine.find((c) => typed.id === c.id);
  const marks = newest ? inked(crossed(typed.text, newest.note)) : [];
  if (marks.length && !still) {
    gsap.fromTo(marks.filter((m) => m.tagName === "S"), { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.5, stagger: 0.25, delay: 0.3, ease: "power1.inOut" });
  }
  return [
    el("form", { className: "sheet pad", "--paper": paper, onsubmit: (e) => { e.preventDefault(); send(text.value); } },
      el("h2", {}, view.hospitals[view.viewer]), el("label", { htmlFor: "note" }, "Write a doctor's note in English, Hindi or both"), text,
      el("div", { className: "row" }, el("button", { className: "main" }, "Give it to the agents"), el("button", { type: "button", onclick: () => { text.value = EXAMPLES[example % EXAMPLES.length]; example += 1; text.focus(); } }, "Use an example"))),
    el("div", { className: "side" },
      newest ? el("article", { className: "sheet kept", "--paper": paper }, el("h3", {}, "Crossed out before anything was kept"), el("p", { className: "hand" }, marks),
        el("p", {}, newest.serious ? `Only this went to the district: ${newest.sign}, patient ${newest.age}, ${newest.medicine || "medicine not known"}${newest.batch ? `, batch ${newest.batch}` : ""}, day ${newest.day}.` : "Nothing in it needs a second look, so nothing left this hospital.")) : "",
      mine.length ? el("article", { className: "sheet file" }, el("h3", {}, "Notes kept only here"), el("ul", {}, mine.filter((c) => c !== newest).map((c) => el("li", {}, el("b", {}, `Day ${c.day}`), el("span", {}, c.sign ? upper(c.sign) : "Nothing unusual"), el("p", { className: "hand" }, c.note))))) : ""),
  ];
}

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

export function closeUp(view, c, visit) {
  const name = view.hospitals[c.hospital];
  return el("article", { className: "sheet", "--paper": paperOf(view, c.hospital) }, el("form", { method: "dialog" }, el("button", { className: "close", "aria-label": "Close" }, "Close")),
    el("h2", { id: "case-title" }, c.medicine || "Which medicine?"), el("dl", {}, [["Sign", c.sign], ["Batch", c.batch || "not known"], ["Patient", c.age], ["Day", c.day]].map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))),
    c.mine ? [el("h3", {}, "The note, kept only here"), el("p", { className: "hand" }, c.note), el("p", {}, "Name, phone and record number were crossed out before it was kept.")]
      : [el("p", {}, `This is all that left ${name}. The note stays there, and no other hospital's agent can open it.`), el("button", { type: "button", onclick: () => visit(c.hospital) }, `Read the note at ${name}`)]);
}
