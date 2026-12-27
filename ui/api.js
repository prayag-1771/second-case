// Talking to the server. Both pages share the visitor's replay, which a cookie remembers.
import { hospitals, last_day, shops } from "../data/district.json";
import { el } from "./dom.js";

/** A district without patients, as the server describes it. The pages draw this while the server wakes. */
export const EMPTY = { day: 0, lastDay: last_day, nextDay: 1, hospitals, shops, cases: [], visits: [], alarms: [], families: [], patients: 0 };

export async function api(path, body) {
  const reply = await fetch(`/api${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  const data = await reply?.json().catch(() => null);
  if (!data) { // no answer, or a page from the host instead of ours
    throw Object.assign(new Error("The server did not answer. Please try again in a minute."), { asleep: true });
  }
  if (!reply.ok) {
    throw Object.assign(new Error(typeof data.detail === "string" ? data.detail : "That did not work. Please try again."), { gone: reply.status === 410 });
  }
  return data;
}

/** The first question of a visit. A free server sleeps when nobody visits and needs up to a minute to
    wake, so keep asking, and let the page draw what it can and say why it waits. */
export async function wake(path, slow) {
  const late = setTimeout(() => slow("Waking the server. It sleeps when nobody visits, so this can take a minute."), 1500);
  try {
    for (let tries = 1; ; tries += 1) {
      try {
        return await api(path);
      } catch (error) {
        if (!error.asleep || tries === 25) {
          throw error;
        }
        await new Promise((done) => setTimeout(done, 4000));
      }
    }
  } finally {
    clearTimeout(late);
  }
}

/** Said while the first patient of a replay waits for its memory. */
export const OPENING = "Starting a Meko server for this replay. It takes a few seconds.";

/** What this replay runs on. If that is the stand-in, it also shows the way to the real thing. */
export const runsOn = (view) => {
  const real = view.memory === "Meko";
  const memory = real ? "a real Meko server" : view.memory ? `${view.memory} that follows the same rules` : "a real Meko server, starting now";
  return [`Memory: ${memory}. Exact counts: ${view.records}. Notes read by ${view.model ? `${view.model} and rules` : "rules, no model is set up"}. `,
    real || !view.memory ? "" : el("a", { href: "https://github.com/prayag-1771/second-case/blob/main/docs/how-it-uses-meko.md" }, "See it on a real Meko server")];
};
