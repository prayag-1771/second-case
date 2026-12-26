// Reaching everyone who was given the medicine: a hospital's calls to families, and what the
// district's doctor sees of them. The doctor gets numbers. Who it is, only the hospital sees.
import { el, many, product, row, status, table } from "../dom.js";

const left = (a) => a.reach.reduce((sum, r) => sum + r.found - r.ill - r.safe, 0) + a.shops.filter((s) => s.out === null).length;

/** What the caller says, in both languages. */
function script(view, family, c, alarm) {
  const { ask } = view.words[alarm.sign];
  const place = view.hospitals[view.viewer];
  const second = family.state === "well";
  return el("details", { open: !family.called || null }, el("summary", {}, "What to say, in English and Hindi"),
    el("p", {}, second ? `This is ${place}. We called on day ${family.called} about ${alarm.medicine}. ${ask.en} If anything is wrong, please come to the hospital now and bring the bottle.`
      : `This is ${place}. You came to us on day ${c.day}, and the patient was taking ${alarm.medicine}. Please stop it now, and keep the bottle. Which batch number is on it? ${ask.en} If anything is wrong, please come to the hospital now and bring the bottle.`),
    el("p", { lang: "hi" }, second ? `${place} से बोल रहे हैं। हमने दिन ${family.called} को ${alarm.medicine} के बारे में फ़ोन किया था। ${ask.hi} कोई भी तकलीफ़ हो तो अभी अस्पताल आइए और बोतल साथ लाइए।`
      : `${place} से बोल रहे हैं। आप दिन ${c.day} को हमारे यहाँ आए थे, और मरीज़ ${alarm.medicine} ले रहा था। यह दवा अभी बंद कर दीजिए, और बोतल संभालकर रखिए। उस पर बैच नंबर क्या लिखा है? ${ask.hi} कोई भी तकलीफ़ हो तो अभी अस्पताल आइए और बोतल साथ लाइए।`));
}

/** One family that waits for a call. `save` sends what they said. */
function toCall(view, family, save) {
  const c = view.cases.find((x) => x.id === family.case);
  const alarm = view.alarms.find((a) => a.id === family.alarm);
  const second = family.state === "well";
  const batch = el("input", { id: `batch-${c.id}`, maxLength: 14, autocomplete: "off", placeholder: alarm.batch ? `The one to stop is ${alarm.batch}` : "As printed on the bottle", value: c.batch });
  const button = (said, text, className) => el("button", { type: "button", className, onclick: () => save(family, said, batch.value) }, text);
  return el("article", { className: "call" },
    el("h3", {}, second ? "Second call: " : "", "Case ", el("code", {}, c.id)),
    el("p", {}, `Day ${c.day}, ${c.age === "unknown" ? "age not known" : `patient ${c.age}`}, given ${product(alarm.medicine === c.medicine ? c : alarm)}: “${c.note}”`),
    family.tries ? el("p", { className: "told" }, `Nobody answered${family.tries > 1 ? `, ${family.tries} times now. Send a health worker to the home.` : ". Try again."}`) : "",
    script(view, family, c, alarm),
    second ? "" : [el("label", { htmlFor: batch.id }, "Batch number the family reads out"), batch],
    el("div", { className: "row" }, button("well", second ? "Still well" : "Well, and has stopped it", "main"), button("ill", "Ill, coming in now"), button("no answer", "No answer")));
}

const SAYS = {
  well: (f) => ["sent", `Well on day ${f.called}. Second call on day ${f.again}.`],
  ill: (f) => ["alarm", `Ill, coming in since day ${f.called}. Write a note when the patient arrives.`],
  safe: (f) => ["done", f.otherBatch ? `Safe, the bottle is from another batch, ${f.otherBatch}.` : `Safe, still well on day ${f.called}.`],
};
export const familySays = (f) => (f.due ? ["ask", f.state === "well" ? "Second call is due" : "Family to call"] : SAYS[f.state](f));

/** The hospital's card. It is drawn again only when something changed, so a half-typed batch stays. */
export function families(view, card, box, save) {
  const due = view.families.filter((f) => f.due);
  const checking = due.some((f) => view.alarms.find((a) => a.id === f.alarm).state !== "confirmed");
  const key = JSON.stringify([view.viewer, view.families, checking]);
  card.hidden = !view.families.length;
  card.classList.toggle("ask", Boolean(due.length));
  if (box.dataset.key === key) {
    return;
  }
  box.dataset.key = key;
  box.replaceChildren(
    due.length ? el("p", {}, `They were given a medicine that ${checking ? "a doctor is checking now" : "must be stopped"}, and were not ill when you saw them. Find the name in your register by the case number.`) : "",
    ...due.map((f) => toCall(view, f, save)),
    view.families.length > due.length ? el("ul", { className: "called" }, view.families.filter((f) => !f.due).map((f) => el("li", {}, el("code", {}, f.case), " ", status(...familySays(f))))) : "");
}

/** How the queue names an alarm's state. */
export const progress = (a) => (a.state === "confirmed" && left(a) ? ["ask", "Confirmed, follow-up open"] : ["done", "Confirmed"]);

/** Before the decision: only how many others there are. */
export function others(view, a, go) {
  const found = a.reach.filter((r) => r.found);
  const all = found.reduce((sum, r) => sum + r.found, 0);
  return el("section", {}, el("h3", {}, all ? `${many(all, "more patient")} ${all === 1 ? "was" : "were"} given it` : "Nobody else was given it"),
    el("p", {}, all ? [found.map((r, i) => [i ? ", " : "", go(view.hospitals[r.hospital], r.hospital)]), ` found this in ${found.length === 1 ? "its" : "their"} old notes and can call now. ${all === 1 ? "The patient was" : "They were"} not ill then.`] : "All hospitals searched their own old notes."));
}

/** After the decision: who is reached and which bottles are still out, until nothing is left. */
export function followUp(view, a, go) {
  const sum = (key) => a.reach.reduce((n, r) => n + r[key], 0);
  const counted = a.shops.filter((s) => s.out !== null).length;
  const out = a.shops.reduce((n, s) => n + (s.out ?? s.packs), 0);
  const figure = (value, text) => el("li", {}, el("b", {}, value), text);
  const place = (id, words, open) => (open ? el("td", {}, go(words, id)) : words);
  const seat = (shop) => Object.keys(view.shops).find((id) => view.shops[id] === shop);
  const homes = ["Hospital", "Found", "Reached", "Ill", "Safe"];
  const bottles = ["Shop", "Sent", "On the shelf", "Brought back", "Still out"];
  return el("section", { className: "follow" }, el("h3", {}, "Until everyone is safe"),
    el("ul", { className: "figures" }, figure(`${sum("reached")} of ${sum("found")}`, sum("found") === 1 ? "family reached" : "families reached"), figure(`${counted} of ${a.shops.length}`, "shops have counted"), figure(`${counted < a.shops.length ? "Up to " : ""}${out}`, "bottles still out")),
    el("div", {}, el("h4", {}, "Families the hospitals found in their old notes"),
      el("table", { className: "numbers" }, table(homes, a.reach.map((r) => row(homes, [place(r.hospital, view.hospitals[r.hospital], r.found > r.ill + r.safe), r.found, r.reached, r.ill, r.safe]))))),
    a.shops.length ? el("div", {}, el("h4", {}, "Bottles, as the shops count them"),
      el("table", { className: "numbers" }, table(bottles, a.shops.map((s) => row(bottles, [place(seat(s.shop), s.shop, s.out === null), s.packs, ...(s.out === null ? [el("td", { colSpan: 3 }, "Not counted yet")] : [s.shelf, s.back, s.out])]))))) : "");
}
