// For the families. A code on the shop's notice opens this page, which says whether there is an alarm about
// the bottle in their hand. It never says that a medicine is safe, because nobody here can know that.
import { api, wake } from "../api.js";
import { $, el } from "../dom.js";

const asked = new URLSearchParams(location.search);
const named = (medicine, batch) => `${medicine}${batch ? ` ${batch}` : ""}`;
const SAYS = {
  stop: ["stop", (n) => `Stop giving ${n}`, "Doctors have confirmed an alarm about this medicine. Do not give another spoon. Take the bottle back to the shop, even if it is half empty.",
    (n) => `${n} देना बंद कीजिए`, "डॉक्टरों ने इस दवा के बारे में चेतावनी की पुष्टि की है। अब एक चम्मच भी मत दीजिए। बोतल दुकान पर लौटा दीजिए, चाहे आधी बची हो।"],
  hold: ["hold", (n) => `Do not give ${n} for now`, "Doctors are checking it. Keep the bottle until they have decided.",
    (n) => `अभी ${n} मत दीजिए`, "डॉक्टर इसकी जाँच कर रहे हैं। फ़ैसला होने तक बोतल संभालकर रखिए।"],
  "other batch": ["other", () => "There is an alarm about another batch", "It is not about the number you typed. Read the number on the bottle once more, and ask a doctor before you give it.",
    () => "चेतावनी दूसरे बैच के बारे में है", "आपके लिखे नंबर के बारे में नहीं है। बोतल पर नंबर फिर से पढ़िए, और देने से पहले डॉक्टर से पूछिए।"],
  "": ["", () => "No alarm is known here", "That does not mean the medicine is safe. If the patient has one of the signs below, go to a hospital now.",
    () => "यहाँ कोई चेतावनी दर्ज नहीं है", "इसका मतलब यह नहीं कि दवा सुरक्षित है। नीचे लिखा कोई भी लक्षण हो तो अभी अस्पताल जाइए।"],
};

function answer([kind, title, text, hindi, more], name) {
  $("answer").className = kind;
  $("answer").replaceChildren(el("h2", {}, title(name)), el("p", {}, text), el("h2", { lang: "hi" }, hindi(name)), el("p", { lang: "hi" }, more));
  $("answer").hidden = false;
}

let key = asked.get("r");
const wait = (text) => { $("answer").hidden = false; $("answer").className = ""; $("answer").replaceChildren(el("p", {}, text)); };
async function ask() {
  const [medicine, batch] = [$("medicine").value, $("batch").value.trim()];
  try {
    const { told } = await api(`/check/${encodeURIComponent(key)}?medicine=${encodeURIComponent(medicine)}&batch=${encodeURIComponent(batch)}`);
    answer(SAYS[told], named(medicine, batch));
  } catch (error) {
    wait(error.message);
  }
}

const first = await wake("/access", wait).catch((error) => wait(error.message));
if (first) {
  $("answer").hidden = true;
  $("medicine").replaceChildren(...first.medicines.map((m) => el("option", { value: m }, m)));
  $("medicine").value = asked.get("m") || first.medicines[0];
  $("batch").value = asked.get("b") || "";
  key = key || (await api("/state")).check; // opened without a code: ask in this visitor's own replay
  $("ask").addEventListener("submit", (event) => { event.preventDefault(); ask(); });
  if (asked.get("m")) {
    await ask();
  }
}
