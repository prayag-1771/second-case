// The note of day 4 and the signal that left the hospital. The seal can be tested on the real one.
import { el, row, table } from "./dom.js";
import { stroke } from "./ink.js";

const read = (letter, text) => el("mark", {}, text, el("sup", {}, letter));

/** The note as it lies in its own hospital: what was removed, and which words were read. */
export const note = () => [stroke("Name: xxxx"), " ", stroke("xxxxx"), " ", read("b", "4y"), " F, ", stroke("ph 00000"), " ", stroke("00000"), " Fever 3 days ago, now vomiting. ", read("a", "Nil urine output"),
  " since yesterday morning, puffy face. Mother gave ", read("c", "zukovinn"), " syrup, batch ", read("d", "ZK-207"), ", from local shop."];

/** How words in a note became the few fields that can be compared. */
export const reading = () => {
  const heads = ["", "In the note", "What the agents read"];
  return table(heads, [["a", "Nil urine output", "almost no urine"], ["b", "4y", "under 5"], ["c", "zukovinn", "Zukovin"], ["d", "ZK-207", "ZK207"]].map(([letter, from, to]) => row(heads, [el("td", {}, el("sup", {}, letter)), from, el("td", {}, el("b", {}, to))])));
};

/** The case itself, once the replay has reached day 4. */
export const example = (view) => view.cases.find((c) => c.hospital === "civil" && c.day === 4 && c.batch === "ZK207" && c.seal);

/** Everything that leaves. `changed` is the server's answer after one field was changed on the way. */
export function signal(view, changed) {
  const c = example(view);
  const wrong = changed && !changed.changed;
  const fields = [["a", "sign", "almost no urine"], ["b", "age_band", "under 5"], ["c", "medicine", changed ? [el("del", {}, "Zukovin"), " ", el("b", {}, changed.changedTo)] : "Zukovin"], ["d", "batch", "ZK207"], ["", "day", "4"], ["", "hospital", "civil"],
    ["", "case", c?.id || "a random code, made on day 4"], ["", "seal", c ? [`${c.seal.slice(0, 20)}…`, " ", el("span", { className: wrong ? "verdict wrong" : "verdict" }, wrong ? "does not match" : "matches")] : "made on day 4, with the hospital's own key"]];
  return fields.map(([letter, name, value]) => el("div", { className: name === "medicine" && changed ? "touched" : "" }, el("dt", {}, el("code", {}, name), letter ? el("sup", {}, letter) : ""), el("dd", {}, value)));
}
