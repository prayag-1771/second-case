"""The whole story on a real Meko server. Skipped unless MEKO_API_KEY is set, here or in .env.

It makes five new datapacks with a name of their own and deletes them at the end. Meko Cloud's
free plan allows ten datapacks ever, so run this against the self-hosted server.
"""
import json
import os
import time
from pathlib import Path

import pytest
from dotenv import dotenv_values

from second_case.access import DISTRICT, Packs, notes_of
from second_case.district import District
from second_case.meko import CLOUD_URL, MekoCloud
from second_case.records import Records

ROOT = Path(__file__).parents[1]
DATA = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))
ENV = {**dotenv_values(ROOT / ".env"), **os.environ}
KEY, URL = ENV.get("MEKO_API_KEY"), ENV.get("MEKO_MCP_URL") or CLOUD_URL

pytestmark = pytest.mark.skipif(not KEY or URL == CLOUD_URL, reason="needs a self-hosted Meko server")


@pytest.fixture(scope="module")
def district():
    records = Records()
    records.stock(DATA["deliveries"])
    d = District(MekoCloud(KEY, URL), records, DATA["hospitals"], replay="TEST")
    d.packs = Packs(d.meko, f"sc-test-{time.time_ns()}-")
    yield d
    setup = d.meko.call("conversation_create", agent_id="setup", session_id="second-case-setup", title="Second Case: setting up")["id"]
    for pack in d.packs.ids.values():
        d.meko.call("datapack_delete", datapack_id=pack, conversation_id=setup)


def test_story_on_a_real_server(district):
    d = district
    d.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
    for _ in range(40):
        if d.desk("watcher").call("knowledgebase_search", DISTRICT, query="almost no urine after a syrup")["results"]:
            break
        time.sleep(1)
    for n in [n for n in DATA["notes"] if n["day"] <= 8]:
        case = d.admit(n["hospital"], n["note"], n["day"])
        if case.question:
            d.answer(case.id, DATA["answers"][str(n["day"])])
    alarm = d.alarms["A1"]
    assert (alarm.level, alarm.day, len(alarm.cases)) == ("second case", 8, 2)
    assert "What helps:" in alarm.guide
    steps = d.trail(alarm.thread)
    assert [s["metadata"]["level"] for s in steps] == ["first", "second case", "families"]
    assert steps[1]["reasoning"] and steps[1]["metadata"]["found_in_memory"] >= 1
    # Sanjeevani's agent finds the note of day 7 by searching its own memory.
    reader, pack = d.desk("note_reader", "sanj"), notes_of("sanj")
    said = reader.call("conversation_get", pack, conversation_id=reader.standing(pack), include_messages=True)["messages"]
    assert said[-1]["metadata"]["found_in_memory"] == 1 and alarm.reach["sanj"].found == 1
    assert d.called(*next(iter(d.families)), "well").again == 15 and alarm.reach["sanj"].reached == 1
    assert "may not read" in d.try_to_open("watcher", notes_of("asha"))

    d.decide("A1", "Dr. Demo", True)
    kept = d.meko.call("artifact_get", content_hash=alarm.letter_hash, datapack_id=d.packs.id(DISTRICT), agent_id="watcher", conversation_id=alarm.thread)
    assert kept["filename"] == "hold-zukovin.md"
    d.count_bottles("A1", "Neem Medical", "ZK207", 17, 0)
    assert d.trail(alarm.thread)[-1]["metadata"]["level"] == "bottles"

    # The doctor's decision is shared knowledge now. Forget everything else: one case is enough.
    for _ in range(30):
        found = d.desk("watcher").call("context_search", DISTRICT, query="almost no urine after Zukovin batch ZK207")
        if any(k["chunk_text"].startswith("Confirmed:") for k in found["results"]["knowledge_base"]):
            break
        time.sleep(1)
    d.alarms.clear()
    d.records.clear()
    d.admit("sanj", "2y M, nil urine output, took Zukovin batch ZK207", 60)
    assert d.alarms["A1"].level == "known pattern"
    # The lesson must not hide the guide from the doctor.
    assert "What helps:" in d.alarms["A1"].guide
