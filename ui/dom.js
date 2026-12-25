// Small helpers for building the page. Text is always set as text, never as HTML.
export const $ = (id) => document.getElementById(id);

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
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ""));
  return node;
}

const PAPERS = ["var(--pink)", "var(--blue)", "var(--yellow)", "var(--white)"];

/** Each hospital writes on paper of its own colour, on both pages. */
export const paperOf = (view, hospital) => PAPERS[Object.keys(view.hospitals).indexOf(hospital) % 4];

/** A number between 0 and 1 that is always the same for the same words. */
export function steady(words) {
  const mixed = [...String(words)].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
  return (mixed % 1000) / 1000;
}
