// The front page: plays 24 days at four hospitals, and shows what the agents and the shared memory
// do with each note. The tool itself is the desk, in desk/. Both show the same patients.
import { api, EMPTY, runsOn, wake } from "./api.js";
import { AGENTS } from "./agents.js";
import { trail } from "./compare.js";
import { $, el, many, product, still, upper } from "./dom.js";
import { evidence, lead, title } from "./evidence.js";
import { Log } from "./log.js";
import { access, packs, uses } from "./memory.js";
import { example, note, reading, signal } from "./privacy.js";
import { Timeline } from "./timeline.js";

const DOCTOR = "district";
const WAITING = "waiting for a doctor";
const settings = new URLSearchParams(location.search);
const pace = Number(settings.get("pace")) || 1; // 0.2 plays five times faster
const skipped = new Set(); // questions the visitor chose not to answer
const refused = new Set(); // closed datapacks the visitor tried to open
let view = null;
let viewer = DOCTOR;
let playing = false;
let busy = false;
let rules = null;
let place = ""; // the hospital looked up on the map, or "" for the whole district
let writing = false; // the visitor writes a patient at that hospital
let read = null; // what the agents read in that note, until it is saved
let news = null; // what came of it, said once
let map = null; // the live model of the district, once it has loaded
let changed = null; // the server's answer about the signal that was changed on the way

const pause = (ms) => new Promise((done) => setTimeout(done, ms * pace));
const at = (path) => `${path}?viewer_name=${encodeURIComponent(viewer)}`;
const openAlarm = () => view.alarms.findLast((a) => a.state === WAITING) || view.alarms.at(-1);
const asking = () => view.cases.find((c) => c.question);
const unknown = () => view.cases.find((c) => c.serious && !c.medicine && !skipped.has(c.id));

/** Do one thing at a time, and say so if it fails. */
async function act(work) {
  if (busy) {
    return;
  }
  busy = true;
  document.body.classList.add("busy");
  try {
    await work();
  } catch (error) {
    playing = false;
    if (error.gone) {
      await restart();
    }
    if (view) {
      words();
    }
    $("subline").textContent = error.message;
  } finally {
    busy = false;
    document.body.classList.remove("busy");
  }
}

// The words and the buttons ---------------------------------------------------------------

const button = (text, work, className = "") => el("button", { type: "button", className, onclick: work }, text);
const begin = button("Play the 24 days", () => start(), "main");
const confirmIt = button("Confirm and write the letter", () => act(() => decide(true, "")), "main");
const toDoctor = button("Go to the district doctor", () => act(() => go(DOCTOR)), "main");
const deskOf = (text) => el("a", { className: "button", href: `/desk/?at=${DOCTOR}&alarm=${openAlarm().id}` }, text);
const answer = el("input", { id: "answer", required: true, autocomplete: "off" });
const ask = el("form", { className: "ask", onsubmit: (e) => { e.preventDefault(); act(reply); } }, el("label", { htmlFor: "answer" }, "What the nurse reads on the bottle"),
  el("div", { className: "row" }, answer, el("button", { className: "main" }, "Tell the agents"), button("Go on without it", () => { const { id } = asking(); act(async () => { skipped.add(id); await go(DOCTOR); }).then(start); }, "plain")));

// A patient the visitor writes on the map. The first notes tell of the same case in other words:
// English, Hindi in Roman letters, Hindi, and a misspelt medicine. The agents have to see that.
const NOTES = {
  civil: "4y F, no urine since last night, face swollen. Took Zukovin syrup, batch ZK 207",
  devli: "3 saal ka baccha, kal raat se peshab band hai. Zukovin syrup di thi, batch ZK-207",
  asha: "4 साल का बच्चा, कल से पेशाब नहीं हुआ। ज़ुकोविन सिरप दिया था, बैच ZK207",
  sanj: "Boy 6y, anuria, creat 3.1. Had zukovinn syrup from a local shop, batch ZK 207",
};
const paper = el("textarea", { id: "paper", rows: 4, maxLength: 2000, minLength: 3, required: true, oninput: () => forget() });
const seen = el("dl", { className: "seen", hidden: true });
const hand = el("button", { className: "main" }, "Let the agents read it");
const write = el("form", { className: "write", onsubmit: (e) => { e.preventDefault(); act(read ? save : readIt); } }, el("label", { htmlFor: "paper" }, "Doctor's note, in English, Hindi or both"), paper, seen,
  el("div", { className: "row" }, hand, button("Cancel", () => { writing = false; words(); })));

/** Open an empty form at one hospital, or at the next one that has not had this patient yet. */
function writeAt(id) {
  stop();
  Object.assign(paper, { value: NOTES[id] });
  forget();
  [place, writing, news] = [id, true, null];
  words();
}

/** The note was changed, so what the agents read in it no longer counts. */
function forget() {
  read = null;
  seen.hidden = true;
  hand.textContent = "Let the agents read it";
}

async function readIt() {
  read = await api("/read", { hospital: place, note: paper.value });
  const sign = view.signs[read.sign];
  const fields = sign ? [["Serious sign", upper(sign)], ["Medicine", read.medicine || "Not named"], ["Batch", read.batch || "Not named"], ["Age", read.age === null ? "Not named" : read.age]] : [["Serious sign", "None, so nothing is sent"]];
  seen.replaceChildren(...fields.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));
  seen.hidden = false;
  hand.textContent = sign ? "Right. Save it and send the signal" : "Right. Save it here";
}

/** Keep the note at its hospital. If it matches another patient, the map shows the alarm. */
async function save() {
  const known = new Set(serious().map((c) => c.id));
  const { sign, medicine, batch, age } = read;
  await api("/notes", { hospital: place, note: paper.value, checked: { sign, medicine, batch, age } });
  viewer = DOCTOR;
  writing = false;
  const data = await api(at("/state"));
  const mine = data.cases.find((c) => c.serious && !known.has(c.id));
  const alarm = mine && data.alarms.find((a) => a.cases.includes(mine.id));
  news = !mine ? { text: "Saved. Nothing serious, so nothing left this hospital.", again: false } : { text: "Saved. The note stays here, and the signal went to the district. There is no similar case yet.", again: true };
  if (alarm || (mine && !mine.medicine)) {
    [place, news] = ["", null];
  }
  await show(data);
}

/** What this moment of the replay means, in words, and what can be done now. */
function scene() {
  const alarm = openAlarm();
  const question = asking();
  const name = (id) => view.hospitals[id];
  const controls = view.nextDay === null ? [button("Play it again", () => act(restart).then(start), "main")] : [];
  if (question) {
    return { state: "ask", title: `${name(question.hospital)}: which medicine was it?`, text: `The note has a serious sign but no medicine: “${question.note}”`, act: [ask] };
  }
  if (alarm?.state === WAITING) {
    const n = alarm.cases.length;
    return { state: "alarm", title: n === 2 ? "Second similar case. A doctor is called" : n < 2 ? "Known pattern. One case calls a doctor" : `${n} similar cases. A doctor is called`,
      text: `${many(n, "patient")} at ${many(alarm.hospitals, "hospital")} ${n === 1 ? "has" : "have"} ${alarm.sign} after ${product(alarm)}. A doctor must check.`, act: viewer === DOCTOR ? [confirmIt, deskOf("Examine it at the desk")] : [toDoctor] };
  }
  const missing = unknown();
  if (missing) {
    return { state: "first", title: "Serious sign, but no medicine in the note", text: `The medicine checker at ${name(missing.hospital)} has asked the nurse.`, act: [button("Go to that hospital", () => act(() => go(missing.hospital)), "main")] };
  }
  if (alarm && view.nextDay === null) {
    const most = Math.max(...Object.keys(view.hospitals).map((h) => view.cases.filter((c) => c.hospital === h && alarm.cases.includes(c.id)).length));
    return { state: "quiet", title: `Sharing signals: day\u00a0${alarm.day}. Each hospital alone: ${view.aloneDay ? `day\u00a0${view.aloneDay}` : "never"}.`,
      text: `${many(alarm.cases.length, "patient")} at ${many(alarm.hospitals, "hospital")} took the same medicine. No hospital saw more than ${most} of them.`, act: [...controls, alarm.letter ? deskOf("Read the letter") : null] };
  }
  if (alarm?.state === "confirmed") {
    const last = view.cases.filter((c) => alarm.cases.includes(c.id)).sort((a, b) => a.day - b.day).at(-1);
    return last && last.day > alarm.day
      ? { state: "quiet", title: "This time one case was enough", text: `The doctor confirmed the pattern on day ${alarm.day}, so the patient at ${name(last.hospital)} was matched at once.`, act: controls }
      : { state: "quiet", title: "Confirmed by the doctor. The letter is ready", text: "Every hospital's agents now know this pattern. The next single case will call a doctor.", act: viewer === DOCTOR ? [button("Play on", () => start(), "main"), deskOf("Read the letter")] : controls };
  }
  if (alarm) {
    return { state: "quiet", title: "Turned down by the doctor", text: `${alarm.why ? `${alarm.why.replace(/[.\s]+$/, "")}. ` : ""}The watcher now waits for a third hospital before it calls again.`, act: controls };
  }
  const seen = serious();
  if (seen.length > 1) {
    return { state: "first", title: "Two serious cases, but not the same", text: `Both patients have ${seen.at(-1).sign}, but they took different medicines. The watcher keeps them apart.`, act: controls };
  }
  if (seen.length) {
    return { state: "first", title: "First serious case. No alarm yet", text: `One patient can have many causes. The district keeps only the signal: ${seen[0].sign} after ${product(seen[0])}.`, act: controls };
  }
  return view.day
    ? { state: "quiet", title: "No serious case yet", text: "The agents read each note, found nothing serious, and sent nothing out.", act: controls }
    : { state: "quiet", title: "No serious case yet", text: "Four hospitals' agents share one memory, but never a patient's note. When a second similar case appears anywhere, a doctor is called.", act: [begin] };
}

/** The serious cases, and those among them that an alarm counts. */
const serious = () => view.cases.filter((c) => c.serious);
const similar = () => new Set(view.alarms.filter((a) => a.state !== "turned down").flatMap((a) => a.cases));

/** The same box for one hospital: what it kept, what it sent, and whether its patient matches. */
function hospital(id) {
  const mine = serious().filter((c) => c.hospital === id);
  const alike = mine.filter((c) => similar().has(c.id));
  const last = alike.at(-1) ?? mine.at(-1);
  const open = mine.find((c) => !c.medicine);
  if (writing) {
    return { state: "quiet", title: "A new patient", text: "Write any note, or keep this one. The agents show what they read before anything is saved.", act: [write], facts: [] };
  }
  const other = Object.keys(view.hospitals).find((h) => h !== id && !serious().some((c) => c.hospital === h));
  const more = news?.again && other ? button(`Write a similar patient at ${view.hospitals[other].split(",")[0]}`, () => writeAt(other), "main") : button("Write a patient here", () => writeAt(id), "main");
  return {
    state: alike.length ? "alarm" : open ? "ask" : last ? "first" : "quiet",
    title: alike.length ? `${many(alike.length, "patient")} in the alarm` : open ? "Serious sign, but no medicine" : last ? "Serious case, no match yet" : "No serious case",
    text: news ? news.text : last ? "The note stayed here. The district got only the signal below." : "The agents read every note here, found nothing serious, and sent nothing out.",
    act: [more, el("a", { className: "button", href: `/desk/?at=${id}` }, "Open this hospital's desk"), button("Whole district", () => look(""))],
    facts: [["Notes kept here", view.visits.filter((v) => v.hospital === id).length + mine.length], ["Signals sent", mine.length], ...(last ? [["Serious sign", upper(last.sign)], ["Medicine", last.medicine ? product(last) : "Not known yet"], ["Seen on", `Day ${last.day}`]] : [])],
  };
}

/** What stands under the words: the pattern the alarm is about, or what may leave a hospital at all. */
function pattern() {
  const alarm = openAlarm();
  return alarm
    ? [["Medicine", product(alarm)], ["Serious sign", upper(alarm.sign)], ["Patients", `${alarm.cases.length} at ${many(alarm.hospitals, "hospital")}`], ["Doctor called on", `Day ${alarm.day}`]]
    : [["Stays in the hospital", "The doctor's note"], ["Goes to the district", "Sign, medicine, batch, age"], ["Decides", "The district doctor"]];
}

/** Look a hospital up, on the map or in the list. */
function look(id) {
  [place, writing, news] = [id, false, null];
  words();
}

/** The numbers over the model, and a mark on the line for each day something serious was seen. */
function readings() {
  const alike = similar();
  $("day").textContent = view.day;
  $("kept").textContent = view.visits.length + serious().length;
  $("sent").textContent = serious().length;
  $("alike").textContent = alike.size;
  $("days").replaceChildren(...Array.from({ length: view.lastDay }, (_, i) => {
    const cases = serious().filter((c) => c.day === i + 1);
    return el("li", { className: [i < view.day ? "gone" : "", cases.length ? "sign" : "", cases.some((c) => alike.has(c.id)) ? "same" : ""].join(" ") });
  }));
}

function words() {
  const story = scene();
  const now = place ? hospital(place) : story;
  $("replay").dataset.state = now.state;
  $("place").value = place;
  $("place-name").textContent = view.hospitals[place] ?? "Whole district";
  map?.mark(place);
  // The next patient waits until the person has decided or answered.
  const waits = ["alarm", "ask"].includes(story.state);
  $("play").disabled = waits;
  $("next").disabled = waits || view.nextDay === null;
  $("again").disabled = !view.day;
  $("play").setAttribute("aria-pressed", playing);
  $("play-words").textContent = playing ? "Pause" : view.nextDay === null ? "Play again" : view.day ? "Play on" : "Play the 24 days";
  readings();
  if ($("headline").textContent !== now.title) {
    $("headline").textContent = now.title;
  }
  $("subline").textContent = now.text;
  $("facts").replaceChildren(...(now.facts ?? pattern()).map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));
  const wanted = now.act.filter(Boolean);
  const box = $("act");
  if (wanted.length !== box.children.length || wanted.some((node, i) => box.children[i] !== node && (box.children[i].textContent !== node.textContent || box.children[i].href !== node.href))) {
    box.replaceChildren(...wanted);
  }
}

// The sections below ----------------------------------------------------------------------

function privacy() {
  const real = Boolean(example(view));
  if (!real) {
    changed = null;
  }
  $("signal").replaceChildren(...signal(view, changed));
  $("tamper").disabled = !real;
  $("tamper").textContent = changed ? "Put the medicine back" : "Change the medicine on the way";
  $("sealed").textContent = changed ? "The seal no longer fits. The watcher ignores this signal and writes that into the trail." : real ? "The hospital signs every signal with its own key." : "You can try this once the replay reaches day 4.";
}

function memory() {
  $("packs").replaceChildren(...packs(view));
  $("uses").replaceChildren(...uses(view));
  if (rules) {
    $("access").replaceChildren(...access(rules, view, refused, (agent, pack) => act(async () => {
      const { refused: no } = await api("/access/try", { agent, pack });
      refused.add(agent + pack);
      $("refusal").textContent = no ? `Refused. The ${AGENTS[agent].toLowerCase()} may not open ${pack}. The attempt stands in the log above.` : "It opened.";
      await show(await api(at("/state")));
    })));
  }
}

function why() {
  const alarm = openAlarm();
  const key = alarm ? `${alarm.id}${alarm.state}${alarm.cases}` : "";
  $("no-steps").hidden = Boolean(alarm);
  if ($("steps").dataset.key !== key) {
    $("steps").dataset.key = key;
    if (alarm) {
      api(`/alarms/${alarm.id}/trail`).then((steps) => $("steps").dataset.key === key && $("steps").replaceChildren(...trail(view, steps)), () => { $("steps").dataset.key = ""; });
    } else {
      $("steps").replaceChildren();
    }
  }
}

/** One case, as the district keeps it. */
function record(c) {
  const hospital = view.hospitals[c.hospital];
  const fields = [["Case", el("code", {}, c.id)], ["Day", c.day], ["Hospital", hospital], ["Serious sign", c.sign], ["Patient", c.age], ["Medicine", c.medicine || "Not known yet"], ["Batch", c.batch || "Not known"], ["Version", c.version], ["Seal", el("code", { className: "hash" }, c.seal)]];
  return [el("form", { method: "dialog" }, el("h2", { id: "record-title" }, "What the district knows about this case"), el("button", {}, "Close")),
    el("dl", {}, fields.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))),
    el("p", {}, `The note itself stays at ${hospital}, and no other hospital's agent can open it. `, el("a", { href: `/desk/?at=${c.hospital}` }, "Read it at that hospital's desk"))];
}

// What can happen -------------------------------------------------------------------------

async function show(data) {
  view = data;
  timeline.show(view);
  log.show(view);
  map?.show(view);
  words();
  why();
  privacy();
  memory();
  $("setup").replaceChildren(...runsOn(view));
}

async function go(where) {
  viewer = where;
  look("");
  await show(await api(at("/state")));
  const question = asking();
  if (question) {
    answer.placeholder = "Name and batch number";
    answer.value = (await api(`/cases/${question.id}/hint`)).text;
  }
}

const admit = async () => { look(""); await show(await api(at("/next"), {})); await visitQuestion(); };
const decide = async (yes, reason) => show(await api(at(`/alarms/${openAlarm().id}/decide`), { yes, why: reason }));

/** When an agent asks for a missing medicine, go to that hospital, so the visitor sees the question. */
async function visitQuestion() {
  const missing = unknown();
  if (missing && viewer !== missing.hospital && openAlarm()?.state !== WAITING) {
    playing = false;
    words();
    await pause(still ? 0 : 1600);
    await go(missing.hospital);
  }
}

async function reply() {
  const id = asking().id;
  await show(await api(at(`/cases/${id}/answer`), { text: answer.value }));
  if (asking()?.id === id) {
    $("subline").textContent = "The agents do not know that medicine. Try the name on the bottle.";
  } else if (openAlarm()?.state === WAITING) {
    await go(DOCTOR);
  }
}

async function restart() {
  viewer = DOCTOR;
  look("");
  skipped.clear();
  refused.clear();
  changed = null;
  $("refusal").textContent = "";
  await show(await api(at("/restart"), {}));
}

function stop() {
  playing = false;
  if (view) {
    words();
  }
}

async function start() {
  if (playing || !view) {
    return;
  }
  playing = true;
  look("");
  while (playing && view.nextDay !== null && !asking() && openAlarm()?.state !== WAITING) {
    const before = serious().length;
    await act(admit);
    if (playing) {
      await pause(serious().length > before ? 3200 : 900);
    }
  }
  playing = false;
  words();
}

// Start -----------------------------------------------------------------------------------

const timeline = new Timeline($("timeline"), { open: (id) => {
  stop();
  $("record").replaceChildren(...record(view.cases.find((c) => c.id === id)));
  $("record").showModal();
} });
const log = new Log($("log"), $("log-sum"), $("log-held"), [...document.querySelectorAll("[data-calls]")]);
$("play").addEventListener("click", () => {
  if (playing) {
    stop();
  } else if (view?.nextDay === null) {
    act(restart).then(start);
  } else {
    start();
  }
});
$("next").addEventListener("click", () => { stop(); act(admit); });
$("again").addEventListener("click", () => { stop(); act(restart); });
document.querySelectorAll("[data-write]").forEach((b) => b.addEventListener("click", () => {
  if (view) {
    writeAt(place || Object.keys(NOTES).find((h) => !serious().some((c) => c.hospital === h)) || "civil");
    $("place-name").scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }
}));
$("place").append(...Object.entries(EMPTY.hospitals).map(([id, name]) => el("option", { value: id }, name)));
$("place").addEventListener("change", () => view && look($("place").value));
$("record").addEventListener("click", (event) => event.target === $("record") && $("record").close());
$("note").replaceChildren(...note());
$("read").replaceChildren(...reading());
$("evidence-title").textContent = title;
$("evidence-lead").textContent = lead;
$("measured").replaceChildren(...evidence());
$("tamper").addEventListener("click", () => act(async () => {
  changed = changed ? null : await api(`/cases/${example(view).id}/seal`);
  privacy();
}));

/** The model is an extra: the timeline tells the same story, so the page works without it. */
async function openMap() {
  const without = () => { map?.dispose(); map = null; $("replay").classList.add("flat"); };
  try {
    const [{ District }] = await Promise.all([import("./district/stage.js"), document.fonts.ready, document.fonts.load("650 40px Inter")]);
    map = new District($("map"), EMPTY.hospitals, { still, onSlow: without, onPick: (id) => view && look(id) });
    map.show(view || EMPTY);
  } catch {
    without();
  }
}
const opened = openMap();

await act(async () => {
  const first = await wake(at("/state"), (text) => {
    timeline.show(EMPTY);
    $("waking").textContent = text;
  });
  $("waking").textContent = "";
  await document.fonts.ready;
  await show(first);
});
if (view) {
  rules = await api("/access");
  memory();
  await opened;
  // The replay starts by itself once, unless the visitor is already doing something.
  const touched = new Promise((done) => ["pointerdown", "keydown"].forEach((kind) => addEventListener(kind, () => done(true), { once: true })));
  if (!still && !view.day && settings.get("play") !== "off" && !(await Promise.race([touched, pause(3200)]))) {
    start();
  }
}
