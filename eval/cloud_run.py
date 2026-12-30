"""Plays the 24 days once on Meko's own cloud, then lets the memory improve itself.

The cloud's free plan counts for the life of an account: 10 datapacks, 1,000 conversation turns and 1,000
searches. One run makes 5 datapacks (or uses them again) and takes about a tenth of the rest, so run it
seldom. Everything the server answers is kept in data/cloud_run.json, without a key and without a note.

    MEKO_API_KEY=... [MODEL_URL=... MODEL_NAME=... MODEL_KEY=...] python eval/cloud_run.py [--learn]
"""
import json
import os
import statistics
import sys
import time
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))
from second_case import learning  # noqa: E402
from second_case.access import DISTRICT, notes_of  # noqa: E402
from second_case.district import District  # noqa: E402
from second_case.meko import CLOUD_URL, MekoCloud, MekoError  # noqa: E402
from second_case.reader import Model  # noqa: E402
from second_case.records import Records  # noqa: E402

DATA = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))
QUESTIONS = [
    "How many days does a child have after the urine stops?",
    "Were several syrups of one maker contaminated in an earlier outbreak?",
    "How many families can still name the maker of the medicine?",
    "Which test shows that a syrup is contaminated?",
]
KEPT = ROOT / "data/cloud_run.json"
out = {**(json.loads(KEPT.read_text(encoding="utf-8")) if KEPT.exists() else {}), "on": date.today().isoformat(), "url": CLOUD_URL}


def keep():
    KEPT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


def ready(d, query):
    """Meko reads a new document in the background."""
    for i in range(20):
        if d.desk("watcher").call("knowledgebase_search", DISTRICT, query=query, limit=3)["results"]:
            return True
        time.sleep(4)
    return False


meko, records = MekoCloud(os.environ["MEKO_API_KEY"], CLOUD_URL), Records()
records.stock(DATA)
d = District(meko, records, DATA["hospitals"], Model.from_env(), replay="CLOUD" + time.strftime("%H%M"))
d.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
out["guide_ready"] = ready(d, "What helps: which test for almost no urine")
started = time.time()
for n in DATA["notes"]:
    case = d.admit(n["hospital"], n["note"], n["day"])
    if case.question and str(n["day"]) in DATA["answers"]:
        d.answer(case.id, DATA["answers"][str(n["day"])])
    for alarm in [a for a in d.alarms.values() if a.state == "waiting for a doctor"]:
        d.decide(alarm.id, "The district doctor", True)
    if n["day"] == 14:
        d.tested("A1", "The district doctor", True)
    print("day", n["day"], case.facts.read_by, case.facts.tokens, len(d.packs.log), flush=True)
out["story"] = {
    "seconds": round(time.time() - started), "calls": len(d.packs.log), "typical_ms": round(statistics.median(c["ms"] for c in d.packs.log)), "tools": dict(Counter(c["tool"] for c in d.packs.log).most_common()),
    "patients": len(d.cases), "model": d.model.name if d.model else "", "tokens": d.usage["model"],
    "alarms": [{"id": a.id, "medicine": a.medicine, "level": a.level, "day": a.day, "cases": len(a.cases), "odds": a.odds, "guide_found": bool(a.guide)} for a in d.alarms.values()],
    "refused": d.try_to_open("watcher", notes_of("asha")), "datapacks": d.packs.ids, "trail_steps": len(d.trail(d.alarms["A1"].thread)),
}
keep()

if "--learn" in sys.argv:                             # once per datapack: afterwards the memory knows the answers
    watcher = d.desk("watcher")
    thread = watcher.thread(DISTRICT, "questions", "What doctors ask")
    learning.ask(watcher, thread, QUESTIONS)
    time.sleep(8)
    weak = [q for q in learning.weak(watcher) if q["query"] in QUESTIONS]
    watcher.upload(DISTRICT, "past-outbreaks.md", (ROOT / "data/past-outbreaks.md").read_bytes())
    ready(d, "The Gambia 2022 four different products of one maker")
    time.sleep(10)
    out["learning"] = {"on": out["on"], "document": "data/past-outbreaks.md", "weak_searches": len(weak), "questions": []}
    for q in weak:
        said = learning.again(watcher, q["id"])
        out["learning"]["questions"].append({"question": q["query"], "before": [said["before"]["band"], round(said["before"]["best_score"], 2)], "after": [said["after"]["band"], round(said["after"]["best_score"], 2)], "outcome": said["outcome"]})
        keep()
print("done", out["story"]["calls"], "calls,", out["story"]["seconds"], "s")
