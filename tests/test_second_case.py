import json
import re
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from second_case.access import DISTRICT, RULES, WRITES, Desk, NotAllowed, Packs, notes_of
from second_case.district import CALL_AGAIN, District, alone, judge
from second_case.fhir import NotARecord, read_record, settle
from second_case.meko import LocalMeko, MekoCloud, MekoError
from second_case.reader import Model, by_rules, find_medicine, names, read_note
from second_case.records import Records
from second_case.signals import Signal, without_identity

DATA = json.loads((Path(__file__).parents[1] / "data/district.json").read_text(encoding="utf-8"))


def district(model=None):
    records = Records()
    records.stock(DATA)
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
    called = next(s for s in d.trail(alarm.thread) if len(s["metadata"].get("counted", [])) > 1)
    assert any("seal" in x["why"] for x in called["metadata"]["left_out"])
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


def test_a_medicine_that_many_people_take_needs_more_cases():
    d = play(district(), until=3)
    for hospital, day in (("civil", 4), ("devli", 6)):
        d.admit(hospital, "4y M, nil urine output since yesterday. Febzano 5 ml", day)
    assert not d.alarms                             # more than one patient in three takes Febzano
    step = d.trail(d.desk("watcher").thread(DISTRICT, "watch-kidney-Febzano", ""))[-1]
    assert step["metadata"]["level"] == "common medicine" and step["metadata"]["odds"]["took"] == 239
    d.admit("sanj", "3y F, nil urine output since yesterday. Febzano 5 ml", 7)
    assert not d.alarms                             # three of three patients can still be chance
    d.admit("civil", "5y F, nil urine output since yesterday. Febzano 5 ml", 8)
    assert d.alarms["A1"].level == "strong" and len(d.alarms["A1"].cases) == 4


def test_the_doctor_reads_how_likely_chance_is():
    d = play(district(), until=8)
    odds = d.alarms["A1"].odds
    assert (odds["took"], odds["patients"], odds["ill"], odds["others_ill"]) == (44, 646, 2, 1)
    share = 44 / 646                                # two or all three of three patients
    assert odds["chance"] == pytest.approx(3 * share**2 * (1 - share) + share**3, rel=0.01)
    d.decide("A1", "Dr. Demo", True)
    assert "44 patients who took Zukovin, out of 646" in d.alarms["A1"].letter and "about once in 75 times" in d.alarms["A1"].letter


def test_a_large_outbreak_is_put_into_words_too():
    d = play(district(), until=8)
    for day in range(9, 30):
        d.admit("asha", "4y M, nil urine output since yesterday. Took Zukovin batch ZK207", day)
    alarm = d.alarms["A1"]
    assert len(alarm.cases) == 23 and 0 < alarm.odds["chance"] < 1e-9
    assert "less than once in a million times" in d.trail(alarm.thread)[-1]["reasoning"] + d._letter(alarm)


def test_the_watcher_waits_until_every_hospital_has_answered(monkeypatch):
    """Meko's cloud stores a turn a moment after it has accepted it."""
    monkeypatch.setattr("second_case.district.time.sleep", lambda _: None)
    d, late = district(), {"left": 3}
    plain = d.meko._conversation_get

    def slow(conversation_id, include_messages=False, **more):
        said = plain(conversation_id, include_messages, **more)
        if any("patients" in (m.get("metadata") or {}) for m in said.get("messages", [])) and late["left"]:
            late["left"] -= 1
            said = {**said, "messages": said["messages"][: 3 - late["left"]]}
        return said

    monkeypatch.setattr(d.meko, "_conversation_get", slow)
    play(d, until=8)
    assert late["left"] == 0 and d.alarms["A1"].odds["patients"] == 646


def test_a_changed_count_is_not_added_up():
    d = play(district(), until=7)
    d.keys["asha"], real = b"another key", d.keys["asha"]
    d._odds(d.desk("watcher"), d.desk("watcher").thread(DISTRICT, "x", ""), d.cases[next(iter(d.cases))].signal or signal("X", "civil"), [], [])
    d.keys["asha"] = real                           # what was sealed with the wrong key no longer fits
    odds = d._odds(d.desk("watcher"), d.desk("watcher").thread(DISTRICT, "x", ""), signal("X", "civil"), [signal("X", "civil")], [])
    assert odds["patients"] == 645                  # each hospital counts once, with its newest genuine numbers


def test_another_medicine_of_a_confirmed_maker_needs_one_case():
    note = "9y F, nil urine output since last night. Kolvanta 5 ml"
    d = play(district(), until=8)
    d.admit("sanj", note, 9)
    assert len(d.alarms) == 1                       # not confirmed yet, so one case is only the first of its kind
    d = play(district(), until=8)
    d.decide("A1", "Dr. Demo", True)
    assert "It also makes Kolvanta" in d.alarms["A1"].letter
    d.admit("sanj", note, 9)
    assert (d.alarms["A2"].level, d.alarms["A2"].medicine, d.alarms["A2"].maker) == ("same maker", "Kolvanta", "Telvane Pharma")
    d.admit("asha", "5y M, nil urine output. Brompira 5 ml", 10)
    assert len(d.alarms) == 2                       # another maker


def test_a_clean_test_ends_the_alarm_and_takes_back_the_lesson():
    d = play(district(), until=8)
    with pytest.raises(ValueError):
        d.tested("A1", "Dr. Demo", False)           # nothing was confirmed, so nothing was sent to a laboratory
    d.decide("A1", "Dr. Demo", True)
    assert d.told("Zukovin", "ZK207") == "stop" and d.told("Zukovin", "ZK198") == "other batch"
    alarm = d.tested("A1", "Dr. Demo", False)
    assert alarm.state == "cleared by the laboratory" and d.told("Zukovin", "ZK207") == ""
    with pytest.raises(ValueError):
        d.tested("A1", "Dr. Demo", True)
    d.admit("sanj", "2y M, nil urine output, took Kolvanta", 9)
    d.records.clear()
    d.meko.data["memories"] = []
    d.admit("asha", "2y M, nil urine output, took Zukovin batch ZK207", 10)
    assert list(d.alarms) == ["A1"]                 # one case is not enough any more, for either medicine


def test_a_harmful_test_teaches_the_makers_other_medicines():
    d = play(district(), until=8)
    d.decide("A1", "Dr. Demo", True)
    d.tested("A1", "Dr. Demo", True)
    last = d.trail(d.alarms["A1"].thread)[-1]
    assert last["metadata"]["level"] == "laboratory" and "also makes Kolvanta: test it too" in last["output"]
    d.admit("asha", "2y M, nil urine output, took Zukovin batch ZK207", 10)
    assert d.alarms["A1"].level == "known pattern" and len(d.alarms["A1"].cases) == 3


def test_an_alarm_that_nobody_answers_moves_on_by_itself():
    d = play(district(), until=8)
    alarm = d.alarms["A1"]
    d.admit("civil", "70y F. Catheter blocked, now draining.", 8)     # still the same day
    assert not alarm.passed
    d.admit("civil", "30y M. Back pain.", 9)
    step = d.trail(alarm.thread)[-1]
    assert alarm.passed == 9 and alarm.state == "waiting for a doctor" and step["metadata"]["level"] == "passed on"
    assert "not since day 8" in step["output"] and "4 shops are asked to put it aside" in step["output"]
    d.admit("civil", "30y M. Back pain again.", 12)
    assert alarm.passed == 9 and d.trail(alarm.thread)[-1] == step     # asked once, not every day
    letter = d.decide("A1", "The state doctor", True).letter
    assert alarm.decided == 12 and "The state doctor checked the cases" in letter and "asked on day 9 to put it aside" in letter
    # A doctor who decides on the same day is never passed over.
    d = play(district(), until=8)
    d.decide("A1", "Dr. Demo", True)
    d.admit("civil", "30y M. Back pain.", 10)
    assert not d.alarms["A1"].passed and "put it aside" not in d.alarms["A1"].letter


def test_shops_and_the_state_doctor_hear_of_an_alarm_that_waits():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    for yes in (True, False):
        web = TestClient(create_app())
        web.get("/api/state")
        for _ in range(9):
            web.post("/api/next", json={})
        asked = next(c for c in web.get("/api/state?viewer_name=devli").json()["cases"] if c["question"])
        web.post(f"/api/cases/{asked['id']}/answer?viewer_name=devli", json={"text": "Zukovin, batch ZK-207"})
        seen = lambda who: web.get(f"/api/state?viewer_name={who}").json()  # noqa: E731
        early = "/api/alarms/A1/decide?viewer_name=state"
        assert not seen("neem")["alarms"] and not seen("state")["alarms"] and web.post(early, json={"yes": yes}).status_code == 404
        web.post("/api/next", json={})  # day 9
        (held,), (passed,) = seen("neem")["alarms"], seen("state")["alarms"]
        assert held["state"] == passed["state"] == "waiting for a doctor" and held["passed"] == 9 and passed["waited"] == 1
        assert not held["cases"] and not held["letter"] and not seen("lake")["alarms"] and not any(c["note"] for c in seen("state")["cases"])
        assert web.post("/api/alarms/A1/bottles?viewer_name=neem", json={"batch": "ZK207", "shelf": 1, "back": 0}).status_code == 409
        assert web.post("/api/alarms/A1/decide?viewer_name=neem", json={"yes": yes}).status_code == 403
        decided = web.post(early, json={"yes": yes, "why": "" if yes else "Same food"}).json()["alarms"][0]
        assert decided["decidedBy"] == "The state doctor" and decided["decided"] == 9
        (told,) = seen("neem")["alarms"]
        assert told["state"] == ("confirmed" if yes else "turned down") and not told["why"]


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
    assert [s["metadata"]["level"] for s in web.get("/api/alarms/A1/trail").json()] == ["first", "second case", "families", "decision"]
    assert not web.get("/api/state?viewer_name=civil").json()["alarms"][0]["letter"]


def test_the_doctor_checks_a_reading_before_anything_is_kept():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    web = TestClient(create_app())
    web.get("/api/state")
    note = "Name: Rohan Demo, 4y M, ph 99999 00027. His bed has stayed dry for two days, had a cough syrup, b no ZK 207."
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
    assert second.alarms["A1"].level == "second case" and len(second.trail(second.alarms["A1"].thread)) == 3
    assert [f.hospital for f in second.families.values()] == ["sanj"]  # the older replay's notes are in the same memory
    assert len(meko.data["datapacks"]) == 5


def test_every_hospital_searches_its_old_notes_after_an_alarm():
    d = play(district(), until=7)
    assert not d.families
    play_day_8 = [n for n in DATA["notes"] if n["day"] == 8][0]
    d.admit("asha", "9y F. On Febzano, and zukovinn syrup from last week. Urine normal.", 8)       # names two medicines
    d.admit("civil", "30y M. Cough, took Zukovin batch ZK198. Peshab theek.", 8)                    # another batch
    d.answer(d.admit("devli", play_day_8["note"], 8).id, DATA["answers"]["8"])
    listed = {d.cases[f.case].note[:12]: f for f in d.families.values()}
    assert set(listed) == {"5y F. Khansi", "9y F. On Feb"} and all(f.state == "to call" for f in listed.values())
    assert {h: c.found for h, c in d.alarms["A1"].reach.items()} == {"civil": 0, "devli": 0, "asha": 1, "sanj": 1}
    # The district learns how many, and never who.
    ours = [f.case for f in d.families.values()]
    shared = json.dumps([c for c in d.meko.data["conversations"].values() if c["pack"] == d.packs.id(DISTRICT)], ensure_ascii=False)
    assert not any(case in shared for case in ours) and "Khansi" not in shared
    # Somebody who comes later with the same medicine, and is well, is listed at once.
    d.admit("devli", "7y M. Cold. Zukovin at night. Urine normal.", 9)
    assert d.alarms["A1"].reach["devli"].found == 1
    d.decide("A1", "Dr. Demo", True)
    assert "3 more patients were given it" in d.alarms["A1"].letter


def test_a_family_is_called_until_it_is_safe():
    d = play(district(), until=8)
    (alarm, case), family = next(iter(d.families.items()))
    d.called(alarm, case, "no answer")
    assert (family.state, family.tries, family.due(8)) == ("no answer", 1, True)
    d.called(alarm, case, "well")
    assert (family.state, family.tries, family.again, family.due(8)) == ("well", 0, 8 + CALL_AGAIN, False)
    with pytest.raises(ValueError, match="second call is on day 15"):
        d.called(alarm, case, "well")
    d.packs.day = 15
    assert family.due(15) and d.called(alarm, case, "well").state == "safe"
    count = d.alarms[alarm].reach["sanj"]
    assert (count.found, count.reached, count.ill, count.safe) == (1, 1, 0, 1) and count.genuine(d.keys["sanj"])
    assert not replace(count, safe=0).genuine(d.keys["sanj"])
    with pytest.raises(ValueError, match="no more calls"):
        d.called(alarm, case, "ill")


def test_a_bottle_from_another_batch_ends_the_calls_unless_the_patient_is_ill():
    for said, state in (("well", "safe"), ("ill", "ill")):
        d = play(district(), until=8)
        family = d.called(*next(iter(d.families)), said, "ZK198")
        assert family.state == state and d.cases[family.case].facts.batch == "ZK198"


def test_a_turned_down_alarm_calls_nobody():
    d = play(district(), until=8)
    d.decide("A1", "Dr. Demo", False, "Same food")
    with pytest.raises(ValueError, match="This alarm is over"):
        d.called(*next(iter(d.families)), "well")


def test_shops_count_until_every_bottle_is_known():
    d = play(district(), until=8)
    with pytest.raises(ValueError, match="after the doctor"):
        d.count_bottles("A1", "Neem Medical", "ZK207", 17, 0)
    d.decide("A1", "Dr. Demo", True)
    with pytest.raises(ValueError, match="more than the 48 bottles"):
        d.count_bottles("A1", "Neem Medical", "ZK207", 40, 9)
    with pytest.raises(KeyError):
        d.count_bottles("A1", "Lake Medicos", "ZK198", 1, 1)
    for shelf, out in ((17, 31), (15, 33)):  # the second count takes the place of the first
        shops = {s["shop"]: s["out"] for s in d.count_bottles("A1", "Neem Medical", "ZK207", shelf, 0).shops}
        assert shops == {"Neem Medical": out, "Devli Drug House": None, "Station Chemist": None, "Asha Pharmacy": None}
    assert d.trail(d.alarms["A1"].thread)[-1]["metadata"]["out"] == 33 + 36 + 24 + 12


def test_each_seat_sees_and_does_only_its_own_part():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    web = TestClient(create_app())
    web.get("/api/state")
    for _ in range(9):
        web.post("/api/next", json={})
    asked = next(c for c in web.get("/api/state?viewer_name=devli").json()["cases"] if c["question"])
    web.post(f"/api/cases/{asked['id']}/answer?viewer_name=devli", json={"text": "Zukovin, batch ZK-207"})
    assert not web.get("/api/state?viewer_name=neem").json()["alarms"]  # shops hear of it once a doctor has confirmed it
    sanj, doctor = (web.get(f"/api/state?viewer_name={v}").json() for v in ("sanj", "district"))
    (family,) = sanj["families"]
    assert family["due"] and not sanj["alarms"][0]["reach"] and not doctor["families"]
    assert next(r for r in doctor["alarms"][0]["reach"] if r["hospital"] == "sanj") == {"hospital": "sanj", "found": 1, "reached": 0, "ill": 0, "safe": 0}
    call = f"/api/alarms/A1/families/{family['case']}"
    assert web.post(f"{call}?viewer_name=civil", json={"said": "well"}).status_code == 403
    assert web.post(f"{call}?viewer_name=sanj", json={"said": "fine"}).status_code == 422
    assert web.post(f"{call}?viewer_name=sanj", json={"said": "well", "batch": "zk 207"}).json()["families"][0]["again"] == 15
    assert web.post(f"{call}?viewer_name=sanj", json={"said": "well"}).status_code == 409
    web.post("/api/alarms/A1/decide?viewer_name=district", json={"yes": True})
    shop = web.get("/api/state?viewer_name=neem").json()
    assert not shop["cases"] and not shop["visits"] and not shop["families"] and not shop["alarms"][0]["letter"] and not shop["alarms"][0]["cases"]
    assert [s["shop"] for s in shop["alarms"][0]["shops"]] == ["Neem Medical"] and not web.get("/api/state?viewer_name=lake").json()["alarms"]
    count = {"batch": "ZK207", "shelf": 17, "back": 0}
    assert web.post("/api/alarms/A1/bottles?viewer_name=civil", json=count).status_code == 403
    assert web.post("/api/alarms/A1/bottles?viewer_name=lake", json=count).status_code == 404
    assert web.post("/api/alarms/A1/bottles?viewer_name=neem", json=count).json()["alarms"][0]["shops"][0]["out"] == 31
    assert web.post("/api/read", json={"hospital": "neem", "note": "4y F, no urine"}).status_code == 403
    # A phone without the visitor's cookie reads the code on the shop's notice.
    phone, key = TestClient(web.app), shop["check"]
    ask = lambda medicine, batch="": phone.get(f"/api/check/{key}?medicine={medicine}&batch={batch}")
    assert ask("Zukovin", "zk 207").json()["told"] == "stop" and ask("Zukovin", "ZK198").json()["told"] == "other batch"
    assert ask("Febzano").json()["told"] == "" and ask("Aspirin").status_code == 404
    assert not re.search(r"civil|devli|asha|sanj|hospital", ask("Zukovin").text.lower())  # no hospital and no patient
    assert phone.get("/api/check/wrong?medicine=Zukovin").status_code == 410
    lab = "/api/alarms/A1/laboratory"
    assert web.post(f"{lab}?viewer_name=neem", json={"harmful": True}).status_code == 403
    assert web.post(f"{lab}?viewer_name=district", json={"harmful": False}).json()["alarms"][0]["state"] == "cleared by the laboratory"
    assert web.post(f"{lab}?viewer_name=district", json={"harmful": True}).status_code == 409
    assert ask("Zukovin", "ZK207").json()["told"] == ""


def record(name):
    return json.loads((Path(__file__).parents[1] / f"data/records/{name}.json").read_text(encoding="utf-8"))


def test_a_record_becomes_a_note_without_a_name():
    coded, words = read_record(record("coded")), read_record(record("in-words"))
    assert coded == ("4y M. Anuria, Vomiting. Creatinine 4.1. Took Zukovin syrup batch ZK-207. Prescribed now: Febzano.",
                     {"sign": "kidney", "medicine": "Zukovin", "batch": "ZK207", "age": 4, "prescribed": "Febzano"})
    assert words[0].startswith("5y F. Facial swelling.") and "peshab nahi hua" in words[0]
    for text in (coded[0], words[0]):
        assert not re.search(r"Demo|Aarav|Diya|99999|Rao|Iyer|99-0000", text)
    assert (read_note(words[0]).sign, words[1]["medicine"], words[1]["batch"], words[1]["age"]) == ("kidney", "Zukovin", "ZK207", 5)


def test_a_record_is_read_for_what_it_says():
    def change(work):
        parts = {}
        visit = record("coded")
        for e in visit["entry"]:
            parts.setdefault(e["resource"]["resourceType"], []).append(e["resource"])
        work(parts, visit)
        return read_record(visit)

    def only_prescribed(parts, _):
        parts["MedicationStatement"][0]["status"] = "entered-in-error"
    note, known = change(only_prescribed)     # a medicine prescribed for the sign cannot be its cause
    assert "Zukovin" not in note and known["medicine"] == "" and settle(read_note(note), known).medicine == ""

    def refuted(parts, _):
        parts["Condition"][0]["verificationStatus"] = {"coding": [{"code": "refuted"}]}
        parts["Observation"][0]["valueQuantity"]["value"] = 0.4
    note, known = change(refuted)
    assert "Anuria" not in note and known["sign"] == "" and read_note(note).sign == ""

    def long_ago(parts, visit):
        section = parts["Composition"][0]["section"][0]
        parts["Composition"][0]["section"].append({"title": "Medical History", "code": {"coding": [{"code": "371529009"}]}, "entry": [section["entry"].pop(0)]})
        parts["Observation"][0]["code"]["coding"][0]["code"] = "14682-9"
        parts["Observation"][0]["valueQuantity"] = {"value": 53, "unit": "umol/L"}
    note, known = change(long_ago)
    assert "Earlier illnesses: Anuria" in note and known["sign"] == "" and "Creatinine 0.6" in note
    for wrong in ([], {"resourceType": "Patient"}, {"resourceType": "Bundle", "entry": [{"resource": {"resourceType": "Patient", "name": [{"text": "X"}]}}, 7, None]}):
        with pytest.raises(NotARecord):
            read_record(wrong)


def test_a_hospitals_software_sends_its_notes():
    from fastapi.testclient import TestClient

    from second_case.app import create_app

    app = create_app()
    web, software = TestClient(app), TestClient(app)  # the software has no cookie, only the address
    web.get("/api/state")
    seen = lambda who: web.get(f"/api/state?viewer_name={who}").json()  # noqa: E731
    assert seen("district")["inbox"] is None and seen("neem")["inbox"] is None and seen("civil")["inbox"]["key"] != seen("devli")["inbox"]["key"]
    for hospital, name in (("civil", "coded"), ("devli", "in-words")):
        sent = software.post(f"/api/inbox/{seen(hospital)['inbox']['key']}", content=json.dumps(record(name)), headers={"content-type": "application/fhir+json"})
        assert sent.status_code == 202 and sent.json()["resourceType"] == "OperationOutcome" and DATA["hospitals"][hospital] in sent.json()["issue"][0]["diagnostics"]
        (waits,) = seen(hospital)["inbox"]["waiting"]
        assert seen("district")["calls"]["total"] == 0 or hospital == "devli"  # nothing is kept before the check
        read = web.post("/api/read", json={"hospital": hospital, "note": waits["note"]}).json()
        assert (read["sign"], read["medicine"], read["batch"]) == ("kidney", "Zukovin", "ZK207") and read["readBy"].startswith("the hospital's record")
        after = web.post("/api/notes", json={"hospital": hospital, "note": waits["note"], "record": waits["id"], "checked": {k: read[k] for k in ("sign", "medicine", "batch", "age")}}).json()
        assert not after["inbox"]["waiting"]
    assert seen("district")["alarms"][0]["level"] == "second case"     # nobody typed a note
    key = seen("asha")["inbox"]["key"]
    assert software.post("/api/inbox/nobody", json=record("coded")).status_code == 404
    assert software.post(f"/api/inbox/{key}", content="{").status_code == 422 and software.post(f"/api/inbox/{key}", json={"resourceType": "Patient"}).status_code == 422
    assert software.post(f"/api/inbox/{key}", content="[" * 100000).status_code == 422 and software.post(f"/api/inbox/{key}", content=" " * 2_000_001).status_code == 413
    codes = [software.post(f"/api/inbox/{key}", json=record("coded")).status_code for _ in range(11)]
    assert codes == [202] * 10 + [429]
    first = seen("asha")["inbox"]["waiting"][0]["id"]
    assert web.post(f"/api/arrived/{first}/drop?viewer_name=civil").status_code == 200 and len(seen("asha")["inbox"]["waiting"]) == 10
    assert len(web.post(f"/api/arrived/{first}/drop?viewer_name=asha").json()["inbox"]["waiting"]) == 9
    web.post("/api/restart")
    assert software.post(f"/api/inbox/{key}", json=record("coded")).status_code == 404  # the address ends with the replay


def test_the_practice_counts_fit_what_was_sent():
    sent = {(r["shop"], r["batch"]): r["packs"] for r in DATA["deliveries"]}
    assert {r["shop"] for r in DATA["deliveries"]} == set(DATA["shops"].values())
    assert all(c["shelf"] + c["back"] <= sent[DATA["shops"][shop], "ZK207"] for shop, c in DATA["counts"].items())


def test_medicine_names():
    assert names("On Febzano, and zukovinn syrup", "Zukovin") and names("ज़ुकोविन सिरप", "Zukovin") and not names("On Febzano", "Zukovin")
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
    """data/real_run.json, made on a real server by eval/real_run.py."""
    text = (Path(__file__).parents[1] / "data/real_run.json").read_text(encoding="utf-8")
    run = json.loads(text)
    made = [line for line in run["log"] if line[4] >= 0]
    assert (len(made), len(run["log"]) - len(made)) == (run["calls"], run["refused"])
    assert run["patients"] == len(DATA["notes"])
    for _, agent, tool, pack, ms in run["log"]:
        use = "write" if any(w in tool for w in WRITES) else "read"
        assert (use in RULES[agent].get(DISTRICT if pack == DISTRICT else "own", ())) == (ms >= 0)
    assert not any(n["note"][:12] in text for n in DATA["notes"])
