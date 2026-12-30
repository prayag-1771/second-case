"""The five agents at work, from a doctor's note to a letter that asks for the sale to stop.

The rules that raise an alarm are plain code. A language model only reads notes. A doctor
decides every alarm. One thing happens without a doctor: when nobody has decided by the next
day, the shops are asked to put the medicine aside, and a second doctor is called.
"""
from __future__ import annotations

import base64
import hashlib
import secrets
import threading
import time
from collections import Counter
from dataclasses import dataclass, field, replace
from math import comb

from .access import DISTRICT, Desk, NotAllowed, Packs, notes_of
from .fhir import read_record, settle
from .meko import MekoError
from .reader import SIGNS, Facts, Model, find_batch, find_medicine, names, read_note
from .records import Records
from .signals import Count, Signal, Taken, without_identity

WINDOW = 45        # days in which cases count as similar
CALL_AGAIN = 7     # days until the second call to a family whose child was still well
PASS_ON = 1        # days an alarm waits for the district's doctor before the state's doctor is called too
RARE = 0.02        # a doctor is called only if chance would bring such cases together less often than this
ENOUGH = 100       # patients the hospitals must have counted before chance can be worked out
WAITING, CONFIRMED, TURNED_DOWN, CLEARED = "waiting for a doctor", "confirmed", "turned down", "cleared by the laboratory"
OVER = (TURNED_DOWN, CLEARED)  # nobody has to act on these any more
CALL, STRONG, KNOWN, SISTER, COMMON, ASK, FIRST = "second case", "strong", "known pattern", "same maker", "common medicine", "ask", "first"
SAME_MAKER = " From the same maker: "  # in a lesson, before the maker's other medicines


@dataclass
class Case:
    id: str
    hospital: str
    day: int
    note: str
    facts: Facts
    question: str = ""
    signal: Signal | None = None
    thread: str = ""


@dataclass
class Alarm:
    id: str
    sign: str
    medicine: str
    level: str
    day: int
    cases: list[Signal]
    batch: str = ""
    state: str = WAITING
    passed: int = 0     # the day it went on to the state's doctor, because nobody had decided
    decided: int = 0    # the day of the decision
    decided_by: str = ""
    why: str = ""
    letter: str = ""
    letter_hash: str = ""
    lesson: str = ""    # what the decision taught the district
    shops: list[dict] = field(default_factory=list)
    thread: str = ""
    guide: str = ""     # the passage of the guide that the search found
    searched: str | None = None  # the batch the hospitals last searched their old notes for
    counts: str = ""    # the conversation in which the hospitals send their counts
    reach: dict[str, Count] = field(default_factory=dict)  # each hospital's newest count
    odds: dict = field(default_factory=dict)  # how many took it, and how likely the cases are by chance
    maker: str = ""
    sisters: list[str] = field(default_factory=list)  # the maker's other medicines
    lab: str = ""       # what the laboratory found: "harmful" or "clean"
    lab_day: int = 0


@dataclass
class Family:
    """Somebody who was given the medicine and was not ill when a hospital saw them.
    Only that hospital knows who it is. The case code leads to the name in its own register."""
    alarm: str
    case: str
    hospital: str
    found: int               # the day
    state: str = "to call"   # then "no answer", "well", "ill" or "safe"
    called: int = 0          # the day of the last call
    again: int = 0           # the day of the second call, for a family that is well
    tries: int = 0           # calls in a row that nobody answered
    other_batch: str = ""

    def due(self, day: int) -> bool:
        return self.state in ("to call", "no answer") or (self.state == "well" and day >= self.again)


def chance(ill: int, all_ill: int, took: int, patients: int) -> float:
    """How likely it is that `ill` or more of `all_ill` patients took one medicine if it has nothing to do
    with their illness, when `took` of all `patients` take it."""
    share = took / patients
    return sum(comb(all_ill, k) * share**k * (1 - share)**(all_ill - k) for k in range(ill, all_ill + 1))


def judge(new: Signal, others: list[Signal], confirmed: bool = False, turned_down: bool = False, sister: bool = False) -> tuple[str, list[Signal], list[dict]]:
    """Compare a new signal with the recent ones for the same sign.

    Returns the level, the cases that count and why each other one was left out.
    """
    counted, left_out = [new], []
    for s in others:
        if s.case == new.case:
            continue
        if not new.medicine or not s.medicine:
            left_out.append({"case": s.case, "hospital": s.hospital, "why": "medicine not known yet"})
        elif s.medicine != new.medicine:
            left_out.append({"case": s.case, "hospital": s.hospital, "why": f"took {s.medicine}"})
        elif new.batch and s.batch and s.batch != new.batch:
            left_out.append({"case": s.case, "hospital": s.hospital, "why": f"other batch, {s.batch}"})
        else:
            counted.append(s)
    hospitals = {s.hospital for s in counted}
    if not new.medicine:
        unknown = [s for s in others if s.case != new.case and not s.medicine and s.hospital != new.hospital]
        return (ASK if unknown else FIRST), counted, left_out
    if confirmed:
        return KNOWN, counted, left_out
    if sister and not turned_down:
        return SISTER, counted, left_out
    needed = 3 if turned_down else 2
    if len(hospitals) < needed:
        return FIRST, counted, left_out
    return (STRONG if len(counted) >= 3 else CALL), counted, left_out


class District:
    def __init__(self, meko, records: Records, hospitals: dict[str, str], model: Model | None = None, keys: dict[str, bytes] | None = None, replay: str = ""):
        self.meko, self.records, self.hospitals, self.model = meko, records, hospitals, model
        self.packs = Packs(meko)
        # Datapacks are reused, because a free account may make only ten. Each replay is marked,
        # so it does not count what an earlier replay left behind.
        self.replay = replay
        self.mark = f" Replay {replay}." if replay else ""
        self.packs.session = f"-{replay}" if replay else ""
        self.keys = keys or {h: secrets.token_bytes(32) for h in hospitals}
        self.refusals: list[dict] = []
        self.cases: dict[str, Case] = {}
        self.alarms: dict[str, Alarm] = {}
        self.families: dict[tuple[str, str], Family] = {}  # by alarm and case
        self.signal_memory: dict[str, str] = {}
        self.usage = {"model": 0}
        self.readings: dict[str, Facts] = {}  # notes that were read, but not saved yet
        self.lock = threading.RLock()

    def move_to(self, meko, ids: dict[str, str]) -> None:
        """Use another memory. Only before the first note, because nothing is carried over."""
        self.meko = self.packs.meko = meko
        self.packs.ids = ids

    def desk(self, agent: str, hospital: str | None = None) -> Desk:
        return Desk(agent, self.packs, hospital, self.refusals)

    def teach(self, filename: str, content: bytes) -> None:
        """Put a guide into the district's shared knowledge, where the watcher's searches find it."""
        self.desk("watcher").upload(DISTRICT, filename, content)

    # From note to signal, inside one hospital ---------------------------------------------

    def read(self, note: str) -> tuple[str, Facts]:
        """Read a note and keep nothing in the memory, so its doctor can check the reading first."""
        clean = without_identity(note)
        if clean not in self.readings:
            facts = read_note(clean, self.model)
            if len(self.readings) >= 40:
                self.readings.clear()
            self.readings[clean] = facts
        return clean, self.readings[clean]

    def arrive(self, record: dict) -> str:
        """Read a record that a hospital's own software sent. Like a typed note, it is kept nowhere
        until its doctor has checked it."""
        note, known = read_record(record)
        with self.lock:
            clean, facts = self.read(note)
            self.readings[clean] = settle(facts, known)
        return clean

    def admit(self, hospital: str, note: str, day: int, checked: dict | None = None) -> Case:
        """Keep a patient's note. `checked` has the sign, medicine, batch and age as the doctor left them."""
        if hospital not in self.hospitals:
            raise ValueError("Unknown hospital")
        with self.lock:
            clean, facts = self.read(note)
            self.readings.pop(clean, None)
            changed = [k for k, v in (checked or {}).items() if getattr(facts, k) != v]
            facts = replace(facts, **{k: checked[k] for k in changed})
            seen = "" if checked is None else f" The doctor corrected: {', '.join(changed)}." if changed else " The doctor checked it."
            case = Case(secrets.token_hex(4).upper(), hospital, day, clean, facts)
            self.cases[case.id] = case
            self.packs.day = max(self.packs.day, day)
            self._pass_on()
            pack = notes_of(hospital)
            reader = self.desk("note_reader", hospital)
            case.thread = reader.thread(pack, f"case-{case.id}", f"Case {case.id}")
            found = f"{SIGNS[facts.sign]['name']}" if facts.sign else "nothing that needs a second look"
            reader.call("memory_add", pack, text=f"Day {day}, case {case.id}: {clean}{self.mark}", conversation_id=case.thread, metadata={"case": case.id, "day": day})
            reader.write_turn(
                pack, case.thread, "Read this note.", f"Found: {found}. Medicine: {facts.medicine or 'not named'}. Batch: {facts.batch or 'not named'}.",
                f"Read by {facts.read_by}. The name, phone and record number were removed first.{seen}",
                ["Remove the identity", "Read the note", "Keep it in this hospital's own memory"], facts.asdict())
            if facts.tokens:
                self.usage["model"] += facts.tokens
                self._count_tokens(reader, pack, case.thread, facts.tokens)
            if facts.sign:
                if not facts.medicine:
                    self._ask_for_medicine(case)
                self._share(case)
            else:
                for alarm in list(self.alarms.values()):
                    if self._add_family(alarm, case):
                        self._send_counts(alarm, [hospital])
            return case

    def _count_tokens(self, desk: Desk, pack: str, thread: str, tokens: int) -> None:
        """Meko Cloud keeps token counts. The self-hosted server has no such tool, so skip it there."""
        try:
            desk.call("track_token_usage", pack, conversation_id=thread, name="read_note", total_tokens=tokens, model=self.model.name)
        except MekoError:
            pass

    def _ask_for_medicine(self, case: Case) -> None:
        case.question = "What did the patient take in the last 10 days? Please ask for the bottle and read the batch number."
        checker = self.desk("medicine_checker", case.hospital)
        checker.write_turn(
            notes_of(case.hospital), checker.thread(notes_of(case.hospital), f"case-{case.id}", f"Case {case.id}"), "Is anything missing?", case.question,
            "The note has a serious sign but names no medicine. Without it, this case cannot be compared with others.",
            ["Check the note for a medicine", "Ask the nurse"], {"missing": "medicine"})

    def answer(self, case_id: str, text: str) -> Case:
        """The nurse answers the checker's question."""
        with self.lock:
            case = self.cases[case_id]
            medicine, batch = find_medicine(text), find_batch(text)
            pack = notes_of(case.hospital)
            checker = self.desk("medicine_checker", case.hospital)
            thread = checker.thread(pack, f"case-{case.id}", f"Case {case.id}")
            if not medicine:
                checker.write_turn(pack, thread, without_identity(text), "I do not know this medicine. The case stays open.", "No known medicine is close to this name.", ["Compare with the medicine list"], {})
                return case
            case.facts.medicine, case.facts.batch, case.question = medicine, batch or case.facts.batch, ""
            checker.call("memory_add", pack, text=f"Case {case.id} took {medicine}" + (f", batch {batch}" if batch else ""), conversation_id=thread, metadata={"case": case.id})
            checker.write_turn(pack, thread, without_identity(text), f"Noted: {medicine}" + (f", batch {batch}." if batch else "."), "The nurse read it from the bottle.", ["Match the name with the medicine list", "Update the case"], {"medicine": medicine, "batch": batch})
            self._share(case)
            return case

    def _share(self, case: Case) -> None:
        """Send the signal. It is built from fixed fields, so no text from the note can slip in."""
        f = case.facts
        version = case.signal.version + 1 if case.signal else 1
        signal = Signal(case.id, version, case.hospital, f.sign, f.age_band, f.medicine, f.batch, case.day).sealed(self.keys[case.hospital])
        case.signal = signal
        sharer = self.desk("signal_sharer", case.hospital)
        added = sharer.call("memory_add", DISTRICT, text=signal.sentence() + self.mark, metadata={**signal.asdict(), "replay": self.replay})
        self.signal_memory[signal.case] = added["results"][0]["id"] if added.get("results") else ""
        self.records.keep(signal)
        self.look(signal)

    # Across the district -------------------------------------------------------------------

    def look(self, new: Signal) -> Alarm | None:
        """The watcher compares one new signal with everything the district remembers."""
        with self.lock:
            watcher = self.desk("watcher")
            thread = watcher.thread(DISTRICT, f"watch-{new.sign}-{new.medicine or 'unknown'}", f"{SIGNS[new.sign]['name']}, {new.medicine or 'medicine unknown'}")
            asked = f"{SIGNS[new.sign]['name']} after {new.medicine or 'an unknown medicine'}" + (f" batch {new.batch}" if new.batch else "")
            found = watcher.call("context_search", DISTRICT, query=asked + self.mark, limit=10, conversation_id=thread)
            pool = {s.case: s for s in self.records.recent(new.sign, new.day, WINDOW)}
            remembered = 0
            for hit in found["results"].get("memory") or []:
                if (hit.get("metadata") or {}).get("replay", "") != self.replay:
                    continue
                try:
                    s = Signal(**{k: v for k, v in (hit.get("metadata") or {}).items() if k in Signal.__dataclass_fields__})
                except TypeError:
                    continue
                remembered += 1
                if s.sign == new.sign and new.day - WINDOW < s.day <= new.day and (s.case not in pool or s.version > pool[s.case].version):
                    pool[s.case] = s
            forged = [s for s in pool.values() if not s.genuine(self.keys.get(s.hospital))]
            others = [s for s in pool.values() if s not in forged]
            # What doctors and laboratories have settled is asked for on its own. Meko's cloud answers the
            # question above from its memories, and then leaves the shared knowledge out.
            settled = watcher.call("knowledgebase_search", DISTRICT, query=f"Confirmed, tested or cleared: {asked}{self.mark}", limit=6, conversation_id=thread)["results"] if new.medicine else []
            lessons = list(dict.fromkeys(k.get("chunk_text", "") for k in [*(found["results"].get("knowledge_base") or []), *settled]))
            lessons = [t for t in lessons if t.startswith(("Confirmed:", "Turned down:")) and t.endswith(self.mark or ".")]
            confirmed, sister = self._learned(new, lessons)
            turned_down = any(a.state == TURNED_DOWN and a.medicine == new.medicine and a.sign == new.sign and new.day - a.day < WINDOW for a in self.alarms.values())
            odds = {}
            if not new.genuine(self.keys.get(new.hospital)):
                level, counted, left_out = "forged", [], []
            else:
                level, counted, left_out = judge(new, others, confirmed, turned_down, bool(sister))
                if level in (CALL, STRONG):
                    odds = self._odds(watcher, thread, new, counted, others)
                    if odds["chance"] >= RARE:
                        level = COMMON
            left_out += [{"case": s.case, "hospital": s.hospital, "why": "seal does not match, so it was ignored"} for s in forged]
            alarm = self._raise(new, level, counted) if level in (CALL, STRONG, KNOWN, SISTER) else None
            steps = [f"Search the shared memory: {asked}", *(["Ask the shared knowledge what doctors have settled"] if settled else []), "Count exact matches in the records", "Check each seal", "Compare sign, medicine, batch and hospital"]
            if odds:
                steps.append("Ask every hospital how many patients took this medicine and stayed well")
            if alarm:
                alarm.odds = odds or alarm.odds
                alarm.thread, alarm.guide = thread, alarm.guide or self._guide(watcher, thread, new.sign)
                steps.append("Look up what helps in the shared guide")
            hospitals = len({s.hospital for s in counted})
            did = {
                FIRST: "No alarm. This is remembered as the first case of its kind here." if len(counted) == 1 else f"No alarm yet. {len(counted)} cases, but not from enough hospitals.",
                ASK: "Another hospital has the same sign and also does not know the medicine. Both have been asked.",
                CALL: f"Second case. {len(counted)} patients at {hospitals} hospitals took {new.medicine}. A doctor must check.",
                STRONG: f"{len(counted)} patients at {hospitals} hospitals took {new.medicine}. A doctor must check now.",
                KNOWN: f"One case is enough: doctors have already confirmed {new.medicine}. A doctor must check now.",
                SISTER: f"One case is enough: {new.medicine} comes from the same maker as {sister}, which doctors have confirmed. A doctor must check now.",
                COMMON: f"No alarm yet. {len(counted)} patients took {new.medicine}, but so do many who are well. The next similar case is weighed again.",
                "forged": "Ignored. The seal does not match the hospital it claims to come from.",
            }[level]
            watcher.write_turn(
                DISTRICT, thread, f"New signal: {new.sentence()}", did,
                {FIRST: "One patient can have many causes.", ASK: "Same sign, no medicine named at either hospital.",
                 CALL: "The same sign after the same medicine at two hospitals that do not share notes. " + _said(odds),
                 COMMON: "A medicine that many people take is also taken by those who fall ill for other reasons. " + _said(odds),
                 SISTER: "In past poisonings, several syrups of one maker were contaminated at the same time.",
                 STRONG: "Three or more patients and at least two hospitals.", KNOWN: "The district's shared knowledge has a confirmed pattern for this medicine.",
                 "forged": "Only hospitals that hold a key can add to the count."}[level],
                steps,
                {"level": level, "case": new.case, "day": new.day, "counted": [s.case for s in counted], "left_out": left_out,
                 "found_in_memory": remembered, "lessons": lessons[:3], "odds": odds, "guide": alarm.guide[:900] if alarm else ""})
            if alarm and alarm.searched != alarm.batch:
                self._look_back(alarm)
            return alarm

    def _learned(self, new: Signal, lessons: list[str]) -> tuple[bool, str]:
        """What the shared lessons say about a new case: whether its medicine is confirmed, and which confirmed
        medicine comes from the same maker. What a laboratory has cleared no longer counts."""
        known, sister = False, ""
        for text in lessons:
            if not new.medicine or not text.startswith("Confirmed:"):
                continue
            about, _, same_maker = text.partition(SAME_MAKER)
            alarm = next((a for a in self.alarms.values() if a.lesson and text.startswith(a.lesson)), None)
            if alarm.state == CLEARED if alarm else any(t.startswith("Cleared:") and f"in {about.partition(' after ')[2].partition(',')[0]}" in t for t in lessons):
                continue
            if new.medicine in about:
                known = known or not new.batch or new.batch in about or "batch unknown" in about
            elif new.medicine in same_maker:
                sister = about.partition(" after ")[2].partition(",")[0]
        return known, sister

    def _odds(self, watcher: Desk, thread: str, new: Signal, counted: list[Signal], others: list[Signal]) -> dict:
        """Ask every hospital how many of its patients took each medicine, and work out how likely the cases
        are if the medicine has nothing to do with them. Only sealed numbers leave a hospital."""
        room = ""
        for hospital in self.hospitals:
            sharer = self.desk("signal_sharer", hospital)
            room = room or sharer.thread(DISTRICT, "how-many-took-it", "How many patients took each medicine")
            seen = Counter(self.records.taken_at(hospital)) + Counter(c.facts.medicine for c in self.cases.values() if c.hospital == hospital and c.facts.medicine)
            told = Taken(hospital, new.day, dict(seen)).sealed(self.keys[hospital])
            sharer.write_turn(DISTRICT, room, "How many patients took each medicine in the last weeks, ill or well?", told.sentence(),
                              "Only numbers leave the hospital.", ["Count this hospital's own notes", "Seal the numbers"], told.asdict())
        for pause in (0, 1, 2, 3, 5, 8):  # a Meko server writes turns in the background: wait until every number has arrived
            time.sleep(pause)
            sent = [m for m in watcher.call("conversation_get", DISTRICT, conversation_id=room, include_messages=True, owner="signal_sharer")["messages"] if m.get("metadata")]
            if set(self.hospitals) <= {m["metadata"].get("hospital") for m in sent if m["metadata"].get("day") == new.day}:
                break
        newest = {t.hospital: t.patients for t in (Taken(**m["metadata"]) for m in sent) if t.genuine(self.keys.get(t.hospital))}
        took, patients = sum(p.get(new.medicine, 0) for p in newest.values()), sum(sum(p.values()) for p in newest.values())
        ill = len(counted)
        named = 1 + sum(1 for s in others if s.medicine and s.case != new.case)
        if patients < ENOUGH:  # too few to say how common the medicine is, so the cases stand on their own
            return {"took": took, "patients": 0, "ill": ill, "others_ill": named - ill, "chance": 0.0}
        return {"took": took, "patients": patients, "ill": ill, "others_ill": named - ill, "chance": float(f"{chance(ill, named, took, patients):.3g}")}

    def _guide(self, watcher: Desk, thread: str, sign: str) -> str:
        """The passage of the shared guide that says what helps. Asked for on its own, because a
        search that names a medicine and a batch finds lessons instead."""
        found = watcher.call("knowledgebase_search", DISTRICT, query=f"What helps: which test for {SIGNS[sign]['name']}", limit=5, conversation_id=thread)
        passages = [k.get("chunk_text", "") for k in found["results"]]
        return next((t for t in passages if "What helps:" in t and SIGNS[sign]["test"].split(" ")[0] in t), "")

    def _raise(self, new: Signal, level: str, counted: list[Signal]) -> Alarm:
        batch = next((s.batch for s in counted if s.batch), "")
        alarm = next((a for a in self.alarms.values() if a.sign == new.sign and a.medicine == new.medicine and a.state not in OVER
                      and (not a.batch or not batch or a.batch == batch) and new.day - a.day < WINDOW), None)
        if alarm is None:
            alarm = Alarm(f"A{len(self.alarms) + 1}", new.sign, new.medicine, level, new.day, sorted(counted, key=lambda s: s.day), batch)
            alarm.maker, alarm.sisters = self.records.maker(new.medicine)
            self.alarms[alarm.id] = alarm
        else:
            alarm.cases, alarm.batch = sorted(counted, key=lambda s: s.day), alarm.batch or batch
            alarm.level = level if alarm.level == CALL else alarm.level
        alarm.shops = self.records.shops_with(alarm.medicine, alarm.batch)
        return alarm

    def _pass_on(self) -> None:
        """An alarm that nobody has answered does not stay with one person. The shops put the medicine
        aside, and the state's doctor can decide too. Any decision ends it."""
        day = self.packs.day
        for alarm in self.alarms.values():
            if alarm.state != WAITING or alarm.passed or day - alarm.day < PASS_ON:
                continue
            alarm.passed = day
            shops = len({s["shop"] for s in alarm.shops})
            named = alarm.medicine + (f" batch {alarm.batch}" if alarm.batch else "")
            self.desk("watcher").write_turn(
                DISTRICT, alarm.thread, f"Has a doctor decided about {named}?",
                f"No, not since day {alarm.day}. The state doctor is called too" + (f", and {shops} {'shop is' if shops == 1 else 'shops are'} asked to put it aside until a doctor decides." if shops else "."),
                "A few days without one medicine can be made good. Another sick child cannot.",
                ["Look for a decision", "Call the state doctor", "Ask the shops that were sent it to put it aside"],
                {"level": "passed on", "alarm": alarm.id, "day": day, "waited": day - alarm.day, "shops": shops})

    # Reaching everyone who was given the medicine -------------------------------------------

    def _look_back(self, alarm: Alarm) -> None:
        """Every hospital searches its own old notes for others who were given this medicine. They
        were well when they were seen, so no signal was ever sent about them."""
        alarm.searched = alarm.batch
        named = alarm.medicine + (f" batch {alarm.batch}" if alarm.batch else "")
        for hospital in self.hospitals:
            pack, reader = notes_of(hospital), self.desk("note_reader", hospital)
            hits = reader.call("memory_search", pack, query=f"Who was given {named}?{self.mark}", limit=20)["results"]
            remembered = {(hit.get("metadata") or {}).get("case") for hit in hits}
            # The search finds the closest notes. The register makes sure that none is missed.
            fresh = [c for c in self.cases.values() if c.hospital == hospital and self._add_family(alarm, c)]
            if fresh:
                reader.write_turn(
                    pack, reader.standing(pack), f"Who else was given {named}?", f"{len(fresh)} more: {', '.join(f'case {c.id} of day {c.day}' for c in fresh)}.",
                    "They were not ill when they were seen. Their families must hear about it before they are.",
                    ["Search this hospital's own notes", "Read each note again for this medicine", "Leave out other batches", "List whom to call"],
                    {"alarm": alarm.id, "cases": [c.id for c in fresh], "found_in_memory": sum(c.id in remembered for c in fresh)})
        self._send_counts(alarm, list(self.hospitals))

    def _add_family(self, alarm: Alarm, case: Case) -> bool:
        """List a patient for a call if the note names the medicine and the patient is not ill."""
        given = case.facts.medicine == alarm.medicine or names(case.note, alarm.medicine)
        other = case.facts.medicine == alarm.medicine and case.facts.batch and alarm.batch and case.facts.batch != alarm.batch
        listed = any(f.case == case.id and self.alarms[f.alarm].medicine == alarm.medicine and self.alarms[f.alarm].state not in OVER for f in self.families.values())
        if not given or other or listed or case.facts.sign or alarm.state in OVER or abs(self.packs.day - case.day) >= WINDOW:
            return False
        self.families[alarm.id, case.id] = Family(alarm.id, case.id, case.hospital, self.packs.day)
        return True

    def called(self, alarm_id: str, case_id: str, said: str, batch: str = "") -> Family:
        """The hospital called one family. `said` is "well", "ill" or "no answer"."""
        with self.lock:
            family, alarm, case, day = self.families[alarm_id, case_id], self.alarms[alarm_id], self.cases[case_id], self.packs.day
            if alarm.state in OVER:
                raise ValueError("This alarm is over, so nobody needs a call")
            if not family.due(day):
                raise ValueError(f"The second call is on day {family.again}" if family.state == "well" else "This family needs no more calls")
            if said != "no answer":
                case.facts.batch = batch or case.facts.batch
            another = bool(case.facts.batch and alarm.batch and case.facts.batch != alarm.batch)
            second = family.state == "well"
            family.called, family.tries = day, family.tries + 1 if said == "no answer" else 0
            if said == "ill":
                family.state, did = "ill", "The patient is ill now and is coming in."
            elif said == "no answer":
                family.state, did = family.state if second else "no answer", "Nobody answered. Try again."
            elif another:
                family.state, family.other_batch, did = "safe", case.facts.batch, f"The bottle is from another batch, {case.facts.batch}."
            elif second:
                family.state, did = "safe", "Still well at the second call."
            else:
                family.state, family.again, did = "well", day + CALL_AGAIN, f"Well, and has stopped the medicine. Call again on day {day + CALL_AGAIN}."
            checker, pack = self.desk("medicine_checker", case.hospital), notes_of(case.hospital)
            checker.write_turn(pack, checker.standing(pack), f"Day {day}: the hospital called the family of case {case.id} about {alarm.medicine}", did,
                               "Signs can come days after the last dose, so a family that is well is called twice.",
                               ["Ask them to stop the medicine and keep the bottle", "Ask for the batch number", "Ask about the sign"],
                               {"alarm": alarm.id, "case": case.id, "said": said, "batch": case.facts.batch, "day": day})
            self._send_counts(alarm, [case.hospital])
            return family

    def _send_counts(self, alarm: Alarm, hospitals: list[str]) -> None:
        """Hospitals tell the district how many families they found and reached. The watcher adds it up."""
        for hospital in hospitals:
            ours = Counter(f.state for f in self.families.values() if (f.alarm, f.hospital) == (alarm.id, hospital))
            found, waiting = sum(ours.values()), ours["to call"] + ours["no answer"]
            count = Count(alarm.id, hospital, self.packs.day, found, found - waiting, ours["ill"], ours["safe"]).sealed(self.keys[hospital])
            sharer = self.desk("signal_sharer", hospital)
            alarm.counts = alarm.counts or sharer.thread(DISTRICT, f"families-{alarm.id}", f"Families to reach about {alarm.medicine}")
            sharer.write_turn(DISTRICT, alarm.counts, "How many families did you find, and how many did you reach?", count.sentence(),
                              "Only numbers leave the hospital. Who they are stays there.", ["Count the families", "Seal the count"], count.asdict())
        watcher = self.desk("watcher")
        sent = watcher.call("conversation_get", DISTRICT, conversation_id=alarm.counts, include_messages=True, owner="signal_sharer")["messages"]
        for count in (Count(**m["metadata"]) for m in sent):
            if count.genuine(self.keys.get(count.hospital)):
                alarm.reach[count.hospital] = count
        found, reached, ill, safe = (sum(getattr(c, k) for c in alarm.reach.values()) for k in ("found", "reached", "ill", "safe"))
        if len(hospitals) > 1:
            asked = f"Who else was given {alarm.medicine}?"
            did = f"All {len(hospitals)} hospitals searched their own notes. " + (f"{found} more {'patient was' if found == 1 else 'patients were'} given it, and not ill then." if found else "Nobody else was given it.")
        else:
            asked = f"{self.hospitals[hospitals[0]]} sends a new count"
            did = f"{reached} of {found} families reached, {ill} ill, {safe} safe."
        watcher.write_turn(DISTRICT, alarm.thread, asked, did, "Whoever was given it must hear about it before they fall ill.",
                           ["Read every hospital's count", "Check each seal", "Add them up"], {"level": "families", "day": self.packs.day, "found": found, "reached": reached, "ill": ill, "safe": safe})

    def count_bottles(self, alarm_id: str, shop: str, batch: str, shelf: int, back: int) -> Alarm:
        """A shop counts what is on its shelf and what customers brought back. The rest is still out."""
        with self.lock:
            alarm = self.alarms[alarm_id]
            if alarm.state != CONFIRMED:
                raise ValueError("Shops count after the doctor has confirmed the alarm")
            sent = next((s for s in alarm.shops if (s["shop"], s["batch"]) == (shop, batch)), None)
            if sent is None:
                raise KeyError(shop)
            if shelf + back > sent["packs"]:
                raise ValueError(f"That is more than the {sent['packs']} bottles that were sent. Please count again.")
            self.records.count(shop, alarm.medicine, batch, shelf, back, self.packs.day)
            alarm.shops = self.records.shops_with(alarm.medicine, alarm.batch)
            out = sum(s["packs"] if s["out"] is None else s["out"] for s in alarm.shops)
            self.desk("watcher").write_turn(
                DISTRICT, alarm.thread, f"{shop} counts batch {batch}", f"{shop} was sent {sent['packs']}: {shelf} on the shelf, {back} brought back, {sent['packs'] - shelf - back} still out.",
                "A bottle at home can still harm somebody.", ["Take the shelf and the returned bottles from what was sent", "Add up all shops"],
                {"level": "bottles", "day": self.packs.day, "shop": shop, "shelf": shelf, "back": back, "out": out})
            return alarm

    # The doctor's decision -------------------------------------------------------------------

    def decide(self, alarm_id: str, doctor: str, yes: bool, why: str = "") -> Alarm:
        """A doctor confirms or turns down an alarm. Both teach the district."""
        with self.lock:
            alarm = self.alarms[alarm_id]
            if alarm.state != WAITING:
                raise ValueError("This alarm is already decided")
            watcher = self.desk("watcher")
            alarm.decided_by, alarm.why, alarm.decided = doctor, why, self.packs.day
            name, batch = SIGNS[alarm.sign]["name"], f"batch {alarm.batch}" if alarm.batch else "batch unknown"
            if yes:
                alarm.state, alarm.letter = CONFIRMED, self._letter(alarm)
                kept = watcher.call("artifact_put", DISTRICT, filename=f"hold-{alarm.medicine.replace(' ', '-').lower()}.md",
                                    content_base64=base64.b64encode(alarm.letter.encode()).decode(), content_type="text/markdown", conversation_id=alarm.thread)
                alarm.letter_hash = kept.get("content_hash") or hashlib.sha256(alarm.letter.encode()).hexdigest()
                hospitals = len({s.hospital for s in alarm.cases})
                lesson = f"Confirmed: {name} after {alarm.medicine}, {batch}. {_many(len(alarm.cases), 'patient')} at {_many(hospitals, 'hospital')} by day {alarm.day}. One new case is enough to call a doctor."
                if alarm.sisters:
                    lesson += f"{SAME_MAKER}{', '.join(alarm.sisters)}."
            else:
                alarm.state = TURNED_DOWN
                lesson = f"Turned down: {name} after {alarm.medicine}, {batch}. Reason: {why or 'not given'}. Wait for a third hospital before calling again."
            alarm.lesson = lesson
            self._teach_all(watcher, alarm, lesson)
            watcher.write_turn(DISTRICT, alarm.thread, f"{doctor} decides alarm {alarm.id}", alarm.state.capitalize() + ("." if not why else f": {why}"),
                               "Only a doctor can decide. The decision becomes shared knowledge.", ["Record the decision", "Write the letter" if yes else "Raise the bar for this medicine", "Promote the lesson"],
                               {"level": "decision", "alarm": alarm.id, "lesson": lesson, "letter": alarm.letter_hash, "day": alarm.decided})
            return alarm

    def _teach_all(self, watcher: Desk, alarm: Alarm, lesson: str) -> None:
        """Turn one agent's memory into knowledge that every hospital's agents can search."""
        added = watcher.call("memory_add", DISTRICT, text=lesson + self.mark, conversation_id=alarm.thread, metadata={"alarm": alarm.id})
        promoted = [r["id"] for r in added.get("results", [])]
        if promoted:
            watcher.call("memory_promote", DISTRICT, conversation_id=alarm.thread, memory_ids=promoted)

    def tested(self, alarm_id: str, doctor: str, harmful: bool) -> Alarm:
        """The laboratory's answer about the bottles. A clean result ends the alarm and takes back what it
        taught: one case is then no longer enough."""
        with self.lock:
            alarm = self.alarms[alarm_id]
            if alarm.state != CONFIRMED or alarm.lab:
                raise ValueError("The laboratory's answer belongs to a confirmed alarm, and it comes once")
            alarm.lab, alarm.lab_day = "harmful" if harmful else "clean", self.packs.day
            named, test = alarm.medicine + (f" batch {alarm.batch}" if alarm.batch else ""), SIGNS[alarm.sign]["test"]
            if harmful:
                lesson = f"Tested: {named} contained a harmful liquid. The laboratory looked for {test}." + (f" The maker, {alarm.maker}, also makes {', '.join(alarm.sisters)}: test it too." if alarm.sisters else "")
            else:
                alarm.state = CLEARED
                lesson = f"Cleared: the laboratory found no {test} in {named}. The earlier lesson no longer counts."
            watcher = self.desk("watcher")
            self._teach_all(watcher, alarm, lesson)
            watcher.write_turn(DISTRICT, alarm.thread, f"{doctor} enters the laboratory's answer for {named}", lesson,
                               "A test of the bottle settles what the pattern could only suggest.", ["Record the answer", "Keep the alarm" if harmful else "End the alarm and take back the lesson", "Promote what was learned"],
                               {"level": "laboratory", "alarm": alarm.id, "harmful": harmful, "lesson": lesson, "day": alarm.lab_day})
            return alarm

    def told(self, medicine: str, batch: str = "") -> str:
        """What a family may be told about the bottle in their hand: "stop", "hold", "other batch" or "".
        An empty answer means that no alarm is known here. It never means that a medicine is safe."""
        best = ""
        for a in self.alarms.values():
            if a.medicine != medicine or a.state in OVER or not (a.state == CONFIRMED or a.passed):
                continue
            if batch and a.batch and batch != a.batch:
                best = best or "other batch"
            elif a.state == CONFIRMED:
                return "stop"
            else:
                best = "hold"
        return best

    def _letter(self, a: Alarm) -> str:
        shops = "\n".join(f"- {s['shop']}, {s['area']}: {s['packs']} bottles from {s['wholesaler']}" for s in a.shops) or "- Not known"
        rows = "\n".join(f"- Day {s.day}, {self.hospitals.get(s.hospital, s.hospital)}: patient {s.age_band}, {SIGNS[s.sign]['name']}" + (f", batch {s.batch}" if s.batch else "") for s in a.cases)
        found = sum(c.found for c in a.reach.values())
        others = f"\n{found} more {'patient was' if found == 1 else 'patients were'} given it and {'was' if found == 1 else 'were'} not ill then. The hospitals are calling {'the family' if found == 1 else 'the families'}.\n" if found else ""
        odds = f"\nIn the last weeks the hospitals saw {a.odds['took']} patients who took {a.medicine}, out of {a.odds['patients']} who took any medicine on their lists. {_said(a.odds)}\n" if a.odds.get("patients") else ""
        maker = f"\n{a.maker} makes {a.medicine}. It also makes {', '.join(a.sisters)}. Please test that too.\n" if a.sisters else ""
        return f"""To the Drugs Control Officer

Subject: Please hold the sale of {a.medicine}{f' batch {a.batch}' if a.batch else ''} until it is tested

{_many(len(a.cases), 'patient')} at {_many(len({s.hospital for s in a.cases}), 'hospital')} had {SIGNS[a.sign]['name']} after taking {a.medicine}:
{rows}
{odds}{others}
Shops that were sent this medicine{f', and were asked on day {a.passed} to put it aside' if a.passed else ''}:
{shops}

Please collect samples from these shops, test them for {SIGNS[a.sign]['test']}, and stop the sale until the result is known.
{maker}
This is an early warning, not proof. {a.decided_by} checked the cases before this letter was written. It contains no patient's name.
"""

    # Looking back --------------------------------------------------------------------------

    def trail(self, thread: str) -> list[dict]:
        """The auditor reads the decision trail back from the shared memory."""
        return self.desk("auditor").call("conversation_get", DISTRICT, conversation_id=thread, include_messages=True, owner="watcher")["messages"]

    def changed_on_the_way(self, case_id: str, medicine: str) -> bool:
        """Show what the seal is for: change one field of a real signal and check it again."""
        signal = self.cases[case_id].signal
        return replace(signal, medicine=medicine).genuine(self.keys[signal.hospital])

    def try_to_open(self, agent: str, pack: str) -> str:
        """Show that an agent cannot open a datapack that is not on its list."""
        try:
            self.desk(agent).call("memory_search", pack, query="patient", limit=1)
        except NotAllowed as no:
            return str(no)
        return ""


def _many(n: int, thing: str) -> str:
    return f"{n} {thing}" + ("" if n == 1 else "s")


def _said(odds: dict) -> str:
    """The odds in words a doctor can weigh."""
    if not odds.get("patients"):
        return "No hospital could say how many took it and stayed well."
    if odds["chance"] >= RARE:
        return f"If the medicine had nothing to do with it, this would still happen about {max(1, round(odds['chance'] * 100))} times in 100."
    if odds["chance"] < 1e-6:
        return "If the medicine had nothing to do with it, this would happen less than once in a million times."
    return f"If the medicine had nothing to do with it, this would happen about once in {_round(1 / odds['chance']):,} times."


def _round(n: float) -> int:
    """Two figures are enough: 1 in 74, 1 in 1,200."""
    step = 10 ** max(0, len(str(int(n))) - 2)
    return int(round(n / step) * step)


def alone(signals: list[Signal]) -> int | None:
    """The day the first hospital would notice by itself: three alike in its own notes."""
    for s in sorted(signals, key=lambda s: s.day):
        same = [o for o in signals if o.hospital == s.hospital and o.sign == s.sign and s.medicine and o.medicine == s.medicine and s.day - WINDOW < o.day <= s.day]
        if len(same) >= 3:
            return s.day
    return None
