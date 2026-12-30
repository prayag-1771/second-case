// What the agents are called, what each one does, and what every call to the shared memory is for.
import { svg } from "./dom.js";

export const AGENTS = { note_reader: "Note reader", medicine_checker: "Medicine checker", signal_sharer: "Signal sharer", watcher: "Watcher", auditor: "Auditor" };

/** A small drawing for each agent: a page, a bottle, a sender, a lens and a list. */
const ICONS = {
  note_reader: "M6 3h9l4 4v14H6zM9 11h7M9 15h7", medicine_checker: "M9 3h6v4l2 3v11H7V10l2-3zM7 14h10", signal_sharer: "M4 12h13M12 6l6 6-6 6M4 5v14",
  watcher: "M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 21 21M8 10.500h5", auditor: "M9 6h11M9 12h11M9 18h11M3.500 6l1.200 1.200L7 4.800M3.500 12l1.200 1.200L7 10.800M3.500 18l1.200 1.200L7 16.800",
};
export const icon = (agent) => svg("svg", { class: "who-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: ICONS[agent] }));

export const JOBS = {
  note_reader: "Reads the doctor's note", medicine_checker: "Asks when the medicine is missing", signal_sharer: "Sends the anonymous signal",
  watcher: "Compares signals and calls a doctor", auditor: "Shows why a doctor was called",
};

export const USES = {
  memory_add: "Keeps each note in its own hospital, and each signal in the district",
  memory_search: "Finds older notes that name a medicine under alarm, inside each hospital",
  context_search: "Finds similar signals and past decisions by meaning, in one question",
  knowledgebase_upload_document: "Files the WHO alert on contaminated syrups, once",
  knowledgebase_search: "Finds the passage that says which test to ask for",
  memory_promote: "Turns a doctor's decision into knowledge that later searches find",
  conversation_create: "Opens a thread for each case and each pattern",
  conversation_add_message: "Writes down each step with its reason and what was left out",
  conversation_get: "Reads the trail back for the doctor",
  artifact_put: "Keeps the letter, with a hash that shows if it was changed",
  track_token_usage: "Counts the tokens each note took to read (Meko cloud only)",
  selflearning_query_log: "Finds the questions the memory answered badly (Meko cloud only)",
  selflearning_verify: "Asks them again after a document was added (Meko cloud only)",
};
