// What we measured. The curve and its table come from research/rules.py, the rest from eval/.
import data from "../data/evidence.json";
import { el, row, svg, table } from "./dom.js";

const { districts, hospitals, rules, sizes } = data;
const [SHARING, ALONE] = [rules.shared2, rules.alone2];
const MOST = SHARING.by.length - 1;
const nth = (n) => `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;

export const title = `Called at the ${nth(SHARING.median)} patient instead of the ${nth(ALONE.median)}`;
export const lead = `We simulated ${districts} districts, each with ${hospitals} hospitals and one bad medicine. The question is always the same: how many patients have fallen ill before a doctor is called about it?`;

/** In how many districts a doctor had been called by the time each patient fell ill. */
function curve(box) {
  const tip = el("p", { className: "tip", hidden: true });
  const draw = () => {
    const [W, H, L, R, T, B] = [box.clientWidth, box.clientHeight, 52, 10, 14, 52];
    if (!W) {
      return;
    }
    const x = (n) => L + (n / MOST) * (W - L - R);
    const y = (share) => T + (1 - share) * (H - T - B);
    const line = ({ by }) => `M${x(0)} ${y(by[0] / districts)}${by.slice(1).map((v, i) => `H${x(i + 1)}V${y(v / districts)}`).join("")}`;
    const words = (text, left, top, className = "", anchor = "start") => svg("text", { x: left, y: top, class: className, "text-anchor": anchor }, text);
    const half = ({ median }, className, side) => [svg("circle", { cx: x(median), cy: y(0.5), r: 5, class: className }), words(W < 480 ? nth(median) : `${nth(median)} patient`, x(median) + side * 11, y(0.5) + (side < 0 ? -9 : 19), `big ${className}`, side < 0 ? "end" : "start")];
    const cross = svg("line", { y1: T, y2: H - B, class: "cross", visibility: "hidden" });
    const picture = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Half of the districts had called a doctor by the ${nth(SHARING.median)} patient when hospitals share signals, and by the ${nth(ALONE.median)} patient when each hospital is alone.` },
      [0, 0.5, 1].map((share) => [svg("line", { x1: L, x2: W - R, y1: y(share), y2: y(share), class: share ? "grid" : "base" }), words(`${share * 100}%`, L - 8, y(share) + 5, "", "end")]),
      [0, 5, 10, 15, 20].map((n) => words(n, x(n), H - B + 21, "", "middle")), words("Patients who had fallen ill", x(MOST / 2), H - 6, "", "middle"),
      svg("path", { d: line(ALONE), class: "alone" }), svg("path", { d: line(SHARING), class: "sharing" }),
      words("Hospitals", x(5) - 14, y(0.88), "sharing", "end"), words("sharing signals", x(5) - 14, y(0.88) + 19, "sharing", "end"), words("Each hospital alone", W < 480 ? W - R : x(11.4), y(ALONE.by[10] / districts) + 25, "alone", W < 480 ? "end" : "start"),
      half(ALONE, "alone", 1), half(SHARING, "sharing", -1), cross);
    picture.addEventListener("pointermove", (event) => {
      const n = Math.max(0, Math.min(MOST, Math.floor(((event.clientX - picture.getBoundingClientRect().left - L) / (W - L - R)) * MOST + 0.001)));
      const middle = Math.min(x(MOST), x(n + 0.5));
      cross.setAttribute("x1", middle);
      cross.setAttribute("x2", middle);
      cross.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.replaceChildren(el("b", {}, `By patient ${n}`), el("span", {}, `Sharing: ${SHARING.by[n]} of ${districts}`), el("span", {}, `Alone: ${ALONE.by[n]} of ${districts}`));
      tip.style.translate = `${middle > W / 2 ? middle - tip.offsetWidth - 12 : middle + 12}px ${T + 4}px`;
    });
    picture.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
    box.replaceChildren(picture, tip);
  };
  new ResizeObserver(draw).observe(box);
  return box;
}

function price() {
  const heads = ["A doctor is called for", "Half by", "Nine in ten by", "False calls a year"];
  const lines = [["Similar cases at two hospitals", rules.shared2, "Sharing signals, as the app does"], ["Similar cases at three hospitals", rules.shared3, "Sharing, after a doctor turned the pattern down"], ["Two similar cases at one hospital", rules.alone2, "Each hospital alone"]];
  return table(heads, lines.map(([name, r, note], i) => row(heads, [el("th", { scope: "row" }, name, el("small", {}, note)), `patient ${r.median}`, `patient ${r.most}`, el("td", { className: "num" }, r.false.toFixed(1))], i ? "" : "ours")));
}

function bySize() {
  const heads = ["Hospitals in the district", "Sharing", "Alone"];
  return table(heads, sizes.map((s) => row(heads, [s.hospitals, `patient ${s.shared2}`, `patient ${s.alone2}`])));
}

const bar = (name, value, share, className) => el("div", { className: `bar ${className}` }, el("span", {}, name), el("b", {}, value), el("i", { "--share": share }));

function reading() {
  const heads = ["Read by", "Signs right", "Emergencies missed", "False signs"];
  return table(heads, [["Rules alone", "11 of 14", 3, 0], ["Model alone", "11 of 14", 0, 3], ["Both, as the app does", "12 of 14", 0, 2]].map((line, i) => row(heads, [el("th", { scope: "row" }, line[0]), ...line.slice(1)], i === 2 ? "ours" : "")));
}

export function evidence() {
  return [
    el("figure", { className: "panel curve" }, el("figcaption", {}, el("h3", {}, "Districts in which a doctor had been called")), curve(el("div", { className: "plot" }))),
    el("div", { className: "panel price" }, el("h3", {}, "What earlier calls cost"), el("table", {}, price()),
      el("p", { className: "soft" }, "Calling at the second hospital means about four false calls a year in a district, and a doctor checks each one. When a doctor turns a pattern down, the agents wait for a third hospital."),
      el("h3", {}, "The larger the district, the more sharing helps"), el("table", {}, bySize())),
    el("div", { className: "panel" }, el("h3", {}, "The watcher reads 30 times less"), bar("With Meko's search", "292 tokens", 292 / 8635, "sharing"), bar("Reading every signal", "8,635 tokens", 1, "alone"),
      el("p", { className: "soft" }, "Per question, on a real Meko server that held 300 signals. All 200 results of 20 questions had the sign and medicine that was asked for. One search took about 0.17 seconds.")),
    el("div", { className: "panel" }, el("h3", {}, "Rules and a small model read notes better together"), el("table", {}, reading()),
      el("p", { className: "soft" }, "14 fresh notes in English and Hindi, read by a free model on a laptop. A false sign at one hospital calls nobody by itself.")),
  ];
}
