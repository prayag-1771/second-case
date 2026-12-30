// Small helpers for building the pages. Text is always set as text, never as HTML.
export const $ = (id) => document.getElementById(id);
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const SVG = "http://www.w3.org/2000/svg";
const wanted = (child) => child !== null && child !== undefined && child !== false && child !== "";

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (key.startsWith("--")) {
      node.style.setProperty(key, value);
    } else if (key.startsWith("on")) {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node && !["list", "form", "style"].includes(key)) {
      node[key] = value;
    } else {
      node.setAttribute(key, value === true ? "" : value);
    }
  }
  node.append(...children.flat(3).filter(wanted));
  return node;
}

export function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, value);
  }
  node.append(...children.flat(3).filter(wanted));
  return node;
}

/** Let something new come in quietly. */
export function appear(nodes, from = "translateY(-5px)") {
  if (!still) {
    [nodes].flat().forEach((node, i) => node.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * 30, easing: "ease-out", fill: "backwards" }));
  }
}

// Words and tables that both pages use --------------------------------------------------------

export const upper = (text) => text.replace(/^./, (c) => c.toUpperCase());
export const many = (n, one) => `${n.toLocaleString("en-IN")} ${one}${n === 1 ? "" : "s"}`;
export const product = ({ medicine, batch }) => `${medicine}${batch ? ` batch ${batch}` : ""}`;
/** Turned down by a doctor, or cleared by the laboratory: nobody has to act on it any more. */
export const over = (alarm) => alarm.state === "turned down" || alarm.state === "cleared by the laboratory";
export const status = (kind, text) => el("span", { className: `status ${kind}` }, text);

/** One row of a table. On a phone each cell shows the name of its column, so the row is a list. */
export const row = (heads, values, className) => el("tr", { className }, values.map((value, i) => {
  const cell = value instanceof HTMLTableCellElement ? value : el("td", {}, value);
  cell.dataset.th = heads[i];
  return cell;
}));
export const table = (heads, rows, none = "") => [
  el("thead", {}, el("tr", {}, heads.map((h) => el("th", { scope: "col" }, h)))),
  el("tbody", {}, rows.length ? rows : el("tr", {}, el("td", { className: "none", colSpan: heads.length }, none))),
];
