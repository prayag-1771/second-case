// The front page: plays 24 days at four hospitals, and shows what the agents and the shared memory
// do with each note. The tool itself is the desk, in desk/. Both show the same patients.
import { api, EMPTY, OPENING, runsOn, wake } from "./api.js";
import { AGENTS } from "./agents.js";
import { trail } from "./compare.js";
import { $, el, many, over, product, still } from "./dom.js";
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
let map = null; // the live model of the district, once it has loaded
let changed = null; // the server's answer about the signal that was changed on the way

const pause = (ms) => new Promise((done) => setTimeout(done, ms * pace));
const at = (path) => `${path}?viewer_name=${encodeURIComponent(viewer)}`;
const seen = new Set(); // alarms about another medicine of the maker that the visitor has read about
/** The alarm that waits, or the one with the most patients. */
const openAlarm = () => view.alarms.findLast((a) => a.state === WAITING && !seen.has(a.id)) || [...view.alarms].sort((a, b) => b.cases.length - a.cases.length)[0];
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
const play = button("Play the replay", () => (playing ? stop() : start()), "main");
const next = button("Next patient", () => { stop(); act(admit); });
const again = button("Start again", () => { stop(); act(restart); }, "plain");
const confirmIt = button("Confirm and write the letter", () => act(() => decide(true, "")), "main");
const toDoctor = button("Go to the district doctor", () => act(() => go(DOCTOR)), "main");
const nobody = button("If nobody decides", () => act(admit));
const deskOf = (text) => el("a", { className: "button", href: `/desk/?at=${DOCTOR}&alarm=${openAlarm().id}` }, text);
const answer = el("input", { id: "answer", required: true, autocomplete: "off" });
const ask = el("form", { className: "ask", onsubmit: (e) => { e.preventDefault(); act(reply); } }, el("label", { htmlFor: "answer" }, "What the nurse reads on the bottle"),
  el("div", { className: "row" }, answer, el("button", { className: "main" }, "Tell the agents"), button("Go on without it", () => { const { id } = asking(); act(async () => { skipped.add(id); await go(DOCTOR); }).then(start); }, "plain")));

/** What this moment of the replay means, in words, and what can be done now. */
function scene() {
  const alarm = openAlarm();
  const question = asking();
  const name = (id) => view.hospitals[id];
  const controls = view.nextDay === null ? [button("Play it again", () => act(restart).then(start), "main")] : [play, next, view.day ? again : null];
  if (question) {
    return { state: "ask", title: `${name(question.hospital)}: which medicine was it?`, text: `The note has a serious sign but no medicine: “${question.note}”`, act: [ask] };
  }
  if (alarm?.state === WAITING) {
    const n = alarm.cases.length;
    if (alarm.level === "same maker") {
      return { state: "alarm", title: "Another syrup from the same maker. One case is enough", text: `${alarm.maker} makes ${alarm.medicine} too. The agents learned that from the alarm the doctor confirmed.`,
        act: viewer === DOCTOR ? [confirmIt, deskOf("Examine it at the desk"), button("See the whole replay", () => { seen.add(alarm.id); words(); }, "plain")] : [toDoctor] };
    }
    if (alarm.passed) {
      return { state: "alarm", title: "Nobody has decided, so the alarm moves on by itself", text: `Day ${alarm.passed}: the state doctor is called too, and the shops put ${product(alarm)} aside until a doctor decides.`,
        act: viewer === DOCTOR ? [confirmIt, deskOf("Examine it at the desk")] : [toDoctor] };
    }
    return { state: "alarm", title: n === 2 ? "Second similar case. A doctor is called" : n < 2 ? "Known pattern. One case calls a doctor" : `${n} similar cases. A doctor is called`,
      text: `${many(n, "patient")} at ${many(alarm.hospitals, "hospital")} ${n === 1 ? "has" : "have"} ${alarm.sign} after ${product(alarm)}. A doctor must check.`, act: viewer === DOCTOR ? [confirmIt, deskOf("Examine it at the desk"), view.nextDay === null ? null : nobody] : [toDoctor] };
  }
  const missing = unknown();
  if (missing) {
    return { state: "first", title: "Serious sign, but no medicine in the note", text: `The medicine checker at ${name(missing.hospital)} has asked the nurse.`, act: [button("Go to that hospital", () => act(() => go(missing.hospital)), "main"), next] };
  }
  if (alarm && view.nextDay === null) {
    const most = Math.max(...Object.keys(view.hospitals).map((h) => view.cases.filter((c) => c.hospital === h && alarm.cases.includes(c.id)).length));
    return { state: "quiet", title: `Sharing signals: day\u00a0${alarm.day}. Each hospital alone: ${view.aloneDay ? `day\u00a0${view.aloneDay}` : "never"}.`,
      text: `${many(alarm.cases.length, "patient")} at ${many(alarm.hospitals, "hospital")} took the same medicine. No hospital saw more than ${most} of them.`, act: [...controls, alarm.letter ? deskOf("Read the letter") : null] };
  }
  if (alarm?.state === "confirmed") {
    const last = view.cases.filter((c) => alarm.cases.includes(c.id)).sort((a, b) => a.day - b.day).at(-1);
    return last && last.day > alarm.decided
      ? { state: "quiet", title: "This time one case was enough", text: `The doctor confirmed the pattern on day ${alarm.decided}, so the patient at ${name(last.hospital)} was matched at once.`, act: controls }
      : { state: "quiet", title: "Confirmed by the doctor. The letter is ready", text: "Every hospital's agents now know this pattern. The next single case will call a doctor.", act: viewer === DOCTOR ? [play, deskOf("Read the letter")] : controls };
  }
  if (alarm && over(alarm)) {
    return { state: "quiet", title: "Turned down by the doctor", text: `${alarm.why ? `${alarm.why.replace(/[.\s]+$/, "")}. ` : ""}The watcher now waits for a third hospital before it calls again.`, act: controls };
  }
  const serious = view.cases.filter((c) => c.serious);
  if (serious.length > 1) {
    return { state: "first", title: "Two serious cases, but not the same", text: `Both patients have ${serious.at(-1).sign}, but they took different medicines. The watcher keeps them apart.`, act: controls };
  }
  if (serious.length) {
    return { state: "first", title: "First serious case. No alarm yet", text: `One patient can have many causes. The district keeps only the signal: ${serious[0].sign} after ${product(serious[0])}.`, act: controls };
  }
  return { state: "quiet", title: view.day ? "Ordinary visits so far" : "24 days at four hospitals", text: view.day ? "The agents read each note, found nothing serious, and sent nothing out." : "Watch what the agents do with each doctor's note. Every patient, hospital and medicine here is invented.", act: controls };
}

function words() {
  const now = scene();
  $("replay").dataset.state = now.state;
  play.textContent = playing ? "Pause" : view.day ? "Play on" : "Play the replay";
  $("day").replaceChildren(el("span", {}, "Day "), el("b", {}, view.day), el("span", {}, ` of ${view.lastDay}`));
  if ($("headline").textContent !== now.title) {
    $("headline").textContent = now.title;
  }
  $("subline").textContent = now.text;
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

async function go(place) {
  viewer = place;
  await show(await api(at("/state")));
  const question = asking();
  if (question) {
    answer.placeholder = "Name and batch number";
    answer.value = (await api(`/cases/${question.id}/hint`)).text;
  }
}

const admit = async () => {
  if (!view.memory) {
    $("subline").textContent = OPENING;
  }
  await show(await api(at("/next"), {}));
  await visitQuestion();
};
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
  skipped.clear();
  seen.clear();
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
  words();
  while (playing && view.nextDay !== null && !asking() && openAlarm()?.state !== WAITING) {
    const before = view.cases.filter((c) => c.serious).length;
    await act(admit);
    if (playing) {
      await pause(view.cases.filter((c) => c.serious).length > before ? 3200 : 900);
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
const log = new Log($("log"), $("log-sum"));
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
    const [{ District }] = await Promise.all([import("./district/stage.js"), document.fonts.ready, document.fonts.load('650 40px "Public Sans"')]);
    map = new District($("map"), EMPTY.hospitals, { still, onSlow: without });
    map.show(view || EMPTY);
  } catch {
    without();
  }
}
const opened = openMap();

await act(async () => {
  const first = await wake(at("/state"), (text) => {
    timeline.show(EMPTY);
    $("subline").textContent = text;
  });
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
