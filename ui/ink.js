// Who the patient is gets crossed out before a note is kept. This draws what was crossed out.
import { el } from "./dom.js";

/** The typed words that were not kept, so the page can cross them out. */
export function crossed(typed, kept) {
  const [a, b] = [typed.split(/(\s+)/).filter((w) => w.trim()), kept.split(/\s+/)];
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  const parts = [];
  for (let i = 0, j = 0; i < a.length; i += 1) {
    const stays = j < b.length && a[i] === b[j] && best[i][j] === best[i + 1][j + 1] + 1;
    if (!stays && j < b.length && best[i][j] === best[i][j + 1] && best[i][j] !== best[i + 1][j]) {
      j += 1;
      i -= 1;
      continue;
    }
    j += stays ? 1 : 0;
    const last = parts.at(-1);
    if (last && last.out === !stays) {
      last.text += ` ${a[i]}`;
    } else {
      parts.push({ out: !stays, text: a[i] });
    }
  }
  return parts;
}

/** Crossed-out words are not hidden in the page: only a black stroke of the same length is left. */
export const stroke = (word) => el("s", {}, "\u00a0".repeat(word.length));
export const inked = (parts) => parts.flatMap(({ out, text }) => (out ? [...text.split(" ").flatMap((word) => [stroke(word), " "])] : [text, " "]));
