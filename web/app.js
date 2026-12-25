// The case board. All text from the server is set as text, never as HTML.
const $ = (id) => document.getElementById(id);
const AGENTS = { note_reader: "Note reader", medicine_checker: "Medicine checker", signal_sharer: "Signal sharer", watcher: "Watcher", auditor: "Auditor" };
let view = null;
let viewer = "district";
let busy = false;
const pinned = new Set(); // cards already on the board, so only new ones drop in
let threads = 0;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "on") {
      node.addEventListener("click", value);
    } else if (key in node && key !== "list") {
      node[key] = value;
    } else {
      node.setAttribute(key, value);
    }
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ""));
  return node;
}

async function api(path, body, method = body === undefined ? "GET" : "POST") {
  const reply = await fetch(`/api${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await reply.json();
  if (!reply.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : "That did not work.");
  }
  return data;
}

const at = (path) => `${path}?viewer_name=${encodeURIComponent(viewer)}`;

async function act(work) {
  if (busy) {
    return;
  }
  busy = true;
  document.body.classList.add("busy");
  try {
    const next = await work();
    if (next?.hospitals) {
      view = next;
    }
    await render();
  } catch (error) {
    $("subline").textContent = error.message;
  } finally {
    busy = false;
    document.body.classList.remove("busy");
  }
}

const openAlarm = () => view.alarms.findLast((a) => a.state === "waiting for a doctor") || view.alarms.at(-1);

function headline() {
  const alarm = openAlarm();
  $("day").textContent = view.day ? `Day ${view.day}` : "Before the first patient";
  document.body.dataset.state = !alarm ? "quiet" : alarm.state === "waiting for a doctor" ? "alarm" : alarm.state === "confirmed" ? "confirmed" : "quiet";
  const first = view.cases.filter((c) => c.serious).length;
  if (alarm?.state === "waiting for a doctor") {
    $("headline").textContent = alarm.cases.length === 2 ? "This is the second case" : `${alarm.cases.length} similar cases`;
    $("subline").textContent = `${alarm.cases.length} patients at ${alarm.hospitals} hospitals have ${alarm.sign} after taking ${alarm.medicine}. A doctor must check.`;
  } else if (alarm?.state === "confirmed") {
    $("headline").textContent = "Confirmed. The letter is ready";
    $("subline").textContent = `Every hospital's agents now know this pattern. The next single case of ${alarm.medicine} will call a doctor.`;
  } else if (alarm) {
    $("headline").textContent = "Turned down by the doctor";
    $("subline").textContent = `${alarm.why ? `${alarm.why}. ` : ""}The watcher will wait for a third hospital before it calls again.`;
  } else {
    const unknown = view.cases.find((c) => c.serious && !c.medicine);
    $("headline").textContent = unknown ? "What did this patient take?" : first ? "One serious case, no match yet" : view.day ? "Nothing unusual" : "Four hospitals, one shared memory";
    $("subline").textContent = unknown ? `${view.hospitals[unknown.hospital]} has a patient with ${unknown.sign}, but the note names no medicine. The agent has asked the nurse.`
      : first ? "One patient can have many causes. The signal is remembered." : view.day ? "Ordinary visits stay inside each hospital." : "Press Next patient to start the replay.";
  }
  $("next").disabled = $("play").disabled = view.nextDay === null;
}

/** Hospitals are rows and days run left to right. Matching cases are joined with red thread. */
function board() {
  const box = $("board");
  const days = Math.max(view.lastDay, view.day);
  const left = (day) => `calc(var(--names) + (100% - var(--names) - 104px) * ${(day - 1) / (days - 1)})`;
  const rows = Object.entries(view.hospitals).map(([id, name]) => {
    const row = el("div", { className: `lane${viewer === id ? " mine" : ""}` }, el("h3", {}, name));
    for (const v of view.visits.filter((x) => x.hospital === id)) {
      const slip = el("i", { className: "slip", title: `Day ${v.day}: an ordinary visit` });
      slip.style.left = left(v.day);
      row.append(slip);
    }
    for (const c of view.cases.filter((x) => x.hospital === id && x.serious)) {
      const card = el("article", { className: `card${c.mine ? " open" : " sealed"}${c.medicine ? "" : " unknown"}${pinned.has(c.id) ? "" : " new"}`, id: `case-${c.id}`, title: c.mine ? c.note : "Only the signal is shared. The note stays in the hospital." },
        el("b", {}, c.medicine || "Medicine?"), el("span", {}, c.batch || c.sign), el("small", {}, `Day ${c.day}`));
      pinned.add(c.id);
      card.style.left = left(c.day);
      row.append(card);
    }
    return row;
  });
  const today = el("div", { className: "today" });
  today.style.left = `calc(${left(Math.max(1, view.day))} + 37px)`;
  const thread = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  thread.setAttribute("class", "thread");
  thread.setAttribute("aria-hidden", "true");
  box.replaceChildren(view.day ? today : "", ...rows, thread);
  drawThread(box, thread);
  const joined = view.alarms.reduce((n, a) => n + a.cases.length, 0);
  thread.classList.toggle("new", joined > threads);
  threads = joined;
}

function drawThread(box, svg) {
  const frame = box.getBoundingClientRect();
  svg.setAttribute("viewBox", `0 0 ${frame.width} ${frame.height}`);
  for (const alarm of view.alarms.filter((a) => a.state !== "turned down")) {
    const pins = alarm.cases.map((id) => $(`case-${id}`)).filter(Boolean).map((card) => {
      const r = card.getBoundingClientRect();
      return { x: r.left - frame.left + r.width / 2, y: r.top - frame.top + 3 };
    }).sort((a, b) => a.x - b.x);
    for (let i = 1; i < pins.length; i += 1) {
      const [a, b] = [pins[i - 1], pins[i]];
      const line = document.createElementNS(svg.namespaceURI, "path");
      const sag = Math.max(a.y, b.y) - 26;
      line.setAttribute("d", `M${a.x} ${a.y}C${a.x + (b.x - a.x) * 0.3} ${Math.min(a.y, sag) - 14} ${a.x + (b.x - a.x) * 0.7} ${Math.min(b.y, sag) - 14} ${b.x} ${b.y}`);
      line.setAttribute("pathLength", "1");
      svg.append(line);
    }
    for (const p of pins) {
      const pin = document.createElementNS(svg.namespaceURI, "circle");
      pin.setAttribute("cx", p.x);
      pin.setAttribute("cy", p.y);
      pin.setAttribute("r", "5");
      svg.append(pin);
    }
  }
}

function compare() {
  const first = view.alarms[0];
  $("compare").replaceChildren(
    el("p", { className: first ? "hit" : "" }, el("strong", {}, "Sharing signals: "), first ? `a doctor is called on day ${first.day}` : view.day ? "nothing to report yet" : "not started"),
    el("p", {}, el("strong", {}, "Each hospital alone: "), view.aloneDay ? `noticed on day ${view.aloneDay}` : view.day ? `nothing noticed in ${view.day} ${view.day === 1 ? "day" : "days"}` : "not started"),
  );
}

function hospitalPanel() {
  const asked = view.cases.filter((c) => c.mine && c.question);
  const parts = asked.map((c) => {
    const input = el("input", { id: `answer-${c.id}`, placeholder: "Name on the bottle, batch number" });
    api(`/cases/${c.id}/hint`).then((h) => { if (h.text && !input.value) { input.value = h.text; } });
    return el("form", { className: "ask", onsubmit: (e) => { e.preventDefault(); act(() => api(at(`/cases/${c.id}/answer`), { text: input.value })); } },
      el("h3", {}, "The medicine is missing"), el("p", { className: "quote" }, c.note), el("label", { htmlFor: input.id }, c.question), input, el("button", { className: "main" }, "Tell the agents"));
  });
  const text = el("textarea", { id: "note", rows: 4, maxLength: 2000, placeholder: "4y F, no urine since last night, swelling of face. Zukovin syrup, batch ZK 207" });
  const mine = view.cases.filter((c) => c.mine).slice(-4).reverse();
  return [
    el("h2", {}, view.hospitals[viewer]), ...parts,
    el("form", { onsubmit: (e) => { e.preventDefault(); act(() => api("/notes", { hospital: viewer, note: text.value })); } },
      el("label", { htmlFor: "note" }, "Add a note in English, Hindi or both"), text, el("button", { className: asked.length ? "" : "main" }, "Read this note")),
    mine.length ? el("h3", {}, "Your last notes, names removed") : "",
    el("ul", { className: "notes" }, ...mine.map((c) => el("li", { className: c.serious ? "serious" : "" }, el("b", {}, `Day ${c.day}: ${c.sign || "nothing unusual"}`), el("p", {}, c.note)))),
  ];
}

function doctorPanel() {
  const alarm = openAlarm();
  if (!alarm) {
    return [el("h2", {}, "The district doctor"), el("p", {}, "No alarm is waiting. You see signals only. Names and notes stay inside each hospital."),
      view.cases.length ? el("p", {}, "A hospital may still be asked for a missing medicine. Switch to it at the top to answer.") : ""];
  }
  const parts = [el("h2", {}, alarm.state === "waiting for a doctor" ? "Your decision" : "The decision")];
  if (alarm.state === "waiting for a doctor") {
    const why = el("input", { id: "why", placeholder: "Reason, if you turn it down" });
    const send = (yes) => () => act(() => api(at(`/alarms/${alarm.id}/decide`), { yes, why: yes ? "" : why.value }));
    parts.push(el("p", {}, "Call the hospitals and look at the patients. Nothing is sent until you decide."),
      el("div", { className: "row" }, el("button", { className: "main", type: "button", on: send(true) }, "Confirm and write the letter")),
      el("div", { className: "row" }, why, el("button", { type: "button", on: send(false) }, "Turn it down")));
  }
  const helps = /What helps:[^\n]*/.exec(alarm.guide || "")?.[0];
  const source = /https:\/\/www\.who\.int\/\S+/.exec(alarm.guide || "")?.[0];
  if (helps) {
    parts.push(el("h3", {}, "From the shared guide"), el("p", {}, helps.replace("What helps: ", "").replace(/^./, (c) => c.toUpperCase()), source ? " " : "", source ? el("a", { href: source, target: "_blank", rel: "noopener" }, "WHO alert, October 2025") : ""));
  }
  parts.push(el("h3", {}, alarm.batch ? `Shops that were sent batch ${alarm.batch}` : `Shops that were sent ${alarm.medicine}`),
    el("ul", { className: "shops" }, ...alarm.shops.map((s) => el("li", {}, el("b", {}, s.shop), ` ${s.area}, ${s.packs} bottles from ${s.wholesaler}`))));
  if (alarm.letter) {
    parts.push(el("h3", {}, "Letter to the Drugs Control Officer"), el("pre", {}, alarm.letter),
      el("div", { className: "row" }, el("button", { type: "button", on: (e) => { navigator.clipboard.writeText(alarm.letter); e.target.textContent = "Copied"; } }, "Copy the letter")));
  }
  return parts;
}

async function trailPanel() {
  const alarm = openAlarm();
  if (!alarm) {
    return [el("h2", {}, "Why did it call?"), el("p", {}, "When an alarm is raised, every step that led to it is shown here: what was searched, what counted, and what was left out.")];
  }
  const names = Object.fromEntries(view.cases.map((c) => [c.id, `${view.hospitals[c.hospital]}, day ${c.day}`]));
  const steps = (await api(`/alarms/${alarm.id}/trail`)).slice().reverse();
  return [el("h2", {}, "Why did it call?"), el("p", {}, "Read back from the shared memory by the auditor. Newest first."),
    el("ol", { className: "trail" }, ...steps.map((s, i) => {
      const m = s.metadata || {};
      return el("li", { className: m.level === "first" ? "calm" : m.level === "decision" ? "decision" : "hot" },
        el("details", { open: i === 0 }, el("summary", {}, s.output), el("p", {}, s.reasoning),
          m.counted?.length ? el("div", {}, el("b", {}, "Counted"), el("ul", {}, ...m.counted.map((c) => el("li", {}, names[c] || `Case ${c}`)))) : "",
          m.left_out?.length ? el("div", {}, el("b", {}, "Left out"), el("ul", {}, ...m.left_out.map((c) => el("li", {}, `${names[c.case] || `Case ${c.case}`}: ${c.why}`)))) : "",
          el("b", {}, "Steps"), el("ul", {}, ...(s.plan || []).map((p) => el("li", {}, p)))));
    }))];
}

async function access() {
  const { packs, agents } = await api("/access");
  const head = el("tr", {}, el("th", {}, "Agent"), ...packs.map((p) => el("th", {}, p.name)));
  const rows = Object.entries(agents).map(([agent, rules]) => el("tr", {}, el("th", {}, AGENTS[agent]), ...packs.map((p) => {
    const own = p.id.startsWith("hospital-") && rules.own;
    const allowed = rules[p.id] || (own ? rules.own : null);
    if (allowed) {
      return el("td", { className: "yes" }, `${allowed.includes("read") ? "Reads" : ""}${allowed.length > 1 ? " and writes" : allowed.includes("write") ? "Writes" : ""}${own ? ", own hospital" : ""}`);
    }
    return el("td", {}, el("button", { type: "button", className: "closed", title: `Try: ${AGENTS[agent]} opens ${p.name}`, on: async () => {
      const { refused } = await api("/access/try", { agent, pack: p.id });
      $("access-note").textContent = refused ? `Refused: ${AGENTS[agent]} may not open "${p.name}". The attempt was recorded.` : "It opened.";
    } }, "Closed"));
  })));
  $("access").replaceChildren(el("thead", {}, head), el("tbody", {}, ...rows));
}

async function render() {
  headline();
  board();
  compare();
  $("left").replaceChildren(...(viewer === "district" ? doctorPanel() : hospitalPanel()).filter(Boolean));
  $("right").replaceChildren(...(await trailPanel()));
  const u = view.usage;
  $("setup").textContent = `Memory: ${view.memory}. Exact counts: ${view.records}. Notes read by: ${view.model ? `${view.model} and rules` : "rules only, no model is set up"}.${u.model ? ` Tokens used to read notes: ${u.model}.` : ""}`;
}

async function playToAlarm() {
  const waiting = () => view.alarms.filter((a) => a.state === "waiting for a doctor").length;
  const before = waiting();
  while (view.nextDay !== null && waiting() <= before) {
    view = await api(at("/next"), {});
    await render();
    const stuck = await askedHospital();
    if (stuck) {
      return stuck;
    }
    await new Promise((r) => setTimeout(r, 450));
  }
  return view;
}

/** When a hospital is asked for a medicine, go there, so the visitor sees the question. */
async function askedHospital() {
  for (const id of Object.keys(view.hospitals)) {
    const theirs = await api(`/state?viewer_name=${id}`);
    if (theirs.cases.some((c) => c.question)) {
      viewer = id;
      $("viewer").value = id;
      return theirs;
    }
  }
  return null;
}

$("viewer").addEventListener("change", (e) => { viewer = e.target.value; act(() => api(at("/state"))); });
$("next").addEventListener("click", () => act(() => api(at("/next"), {})));
$("play").addEventListener("click", () => act(playToAlarm));
$("restart").addEventListener("click", () => act(() => { viewer = "district"; $("viewer").value = viewer; pinned.clear(); threads = 0; return api(at("/restart"), {}); }));
window.addEventListener("resize", () => view && board());

await act(async () => {
  const first = await api(at("/state"));
  $("viewer").replaceChildren(el("option", { value: "district" }, "The district doctor's desk"), ...Object.entries(first.hospitals).map(([id, name]) => el("option", { value: id }, name)));
  return first;
});
await access();
