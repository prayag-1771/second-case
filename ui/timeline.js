// The district's timeline: a lane for each hospital and a column for each day. A line joins the
// cases that belong together. Both pages draw it.
import { appear, el, many, product, still, svg } from "./dom.js";

const GONE = "turned down";

export class Timeline {
  constructor(box, { open, tracks = true }) {
    Object.assign(this, { box, open, showTracks: tracks, marks: new Map(), joined: new Set() });
    new ResizeObserver(() => this.view && this.arrange()).observe(box);
  }

  lay(view) {
    const days = Array.from({ length: view.lastDay }, (_, i) => el("li", { "--d": i + 1 }, i + 1));
    this.axis = el("ol", {}, days);
    this.lanes = Object.entries(view.hospitals).map(([id, name]) => {
      const lane = { id, kept: el("span"), cells: el("ol", { className: "cells" }) };
      lane.node = el("li", { className: "lane" }, el("div", { className: "who" }, el("b", {}, name), lane.kept), lane.cells);
      return lane;
    });
    this.links = svg("svg", { class: "links", "aria-hidden": "true" });
    this.word = el("p", { className: "link-word", "aria-hidden": "true" });
    this.area = el("ol", { className: "lanes" }, this.lanes.map((l) => l.node));
    this.tracks = el("div", { className: "tracks" });
    this.list = el("ol", { className: "line-list", "aria-label": "Serious cases" });
    this.box.style.setProperty("--days", view.lastDay);
    this.box.replaceChildren(el("div", { className: "axis", "aria-hidden": "true" }, el("span", {}, "Day"), this.axis), el("div", { className: "field" }, this.area, this.links, this.word),
      this.showTracks ? this.tracks : "", this.list,
      el("ul", { className: "key" }, [["visit", "Ordinary visit, nothing sent"], ["case", "Serious sign, signal sent"], ["case unknown", "Medicine missing"], ["case matched", "Matches another case"]].map(([kind, text]) => el("li", {}, el("i", { className: `mark ${kind}`, "aria-hidden": "true" }), text))));
  }

  show(view) {
    if (!this.lanes) {
      this.lay(view);
    }
    const before = this.view;
    this.view = view;
    this.box.style.setProperty("--today", view.day);
    [...this.axis.children].forEach((day, i) => day.classList.toggle("now", i + 1 === view.day));
    const serious = view.cases.filter((c) => c.serious).sort((a, b) => a.day - b.day);
    const matched = new Set(view.alarms.filter((a) => a.state !== GONE).flatMap((a) => a.cases));
    const wanted = new Set();
    const used = {}; // how many marks stand on one day of one lane already
    const place = (key, hospital, day, make) => {
      const spot = `${hospital}-${day}`;
      used[spot] = (used[spot] ?? -1) + 1;
      wanted.add(key);
      let mark = this.marks.get(key);
      if (!mark) {
        mark = make();
        this.marks.set(key, mark);
        this.lanes.find((l) => l.id === hospital).cells.append(mark.node);
        if (before) {
          appear(mark.node, "scale(.4)");
        }
      }
      mark.node.style.setProperty("--d", day);
      mark.node.style.setProperty("--n", used[spot]);
      return mark;
    };
    serious.forEach((c, i) => {
      const mark = place(c.id, c.hospital, c.day, () => {
        const made = { shape: el("i", { className: "mark" }), tag: el("span", { className: "tag" }) };
        made.button = el("button", { type: "button", onclick: () => this.open(c.id) }, made.shape, made.tag);
        made.node = el("li", { className: "case" }, made.button);
        return made;
      });
      mark.case = c;
      mark.node.classList.toggle("unknown", !c.medicine);
      mark.node.classList.toggle("matched", matched.has(c.id));
      mark.shape.textContent = i + 1;
      mark.tag.replaceChildren(el("b", {}, c.medicine ? `${c.medicine}${c.batch ? ` ${c.batch}` : ""}` : "Medicine missing"), el("small", {}, c.sign));
      mark.button.setAttribute("aria-label", `Day ${c.day}, ${view.hospitals[c.hospital]}: ${c.sign}, ${c.medicine ? `after ${product(c)}` : "medicine not known"}${matched.has(c.id) ? ", matches another case" : ""}. Open the record.`);
    });
    const seen = {};
    for (const v of view.visits) {
      const spot = `${v.hospital}-${v.day}`;
      seen[spot] = (seen[spot] ?? 0) + 1;
      place(`${spot}-${seen[spot]}`, v.hospital, v.day, () => ({ node: el("li", { className: "visit", title: `Day ${v.day}: an ordinary visit. Nothing left the hospital.` }) }));
    }
    for (const [key, { node }] of this.marks) {
      if (!wanted.has(key)) {
        node.remove();
        this.marks.delete(key);
      }
    }
    for (const lane of this.lanes) {
      const sent = serious.filter((c) => c.hospital === lane.id).length;
      const kept = sent + view.visits.filter((v) => v.hospital === lane.id).length;
      lane.kept.textContent = `${many(kept, "note")} kept, ${many(sent, "signal")} sent`;
    }
    this.list.replaceChildren(...serious.map((c, i) => el("li", { className: matched.has(c.id) ? "matched" : c.medicine ? "" : "unknown" }, el("button", { type: "button", onclick: () => this.open(c.id) }, el("i", { className: "mark" }, i + 1),
      el("span", {}, el("b", {}, c.medicine ? product(c) : "Medicine missing"), el("small", {}, `Day ${c.day}, ${view.hospitals[c.hospital]}: ${c.sign}`))))));
    if (this.showTracks) {
      this.compare(view);
    }
    this.arrange();
  }

  /** The two ways of looking, on the same days: hospitals together, and each one alone. */
  compare(view) {
    const first = view.alarms[0];
    const days = many(view.day, "day");
    const track = (name, result, hit, className) => el("div", { className: `track ${className}` }, el("p", { className: "who" }, el("b", {}, name), el("span", {}, result)),
      el("div", { className: "cells", "aria-hidden": "true" }, view.day ? el("i", { className: "run", "--d": hit || view.day }) : "", hit ? el("i", { className: "hit", "--d": hit }) : ""));
    this.tracks.replaceChildren(
      track("Hospitals sharing signals", first ? `Doctor called on day ${first.day}` : view.day ? `No match in ${days}` : "Compares every signal", first?.day, first ? "called" : ""),
      track("Each hospital alone", view.aloneDay ? `Noticed on day ${view.aloneDay}` : view.day ? `Nothing noticed in ${days}` : "Sees only its own patients", view.aloneDay, ""));
  }

  arrange() {
    this.lanes.forEach((lane) => this.label(lane));
    this.join();
  }

  /** Put each case's words where they cover nothing: beside its mark, or a little higher or lower. */
  label({ id, cells }) {
    const [width, height] = [cells.clientWidth, cells.clientHeight];
    const all = [...this.marks.values()].filter((m) => m.node.parentNode === cells);
    const middle = (m) => ({ x: ((Number(m.node.style.getPropertyValue("--d")) - 0.5) / this.view.lastDay) * width, y: height / 2 + Number(m.node.style.getPropertyValue("--n")) * 15 });
    const taken = all.map((m) => { const { x, y } = middle(m); const r = m.tag ? 11 : 6; return [x - r, y - r, x + r, y + r]; });
    for (const mark of all.filter((m) => m.tag && m.case.hospital === id)) {
      const { x, y } = middle(mark);
      const right = x + Math.max(18, mark.case.day === this.view.day ? width / this.view.lastDay / 2 + 6 : 0); // clear of the line that marks today
      const spots = (short) => {
        mark.tag.classList.toggle("short", short);
        const [w, h] = [mark.tag.offsetWidth, mark.tag.offsetHeight];
        const beside = [[right, y - h / 2], [x - 15 - w, y - h / 2]];
        const other = [height - h - 2, 2].flatMap((top) => [[right, top], [x - 15 - w, top]]);
        return (short ? [...beside, ...other] : beside).map(([left, top]) => [left, top, left + w, top + h]);
      };
      const free = ([l, t, r, b]) => l >= 0 && r <= width && !taken.some((o) => l < o[2] && r > o[0] && t < o[3] && b > o[1]);
      const spot = spots(false).find(free) || spots(true).find(free);
      mark.tag.classList.toggle("nowhere", !spot);
      if (spot) {
        taken.push(spot);
        mark.tag.style.translate = `${spot[0] - x}px ${spot[1] - y}px`;
      }
    }
  }

  /** Join matching cases, one after the other. The line runs between the lanes, so it covers no words. */
  join() {
    const area = this.area.getBoundingClientRect();
    this.links.setAttribute("viewBox", `0 0 ${area.width} ${area.height}`);
    const lane = (id) => this.lanes.findIndex((l) => l.id === id);
    const at = (id) => {
      const mark = this.marks.get(id);
      const box = mark?.shape.getBoundingClientRect();
      return mark && { x: box.left + box.width / 2 - area.left, y: box.top + box.height / 2 - area.top, half: box.height / 2 + 3, lane: lane(mark.case.hospital) };
    };
    const edge = (i, below) => { const box = this.lanes[i].node.getBoundingClientRect(); return (below ? box.bottom : box.top) - area.top; };
    const lines = [];
    let word = null;
    for (const alarm of this.view.alarms) {
      const ids = alarm.cases.filter((id) => this.marks.has(id)).sort((a, b) => this.marks.get(a).case.day - this.marks.get(b).case.day);
      ids.slice(1).forEach((id, i) => {
        const [a, b] = [at(ids[i]), at(id)];
        const down = b.lane >= a.lane;
        const y = edge(a.lane, down);
        const enter = b.lane > a.lane ? b.y - b.half : b.y + b.half;
        const key = `${ids[i]}-${id}`;
        const line = svg("path", { d: `M${a.x} ${a.y + (down ? a.half : -a.half)}V${y}H${b.x}V${enter}`, pathLength: 1, class: alarm.state === GONE ? "gone" : "" });
        if (!this.joined.has(key) && !still) {
          line.classList.add("new");
        }
        this.joined.add(key);
        lines.push(line);
        if (!word && alarm.state !== GONE) {
          word = { x: b.x + Math.max(18, this.marks.get(id).case.day === this.view.day ? this.lanes[0].cells.clientWidth / this.view.lastDay / 2 + 6 : 0), y: b.lane > a.lane ? edge(b.lane, false) + 2 : edge(b.lane, true) - 20, text: `Same sign${alarm.batch ? ", medicine and batch" : " and medicine"}` };
        }
      });
    }
    this.links.replaceChildren(...lines);
    this.word.hidden = !word;
    if (word) {
      this.word.textContent = word.text;
      this.word.style.translate = `${Math.min(word.x, area.width - this.word.offsetWidth - 4)}px ${word.y}px`;
    }
    if (!this.view.alarms.length) {
      this.joined.clear();
    }
  }
}
