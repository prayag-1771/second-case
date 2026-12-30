"""Plays the 24 days on a real Meko server and keeps the server's side of it.

Writes data/real_run.json: every call an agent made, in order, with the time the server took, and
what Meko still held when we asked it again at the end. No note is written to that file.
Run with a self-hosted Meko server set in .env: python eval/real_run.py "1.20261215.0"
"""
import json
import os
import statistics
import sys
import time
from collections import Counter
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from second_case.access import DISTRICT, Packs, notes_of  # noqa: E402
from second_case.district import District  # noqa: E402
from second_case.meko import CLOUD_URL, MekoCloud  # noqa: E402
from second_case.records import Records  # noqa: E402

DATA = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))
key, url = os.environ.get("MEKO_API_KEY"), os.environ.get("MEKO_MCP_URL") or CLOUD_URL
if not key or url == CLOUD_URL:
    sys.exit("Point MEKO_MCP_URL at a self-hosted Meko server. This would use up a free cloud allowance.")
if len(sys.argv) < 2:
    sys.exit('Say which version of Meko this is, as "meko --version" prints it.')

meko, records = MekoCloud(key, url), Records()
records.stock(DATA)
d = District(meko, records, DATA["hospitals"], replay="REAL")
d.packs = Packs(meko, f"sc-real-{time.time_ns()}-")
started = time.time()
d.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
for _ in range(60):  # Meko reads the guide in the background. Asked under setup, so it is not counted as an agent's call.
    chat = meko.call("conversation_create", agent_id="setup", session_id="second-case-guide", datapack_id=d.packs.id(DISTRICT), title="Second Case: is the guide ready")["id"]
    if meko.call("knowledgebase_search", datapack_id=d.packs.id(DISTRICT), agent_id="setup", conversation_id=chat, query="almost no urine after a syrup")["results"]:
        break
    time.sleep(1)
for n in DATA["notes"]:
    case = d.admit(n["hospital"], n["note"], n["day"])
    if case.question and str(n["day"]) in DATA["answers"]:
        d.answer(case.id, DATA["answers"][str(n["day"])])
    for alarm in [a for a in d.alarms.values() if a.state == "waiting for a doctor"]:
        d.trail(alarm.thread)
        d.decide(alarm.id, "the district doctor", True)
        if alarm.id == "A1":  # The counts in the data belong to the first alarm's batch.
            for shop, counted in DATA["counts"].items():
                batch = next(s["batch"] for s in alarm.shops if s["shop"] == DATA["shops"][shop])
                d.count_bottles(alarm.id, DATA["shops"][shop], batch, counted["shelf"], counted["back"])
    for of, family in list(d.families.items()):
        if family.due(d.packs.day):
            d.called(*of, "well")
d.try_to_open("watcher", notes_of("asha"))
took = time.time() - started

# Asked again at the end, straight from the server and past the agents' own log.
held = {}
for alarm in d.alarms.values():
    turns = meko.call("conversation_get", datapack_id=d.packs.id(DISTRICT), agent_id="watcher", conversation_id=alarm.thread, include_messages=True)["messages"]
    letter = meko.call("artifact_get", content_hash=alarm.letter_hash, datapack_id=d.packs.id(DISTRICT), agent_id="watcher", conversation_id=alarm.thread)
    held[alarm.id] = {"medicine": alarm.medicine, "batch": alarm.batch, "day": alarm.day, "patients": len(alarm.cases), "steps": len(turns),
                      "families": {k: sum(getattr(c, k) for c in alarm.reach.values()) for k in ("found", "reached", "ill", "safe")}, "bottles": {"packs": sum(s["packs"] for s in alarm.shops), "out": sum(s["packs"] if s["out"] is None else s["out"] for s in alarm.shops)}, "letter": letter["filename"], "hash": alarm.letter_hash}

log = d.packs.log
made = [c for c in log if not c.get("refused")]
kept = {"on": date.today().isoformat(), "meko": sys.argv[1], "calls": len(made), "refused": len(log) - len(made), "seconds": round(took),
        "typical": round(statistics.median(c["ms"] for c in made)), "patients": len(d.cases), "signals": sum(c.signal is not None for c in d.cases.values()),
        "tools": dict(Counter(c["tool"] for c in made).most_common()), "datapacks": d.packs.ids, "alarms": held,
        "log": [[c["day"], c["agent"], c["tool"], c["pack"], -1 if c.get("refused") else c["ms"]] for c in log]}
(ROOT / "data/real_run.json").write_text(json.dumps(kept, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print({k: v for k, v in kept.items() if k != "log"})

setup = meko.call("conversation_create", agent_id="setup", session_id="second-case-setup", title="Second Case: setting up")["id"]
for pack in d.packs.ids.values():
    meko.call("datapack_delete", datapack_id=pack, conversation_id=setup)
