import json
import re
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from second_case.access import DISTRICT, RULES, WRITES, Desk, NotAllowed, Packs, notes_of
from second_case.district import District, alone, judge
from second_case.meko import LocalMeko, MekoCloud, MekoError
from second_case.reader import Model, by_rules, find_medicine, read_note
from second_case.records import Records
from second_case.signals import Signal, without_identity

DATA = json.loads((Path(__file__).parents[1] / "data/district.json").read_text(encoding="utf-8"))


def district(model=None):
    records = Records()
    records.stock(DATA["deliveries"])
    return District(LocalMeko(), records, DATA["hospitals"], model)


def play(d, until=99, answers=True):
    for n in DATA["notes"]:
        if n["day"] <= until:
            case = d.admit(n["hospital"], n["note"], n["day"])
            if answers and case.question and str(n["day"]) in DATA["answers"]:
                d.answer(case.id, DATA["answers"][str(n["day"])])
    return d


def signal(case, hospital, medicine="Zukovin", day=5, batch="", sign="kidney"):
    return Signal(case, 1, hospital, sign, "under 5", medicine, batch, day)


def test_rules_read_every_invented_note():
    for n in DATA["notes"]:
        f = by_rules(without_identity(n["note"]))
        assert (f.sign, f.medicine, f.batch) == (n["sign"], n["medicine"], n["batch"]), n["note"]


def test_first_case_is_quiet_and_second_case_calls_a_doctor():
    d = play(district(), until=7)
    assert not d.alarms
    play_day_8 = [n for n in DATA["notes"] if n["day"] == 8][0]
    case = d.admit("devli", play_day_8["note"], 8)
    assert case.question and not d.alarms          # the medicine is not known yet
    d.answer(case.id, DATA["answers"]["8"])
    alarm = d.alarms["A1"]
    assert (alarm.medicine, alarm.level, alarm.day, len(alarm.cases)) == ("Zukovin", "second case", 8, 2)


def test_hospitals_alone_never_notice():
    d = play(district())
    assert alone([c.signal for c in d.cases.values() if c.signal]) is None
    assert len(d.alarms["A1"].cases) == 5 and d.alarms["A1"].level == "strong"


def test_no_identity_leaves_a_hospital():
    d = play(district())
    shared = json.dumps([m for m in d.meko.data["memories"] + d.meko.data["promoted"] if m["pack"] == d.packs.id(DISTRICT)], ensure_ascii=False)
    # Every sentence kept anywhere. Random codes are left out: they can contain any digits.
    kept = " ".join(m["memory"] for m in d.meko.data["memories"] + d.meko.data["promoted"])
    kept += " ".join(f"{c['title']} {m['input']} {m['output']} {m['reasoning']}" for c in d.meko.data["conversations"].values() for m in c["messages"])
    kept = kept.replace("case ", "Case ")
    for code in d.cases:
        kept = kept.replace(code, "")
    for n in DATA["notes"]:
        name = re.match(r"(?:Name|नाम): ([^,]+)", n["note"]).group(1)
        assert name not in kept
    assert "99999" not in kept and "4471" not in kept
    for words in ("syrup", "vomiting", "Maa", "सूजन", "local shop"):
        assert words not in shared


def test_agents_open_only_their_own_datapacks():
    d = play(district(), until=4)
    assert "may not read" in d.try_to_open("watcher", notes_of("asha"))
    packs = Packs(LocalMeko())
    with pytest.raises(NotAllowed):
        Desk("note_reader", packs, "asha").call("memory_search", notes_of("civil"), query="x")
    with pytest.raises(NotAllowed):
        Desk("signal_sharer", packs, "asha").call("memory_search", DISTRICT, query="x")
    with pytest.raises(NotAllowed):
        Desk("auditor", packs).call("memory_add", DISTRICT, text="x")
    assert d.refusals[-1] == {"agent": "watcher", "pack": "hospital-asha", "tool": "memory_search"}


def test_forged_or_changed_signals_do_not_count():
    d = play(district(), until=4)
    fake = signal("FAKE", "asha", day=5).sealed(b"not the hospital's key")
    d.records.keep(fake)
    assert d.look(fake) is None and not d.alarms
    d.admit("asha", "4y F, nil urine output, Zukovin batch ZK207", 6)      # a real second case
    alarm = d.alarms["A1"]
    assert "FAKE" not in [s.case for s in alarm.cases]
    assert any("seal" in x["why"] for x in d.trail(alarm.thread)[-1]["metadata"]["left_out"])
    real = next(c.signal for c in d.cases.values() if c.signal)
    assert real.genuine(d.keys["civil"]) and not replace(real, medicine="Febzano").genuine(d.keys["civil"])


def test_judge_needs_two_hospitals_the_same_medicine_and_batch():
    a = signal("A", "asha")
    assert judge(a, [])[0] == "first"
    assert judge(a, [signal("B", "asha")])[0] == "first"
    assert judge(a, [signal("B", "devli", "Febzano")])[0] == "first"
    assert judge(a, [signal("B", "devli")])[0] == "second case"
    assert judge(a, [signal("B", "devli"), signal("C", "asha")])[0] == "strong"
    assert judge(signal("A", "asha", batch="X1"), [signal("B", "devli", batch="Y2")])[0] == "first"
    assert judge(signal("A", "asha", ""), [signal("B", "devli", "")])[0] == "ask"
    assert judge(a, [], confirmed=True)[0] == "known pattern"
    assert judge(a, [signal("B", "devli")], turned_down=True)[0] == "first"


def test_doctor_decides_and_the_district_learns():
    d = play(district(), until=8)
    alarm = d.decide("A1", "Dr. Demo", True)
    assert alarm.state == "confirmed" and "Neem Medical" in alarm.letter and "Lake Medicos" not in alarm.letter
    assert d.meko.call("artifact_get", content_hash=alarm.letter_hash, conversation_id=alarm.thread)["filename"] == "hold-zukovin.md"
    with pytest.raises(ValueError):
        d.decide("A1", "Dr. Demo", False)
    # The lesson is shared knowledge now, so a later single case is enough.
    d.alarms.clear()
    d.records.clear()
    d.meko.data["memories"] = []
    d.admit("sanj", "2y M, nil urine output, took Zukovin batch ZK207", 30)
    assert d.alarms["A1"].level == "known pattern"


def test_a_turned_down_alarm_needs_a_third_hospital():
    d = play(district(), until=8)
    d.decide("A1", "Dr. Demo", False, "Both children had a stomach infection")
    d.admit("civil", "3y M, nil urine output, Zukovin batch ZK207", 10)
    assert len(d.alarms) == 1
    d.admit("asha", "3y M, nil urine output, Zukovin batch ZK207", 11)
    assert d.alarms["A2"].state == "waiting for a doctor"


def test_trail_says_what_was_used_and_what_was_left_out():
    d = play(district())
    d.admit("asha", "4y F, nil urine output since morning, Febzano given", 25)
    thread = next(c for c in d.meko.data["conversations"].values() if "Febzano" in c["title"])
    step = d.trail(thread["id"])[-1]
    assert step["reasoning"] and step["plan"] and step["metadata"]["level"] == "first"
    assert {"took Zukovin", "took Kolvanta"} <= {x["why"] for x in step["metadata"]["left_out"]}


def test_model_helps_but_cannot_invent_a_batch_or_break_the_clinic():
    def answer(content):
        return httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"choices": [{"message": {"content": content}}], "usage": {"total_tokens": 90}})))
    note = "4y M, dry nappies for two days, had the zukovin cough syrup"
    facts = read_note(note, Model("http://m", "test", client=answer('{"sign":"kidney","medicine":"zukovin","batch":"AB123","age":4}')))
    assert (facts.sign, facts.medicine, facts.batch, facts.tokens) == ("kidney", "Zukovin", "", 90)
    down = Model("http://m", "test", client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    assert "did not answer" in read_note("4y M anuric, Zukovin", down).read_by and read_note("4y M anuric", down).sign == "kidney"


def test_web_app_keeps_notes_inside_their_hospital():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    web = TestClient(create_app())
    web.get("/api/state")
    for _ in range(9):
        web.post("/api/next", json={})
    asked = [c for c in web.get("/api/state?viewer_name=devli").json()["cases"] if c["question"]]
    assert len(asked) == 1
    elsewhere = web.get("/api/state?viewer_name=civil").json()["cases"]
    assert all(not c["note"] and not c["question"] for c in elsewhere if c["hospital"] != "civil")
    assert web.post(f"/api/cases/{asked[0]['id']}/answer?viewer_name=civil", json={"text": "Zukovin"}).status_code == 403
    assert not web.get("/api/state").json()["alarms"]
    web.post(f"/api/cases/{asked[0]['id']}/answer?viewer_name=devli", json={"text": "Zukovin, batch ZK-207"})
    assert web.post("/api/alarms/A1/decide?viewer_name=devli", json={"yes": True}).status_code == 403
    done = web.post("/api/alarms/A1/decide?viewer_name=district", json={"yes": True}).json()["alarms"][0]
    assert done["state"] == "confirmed" and "Civil Hospital" in done["letter"]
    assert len(web.get("/api/alarms/A1/trail").json()) == 3
    assert not web.get("/api/state?viewer_name=civil").json()["alarms"][0]["letter"]


def test_the_doctor_checks_a_reading_before_anything_is_kept():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    web = TestClient(create_app())
    web.get("/api/state")
    note = "Name: Rohan Demo, 4y M, ph 99999 00027. Dry nappies for two days, had a cough syrup, b no ZK 207."
    read = web.post("/api/read", json={"hospital": "civil", "note": note}).json()
    assert (read["sign"], read["medicine"], read["batch"], read["age"]) == ("", "", "ZK207", 4) and "Rohan" not in read["note"]
    before = web.get("/api/state?viewer_name=civil").json()
    assert not before["cases"] and before["calls"]["total"] == 0  # reading alone asks the shared memory nothing
    # The rules missed the sign. The doctor puts it right, and only the fixed fields go out.
    checked = {"sign": "kidney", "medicine": "Zukovin", "batch": "zk-207", "age": 4}
    case = web.post("/api/notes", json={"hospital": "civil", "note": note, "checked": checked}).json()["cases"][0]
    assert (case["sign"], case["medicine"], case["batch"], case["age"]) == ("almost no urine", "Zukovin", "ZK207", "under 5")
    assert web.post("/api/notes", json={"hospital": "civil", "note": note, "checked": {**checked, "medicine": "Rohan"}}).status_code == 422
    assert web.post("/api/read", json={"hospital": "district", "note": note}).status_code == 403


def test_a_correction_is_written_into_the_hospitals_own_trail():
    d = district()
    case = d.admit("asha", "4y F, nil urine output, Febzano given", 3, {"sign": "kidney", "medicine": "Zukovin", "batch": "", "age": 4})
    said = next(c for c in d.meko.data["conversations"].values() if c["id"] == case.thread)["messages"][0]["reasoning"]
    assert said.endswith("The doctor corrected: medicine.") and case.signal.medicine == "Zukovin"


def test_visitors_do_not_see_or_count_each_others_cases():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    app = create_app()
    one, two = TestClient(app), TestClient(app)
    one.get("/api/state")
    for _ in range(9):
        one.post("/api/next", json={})
    assert one.get("/api/state").json()["patients"] == 9 and two.get("/api/state").json()["patients"] == 0
    # Nothing between the server and the browser may keep an answer and hand it to somebody else.
    assert one.get("/api/state").headers["cache-control"] == "no-store"
    # Two visitors each bring one matching case. That must not add up to a second case.
    for web, hospital in ((one, "asha"), (two, "devli")):
        web.post("/api/restart", json={})
        web.post("/api/notes", json={"hospital": hospital, "note": "Name: Demo, 4y F. Anuric since last night. Zukovin batch ZK 207."})
        seen = web.get("/api/state").json()
        assert len(seen["cases"]) == 1 and not seen["alarms"]


def test_a_crowd_does_not_push_out_a_replay_somebody_is_playing():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    app = create_app()
    app.state.desks.most = 3
    playing, others = TestClient(app), [TestClient(app) for _ in range(3)]
    playing.get("/api/state")
    playing.post("/api/next", json={})
    for _ in range(8):
        # A program without a cookie cannot start anything, and only opening the page makes a replay.
        assert TestClient(app).post("/api/next", json={}).status_code == 410
        TestClient(app).get("/api/state")
    assert len(app.state.desks.open) == 3 and playing.get("/api/state").json()["patients"] == 1
    # Once everybody has started, the one unused for longest goes, and that visitor is told.
    for web in others:
        web.get("/api/state")
        web.post("/api/next", json={})
    gone = playing.post("/api/next", json={})
    assert gone.status_code == 410 and "put away" in gone.json()["detail"]
    assert playing.get("/api/state").json()["patients"] == 0  # opening the page again gives a new one
    assert [web.post("/api/next", json={}).status_code for web in others] == [410, 200, 200]


def test_guide_is_found_and_never_mistaken_for_a_confirmed_pattern():
    d = district()
    d.teach("guide.md", (Path(__file__).parents[1] / "data/guide.md").read_bytes())
    play(d, until=8)
    assert d.alarms["A1"].level == "second case" and "WHO Medical Product Alert" in d.alarms["A1"].guide


def test_a_new_replay_does_not_count_an_old_one():
    meko, records = LocalMeko(), Records()
    first = play(District(meko, records, DATA["hospitals"], replay="AAAA"), until=8)
    first.decide("A1", "Dr. Demo", True)
    records.clear()
    second = play(District(meko, records, DATA["hospitals"], replay="BBBB"), until=8)
    assert second.alarms["A1"].level == "second case" and len(second.trail(second.alarms["A1"].thread)) == 2
    assert len(meko.data["datapacks"]) == 5


def test_medicine_names():
    assert find_medicine("zukovinn syrup") == "Zukovin" and find_medicine("Tuvelix") == "Tuvelix DX"
    assert find_medicine("paracetamol") == "" and find_medicine("fever and cough") == ""


def test_cloud_client_speaks_mcp():
    seen = []

    def server(request):
        body = json.loads(request.content)
        seen.append((body["method"], request.headers.get("mcp-session-id"), request.headers["authorization"]))
        if body["method"] == "notifications/initialized":
            return httpx.Response(202)
        if body["method"] == "initialize":
            return httpx.Response(200, headers={"mcp-session-id": "s1"}, json={"jsonrpc": "2.0", "id": body["id"], "result": {}})
        name = body["params"]["name"]
        text = {"error": "free_tier_limit_reached", "detail": "limit"} if name == "memory_search" else {"results": []}
        event = {"jsonrpc": "2.0", "id": body["id"], "result": {"content": [{"type": "text", "text": json.dumps(text)}]}}
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, text=f"event: message\ndata: {json.dumps(event)}\n\n")

    cloud = MekoCloud("mko_tkn_test", "https://meko.test/mcp", httpx.Client(transport=httpx.MockTransport(server)))
    assert cloud.call("memory_add", text="x") == {"results": []}
    with pytest.raises(MekoError, match="limit"):
        cloud.call("memory_search", query="x")
    assert seen[0][1] is None and seen[-1][1] == "s1" and seen[0][2] == "Bearer mko_tkn_test"


def test_the_page_can_show_the_log_the_seal_and_a_refusal():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    web = TestClient(create_app())
    web.get("/api/state")
    for _ in range(5):
        seen = web.post("/api/next", json={}).json()
    first = next(c for c in seen["cases"] if c["hospital"] == "civil")
    assert len(first["seal"]) == 64 and first["kept"].startswith("Day 4: a patient under 5 with almost no urine") and not first["note"]
    calls = seen["calls"]
    assert calls["last"][0]["n"] == calls["total"] and calls["last"][0]["day"] == 4 and calls["refused"] == 0
    assert sum(n for packs in calls["by"].values() for n in packs.values()) == calls["total"]
    assert set(calls["by"]["watcher"]) == {"district-signals"}
    # A signal that was changed on the way no longer fits its seal.
    checked = web.get(f"/api/cases/{first['id']}/seal").json()
    assert checked["asSent"] is True and checked["changed"] is False and checked["changedTo"] != first["medicine"]
    # An attempt that is refused never reaches the memory, but it stands in the log.
    assert web.post("/api/access/try", json={"agent": "watcher", "pack": "hospital-civil"}).json()["refused"]
    after = web.get("/api/state").json()["calls"]
    assert (after["refused"], after["total"]) == (1, calls["total"]) and after["last"][0]["refused"] and after["last"][0]["tool"] == "memory_search"


def test_the_recorded_run_keeps_to_the_rules_and_tells_no_patient():
    """data/real_run.json, made on a real server by eval/real_run.py and shown on the front page."""
    text = (Path(__file__).parents[1] / "data/real_run.json").read_text(encoding="utf-8")
    run = json.loads(text)
    made = [line for line in run["log"] if line[4] >= 0]
    assert (len(made), len(run["log"]) - len(made)) == (run["calls"], run["refused"])
    assert run["patients"] == len(DATA["notes"])
    for _, agent, tool, pack, ms in run["log"]:
        use = "write" if any(w in tool for w in WRITES) else "read"
        assert (use in RULES[agent].get(DISTRICT if pack == DISTRICT else "own", ())) == (ms >= 0)
    assert not any(n["note"][:12] in text for n in DATA["notes"])
