// What the agents are called, what each one does, and what every call to the shared memory is for.
export const AGENTS = { note_reader: "Note reader", medicine_checker: "Medicine checker", signal_sharer: "Signal sharer", watcher: "Watcher", auditor: "Auditor" };

export const JOBS = {
  note_reader: "Reads the doctor's note", medicine_checker: "Asks when the medicine is missing", signal_sharer: "Sends the anonymous signal",
  watcher: "Compares signals and calls a doctor", auditor: "Shows why a doctor was called",
};

export const USES = {
  memory_add: "Keeps each note in its own hospital, and each signal in the district",
  context_search: "Finds similar signals and past decisions by meaning, in one question",
  knowledgebase_upload_document: "Files the WHO alert on contaminated syrups, once",
  knowledgebase_search: "Finds the passage that says which test to ask for",
  memory_promote: "Turns a doctor's decision into knowledge that later searches find",
  conversation_create: "Opens a thread for each case and each pattern",
  conversation_add_message: "Writes down each step with its reason and what was left out",
  conversation_get: "Reads the trail back for the doctor",
  artifact_put: "Keeps the letter, with a hash that shows if it was changed",
  track_token_usage: "Counts the tokens each note took to read (Meko cloud only)",
};
