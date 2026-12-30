// The desk: the tool itself. A hospital writes notes and answers its agents here, and the
// district's doctor decides the alarms, or the state's doctor when nobody has. The replay at / shows the same patients day by day.
import coded from "../../data/records/coded.json";
import inWords from "../../data/records/in-words.json";
import { api, EMPTY, OPENING, runsOn, wake } from "../api.js";
import { calling, comparison } from "../compare.js";
import { $, el, many, over, product, row, status, table, upper } from "../dom.js";
import { crossed, inked } from "../ink.js";
import { Timeline } from "../timeline.js";
import { families, familySays, followUp, others, progress } from "./reach.js";
import { shop } from "./shop.js";

const DOCTOR = "district";
const STATE = "state"; // the doctor an alarm goes on to when nobody has decided it for a day
const DOCTORS = { [DOCTOR]: "The district doctor", [STATE]: "The state doctor" };
const WAITING = "waiting for a doctor";
const FILL_TO = 8; // the day of the second case
const EXAMPLES = [
  "Name: Rohan Demo, 5y M, ph 99999 00027. Nil urine since last night, swelling of face. Zukovin syrup for cough, batch ZK 207.",
  "Name: Kavita Demo, 32y F, ph 99999 00028. Khansi aur bukhar 2 din se. Febzano diya. Peshab theek.",
  "नाम: इमरान डेमो, बच्चा 6 साल, फोन 99999 00029। उल्टी, कल से पेशाब नहीं हुआ। ज़ुकोविन सिरप, बैच ZK-207।",
];
const asked = new URLSearchParams(location.search);

let view = null;
let seat = asked.get("at") || DOCTOR;
let chosen = asked.get("alarm") || ""; // the alarm that is open at the doctor's desk
let picked = ""; // the signal that was chosen on the timeline
let typed = ""; // the note being checked, as it was typed
let record = ""; // the record from the hospital's software that is being checked, if the note came with one
let busy = false;
let example = 0;
const drafts = {}; // each hospital's note that is not saved yet
const trails = new Map(); // what the auditor read back about an alarm

// Small words ------------------------------------------------------------------------------

const at = (path) => `${path}?viewer_name=${encodeURIComponent(seat)}`;
const name = (hospital) => view.hospitals[hospital];
const byId = (id) => view.cases.find((c) => c.id === id);
const alarmOf = (id) => view.alarms.findLast((a) => a.cases.includes(id));
const patient = (c) => (c.age === "unknown" ? "Age not known" : upper(c.age));
const link = (text, work) => el("button", { type: "button", className: "link", onclick: () => act(work) }, text);
const toDoctor = (alarm) => (DOCTORS[seat] ? "" : link("Go to the district doctor", () => move(DOCTOR, alarm.id)));
const goTo = (words, place) => link(words, () => move(place));
const band = (age) => (age === "" ? "of unknown age" : age < 5 ? "under 5" : age <= 12 ? "5 to 12" : "over 12");

/** The line at the top that says what has just happened, with a way to go there. */
function say(text, go = "") {
  $("news").replaceChildren(text, go ? " " : "", go);
}

/** The first patient of a replay waits for its memory. */
function opening() {
  if (!view.memory) {
    say(OPENING);
  }
}

/** Do one thing at a time, and say so if it fails. */
async function act(work, button, meanwhile) {
  if (busy) {
    return;
  }
  busy = true;
  const label = button?.textContent;
  if (meanwhile) {
    button.textContent = meanwhile;
  }
  document.body.classList.add("busy");
  try {
    await ready;
    await work();
  } catch (error) {
    if (error.gone) {
      show(await api(at("/restart"), {}));
    }
    say(error.message);
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    if (meanwhile && button.textContent === meanwhile) {
      button.textContent = label;
    }
  }
}

// At a hospital ----------------------------------------------------------------------------

function hospital() {
  const mine = view.cases.filter((c) => c.mine);
  const due = view.families.filter((f) => f.due).length;
  $("title").textContent = name(seat);
  $("summary").textContent = `${many(mine.length, "patient")} noted here. ${many(mine.filter((c) => c.serious).length, "signal")} sent to the district.${due ? ` ${due} ${due === 1 ? "family" : "families"} to call.` : ""}`;
  const open = mine.filter((c) => c.question);
  const key = open.map((c) => c.id).join();
  $("questions").hidden = !open.length;
  if ($("asked").dataset.key !== key) { // otherwise leave a half-typed answer alone
    $("asked").dataset.key = key;
    $("asked").replaceChildren(...open.map(question));
  }
  families(view, $("calls"), $("families"), (family, said, number) => act(async () => {
    show(await api(at(`/alarms/${family.alarm}/families/${family.case}`), { said, batch: number }));
    say(`Case ${family.case}: ${familySays(view.families.find((f) => f.alarm === family.alarm && f.case === family.case))[1].replace(/^./, (l) => l.toLowerCase())}`);
  }));
  arrived();
  const held = view.alarms.filter((a) => !over(a)).reverse();
  $("held").replaceChildren(...(held.length ? held.map(hold) : [el("p", {}, "None now. When a doctor confirms an alarm, the medicine is listed here.")]));
  ours();
}

function question(c) {
  const answer = el("input", { id: `answer-${c.id}`, required: true, maxLength: 300, autocomplete: "off", placeholder: "Name on the bottle, and the batch number" });
  const told = el("p", { className: "told", role: "status" });
  const save = async () => {
    show(await api(at(`/cases/${c.id}/answer`), { text: answer.value }));
    if (byId(c.id).question) {
      told.textContent = "The agents do not know that medicine. Check the name on the bottle.";
    } else {
      say(...outcome(c.id));
    }
  };
  const help = async () => {
    const { text } = await api(`/cases/${c.id}/hint`);
    answer.value = text;
    told.textContent = text ? "" : "This patient has no practice answer. Type a name from the medicine list, such as Zukovin.";
    answer.focus();
  };
  return el("form", { onsubmit: (e) => { e.preventDefault(); act(save); } },
    el("p", {}, el("b", {}, c.question)), el("p", { className: "about-case" }, `Day ${c.day}, patient ${c.age === "unknown" ? "of unknown age" : c.age}: “${c.note}”`),
    el("label", { htmlFor: answer.id }, "What the nurse found"), answer, told,
    el("div", { className: "row" }, el("button", { className: "main" }, "Save the answer"), el("button", { type: "button", className: "plain", onclick: () => act(help) }, "Use the practice answer")));
}

function hold(a) {
  const sure = a.state === "confirmed";
  const says = sure ? `Confirmed by ${a.decidedBy.replace("The", "the")}.` : a.passed ? `No doctor has decided since day ${a.day}. Give something else until one does.` : "The district doctor has been called.";
  return el("article", { className: sure ? "hold sure" : "hold" }, el("h3", {}, sure ? `Stop giving ${product(a)}` : a.passed ? `Do not give for now: ${product(a)}` : `Being checked: ${product(a)}`),
    el("p", {}, `${upper(a.sign)} in ${many(a.cases.length, "patient")} at ${many(a.hospitals, "hospital")}. ${says}`), guide(a, "h4"));
}

function ours() {
  const find = $("find-ours").value.trim().toLowerCase();
  const heads = ["Day", "Patient", "Serious sign", "Medicine", "Batch", "Result"];
  const says = (c) => {
    const alarm = alarmOf(c.id);
    const family = view.families.find((f) => f.case === c.id);
    return family ? status(...familySays(family)) : !c.serious ? status("", "Kept here") : !c.medicine ? status("ask", "Signal sent, medicine missing") : !alarm ? status("sent", "Signal sent, no match yet")
      : over(alarm) ? status("", alarm.lab ? "Matched, then the laboratory found it clean" : "Matched, then turned down by the doctor") : status("alarm", alarm.state === WAITING ? "Matches others, a doctor is checking" : "Matches a confirmed alarm");
  };
  const rows = view.cases.filter((c) => c.mine && (!find || `day ${c.day} ${c.sign} ${c.medicine} ${c.batch} ${c.note}`.toLowerCase().includes(find) || c.id.toLowerCase() === find)).sort((a, b) => b.day - a.day)
    .flatMap((c) => [row(heads, [c.day, patient(c), c.sign ? upper(c.sign) : "None", c.medicine || "Not named", c.batch, says(c)]), el("tr", { className: "more" }, el("td"), el("td", { colSpan: 5 }, "Case ", el("code", {}, c.id), ": ", c.note))]);
  $("ours").replaceChildren(...table(heads, rows, find ? "No patient here matches that." : "No patients yet. Write the first note above."));
}

// Records from the hospital's own software --------------------------------------------------

const inbox = () => `${location.origin}/api/inbox/${view.inbox.key}`;

function arrived() {
  const { key, waiting } = view.inbox || { key: "", waiting: [] };
  $("connect").hidden = !key;
  $("address").value = key ? inbox() : "";
  const box = $("arrived");
  const shown = JSON.stringify([key, waiting.map((r) => r.id), record]);
  box.hidden = !waiting.some((r) => r.id !== record);
  if (box.dataset.key === shown) {
    return;
  }
  box.dataset.key = shown;
  const rest = waiting.filter((r) => r.id !== record);
  box.replaceChildren(el("h3", {}, `${many(rest.length, "record")} from your software ${rest.length === 1 ? "waits" : "wait"} for a check`), el("ul", {}, rest.map((r) => {
    const check = el("button", { type: "button", className: "main", onclick: () => act(async () => {
      $("note").value = r.note;
      record = r.id;
      await readNote();
      arrived();
    }, check, "Reading…") }, "Check it");
    return el("li", {}, el("p", {}, r.note), check);
  })));
}

/** Send an invented visit to the hospital's address, the way its software would. */
async function sendPractice() {
  const visit = Object.keys(view.hospitals).indexOf(seat) % 2 ? inWords : coded;
  const reply = await fetch(inbox(), { method: "POST", headers: { "content-type": "application/fhir+json" }, body: JSON.stringify(visit) }).catch(() => null);
  const said = await reply?.json().catch(() => null);
  if (!reply?.ok) {
    throw new Error(said?.issue?.[0]?.diagnostics || "The record did not arrive. Please try again.");
  }
  show(await api(at("/state")));
  say("The record arrived. Check what the agents read in it.");
  $("arrived").querySelector("button").focus();
}

/** While the address is open on the page, look for records that somebody else sends to it. */
let watching = 0;
function watchInbox() {
  clearInterval(watching);
  if ($("connect").open) {
    const until = Date.now() + 5 * 60 * 1000;
    watching = setInterval(async () => {
      if (Date.now() > until || !$("connect").open || !view.inbox) {
        clearInterval(watching);
      } else if (!busy && !document.hidden) {
        const fresh = await api(at("/state")).catch(() => null);
        if (fresh && !busy && fresh.viewer === seat && fresh.inbox?.waiting.length !== view.inbox?.waiting.length) {
          show(fresh);
        }
      }
    }, 5000);
  }
}

// A new patient: read, check, save ---------------------------------------------------------

async function readNote() {
  typed = $("note").value;
  const read = await api("/read", { hospital: seat, note: typed });
  for (const field of ["sign", "medicine", "batch"]) {
    $(field).value = read[field];
  }
  $("age").value = read.age ?? "";
  $("read-by").textContent = `The note reader filled this in${view.model ? ` with ${view.model}` : ""}. Correct anything that is wrong, then save it.`;
  $("stays").replaceChildren(...inked(crossed(typed, read.note)));
  goes();
  $("saved").replaceChildren();
  $("reading").hidden = false;
  $("reading-title").focus();
}

const batch = () => $("batch").value.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Show exactly what would leave the hospital, as the doctor changes it. */
function goes() {
  const sign = view.signs[$("sign").value];
  const parts = sign && [upper(sign), `Patient ${band($("age").value)}`, $("medicine").value || "Medicine not known yet", batch() && `Batch ${batch()}`, `Day ${Math.max(1, view.day)}`];
  $("leaves").replaceChildren(sign ? el("ul", { className: "chips" }, parts.filter(Boolean).map((text) => el("li", {}, text))) : "Nothing. There is no serious sign, so this note stays here.");
  $("save").textContent = sign ? "Save and tell the district" : "Save the note";
}

function putAway() {
  $("reading").hidden = true;
  typed = record = "";
}

/** Do not save. A record that arrived is then removed as well. */
async function discard() {
  const id = record;
  putAway();
  if (id) {
    $("note").value = "";
    show(await api(at(`/arrived/${id}/drop`), {}));
  }
  $("note").focus();
}

async function saveNote() {
  const known = new Set(view.cases.map((c) => c.id));
  const checked = { sign: $("sign").value, medicine: $("medicine").value, batch: batch(), age: $("age").value === "" ? null : Number($("age").value) };
  opening();
  show(await api("/notes", { hospital: seat, note: typed, checked, record }));
  $("note").value = "";
  putAway();
  arrived();
  const [text, go] = outcome(view.cases.find((c) => c.mine && !known.has(c.id)).id);
  $("saved").replaceChildren(el("p", {}, text), go);
}

/** What came of one patient's note, in words, and where to go next. */
function outcome(id) {
  const c = byId(id);
  const alarm = alarmOf(id);
  const saved = `Saved as case ${id}. Write this number in your register.`;
  if (view.families.some((f) => f.case === id)) {
    return [`${saved} This patient was given ${c.medicine}, which is under alarm. Tell the family before they leave.`, ""];
  }
  if (!c.serious) {
    return [`${saved} Nothing unusual, so nothing left this hospital.`, ""];
  }
  if (!c.medicine) {
    return [`${saved} The medicine is missing, so the agents have asked for it.`, ""];
  }
  if (!alarm) {
    return [`${saved} The signal went to the district. There is no similar case yet.`, ""];
  }
  if (alarm.state === "confirmed") {
    return [`${saved} This matches a confirmed alarm: stop giving ${product(alarm)}.`, toDoctor(alarm)];
  }
  return [`${saved} ${alarm.cases.length > 1 ? `${many(alarm.cases.length, "patient")} at ${many(alarm.hospitals, "hospital")} now match` : alarm.level === "same maker" ? "It comes from the same maker as a confirmed medicine, so one case is enough" : "This pattern was confirmed before, so one case is enough"}. The district doctor is called.`, toDoctor(alarm)];
}

// A doctor who decides --------------------------------------------------------------------

function doctor() {
  const waiting = view.alarms.filter((a) => a.state === WAITING);
  const decided = view.alarms.filter((a) => a.state !== WAITING).reverse();
  if (!view.alarms.some((a) => a.id === chosen)) {
    chosen = (waiting[0] || decided[0])?.id || "";
  }
  $("title").textContent = DOCTORS[seat];
  $("summary").textContent = `${waiting.length ? `${many(waiting.length, "alarm")} ${waiting.length === 1 ? "waits" : "wait"} for your decision` : "Nothing waits for your decision"}.${view.cases.length ? ` ${many(view.cases.length, "signal")} from ${many(new Set(view.cases.map((c) => c.hospital)).size, "hospital")}.` : ""}`;
  const list = (title, alarms, none, says) => [el("h2", {}, title), alarms.length ? el("ul", {}, alarms.map((a) => el("li", {}, el("button", { type: "button", "aria-current": a.id === chosen ? "true" : null, onclick: () => { chosen = a.id; render(); $("alarm-title").focus(); } },
    el("b", {}, product(a)), el("span", {}, `${upper(a.sign)}, ${many(a.cases.length, "patient")} at ${many(a.hospitals, "hospital")}`), status(...says(a)))))) : el("p", {}, none)];
  $("queue").replaceChildren(...list("Waiting for you", waiting, "Nothing is waiting.", (a) => ["alarm", `Since day ${a.day}${a.passed ? `, passed on day ${a.passed}` : ""}`]), ...list("Decided", decided, "Nothing yet.", (a) => (a.state === "confirmed" ? progress(a) : ["", upper(a.state)])));
  detail();
  timeline.show(view);
  signals();
}

/** One alarm in full. It is drawn again only when it has changed, so a half-typed reason stays. */
function detail() {
  const box = $("alarm");
  const a = view.alarms.find((x) => x.id === chosen);
  const key = a ? JSON.stringify([seat, a.id, a.state, a.lab, a.passed && a.waited, a.cases, a.reach, a.shops]) : seat;
  if (box.dataset.key === key) {
    return;
  }
  box.dataset.key = key;
  if (!a) {
    box.replaceChildren(...(seat === STATE ? [el("h2", { id: "alarm-title" }, "Nothing was passed on to you"), el("p", {}, "The district doctor decides first. You are called when an alarm has waited for a day and nobody has decided.")] : [el("h2", { id: "alarm-title" }, "No alarm yet"), el("p", {}, "You are called when the same serious sign follows the same medicine at two hospitals. One case alone can have many causes, so it only waits here as a signal.")]));
    return;
  }
  const matched = a.cases.map(byId).filter(Boolean).sort((x, y) => x.day - y.day);
  const why = el("div", { className: "why" }, el("p", {}, "Reading the trail from the shared memory…"));
  box.replaceChildren(
    el("div", { className: a.state === WAITING ? "top waits" : "top" }, el("h2", { id: "alarm-title", tabIndex: -1 }, product(a)),
      el("p", {}, `${upper(a.sign)} in ${many(a.cases.length, "patient")} at ${many(a.hospitals, "hospital")}${matched.length > 1 ? `, from day ${matched[0].day} to day ${matched.at(-1).day}` : ""}.`)),
    a.state === "confirmed" ? followUp(view, a, goTo) : "",
    el("div", { className: "evidence" }, el("h3", {}, "Why you were called"), why, odds(a)),
    el("div", {}, decision(a), a.letter ? letter(a) : ""),
    el("div", {}, guide(a, "h3"), a.state === "confirmed" ? "" : [shops(a), a.state === WAITING ? others(view, a, goTo) : ""]));
  const fill = (steps) => { trails.set(key, steps); why.replaceChildren(...reasons(steps)); };
  if (trails.has(key)) {
    fill(trails.get(key));
  } else {
    api(`/alarms/${a.id}/trail`).then(fill, (error) => why.replaceChildren(el("p", {}, error.message)));
  }
}

function reasons(steps) {
  const step = calling(steps);
  if (!step) {
    return [el("p", {}, "The shared memory holds no steps for this alarm.")];
  }
  const before = steps.filter((s) => s !== step && s.metadata?.day);
  return [el("p", {}, step.reasoning), comparison(view, step.metadata, true),
    el("details", {}, el("summary", {}, "Every step the watcher took"), el("ol", {}, step.plan.map((p) => el("li", {}, p))),
      before.length ? el("ul", { className: "earlier" }, before.map((s) => el("li", {}, el("b", {}, `Day ${s.metadata.day}: `), s.output))) : "")];
}

/** Who took the medicine and stayed well. Two bars and one sentence. */
function odds(a) {
  if (!a.odds) {
    return a.level === "same maker" ? el("p", { className: "maker" }, `${a.maker} also makes a medicine you have confirmed. In past poisonings, several syrups of one maker were contaminated at the same time.`) : "";
  }
  const { took, patients, ill, othersIll, words } = a.odds;
  const [here, there] = [ill / took, othersIll / Math.max(1, patients - took)];
  const bar = (text, n, of, share, className) => el("div", { className: `odds-row ${className}` }, el("span", {}, text), el("i", { "--share": Math.max(0.004, share / Math.max(here, there)) }), el("b", {}, `${n} ill of ${of}`));
  return el("div", { className: "odds" }, el("h4", {}, "Could this be chance?"), bar(`Took ${a.medicine}`, ill, took, here, "with"), bar("Took another medicine", othersIll, patients - took, there, "without"),
    el("p", {}, `${words} All ${Object.keys(view.hospitals).length} hospitals sent only numbers.`));
}

function laboratory(a) {
  if (a.lab === "harmful") {
    return el("section", { className: "decide done" }, el("h3", {}, "The laboratory found a harmful liquid"), el("p", {}, `Entered on day ${a.labDay}. ${a.sisters.length ? `${a.maker} also makes ${a.sisters.join(" and ")}: have it tested too. One patient with the same sign after it now calls you.` : ""}`));
  }
  const enter = async (harmful) => {
    show(await api(at(`/alarms/${a.id}/laboratory`), { harmful }));
    say(harmful ? "Saved. Every hospital's agents know the result now." : `Saved. The alarm is over, the shops can sell ${product(a)} again, and one case is no longer enough to call you.`);
    $("alarm-title").focus();
  };
  return el("section", { className: "decide" }, el("h3", {}, "What did the laboratory find?"), el("p", {}, `Enter the result when it comes.${a.sisters.length ? ` The letter also asks for a test of ${a.sisters.join(" and ")}, from the same maker, ${a.maker}.` : ""}`),
    el("div", { className: "row" }, el("button", { type: "button", onclick: () => act(() => enter(true)) }, "A harmful liquid"), el("button", { type: "button", onclick: () => act(() => enter(false)) }, "Nothing harmful")));
}

function decision(a) {
  const who = a.decidedBy === DOCTORS[seat] ? "You" : a.decidedBy;
  if (a.state === "confirmed") {
    return [el("section", { className: "decide done" }, el("h3", {}, `${who} confirmed this`), el("p", {}, `Every hospital's desk now says to stop giving ${product(a)}. One new case is enough to call you again.`)), laboratory(a)];
  }
  if (a.lab === "clean") {
    return el("section", { className: "decide done" }, el("h3", {}, "The laboratory found nothing harmful"), el("p", {}, `Entered on day ${a.labDay}. The alarm is over and the shops can sell it again. The agents took back what they had learned from it.`));
  }
  if (a.state !== WAITING) {
    return el("section", { className: "decide done" }, el("h3", {}, `${who} turned this down`), el("p", {}, `${a.why ? `Reason: ${a.why.replace(/[.\s]+$/, "")}. ` : ""}${a.passed ? "The shops are told that they can sell it again. " : ""}It takes a third hospital to call you about this medicine again.`));
  }
  const why = el("input", { id: "why", required: true, maxLength: 300, autocomplete: "off", placeholder: "For example: same family, same food" });
  const decide = async (yes) => {
    show(await api(at(`/alarms/${a.id}/decide`), { yes, why: yes ? "" : why.value }));
    say(yes ? `Confirmed. The letter is ready to print, every hospital's desk says to stop ${product(a)}, and the shops are asked to count.` : `Turned down. The agents now wait for a third hospital before they call you about ${a.medicine} again.`);
    $("alarm-title").focus();
  };
  const yes = el("button", { type: "button", className: "main", onclick: () => act(() => decide(true), yes, "Writing the letter…") }, "Confirm and write the letter");
  return el("section", { className: "decide" }, el("h3", {}, "Your decision"), el("p", {}, `Call the hospitals and look at the patients first. ${undecided(a)}`), yes,
    el("form", { onsubmit: (e) => { e.preventDefault(); act(() => decide(false)); } }, el("label", { htmlFor: "why" }, "Or turn it down. What else explains these cases?"), el("div", { className: "row" }, why, el("button", {}, "Turn it down"))));
}

/** What happens, or has happened, while nobody decides. */
const undecided = (a) => (!a.passed ? `If nobody decides by tomorrow, the state doctor is called too${a.shops.length ? ", and the shops put this medicine aside" : ""}.`
  : `This has waited since day ${a.day}. ${seat === STATE ? "The district doctor has not decided, so you were" : "The state doctor was"} called on day ${a.passed}${a.shops.length ? ", and the shops were asked to put it aside. If you turn it down, they can sell it again" : ""}.`);

function letter(a) {
  const copy = el("button", { type: "button", onclick: async () => { await navigator.clipboard.writeText(a.letter); copy.textContent = "Copied"; } }, "Copy the letter");
  const parts = a.letter.trim().split("\n\n").flatMap((part) => {
    const lines = part.split("\n");
    const list = lines.filter((l) => l.startsWith("- "));
    return [el("p", { className: part.startsWith("Subject:") ? "subject" : "" }, lines.filter((l) => !l.startsWith("- ")).join(" ")), list.length ? el("ul", {}, list.map((l) => el("li", {}, l.slice(2)))) : ""];
  });
  return el("section", { className: "letter" }, el("h3", {}, "The letter"), el("div", { className: "paper sheet" }, parts),
    el("div", { className: "row" }, el("button", { type: "button", className: "main", onclick: () => print() }, "Print the letter"), copy));
}

function shops(a) {
  if (!a.shops.length) {
    return "";
  }
  const heads = ["Shop", "Area", "Bottles"];
  return el("section", {}, el("h3", {}, `${a.shops.reduce((sum, s) => sum + s.packs, 0)} bottles went to these shops`), el("table", { className: "shops" }, table(heads, a.shops.map((s) => row(heads, [s.shop, s.area, s.packs])), "")));
}

function guide(a, heading) {
  const text = /What helps:([^\n]*)/.exec(a.guide || "")?.[1].trim();
  const source = /https:\/\/www\.who\.int\/\S+/.exec(a.guide || "")?.[0];
  return text ? el("section", { className: "helps" }, el(heading, {}, "What to do"), el("p", {}, upper(text)), source ? el("a", { href: source, target: "_blank", rel: "noopener" }, "WHO alert, 13 October 2025") : "") : "";
}

function signals() {
  const find = $("find-signals").value.trim().toLowerCase();
  const heads = ["Case", "Day", "Hospital", "Patient", "Serious sign", "Medicine", "Batch", "Result"];
  const says = (c) => {
    const alarm = alarmOf(c.id);
    return !c.medicine ? status("ask", "Medicine missing, the hospital was asked") : alarm ? status(over(alarm) ? "" : "alarm", `Counted in the ${alarm.medicine} alarm`) : status("sent", "No match yet");
  };
  const rows = view.cases.filter((c) => !find || `day ${c.day} ${c.id} ${name(c.hospital)} ${c.sign} ${c.medicine} ${c.batch}`.toLowerCase().includes(find)).sort((a, b) => b.day - a.day)
    .map((c) => row(heads, [el("td", {}, el("code", {}, c.id)), c.day, name(c.hospital), patient(c), upper(c.sign), c.medicine || "Not known", c.batch, says(c)], c.id === picked ? "picked" : ""));
  $("signals").replaceChildren(...table(heads, rows, find ? "No signal matches that." : "No signals yet."));
}

// At a shop --------------------------------------------------------------------------------

function atShop() {
  $("title").textContent = view.shops[seat];
  const [stop, aside] = ["confirmed", WAITING].map((state) => view.alarms.filter((a) => a.state === state).length);
  $("summary").textContent = [stop && `${many(stop, "medicine")} to stop.`, aside && `${many(aside, "medicine")} to put aside.`].filter(Boolean).join(" ");
  shop(view, $("shop"), (a, counted, told) => act(async () => {
    try {
      show(await api(at(`/alarms/${a.id}/bottles`), counted));
      say("Saved. The district doctor sees the new count.");
    } catch (error) {
      told.textContent = error.message;
    }
  }));
}

// What can happen --------------------------------------------------------------------------

function render() {
  $("seat").value = seat;
  $("day").replaceChildren("Day ", el("b", {}, view.day), ` of ${view.lastDay}`);
  $("next").disabled = view.nextDay === null;
  $("next").textContent = view.nextDay === null ? "No more patients" : "Next patient";
  $("restart").hidden = !view.patients;
  $("empty").hidden = Boolean(view.patients);
  $("hospital").hidden = !view.hospitals[seat];
  $("shop").hidden = !view.shops[seat];
  $("doctor").hidden = !DOCTORS[seat];
  (DOCTORS[seat] ? doctor : view.shops[seat] ? atShop : hospital)();
  document.title = `${$("title").textContent} | Second Case`;
  if (view !== EMPTY) {
    $("setup").replaceChildren(`${many(view.calls.total, "call")} to the shared memory so far. `, ...runsOn(view));
  }
  history.replaceState(null, "", `?at=${seat}${DOCTORS[seat] && chosen ? `&alarm=${chosen}` : ""}`);
}

function show(data) {
  view = data;
  render();
}

async function move(to, alarm = "") {
  drafts[seat] = $("note").value;
  seat = to;
  chosen = alarm || chosen;
  show(await api(at("/state")));
  putAway();
  $("note").value = drafts[seat] || "";
  $("saved").replaceChildren();
  say("");
  $("title").focus();
}

/** Say what the next patient of the replay brought, or what a day without a decision did. */
function tell(before) {
  const passed = view.alarms.find((a) => a.passed && a.state === WAITING && !before.alarms.find((b) => b.id === a.id)?.passed);
  if (passed && !view.shops[seat]) { // a shop's own page says it
    say(`Day ${passed.passed}: nobody has decided about ${product(passed)}. The state doctor is called too, and the shops put it aside.`, seat === STATE ? "" : link("Go to the state doctor", () => move(STATE, passed.id)));
    return;
  }
  const c = view.cases.find((x) => x.serious && !before.cases.some((b) => b.id === x.id));
  if (!c) {
    const visit = view.visits.at(-1);
    say(`Day ${view.day}, ${name(visit.hospital)}: an ordinary visit. Its note stays there.`);
    return;
  }
  const where = `Day ${c.day}, ${name(c.hospital)}: ${c.sign}`;
  const alarm = alarmOf(c.id);
  if (!c.medicine) {
    say(`${where}, but the note names no medicine. The agents ask the nurse.`, seat === c.hospital ? "" : link(`Go to ${name(c.hospital)}`, () => move(c.hospital)));
  } else if (!alarm) {
    say(`${where} after ${product(c)}. The signal went to the district. No match yet.`);
  } else {
    say(`${where} after ${product(c)}. ${alarm.cases.length > 1 ? `${many(alarm.cases.length, "patient")} at ${many(alarm.hospitals, "hospital")} match now` : "One case is enough this time"}.${alarm.state === WAITING ? " The district doctor is called." : ""}`, toDoctor(alarm));
  }
}

async function nextPatient() {
  const before = view;
  opening();
  const data = await api(at("/next"), {});
  // a new alarm opens by itself, but never over one the doctor is still deciding
  const fresh = data.alarms.find((a) => a.state === WAITING && !before.alarms.some((b) => b.id === a.id));
  if (fresh && data.alarms.find((a) => a.id === chosen)?.state !== WAITING) {
    chosen = fresh.id;
  }
  show(data);
  tell(before);
}

/** Play the first days in one go, the invented nurse's answer included. */
async function fill() {
  opening();
  while (view.nextDay !== null && view.nextDay <= FILL_TO) {
    $("fill").textContent = `Day ${view.nextDay} of ${FILL_TO}…`;
    const data = await api(at("/next"), {});
    const open = data.cases.find((c) => c.serious && !c.medicine);
    if (open) {
      const { text } = await api(`/cases/${open.id}/hint`);
      await api(`/cases/${open.id}/answer?viewer_name=${open.hospital}`, { text });
    }
    view = data;
  }
  $("fill").textContent = "Fill in 8 days";
  show(await api(at("/state")));
  const alarm = view.alarms.find((a) => a.state === WAITING);
  say(`${many(view.patients, "patient")} noted.${alarm ? ` ${product(alarm)}: the second case, so a doctor is called.` : ""}`, alarm ? toDoctor(alarm) : "");
}

async function restart() {
  chosen = picked = "";
  trails.clear();
  show(await api(at("/restart"), {}));
  putAway();
  $("saved").replaceChildren();
  say("");
}

// Start ------------------------------------------------------------------------------------

/** The same timeline as on the front page. A mark leads to its line in the table below. */
const timeline = new Timeline($("timeline"), { tracks: false, open: (id) => {
  picked = id;
  $("find-signals").value = "";
  signals();
  $("signals").querySelector(".picked").scrollIntoView({ block: "center" });
} });
$("seat").addEventListener("change", (e) => { const to = e.target.value; act(() => move(to)); });
$("next").addEventListener("click", () => act(nextPatient, $("next"), "Reading the note…"));
$("restart").addEventListener("click", () => act(restart));
$("fill").addEventListener("click", () => act(fill));
$("note-form").addEventListener("submit", (e) => { e.preventDefault(); act(readNote, $("read"), "Reading…"); });
$("note").addEventListener("input", () => { if (typed) { putAway(); arrived(); } });
$("connect").addEventListener("toggle", watchInbox);
$("copy-address").addEventListener("click", () => navigator.clipboard.writeText($("address").value).then(() => { $("copy-address").textContent = "Copied"; setTimeout(() => { $("copy-address").textContent = "Copy"; }, 2000); }, () => $("address").select()));
$("practice-record").addEventListener("click", () => act(sendPractice, $("practice-record"), "Sending…"));
$("example").addEventListener("click", () => { $("note").value = EXAMPLES[example % EXAMPLES.length]; example += 1; putAway(); $("read").focus(); });
$("reading").addEventListener("input", goes);
$("reading").addEventListener("submit", (e) => { e.preventDefault(); act(saveNote); });
$("discard").addEventListener("click", () => act(discard));
$("find-ours").addEventListener("input", ours);
$("find-signals").addEventListener("input", signals);
// The front page may have moved the same replay on in another tab.
document.addEventListener("visibilitychange", () => !document.hidden && view && act(async () => show(await api(at("/state")))));

if (!DOCTORS[seat] && !EMPTY.hospitals[seat] && !EMPTY.shops[seat]) {
  seat = DOCTOR;
}
const seats = (label, places) => el("optgroup", { label }, Object.entries(places).map(([id, words]) => el("option", { value: id }, words)));
$("seat").replaceChildren(...Object.entries(DOCTORS).map(([id, words]) => el("option", { value: id }, words)), seats("Hospitals", EMPTY.hospitals), seats("Medicine shops", EMPTY.shops));
$("seat").value = seat;

/** The first answer of the server. Whatever is pressed before it comes waits for it. */
const ready = wake(at("/state"), (text) => { show(EMPTY); say(text); }).then((first) => {
  $("sign").replaceChildren(el("option", { value: "" }, "None"), ...Object.entries(first.signs).map(([id, words]) => el("option", { value: id }, upper(words))));
  $("medicine").replaceChildren(el("option", { value: "" }, "Not named in the note"), ...first.medicines.map((m) => el("option", { value: m }, m)));
  $("seat").disabled = false;
  show(first);
  say("");
});
ready.catch((error) => say(error.message));
