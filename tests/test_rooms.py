"""Rooms: real Meko servers that open for visitors of the public copy. Here the opener is invented,
and what stands in the room is the stand-in under Meko's name, so no account is needed."""
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from second_case import app as web
from second_case.meko import LocalMeko, MekoCloud, MekoError
from second_case.rooms import Rooms


class InRoom(LocalMeko):
    name = "Meko"
    lost = False


class Opener:
    """What answers at ROOM_URL."""

    def __init__(self, seconds=720, longest=2640, status=200, slow=0.0):
        self.seconds, self.longest, self.status, self.slow, self.asked = seconds, longest, status, slow, []

    def __call__(self, request):
        body = json.loads(request.content)
        assert request.headers["authorization"] == "Bearer room-key"
        self.asked.append(body)
        time.sleep(self.slow)
        given = {"name": body.get("keep") or f"room-{len(self.asked)}", "seconds": self.seconds, "longest": self.longest}
        return httpx.Response(self.status, json=given if body else {**given, "url": "https://room.test/mcp", "key": "k"})


def site(monkeypatch, opener):
    monkeypatch.delenv("MEKO_API_KEY", raising=False)
    monkeypatch.setenv("ROOM_URL", "https://site.test/api/room")
    monkeypatch.setenv("ROOM_KEY", "room-key")
    made = []
    monkeypatch.setattr(web, "Rooms", lambda url, key: Rooms(url, key, httpx.Client(transport=httpx.MockTransport(opener)), lambda *_: made.append(InRoom()) or made[-1]))
    return web.create_app(), made


def test_a_visit_plays_on_the_meko_that_was_opened_for_it(monkeypatch):
    opener = Opener(slow=0.2)
    app, made = site(monkeypatch, opener)
    one, two = TestClient(app), TestClient(app)
    assert one.get("/api/state").json()["memory"] == ""  # it is still opening, and the page says so
    seen = one.post("/api/next", json={}).json()          # so the first note waits for it
    assert seen["memory"] == "Meko" and seen["calls"]["total"] and made[0].data["memories"]
    assert two.get("/api/state").json()["memory"] == "Meko"
    two.post("/api/next", json={})
    assert len(made) == 1 and opener.asked == [{}]  # both share one room
    marks = {m["memory"].rsplit("Replay ", 1)[1] for m in made[0].data["memories"] if "Replay" in m["memory"]}
    assert len(marks) == 2
    for _ in range(18):
        seen = one.post("/api/next", json={}).json()
    assert [a["medicine"] for a in seen["alarms"]] == ["Zukovin"]


@pytest.mark.parametrize("status", [401, 429, 504])
def test_without_a_room_it_says_that_it_uses_the_stand_in(monkeypatch, status):
    opener = Opener(status=status)
    app, made = site(monkeypatch, opener)
    visitor = TestClient(app)
    visitor.get("/api/state")
    seen = visitor.post("/api/next", json={}).json()
    assert seen["memory"] == "a stand-in for Meko" and seen["patients"] == 1 and not made
    visitor.post("/api/restart", json={})
    visitor.post("/api/next", json={})
    assert len(opener.asked) == 1  # it does not ask again for every visitor


def test_a_replay_ends_with_its_room_and_a_new_one_begins(monkeypatch):
    app, made = site(monkeypatch, Opener())
    visitor = TestClient(app)
    visitor.get("/api/state")
    visitor.post("/api/next", json={})
    made[0].lost = True
    ended = visitor.post("/api/next", json={})
    assert ended.status_code == 410 and "put away" in ended.json()["detail"]
    assert visitor.post("/api/restart", json={}).json()["patients"] == 0
    assert visitor.post("/api/next", json={}).json()["memory"] == "Meko" and len(made) == 2


def test_a_room_in_use_stays_open_longer_and_an_old_one_takes_no_new_replay(monkeypatch):
    opener = Opener(seconds=300, longest=1200)
    app, _ = site(monkeypatch, opener)
    visitor = TestClient(app)
    visitor.get("/api/state")
    visitor.post("/api/next", json={})
    visitor.get("/api/state")
    rooms = app.state.desks.rooms
    for _ in range(100):
        if len(opener.asked) > 1 and not rooms.newest.asking:
            break
        time.sleep(0.02)
    assert opener.asked[1] == {"keep": "room-1"}
    rooms.newest.last = time.monotonic() + 600  # ten minutes are too few for a new replay
    rooms.newest.asking = True  # and it gets no more
    assert rooms.promise() is None and visitor.get("/api/state").json()["memory"] == "Meko"
    assert rooms.get().name != "room-1"


def test_a_meko_that_has_gone_is_not_a_refusal():
    def server(request):
        body = json.loads(request.content)
        if body["method"] != "tools/call":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body.get("id"), "result": {}})
        if body["params"]["name"] == "refused":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "error": "no"})
        raise httpx.ConnectError("gone")

    meko = MekoCloud("k", "https://room.test/mcp", httpx.Client(transport=httpx.MockTransport(server)))
    with pytest.raises(MekoError):
        meko.call("refused")
    assert not meko.lost
    with pytest.raises(MekoError, match="could not be reached"):
        meko.call("memory_add")
    assert meko.lost
