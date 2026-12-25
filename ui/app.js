// The board page: plays the replay, and changes the words and the board with it. The tool itself is
// the desk, in desk/. Both show the same replay.
import { gsap } from "gsap";
import { api, EMPTY, wake } from "./api.js";
import { Board } from "./board.js";
import { Calendar } from "./calendar.js";
import { $, el } from "./dom.js";
import { openBottle } from "./label.js";
import { AGENTS, closeUp, lockers, proof, sample, trail } from "./papers.js";

const DOCTOR = "district";
const WAITING = "waiting for a doctor";
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const settings = new URLSearchParams(location.search);
const pace = Number(settings.get("pace")) || 1; // 0.2 plays five times faster
const skipped = new Set(); // questions the visitor chose not to answer
let view = null;
let viewer = DOCTOR;
let playing = false;
let busy = false;
let calls = 0;
let bottle = null;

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
    words();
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
const deskOf = (text, className) => el("a", { className, href: `/desk/?at=${DOCTOR}&alarm=${openAlarm().id}` }, text);
const answer = el("input", { id: "answer", required: true, autocomplete: "off" });
const ask = el("form", { className: "ask", onsubmit: (e) => { e.preventDefault(); act(reply); } }, el("label", { htmlFor: "answer" }, "The nurse asks for the bottle and reads it out"),
  answer,
  el("div", { className: "row" }, el("button", { className: "main" }, "Tell the agents"), button("Go on without it", () => { const { id } = asking(); act(async () => { skipped.add(id); await go(DOCTOR); }).then(start); }, "plain")));

function scene() {
  const alarm = openAlarm();
  const question = asking();
  const name = (id) => view.hospitals[id];
  const controls = view.nextDay === null ? [button("Play it again", () => act(async () => { await restart(); start(); }), "main")] : [play, next, view.day ? again : null];
  if (question) {
    return { state: "ask", title: "Which medicine was it?", text: `“${question.note}”`, hand: true, act: [ask] };
  }
  if (alarm?.state === WAITING) {
    const n = alarm.cases.length;
    return { state: "alarm", title: n === 2 ? "This is the second case" : n < 2 ? "One case is enough this time" : `${n} similar cases now`,
      text: `${n} ${n === 1 ? "patient has" : "patients"}${n === 1 ? "" : ` at ${alarm.hospitals} hospitals have`} ${alarm.sign} after ${alarm.medicine}. A doctor must check.`, act: viewer === DOCTOR ? [confirmIt, deskOf("See the evidence", "link")] : [toDoctor] };
  }
  const missing = unknown();
  if (missing) {
    return { state: "first", title: "One note names no medicine", text: `The agent at ${name(missing.hospital)} has asked the nurse.`, act: [button(`Go to ${name(missing.hospital)}`, () => act(() => go(missing.hospital)), "main"), next] };
  }
  if (alarm && view.nextDay === null) {
    const most = Math.max(...Object.keys(view.hospitals).map((h) => view.cases.filter((c) => c.hospital === h && alarm.cases.includes(c.id)).length));
    return { state: "quiet", title: `Together: day\u00a0${alarm.day}. ${view.aloneDay ? `Alone: day\u00a0${view.aloneDay}` : "Alone:\u00a0never"}.`,
      text: `${alarm.cases.length} patients at ${alarm.hospitals} hospitals. No hospital saw more than ${most}, so none of them could notice by itself.`, act: [...controls, alarm.letter ? deskOf("Read the letter", "link") : null] };
  }
  if (alarm?.state === "confirmed") {
    const last = view.cases.filter((c) => alarm.cases.includes(c.id)).sort((a, b) => a.day - b.day).at(-1);
    return last && last.day > alarm.day
      ? { state: "quiet", title: "Now one case is enough", text: `The agents learned this pattern on day ${alarm.day}. ${name(last.hospital)}'s patient called a doctor at once.`, act: controls }
      : { state: "quiet", title: "Confirmed. The letter is ready", text: `Every hospital's agents now know this pattern. The next single case of ${alarm.medicine} will call a doctor.`, act: viewer === DOCTOR ? [play, deskOf("Read the letter", "link")] : controls };
  }
  if (alarm) {
    return { state: "quiet", title: "Turned down by the doctor", text: `${alarm.why ? `${alarm.why.replace(/[.\s]+$/, "")}. ` : ""}The watcher now waits for a third hospital before it calls again.`, act: controls };
  }
  const serious = view.cases.filter((c) => c.serious);
  if (serious.length > 1) {
    return { state: "first", title: "Serious, but not the same", text: `Both patients have ${serious.at(-1).sign}, but they took different medicines. The watcher leaves them apart.`, act: controls };
  }
  if (serious.length) {
    return { state: "first", title: "One serious case, no match yet", text: `One patient can have many causes. The district remembers only the signal: ${serious[0].sign}, ${serious[0].medicine}.`, act: controls };
  }
  return { state: "quiet", title: "The first case is a mystery. The second should be an alarm.", text: "Four hospitals share one memory. Watch their agents catch a bad cough syrup at the second sick child.", act: controls };
}

function words() {
  const now = scene();
  const wall = $("wall");
  const rang = now.state === "alarm" && wall.dataset.state !== "alarm";
  wall.dataset.state = now.state;
  play.textContent = playing ? "Pause" : view.day ? "Play on" : "Play the replay";
  if ($("headline").textContent !== now.title) {
    $("headline").textContent = now.title;
    $("headline").classList.toggle("long", now.title.length > 40 || now.state === "ask");
    if (!still) {
      gsap.fromTo("#headline, #subline", { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.42, stagger: 0.07, ease: "power2.out" });
    }
  }
  $("subline").textContent = now.text;
  $("subline").classList.toggle("hand", Boolean(now.hand));
  const wanted = now.act.filter(Boolean);
  const box = $("act");
  if (wanted.length !== box.children.length || wanted.some((node, i) => box.children[i] !== node && (box.children[i].textContent !== node.textContent || box.children[i].href !== node.href))) {
    box.replaceChildren(...wanted);
  }
  return rang;
}

const TOOLS = { memory_add: "remembered in", context_search: "searched", knowledgebase_search: "looked up the guide in", conversation_create: "opened a thread in", conversation_add_message: "wrote its reasons in", conversation_get: "read the trail in", file_upload: "filed the guide in", artifact_put: "filed the letter in", memory_promote: "shared a lesson with", track_token_usage: "counted tokens in" };

function log() {
  const { total, last } = view.calls;
  const place = (pack) => (pack === "district-signals" ? "the district" : view.hospitals[pack.replace("hospital-", "")]);
  $("calls-sum").replaceChildren(el("b", {}, total.toLocaleString("en-IN")), ` ${total === 1 ? "call" : "calls"} to ${view.memory}`);
  const fresh = Math.min(last.length, total < calls ? last.length : total - calls);
  const lines = last.map((c) => el("li", {}, el("b", {}, AGENTS[c.agent] || c.agent), ` ${TOOLS[c.tool] || "used"} ${place(c.pack)} `, el("code", {}, c.tool), ` ${c.ms} ms`)).reverse();
  if (total !== calls) {
    $("calls").replaceChildren(...lines);
    if (!still && fresh) {
      gsap.from(lines.slice(0, fresh), { opacity: 0, x: -24, duration: 0.35, stagger: 0.05, ease: "power2.out" });
    }
  }
  calls = total;
}

async function render() {
  const alarm = openAlarm();
  board.show(view);
  calendar.show(view.day);
  const rang = words();
  bottle?.show(alarm ? { medicine: alarm.medicine, batch: alarm.batch, hold: alarm.state === "confirmed" } : {});
  if (rang) {
    bottle?.glow(true);
  }
  log();
  $("trail").hidden = !alarm;
  const key = alarm ? `${alarm.id}${alarm.state}${alarm.cases}` : "";
  if (alarm && $("steps").dataset.key !== key) {
    $("steps").dataset.key = key;
    api(`/alarms/${alarm.id}/trail`).then((steps) => $("steps").replaceChildren(...trail(view, steps)));
  }
  $("setup").textContent = `Memory: ${view.memory}. Exact counts: ${view.records}. Notes read by ${view.model ? `${view.model} and rules` : "rules, no model is set up"}.`;
}

// What can happen -------------------------------------------------------------------------

async function show(data) {
  view = data;
  await render();
}

async function go(place) {
  viewer = place;
  await show(await api(at("/state")));
  const question = asking();
  if (question) {
    answer.value = "";
    answer.placeholder = "Name on the bottle, batch number";
    answer.value = (await api(`/cases/${question.id}/hint`)).text;
  }
}

const admit = async () => { await show(await api(at("/next"), {})); await visitQuestion(); };
const decide = async (yes, why) => show(await api(at(`/alarms/${openAlarm().id}/decide`), { yes, why }));

/** When an agent asks for a missing medicine, go to that hospital, so the visitor sees the question. */
async function visitQuestion() {
  const missing = unknown();
  if (missing && viewer !== missing.hospital && openAlarm()?.state !== WAITING) {
    playing = false;
    words();
    await pause(still ? 0 : 1500);
    await go(missing.hospital);
  }
}

async function reply() {
  const id = asking().id;
  await show(await api(at(`/cases/${id}/answer`), { text: answer.value }));
  if (asking()?.id === id) {
    $("subline").textContent = "The agents do not know that medicine. Try the name on the bottle.";
  } else if (openAlarm()?.state === WAITING) {
    await pause(still ? 0 : 1900);
    await go(DOCTOR);
  }
}

async function restart() {
  viewer = DOCTOR;
  skipped.clear();
  $("steps").dataset.key = "";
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
      await pause(view.cases.filter((c) => c.serious).length > before ? 3000 : 800);
    }
  }
  playing = false;
  words();
}

// Start -----------------------------------------------------------------------------------

const board = new Board({ board: $("board"), felt: $("felt"), tracks: $("tracks") }, { still, onOpen: (id) => {
  stop();
  const dialog = $("case");
  dialog.replaceChildren(closeUp(view, view.cases.find((c) => c.id === id)));
  dialog.showModal();
} });
const calendar = new Calendar($("calendar"), { still });
$("case").addEventListener("click", (event) => event.target === $("case") && $("case").close());
$("proof").replaceChildren(...proof());
$("sample").replaceChildren(...sample());
if (!still) {
  // The signal is posted through the slot when the visitor gets there.
  new IntersectionObserver((changes, watcher) => {
    if (changes.some((c) => c.isIntersecting)) {
      watcher.disconnect();
      const down = innerWidth <= 760;
      gsap.from("#signal", { [down ? "y" : "x"]: down ? -230 : -420, duration: 1.5, ease: "power3.out" });
    }
  }, { threshold: 0.45 }).observe($("signal"));
}
openBottle($("bottle"), { still }).then((made) => { bottle = made; if (view) { render(); } });

await act(async () => {
  const first = await wake(at("/state"), (text) => {
    board.show(EMPTY);
    calendar.show(EMPTY.day);
    $("subline").textContent = text;
  });
  await document.fonts.ready;
  await show(first);
});
if (view) {
  $("access").replaceChildren(...lockers(await api("/access"), (agent, pack) => api("/access/try", { agent, pack }), (text) => { $("refusal").textContent = text; }));
  // The replay starts by itself once, unless the visitor is already doing something.
  const touched = new Promise((done) => ["pointerdown", "keydown"].forEach((kind) => addEventListener(kind, () => done(true), { once: true })));
  if (!still && !view.day && settings.get("play") !== "off" && !(await Promise.race([touched, pause(3200)]))) {
    start();
  }
}
