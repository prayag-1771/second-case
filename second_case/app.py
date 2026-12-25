"""The web app: a case board for the hospitals and the district's doctor.

Run: python -m second_case.app
"""
from __future__ import annotations

import json
import os
import secrets
from collections import Counter
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .access import DISTRICT, RULES, notes_of
from .district import District, alone
from .meko import CLOUD_URL, LocalMeko, MekoCloud, MekoError
from .reader import SIGNS, Model
from .records import Records

ROOT = Path(__file__).parents[1]
DATA = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))
DOCTOR = "district"


class Desk:
    """One running replay of the invented district."""

    def __init__(self):
        self.restart()

    def restart(self):
        key = os.environ.get("MEKO_API_KEY", "")
        records = Records(os.environ.get("DATABASE_URL", ""))
        records.clear()
        records.stock(DATA["deliveries"])
        meko = MekoCloud(key, os.environ.get("MEKO_MCP_URL") or CLOUD_URL) if key else LocalMeko()
        self.district = District(meko, records, DATA["hospitals"], Model.from_env(), replay=secrets.token_hex(2).upper() if key else "")
        self.district.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
        self.next = 0
        self.day = 0


def state(desk: Desk, viewer: str) -> dict:
    d = desk.district
    signals = [c.signal for c in d.cases.values() if c.signal]
    cases = []
    for c in d.cases.values():
        mine = viewer == c.hospital
        # Another hospital, and the district, see only that a signal exists and what it says.
        if not mine and not c.signal:
            continue
        cases.append({
            "id": c.id, "hospital": c.hospital, "day": c.day, "mine": mine, "serious": bool(c.facts.sign),
            "sign": SIGNS[c.facts.sign]["name"] if c.facts.sign else "", "medicine": c.facts.medicine if mine or c.signal else "",
            "batch": c.facts.batch if mine or c.signal else "", "age": c.facts.age_band,
            "note": c.note if mine else "", "question": c.question if mine else "", "readBy": c.facts.read_by if mine else "",
        })
    # Ordinary visits are counted, not described.
    visits = [{"hospital": c.hospital, "day": c.day} for c in d.cases.values() if not c.signal]
    alarms = [{
        "id": a.id, "sign": SIGNS[a.sign]["name"], "medicine": a.medicine, "batch": a.batch, "level": a.level, "day": a.day, "state": a.state,
        "cases": [s.case for s in a.cases], "hospitals": len({s.hospital for s in a.cases}), "decidedBy": a.decided_by, "why": a.why,
        "letter": a.letter if viewer == DOCTOR else "", "guide": a.guide, "shops": a.shops if viewer == DOCTOR else [],
    } for a in d.alarms.values()]
    log = d.packs.log
    calls = {"total": len(log), "tools": dict(Counter(c["tool"] for c in log).most_common()), "last": log[-16:]}
    upcoming = DATA["notes"][desk.next]["day"] if desk.next < len(DATA["notes"]) else None
    return {
        "day": desk.day, "lastDay": DATA["last_day"], "nextDay": upcoming, "hospitals": d.hospitals, "viewer": viewer, "cases": cases,
        "visits": visits, "alarms": alarms, "aloneDay": alone(signals), "patients": len(d.cases),
        "memory": d.meko.name, "records": d.records.kind, "model": d.model.name if d.model else "", "usage": d.usage, "refused": len(d.refusals), "calls": calls,
    }


class Note(BaseModel):
    hospital: str
    note: str = Field(min_length=3, max_length=2000)


class Answer(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class Decision(BaseModel):
    yes: bool
    why: str = Field(default="", max_length=300)


class Try(BaseModel):
    agent: str
    pack: str


def create_app() -> FastAPI:
    app = FastAPI(title="Second Case")
    desk = Desk()

    def viewer(name: str) -> str:
        if name != DOCTOR and name not in DATA["hospitals"]:
            raise HTTPException(404, "Unknown viewer")
        return name

    @app.exception_handler(MekoError)
    async def memory_failed(_, error):
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": f"The shared memory did not answer. {error}"}, 502)

    @app.get("/api/state")
    def read(viewer_name: str = DOCTOR):
        return state(desk, viewer(viewer_name))

    @app.post("/api/next")
    def next_note(viewer_name: str = DOCTOR):
        """Admit the next patient of the replay."""
        if desk.next < len(DATA["notes"]):
            n = DATA["notes"][desk.next]
            desk.next += 1
            desk.day = max(desk.day, n["day"])
            desk.district.admit(n["hospital"], n["note"], n["day"])
        return state(desk, viewer(viewer_name))

    @app.post("/api/restart")
    def restart(viewer_name: str = DOCTOR):
        desk.restart()
        return state(desk, viewer(viewer_name))

    @app.post("/api/notes")
    def add(note: Note):
        viewer(note.hospital)
        if note.hospital == DOCTOR:
            raise HTTPException(403, "Only a hospital can admit a patient")
        desk.day = max(desk.day, 1)
        desk.district.admit(note.hospital, note.note, desk.day)
        return state(desk, note.hospital)

    @app.post("/api/cases/{case_id}/answer")
    def answer(case_id: str, body: Answer, viewer_name: str):
        case = desk.district.cases.get(case_id)
        if case is None or case.hospital != viewer_name:
            raise HTTPException(403, "Only the patient's own hospital can answer")
        desk.district.answer(case_id, body.text)
        return state(desk, viewer_name)

    @app.get("/api/cases/{case_id}/hint")
    def hint(case_id: str):
        """What the invented nurse finds out, for the replay."""
        case = desk.district.cases.get(case_id)
        return {"text": DATA["answers"].get(str(case.day), "") if case and case.question else ""}

    @app.post("/api/alarms/{alarm_id}/decide")
    def decide(alarm_id: str, body: Decision, viewer_name: str):
        if viewer_name != DOCTOR:
            raise HTTPException(403, "Only the district's doctor decides")
        if alarm_id not in desk.district.alarms:
            raise HTTPException(404, "No such alarm")
        try:
            desk.district.decide(alarm_id, "The district doctor", body.yes, body.why.strip())
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        return state(desk, DOCTOR)

    @app.get("/api/alarms/{alarm_id}/trail")
    def trail(alarm_id: str):
        alarm = desk.district.alarms.get(alarm_id)
        if alarm is None:
            raise HTTPException(404, "No such alarm")
        return desk.district.trail(alarm.thread)

    @app.get("/api/access")
    def access():
        packs = [{"id": notes_of(h), "name": f"{n}: notes"} for h, n in DATA["hospitals"].items()] + [{"id": DISTRICT, "name": "District signals"}]
        return {"packs": packs, "agents": {a: {k: sorted(v) for k, v in r.items()} for a, r in RULES.items()}}

    @app.post("/api/access/try")
    def try_access(body: Try):
        if body.agent not in RULES or body.pack not in [notes_of(h) for h in DATA["hospitals"]] + [DISTRICT]:
            raise HTTPException(404, "Unknown agent or datapack")
        return {"refused": desk.district.try_to_open(body.agent, body.pack)}

    app.mount("/", StaticFiles(directory=ROOT / "web", html=True))
    return app


def main() -> None:
    import uvicorn
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    uvicorn.run(create_app(), host="127.0.0.1", port=int(os.environ.get("PORT", "8200")), log_level="warning")


if __name__ == "__main__":
    main()
