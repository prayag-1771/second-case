// Talking to the server. Both pages share the visitor's replay, which a cookie remembers.
import { hospitals, last_day } from "../data/district.json";

/** A district without patients, as the server describes it. The pages draw this while the server wakes. */
export const EMPTY = { day: 0, lastDay: last_day, nextDay: 1, hospitals, cases: [], visits: [], alarms: [], patients: 0 };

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
