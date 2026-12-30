// A shop's page: which medicine to take off the shelf, how many bottles are still with customers,
// and a notice for the counter. While no doctor has decided, it only says to put the medicine aside.
import { counts } from "../../data/district.json";
import qrcode from "qrcode-generator";
import { el, many, over, product, svg } from "../dom.js";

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

const address = (view, a) => `${location.origin}/check/?m=${encodeURIComponent(a.medicine)}${a.batch ? `&b=${a.batch}` : ""}&r=${view.check}`;

/** A square code that opens the family's page about this bottle on any phone. */
function code(url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const dark = Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)]).filter(([x, y]) => qr.isDark(y, x));
  return svg("svg", { viewBox: `-2 -2 ${n + 4} ${n + 4}`, class: "code", role: "img", "aria-label": "A code to scan with a phone" }, svg("rect", { x: -2, y: -2, width: n + 4, height: n + 4, fill: "#fff" }), svg("path", { d: dark.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join(""), fill: "#17231e" }));
}

function notice(view, a) {
  const { warn } = view.words[a.sign];
  return el("section", { className: "card letter" }, el("h2", {}, "A notice for your counter"),
    el("div", { className: "paper sheet" },
      el("p", { className: "subject" }, `Bring back ${product(a)}`),
      el("p", {}, `Do not give this medicine to anyone. Bring the bottle back to this shop, even if it is open or half empty. If somebody who took it ${warn.en}, go to a hospital now and take the bottle along.`),
      el("p", { className: "subject", lang: "hi" }, `${a.medicine}${a.batch ? `, बैच ${a.batch}` : ""} वापस लाइए`),
      el("p", { lang: "hi" }, `यह दवा किसी को मत दीजिए। बोतल इसी दुकान पर लौटा दीजिए, चाहे खुली हो या आधी बची हो। जिसने यह दवा ली है, ${warn.hi}, तो अभी अस्पताल जाइए और बोतल साथ ले जाइए।`),
      el("div", { className: "scan" }, el("a", { href: address(view, a), "aria-label": "Open the family's page" }, code(address(view, a))), el("p", {}, "Scan to ask about your own bottle.", el("br"), el("span", { lang: "hi" }, "अपनी बोतल के बारे में जानने के लिए स्कैन करें।")))),
    el("div", { className: "row" }, el("button", { type: "button", className: "main", onclick: () => print() }, "Print the notice")));
}

const had = (a) => `${a.hospitals > 1 ? `Patients at ${a.hospitals} hospitals` : "Patients"} had ${a.sign} after taking it`;

const toStop = (view, a, save) => el("div", { className: "stop" },
  el("section", { className: "card" }, el("h2", {}, `Stop selling ${product(a)}`), el("p", {}, `${had(a)}, and ${a.decidedBy.replace("The", "the")} confirmed the alarm. Take it off the shelf and keep it apart.`), a.shops.map((sent) => count(view, a, sent, save))),
  notice(view, a));

/** Nobody has decided for a day, or a doctor has since found that the medicine is not the cause. */
const aside = (a) => el("section", { className: over(a) ? "card" : "card ask" }, over(a)
  ? [el("h2", {}, `You can sell ${product(a)} again`), el("p", {}, a.lab ? `The laboratory tested the bottles and found nothing harmful. The result came on day ${a.labDay}.` : `${a.decidedBy} checked the patients on day ${a.decided}, and the medicine is not the likely cause.`)]
  : [el("h2", {}, `Put ${product(a)} aside for now`), el("p", {}, `${had(a)}. No doctor has decided since day ${a.day}, so please keep it off the shelf until one does. You were sent ${many(a.shops.reduce((sum, s) => sum + s.packs, 0), "bottle")}. This page will say when you can sell it again.`)]);

/** Drawn again only when something changed, so half-typed numbers stay. */
export function shop(view, box, save) {
  const key = JSON.stringify([view.viewer, view.alarms.map((a) => ({ ...a, waited: 0 }))]);
  if (box.dataset.key === key) {
    return;
  }
  box.dataset.key = key;
  box.replaceChildren(...(view.alarms.length ? view.alarms.map((a) => (a.state === "confirmed" ? toStop(view, a, save) : aside(a)))
    : [el("section", { className: "card" }, el("h2", {}, "Nothing to stop now"), el("p", {}, "When there is an alarm about a medicine you were sent, it is shown here."))]));
}
