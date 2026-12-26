// A shop's page: which medicine to take off the shelf, how many bottles are still with customers,
// and a notice for the counter.
import { counts } from "../../data/district.json";
import { el, many, product } from "../dom.js";

function count(view, a, sent, save) {
  const [shelf, back] = [["shelf", "On your shelf now", sent.shelf], ["back", "Brought back by customers", sent.back]].map(([key, words, value]) => el("label", {}, words, el("input", { name: key, type: "number", inputMode: "numeric", min: 0, max: sent.packs, required: true, value: value ?? "" })));
  const told = el("p", { className: "told", role: "status" }, sent.out === null ? "" : `${sent.out} of ${many(sent.packs, "bottle")} are still with customers.`);
  const practice = () => {
    const known = counts[view.viewer];
    [shelf, back].forEach((field, i) => { field.lastChild.value = known ? [known.shelf, known.back][i] : 0; });
  };
  return el("form", { onsubmit: (e) => { e.preventDefault(); save(a, { batch: sent.batch, shelf: Number(shelf.lastChild.value), back: Number(back.lastChild.value) }, told); } },
    el("p", {}, `You were sent ${many(sent.packs, "bottle")} of batch ${sent.batch} by ${sent.wholesaler}.`),
    el("div", { className: "fields" }, shelf, back), told,
    el("div", { className: "row" }, el("button", { className: "main" }, sent.out === null ? "Save the count" : "Save the new count"), el("button", { type: "button", className: "plain", onclick: practice }, "Use the practice count")));
}

function notice(view, a) {
  const { warn } = view.words[a.sign];
  return el("section", { className: "card letter" }, el("h2", {}, "A notice for your counter"),
    el("div", { className: "paper sheet" },
      el("p", { className: "subject" }, `Bring back ${product(a)}`),
      el("p", {}, `Do not give this medicine to anyone. Bring the bottle back to this shop, even if it is open or half empty. If somebody who took it ${warn.en}, go to a hospital now and take the bottle along.`),
      el("p", { className: "subject", lang: "hi" }, `${a.medicine}${a.batch ? `, बैच ${a.batch}` : ""} वापस लाइए`),
      el("p", { lang: "hi" }, `यह दवा किसी को मत दीजिए। बोतल इसी दुकान पर लौटा दीजिए, चाहे खुली हो या आधी बची हो। जिसने यह दवा ली है, ${warn.hi}, तो अभी अस्पताल जाइए और बोतल साथ ले जाइए।`)),
    el("div", { className: "row" }, el("button", { type: "button", className: "main", onclick: () => print() }, "Print the notice")));
}

/** Drawn again only when something changed, so half-typed numbers stay. */
export function shop(view, box, save) {
  const key = JSON.stringify([view.viewer, view.alarms]);
  if (box.dataset.key === key) {
    return;
  }
  box.dataset.key = key;
  box.replaceChildren(...(view.alarms.length ? view.alarms.map((a) => el("div", { className: "stop" },
    el("section", { className: "card" }, el("h2", {}, `Stop selling ${product(a)}`), el("p", {}, `${a.hospitals > 1 ? `Patients at ${a.hospitals} hospitals` : "Patients"} had ${a.sign} after taking it, and the district doctor confirmed the alarm. Take it off the shelf and keep it apart.`), a.shops.map((sent) => count(view, a, sent, save))),
    notice(view, a)))
    : [el("section", { className: "card" }, el("h2", {}, "Nothing to stop now"), el("p", {}, "When the district doctor confirms an alarm about a medicine you were sent, it is shown here."))]));
}
