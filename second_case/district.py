"""The five agents at work, from a doctor's note to a letter that asks for the sale to stop.

The rules that raise an alarm are plain code. A language model only reads notes. A doctor
decides every alarm, and nothing is sent anywhere without one.
"""
from __future__ import annotations

import base64
import hashlib
import secrets
import threading
from dataclasses import dataclass, field, replace

from .access import DISTRICT, Desk, NotAllowed, Packs, notes_of
from .meko import MekoError
from .reader import SIGNS, Facts, Model, find_batch, find_medicine, read_note
from .records import Records
from .signals import Signal, without_identity

WINDOW = 45        # days in which cases count as similar
CALL, STRONG, KNOWN, ASK, FIRST = "second case", "strong", "known pattern", "ask", "first"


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
    state: str = "waiting for a doctor"
    decided_by: str = ""
    why: str = ""
    letter: str = ""
    letter_hash: str = ""
    shops: list[dict] = field(default_factory=list)
    thread: str = ""
    guide: str = ""     # the passage of the guide that the search found


def judge(new: Signal, others: list[Signal], confirmed: bool = False, turned_down: bool = False) -> tuple[str, list[Signal], list[dict]]:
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
        self.signal_memory: dict[str, str] = {}
        self.usage = {"model": 0}
        self.readings: dict[str, Facts] = {}  # notes that were read, but not saved yet
        self.lock = threading.RLock()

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
            if len(self.readings) >= 20:
                self.readings.clear()
            self.readings[clean] = facts
        return clean, self.readings[clean]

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
            pack = notes_of(hospital)
            reader = self.desk("note_reader", hospital)
            case.thread = reader.thread(pack, f"case-{case.id}", f"Case {case.id}")
            found = f"{SIGNS[facts.sign]['name']}" if facts.sign else "nothing that needs a second look"
            reader.call("memory_add", pack, text=f"Day {day}, case {case.id}: {clean}", conversation_id=case.thread, metadata={"case": case.id, "day": day})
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
            lessons = [k.get("chunk_text", "") for k in found["results"].get("knowledge_base") or []]
            lessons = [t for t in lessons if t.startswith(("Confirmed:", "Turned down:")) and t.endswith(self.mark or ".")]
            confirmed = any(t.startswith("Confirmed:") and new.medicine and new.medicine in t and (not new.batch or new.batch in t or "batch unknown" in t) for t in lessons)
            turned_down = any(a.state == "turned down" and a.medicine == new.medicine and a.sign == new.sign and new.day - a.day < WINDOW for a in self.alarms.values())
            if not new.genuine(self.keys.get(new.hospital)):
                level, counted, left_out = "forged", [], []
            else:
                level, counted, left_out = judge(new, others, confirmed, turned_down)
            left_out += [{"case": s.case, "hospital": s.hospital, "why": "seal does not match, so it was ignored"} for s in forged]
            alarm = self._raise(new, level, counted) if level in (CALL, STRONG, KNOWN) else None
            steps = [f"Search the shared memory: {asked}", "Count exact matches in the records", "Check each seal", "Compare sign, medicine, batch and hospital"]
            if alarm:
                alarm.thread, alarm.guide = thread, alarm.guide or self._guide(watcher, thread, new.sign)
                steps.append("Look up what helps in the shared guide")
            hospitals = len({s.hospital for s in counted})
            did = {
                FIRST: "No alarm. This is remembered as the first case of its kind here." if len(counted) == 1 else f"No alarm yet. {len(counted)} cases, but not from enough hospitals.",
                ASK: "Another hospital has the same sign and also does not know the medicine. Both have been asked.",
                CALL: f"Second case. {len(counted)} patients at {hospitals} hospitals took {new.medicine}. A doctor must check.",
                STRONG: f"{len(counted)} patients at {hospitals} hospitals took {new.medicine}. A doctor must check now.",
                KNOWN: f"One case is enough: doctors have already confirmed {new.medicine}. A doctor must check now.",
                "forged": "Ignored. The seal does not match the hospital it claims to come from.",
            }[level]
            watcher.write_turn(
                DISTRICT, thread, f"New signal: {new.sentence()}", did,
                {FIRST: "One patient can have many causes.", ASK: "Same sign, no medicine named at either hospital.",
                 CALL: "The same sign after the same medicine at two hospitals that do not share notes is unlikely to be chance.",
                 STRONG: "Three or more patients and at least two hospitals.", KNOWN: "The district's shared knowledge has a confirmed pattern for this medicine.",
                 "forged": "Only hospitals that hold a key can add to the count."}[level],
                steps,
                {"level": level, "case": new.case, "day": new.day, "counted": [s.case for s in counted], "left_out": left_out,
                 "found_in_memory": remembered, "lessons": lessons[:3], "guide": alarm.guide[:900] if alarm else ""})
            return alarm

    def _guide(self, watcher: Desk, thread: str, sign: str) -> str:
        """The passage of the shared guide that says what helps. Asked for on its own, because a
        search that names a medicine and a batch finds lessons instead."""
        found = watcher.call("knowledgebase_search", DISTRICT, query=f"What helps: which test for {SIGNS[sign]['name']}", limit=5, conversation_id=thread)
        passages = [k.get("chunk_text", "") for k in found["results"]]
        return next((t for t in passages if "What helps:" in t and SIGNS[sign]["test"].split(" ")[0] in t), "")

    def _raise(self, new: Signal, level: str, counted: list[Signal]) -> Alarm:
        batch = next((s.batch for s in counted if s.batch), "")
        alarm = next((a for a in self.alarms.values() if a.sign == new.sign and a.medicine == new.medicine and a.state != "turned down"
                      and (not a.batch or not batch or a.batch == batch) and new.day - a.day < WINDOW), None)
        if alarm is None:
            alarm = Alarm(f"A{len(self.alarms) + 1}", new.sign, new.medicine, level, new.day, sorted(counted, key=lambda s: s.day), batch)
            self.alarms[alarm.id] = alarm
        else:
            alarm.cases, alarm.batch = sorted(counted, key=lambda s: s.day), alarm.batch or batch
            alarm.level = level if alarm.level == CALL else alarm.level
        alarm.shops = self.records.shops_with(alarm.medicine, alarm.batch)
        return alarm

    def decide(self, alarm_id: str, doctor: str, yes: bool, why: str = "") -> Alarm:
        """A doctor confirms or turns down an alarm. Both teach the district."""
        with self.lock:
            alarm = self.alarms[alarm_id]
            if alarm.state != "waiting for a doctor":
                raise ValueError("This alarm is already decided")
            watcher = self.desk("watcher")
            alarm.decided_by, alarm.why = doctor, why
            name, batch = SIGNS[alarm.sign]["name"], f"batch {alarm.batch}" if alarm.batch else "batch unknown"
            if yes:
                alarm.state, alarm.letter = "confirmed", self._letter(alarm)
                kept = watcher.call("artifact_put", DISTRICT, filename=f"hold-{alarm.medicine.replace(' ', '-').lower()}.md",
                                    content_base64=base64.b64encode(alarm.letter.encode()).decode(), content_type="text/markdown", conversation_id=alarm.thread)
                alarm.letter_hash = kept.get("content_hash") or hashlib.sha256(alarm.letter.encode()).hexdigest()
                lesson = f"Confirmed: {name} after {alarm.medicine}, {batch}. {len(alarm.cases)} patients at {len({s.hospital for s in alarm.cases})} hospitals by day {alarm.day}. One new case is enough to call a doctor."
            else:
                alarm.state = "turned down"
                lesson = f"Turned down: {name} after {alarm.medicine}, {batch}. Reason: {why or 'not given'}. Wait for a third hospital before calling again."
            added = watcher.call("memory_add", DISTRICT, text=lesson + self.mark, conversation_id=alarm.thread, metadata={"alarm": alarm.id})
            promoted = [r["id"] for r in added.get("results", [])]
            if promoted:
                # From one agent's memory to knowledge every hospital's agents can search.
                watcher.call("memory_promote", DISTRICT, conversation_id=alarm.thread, memory_ids=promoted)
            watcher.write_turn(DISTRICT, alarm.thread, f"{doctor} decides alarm {alarm.id}", alarm.state.capitalize() + ("." if not why else f": {why}"),
                               "Only a doctor can decide. The decision becomes shared knowledge.", ["Record the decision", "Write the letter" if yes else "Raise the bar for this medicine", "Promote the lesson"],
                               {"level": "decision", "alarm": alarm.id, "lesson": lesson, "letter": alarm.letter_hash, "day": alarm.day})
            return alarm

    def _letter(self, a: Alarm) -> str:
        shops = "\n".join(f"- {s['shop']}, {s['area']}: {s['packs']} bottles from {s['wholesaler']}" for s in a.shops) or "- Not known"
        rows = "\n".join(f"- Day {s.day}, {self.hospitals.get(s.hospital, s.hospital)}: patient {s.age_band}, {SIGNS[s.sign]['name']}" + (f", batch {s.batch}" if s.batch else "") for s in a.cases)
        return f"""To the Drugs Control Officer

Subject: Please hold the sale of {a.medicine}{f' batch {a.batch}' if a.batch else ''} until it is tested

{len(a.cases)} patients at {len({s.hospital for s in a.cases})} hospitals had {SIGNS[a.sign]['name']} after taking {a.medicine}:
{rows}

Shops that were sent this medicine:
{shops}

Please collect samples from these shops, test them for {SIGNS[a.sign]['test']}, and stop the sale until the result is known.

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


def alone(signals: list[Signal]) -> int | None:
    """The day the first hospital would notice by itself: three alike in its own notes."""
    for s in sorted(signals, key=lambda s: s.day):
        same = [o for o in signals if o.hospital == s.hospital and o.sign == s.sign and s.medicine and o.medicine == s.medicine and s.day - WINDOW < o.day <= s.day]
        if len(same) >= 3:
            return s.day
    return None
