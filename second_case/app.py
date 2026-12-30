"""The web app: a case board for the hospitals and the district's doctor.

Run: python -m second_case.app
"""
from __future__ import annotations

import json
import os
import re
import secrets
import threading
from collections import Counter, OrderedDict
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .access import DISTRICT, RULES, notes_of
from .district import CONFIRMED, OVER, Alarm, District, _said, alone
from .fhir import NotARecord
from .meko import CLOUD_URL, LocalMeko, MekoCloud, MekoError
from .reader import MEDICINES, SIGNS, Model
from .records import Records
from .rooms import Rooms

ROOT = Path(__file__).parents[1]
DATA = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))
DOCTOR, STATE = "district", "state"
DOCTORS = {DOCTOR: "The district doctor", STATE: "The state doctor"}  # who can decide an alarm
MOST_NOTES = 120  # in one replay
MOST_READS = 240  # notes read before saving, in one replay
MOST_ARRIVED = 10  # records that wait for a check, at one hospital
MOST_BYTES = 2_000_000  # in one record
LINES = 24  # of the log of calls to the shared memory, newest first


class Desk:
    """One visitor's replay of the invented district."""

    def __init__(self, desks: "Desks"):
        self.desks, self.lock, self.records, self.room = desks, threading.RLock(), None, None
        self.restart()

    def restart(self):
        with self.lock:
            self.leave()
            replay = secrets.token_hex(3).upper()
            self.records = self.desks.records.of(replay)
            self.district = District(self.desks.meko or LocalMeko(), self.records, DATA["hospitals"], self.desks.model, replay=replay)
            if self.desks.meko:
                self.district.packs.ids = self.desks.packs  # the same datapacks for everyone, so look them up once
            elif self.desks.rooms:
                self.room = None
                self.desks.rooms.prepare()
            self.next = 0
            self.day = 0
            self.reads = 0
            # Where each hospital's own software sends its records, and the ones that wait for a check.
            self.inbox = {h: secrets.token_urlsafe(12) for h in DATA["hospitals"]}
            self.arrived: dict[str, dict[str, str]] = {h: {} for h in DATA["hospitals"]}
            self.public = secrets.token_urlsafe(9)  # in the code on a shop's notice, which any phone can open

    def admit(self, hospital: str, note: str, day: int, checked: dict | None = None):
        if len(self.district.cases) >= MOST_NOTES:
            raise HTTPException(409, "This replay is full. Start again to add more notes.")
        if not self.district.cases:  # not on opening the page, so a visit that plays nothing asks Meko nothing
            if self.desks.rooms:
                self.room = self.desks.rooms.get()
                if self.room:
                    self.district.move_to(self.room.meko, self.room.packs)
            self.district.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
        self.day = max(self.day, day)
        self.district.admit(hospital, note, self.day, checked)

    def arrive(self, hospital: str, record: dict) -> None:
        with self.lock:
            if len(self.arrived[hospital]) >= MOST_ARRIVED:
                raise HTTPException(429, "Ten records already wait for a check here")
            if self.reads >= MOST_READS:
                raise HTTPException(409, "This replay is full. Start again to add more notes.")
            self.reads += 1
            self.arrived[hospital][secrets.token_hex(3)] = self.district.arrive(record)

    @property
    def memory(self) -> str:
        """What this replay runs on, or will run on. Empty while a Meko server is being opened for it."""
        promised = self.desks.rooms.promise() if self.desks.rooms and not self.district.cases else None
        return self.district.meko.name if promised is None else promised

    def leave(self):
        if self.records:
            self.records.clear()


class Desks:
    """Every visitor gets a replay of their own. When there are too many, one that nobody has started
    is let go first, then the one that nobody has used for longest."""

    def __init__(self, most: int = 50):
        key = os.environ.get("MEKO_API_KEY", "")
        self.meko = MekoCloud(key, os.environ.get("MEKO_MCP_URL") or CLOUD_URL) if key else None
        room = os.environ.get("ROOM_URL", "")
        self.rooms = Rooms(room, os.environ.get("ROOM_KEY", "")) if room and not self.meko else None
        self.model = Model.from_env()
        self.records = Records(os.environ.get("DATABASE_URL", ""))
        self.records.stock(DATA)
        self.packs: dict[str, str] = {}
        self.most, self.lock, self.open = most, threading.Lock(), OrderedDict()

    def find(self, visitor: str) -> Desk | None:
        with self.lock:
            desk = self.open.get(visitor)
            if desk and desk.room and not desk.room.open:  # its memory is gone, so it cannot go on
                self.open.pop(visitor).leave()
                return None
            if desk:
                self.open.move_to_end(visitor)
        if desk and desk.room:
            self.rooms.keep(desk.room)
        return desk

    def inbox(self, key: str) -> tuple[Desk, str] | None:
        """The desk and the hospital that a record is addressed to."""
        with self.lock:
            to = next(((v, h) for v, d in self.open.items() for h, k in d.inbox.items() if secrets.compare_digest(k.encode(), key.encode())), None)
        desk = self.find(to[0]) if to else None
        return (desk, to[1]) if desk else None

    def public(self, key: str) -> Desk | None:
        """The replay that a shop's notice belongs to."""
        with self.lock:
            return next((d for d in self.open.values() if secrets.compare_digest(d.public.encode(), key.encode())), None)

    def new(self) -> tuple[str, Desk]:
        visitor, desk, gone = secrets.token_urlsafe(18), Desk(self), []
        with self.lock:
            while len(self.open) >= self.most:
                unused = next((v for v, d in self.open.items() if not d.district.cases), None)
                gone.append(self.open.pop(unused or next(iter(self.open))))
            self.open[visitor] = desk
        for old in gone:
            old.leave()
        return visitor, desk


def concerns(d: District, a: Alarm, viewer: str) -> bool:
    """Whether an alarm is shown at this seat."""
    if viewer == STATE:
        return bool(a.passed)
    if viewer not in DATA["shops"]:
        return True
    # A shop hears of an alarm once it is confirmed, or once nobody has decided for a day. It also
    # hears how that ended, unless there is a newer alarm about the same medicine.
    newer = any(o.medicine == a.medicine and o.day > a.day and (o.passed or o.state == CONFIRMED) for o in d.alarms.values())
    return (bool(a.passed) or a.state == CONFIRMED) and any(s["shop"] == DATA["shops"][viewer] for s in a.shops) and not (a.state in OVER and newer)


def state(desk: Desk, viewer: str) -> dict:
    d = desk.district
    signals = [c.signal for c in d.cases.values() if c.signal]
    shop = DATA["shops"].get(viewer, "")
    cases = []
    for c in () if shop else d.cases.values():  # a shop sees no patient, not even a signal
        mine = viewer == c.hospital
        # Another hospital, and the district, see only that a signal exists and what it says.
        if not mine and not c.signal:
            continue
        cases.append({
            "id": c.id, "hospital": c.hospital, "day": c.day, "mine": mine, "serious": bool(c.facts.sign),
            "sign": SIGNS[c.facts.sign]["name"] if c.facts.sign else "", "medicine": c.facts.medicine if mine or c.signal else "",
            "batch": c.facts.batch if mine or c.signal else "", "age": c.facts.age_band,
            "note": c.note if mine else "", "question": c.question if mine else "", "readBy": c.facts.read_by if mine else "",
            "version": c.signal.version if c.signal else 0, "seal": c.signal.seal if c.signal else "", "kept": c.signal.sentence() if c.signal else "",
        })
    # Ordinary visits are counted, not described.
    visits = [{"hospital": c.hospital, "day": c.day} for c in d.cases.values() if not c.signal and not shop]
    alarms = [{
        "id": a.id, "sign": SIGNS[a.sign]["name"], "medicine": a.medicine, "batch": a.batch, "level": a.level, "day": a.day, "state": a.state,
        "cases": [] if shop else [s.case for s in a.cases], "hospitals": len({s.hospital for s in a.cases}), "decidedBy": a.decided_by, "why": "" if shop else a.why,
        "passed": a.passed, "decided": a.decided, "waited": (a.decided or desk.day) - a.day,
        "lab": a.lab, "labDay": a.lab_day, "maker": a.maker, "sisters": a.sisters,
        # The doctors weigh how many took it and stayed well. A shop does not need that.
        "odds": {"took": a.odds["took"], "patients": a.odds["patients"], "ill": a.odds["ill"], "othersIll": a.odds["others_ill"], "words": _said(a.odds)} if a.odds.get("patients") and viewer in DOCTORS else None,
        "letter": a.letter if viewer in DOCTORS else "", "guide": a.guide, "shops": [s for s in a.shops if viewer in DOCTORS or s["shop"] == shop],
        # Every hospital's numbers go to the doctors who decide. Who the families are, only their own hospital sees.
        "reach": [{"hospital": h, "found": c.found, "reached": c.reached, "ill": c.ill, "safe": c.safe} for h, c in a.reach.items()] if viewer in DOCTORS else [],
    } for a in d.alarms.values() if concerns(d, a, viewer)]
    families = [{"alarm": f.alarm, "case": f.case, "state": f.state, "called": f.called, "again": f.again, "tries": f.tries, "otherBatch": f.other_batch, "due": f.due(desk.day)}
                for f in d.families.values() if f.hospital == viewer and d.alarms[f.alarm].state not in OVER]
    log, made = d.packs.log, [c for c in d.packs.log if not c.get("refused")]
    by: dict[str, Counter] = {}
    for c in made:
        by.setdefault(c["agent"], Counter())[c["pack"]] += 1
    calls = {"total": len(made), "refused": len(log) - len(made), "tools": dict(Counter(c["tool"] for c in made).most_common()), "by": by,
             "last": [{"n": len(log) - i, **c} for i, c in enumerate(reversed(log[-LINES:]))]}
    upcoming = DATA["notes"][desk.next]["day"] if desk.next < len(DATA["notes"]) else None
    return {
        "day": desk.day, "lastDay": DATA["last_day"], "nextDay": upcoming, "hospitals": d.hospitals, "viewer": viewer, "cases": cases,
        "inbox": {"key": desk.inbox[viewer], "waiting": [{"id": i, "note": n} for i, n in desk.arrived[viewer].items()]} if viewer in desk.inbox else None,
        "visits": visits, "alarms": alarms, "families": families, "shops": DATA["shops"], "aloneDay": alone(signals), "patients": len(d.cases),
        "signs": {k: s["name"] for k, s in SIGNS.items()}, "words": {s["name"]: {"ask": s["ask"], "warn": s["warn"]} for s in SIGNS.values()}, "medicines": MEDICINES,
        "check": desk.public, "memory": desk.memory, "records": d.records.kind, "model": d.model.name if d.model else "", "usage": d.usage, "refused": len(d.refusals), "calls": calls,
    }


class Checked(BaseModel):
    """The reading as the doctor left it. Only these fields can go into a signal."""
    sign: str = ""
    medicine: str = ""
    batch: str = Field(default="", max_length=14)
    age: int | None = Field(default=None, ge=0, le=119)


class Note(BaseModel):
    hospital: str
    note: str = Field(min_length=3, max_length=2000)
    checked: Checked | None = None
    record: str = Field(default="", max_length=12)  # the record it came with, which then no longer waits


class Answer(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class Decision(BaseModel):
    yes: bool
    why: str = Field(default="", max_length=300)


class Tested(BaseModel):
    """What the laboratory found in the bottles."""
    harmful: bool


class Call(BaseModel):
    """What a family said when their hospital called, and the batch they read from the bottle."""
    said: Literal["well", "ill", "no answer"]
    batch: str = Field(default="", max_length=14)


class Bottles(BaseModel):
    """What a shop counted of one batch."""
    batch: str = Field(max_length=14)
    shelf: int = Field(ge=0, le=9999)
    back: int = Field(ge=0, le=9999)


class Try(BaseModel):
    agent: str
    pack: str


def plain(batch: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", batch.upper())


def mine(request: Request) -> Desk:
    """The visitor's own desk, remembered by a cookie that says nothing about them."""
    desk = request.app.state.desks.find(request.cookies.get("replay", ""))
    if desk is None:
        raise HTTPException(410, "Your replay was put away after a long time. This is a new one.")
    return desk


def mine_or_new(request: Request, response: Response) -> Desk:
    """Only opening the page or starting again makes a desk, so a program without a cookie cannot
    push out the replays that people are using."""
    desks, visitor = request.app.state.desks, request.cookies.get("replay", "")
    desk = desks.find(visitor)
    if desk is None:
        visitor, desk = desks.new()
    response.set_cookie("replay", visitor, max_age=6 * 3600, httponly=True, samesite="lax")
    return desk


MyDesk = Annotated[Desk, Depends(mine)]
MyDeskOrNew = Annotated[Desk, Depends(mine_or_new)]


def create_app() -> FastAPI:
    app = FastAPI(title="Second Case")
    desks = app.state.desks = Desks()

    def viewer(name: str) -> str:
        if name not in DOCTORS and name not in DATA["hospitals"] and name not in DATA["shops"]:
            raise HTTPException(404, "Unknown viewer")
        return name

    @app.middleware("http")
    async def never_kept(request: Request, call_next):
        """Every answer belongs to one visitor, so nothing on the way may keep a copy."""
        reply = await call_next(request)
        if request.url.path.startswith("/api/"):
            reply.headers["Cache-Control"] = "no-store"
        return reply

    @app.exception_handler(MekoError)
    async def memory_failed(_, error):
        return JSONResponse({"detail": f"The shared memory did not answer. {error}"}, 502)

    @app.get("/api/health")
    def health():
        return {"ok": True, "memory": desks.meko.name if desks.meko else "Meko, opened for each visit" if desks.rooms else LocalMeko.name}

    @app.get("/api/state")
    def read(desk: MyDeskOrNew, viewer_name: str = DOCTOR):
        return state(desk, viewer(viewer_name))

    @app.post("/api/next")
    def next_note(desk: MyDesk, viewer_name: str = DOCTOR):
        """Admit the next patient of the replay."""
        with desk.lock:
            if desk.next < len(DATA["notes"]):
                n = DATA["notes"][desk.next]
                desk.next += 1
                desk.admit(n["hospital"], n["note"], n["day"])
            return state(desk, viewer(viewer_name))

    @app.post("/api/restart")
    def restart(desk: MyDeskOrNew, viewer_name: str = DOCTOR):
        desk.restart()
        return state(desk, viewer(viewer_name))

    def at_a_hospital(name: str) -> None:
        if viewer(name) not in DATA["hospitals"]:
            raise HTTPException(403, "Only a hospital can admit a patient")

    @app.post("/api/read")
    def read_first(desk: MyDesk, note: Note):
        """What the agents read in a note. Nothing is kept or shared until the doctor saves it."""
        at_a_hospital(note.hospital)
        if desk.reads >= MOST_READS:
            raise HTTPException(409, "This replay is full. Start again to add more notes.")
        desk.reads += 1
        clean, facts = desk.district.read(note.note)
        return {"note": clean, "sign": facts.sign, "medicine": facts.medicine, "batch": facts.batch, "age": facts.age, "readBy": facts.read_by}

    @app.post("/api/notes")
    def add(desk: MyDesk, note: Note):
        at_a_hospital(note.hospital)
        checked = note.checked.model_dump() if note.checked else None
        if checked:
            if checked["sign"] not in ("", *SIGNS) or checked["medicine"] not in ("", *MEDICINES):
                raise HTTPException(422, "Choose the sign and the medicine from the lists")
            checked["batch"] = plain(checked["batch"])
        with desk.lock:
            desk.admit(note.hospital, note.note, 1, checked)
            desk.arrived[note.hospital].pop(note.record, None)
            return state(desk, note.hospital)

    @app.post("/api/inbox/{key}", status_code=202)
    async def arrive(key: str, request: Request):
        """A hospital's own software sends the record of a visit here, as a FHIR R4 bundle. The key in the
        address stands for one hospital in one replay. The answer is in the same format."""
        def says(code: int, kind: str, text: str):
            return JSONResponse({"resourceType": "OperationOutcome", "issue": [{"severity": "information" if code == 202 else "error", "code": kind, "diagnostics": text}]}, code, media_type="application/fhir+json")

        to = desks.inbox(key)
        if to is None:
            return says(404, "not-found", "This address is not in use. Take the new one from the hospital's desk.")
        body = bytearray()
        async for piece in request.stream():
            body += piece
            if len(body) > MOST_BYTES:
                return says(413, "too-long", "A record may have 2 MB")
        desk, hospital = to
        try:
            await run_in_threadpool(desk.arrive, hospital, json.loads(body))
        except (NotARecord, json.JSONDecodeError, UnicodeDecodeError, RecursionError) as error:
            return says(422, "invalid", str(error) if isinstance(error, NotARecord) else "This is not JSON")
        except HTTPException as error:
            return says(error.status_code, "throttled", error.detail)
        return says(202, "informational", f"It waits at {DATA['hospitals'][hospital]} for a doctor's check. Nothing was kept or shared yet.")

    @app.post("/api/arrived/{record}/drop")
    def drop(desk: MyDesk, record: str, viewer_name: str):
        """The doctor does not want to save a record that arrived."""
        at_a_hospital(viewer_name)
        desk.arrived[viewer_name].pop(record, None)
        return state(desk, viewer_name)

    @app.post("/api/cases/{case_id}/answer")
    def answer(desk: MyDesk, case_id: str, body: Answer, viewer_name: str):
        case = desk.district.cases.get(case_id)
        if case is None or case.hospital != viewer_name:
            raise HTTPException(403, "Only the patient's own hospital can answer")
        desk.district.answer(case_id, body.text)
        return state(desk, viewer_name)

    @app.get("/api/cases/{case_id}/seal")
    def seal(desk: MyDesk, case_id: str):
        """Change the medicine of a real signal and check its seal, before and after."""
        case = desk.district.cases.get(case_id)
        if case is None or case.signal is None:
            raise HTTPException(404, "No such signal")
        other = next(m for m in MEDICINES if m != case.signal.medicine)
        return {"asSent": case.signal.genuine(desk.district.keys[case.hospital]), "changedTo": other, "changed": desk.district.changed_on_the_way(case_id, other)}

    @app.get("/api/cases/{case_id}/hint")
    def hint(desk: MyDesk, case_id: str):
        """What the invented nurse finds out, for the replay."""
        case = desk.district.cases.get(case_id)
        return {"text": DATA["answers"].get(str(case.day), "") if case and case.question else ""}

    @app.post("/api/alarms/{alarm_id}/decide")
    def decide(desk: MyDesk, alarm_id: str, body: Decision, viewer_name: str):
        if viewer_name not in DOCTORS:
            raise HTTPException(403, "Only a doctor decides an alarm")
        alarm = desk.district.alarms.get(alarm_id)
        if alarm is None or not concerns(desk.district, alarm, viewer_name):
            raise HTTPException(404, "No such alarm")
        try:
            desk.district.decide(alarm_id, DOCTORS[viewer_name], body.yes, body.why.strip())
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        return state(desk, viewer_name)

    @app.post("/api/alarms/{alarm_id}/laboratory")
    def laboratory(desk: MyDesk, alarm_id: str, body: Tested, viewer_name: str):
        """The laboratory's answer about the bottles, entered by the doctor who gets it."""
        if viewer_name not in DOCTORS:
            raise HTTPException(403, "Only a doctor enters the laboratory's answer")
        alarm = desk.district.alarms.get(alarm_id)
        if alarm is None or not concerns(desk.district, alarm, viewer_name):
            raise HTTPException(404, "No such alarm")
        try:
            desk.district.tested(alarm_id, DOCTORS[viewer_name], body.harmful)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        return state(desk, viewer_name)

    @app.get("/api/check/{key}")
    def check(key: str, medicine: str, batch: str = ""):
        """For the families: what is known about the bottle in their hand. It names no patient and no hospital."""
        if medicine not in MEDICINES:
            raise HTTPException(404, "This medicine is not on the list")
        desk = desks.public(key)
        if desk is None:
            raise HTTPException(410, "This notice belongs to a replay that has ended")
        known = desk.district.told(medicine, plain(batch))
        return {"medicine": medicine, "batch": plain(batch), "told": known, "warn": next(s["warn"] for s in SIGNS.values())}

    @app.post("/api/alarms/{alarm_id}/families/{case_id}")
    def called(desk: MyDesk, alarm_id: str, case_id: str, body: Call, viewer_name: str):
        """A hospital called the family of one of its own patients."""
        family = desk.district.families.get((alarm_id, case_id))
        if family is None or family.hospital != viewer_name:
            raise HTTPException(403, "Only the patient's own hospital can call this family")
        try:
            desk.district.called(alarm_id, case_id, body.said, plain(body.batch))
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        return state(desk, viewer_name)

    @app.post("/api/alarms/{alarm_id}/bottles")
    def bottles(desk: MyDesk, alarm_id: str, body: Bottles, viewer_name: str):
        """A shop counted the bottles it was sent."""
        if viewer_name not in DATA["shops"]:
            raise HTTPException(403, "Only a shop can count its bottles")
        try:
            desk.district.count_bottles(alarm_id, DATA["shops"][viewer_name], body.batch, body.shelf, body.back)
        except KeyError as error:
            raise HTTPException(404, "This shop was not sent that medicine") from error
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        return state(desk, viewer_name)

    @app.get("/api/alarms/{alarm_id}/trail")
    def trail(desk: MyDesk, alarm_id: str):
        alarm = desk.district.alarms.get(alarm_id)
        if alarm is None:
            raise HTTPException(404, "No such alarm")
        return desk.district.trail(alarm.thread)

    @app.get("/api/access")
    def access():
        packs = [{"id": notes_of(h), "name": f"{n}: notes"} for h, n in DATA["hospitals"].items()] + [{"id": DISTRICT, "name": "District signals"}]
        return {"packs": packs, "medicines": MEDICINES, "agents": {a: {k: sorted(v) for k, v in r.items()} for a, r in RULES.items()}}

    @app.post("/api/access/try")
    def try_access(desk: MyDesk, body: Try):
        if body.agent not in RULES or body.pack not in [notes_of(h) for h in DATA["hospitals"]] + [DISTRICT]:
            raise HTTPException(404, "Unknown agent or datapack")
        return {"refused": desk.district.try_to_open(body.agent, body.pack)}

    app.mount("/", StaticFiles(directory=ROOT / "web", html=True))
    return app


def main() -> None:
    import uvicorn
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    uvicorn.run(create_app(), host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8200")), log_level="warning")


if __name__ == "__main__":
    main()
