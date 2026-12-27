"""Real Meko servers for the public copy, opened when somebody comes and thrown away afterwards.

The public copy's own server is too small to run Meko beside the app. So it asks for a room: a small
machine that starts from a prepared picture with Meko in it (see room/). Everybody who plays at that
time shares the room, and each replay keeps its own mark. If no room can be had, a replay runs on the
stand-in, and the page says so.
"""
from __future__ import annotations

import threading
import time

from .meko import MekoCloud, MekoError

ENOUGH = 15 * 60  # seconds a room must still have for a new replay to begin in it
SOON = 8 * 60     # with less than this left, a room in use asks to stay open longer
WAIT = 15         # the longest that a first note waits for a room


class Room:
    def __init__(self, meko, name: str):
        self.meko, self.name = meko, name
        self.packs: dict[str, str] = {}  # the same datapacks for everyone in the room
        self.asking = False
        self.until = self.last = 0.0

    def lasts(self, seconds: float, longest: float) -> None:
        self.until, self.last = time.monotonic() + seconds, time.monotonic() + longest

    @property
    def open(self) -> bool:
        return not getattr(self.meko, "lost", False) and time.monotonic() < self.until - 5


class Rooms:
    def __init__(self, url: str, key: str, http=None, connect=MekoCloud):
        import httpx

        self.url, self.connect = url, connect
        self.http = http or httpx.Client(timeout=40)
        self.headers = {"Authorization": f"Bearer {key}"}
        self.lock, self.newest, self.not_before = threading.Lock(), None, 0.0
        self.opening: threading.Event | None = None

    def _ask(self, **body) -> dict:
        import httpx

        try:
            reply = self.http.post(self.url, json=body, headers=self.headers)
            return reply.json() if reply.status_code == 200 else {}
        except (httpx.HTTPError, ValueError):
            return {}

    def _free(self) -> Room | None:
        room = self.newest
        return room if room and room.open and room.last - time.monotonic() >= ENOUGH else None

    def prepare(self) -> None:
        """Have a room opened, if none is ready. This does not wait for it."""
        with self.lock:
            if self._free() or self.opening or time.monotonic() < self.not_before:
                return
            self.opening = done = threading.Event()
        threading.Thread(target=self._open, args=(done,), daemon=True).start()

    def _open(self, done: threading.Event) -> None:
        room = None
        try:
            given = self._ask()
            if given.get("url"):
                room = Room(self.connect(given["key"], given["url"]), given["name"])
                room.lasts(given["seconds"], given["longest"])
        except MekoError:
            room = None
        finally:
            with self.lock:
                self.newest, self.opening = room or self.newest, None
                if room is None:  # the free hours may be used up, so do not ask for every visitor
                    self.not_before = time.monotonic() + 60
            done.set()

    def get(self, wait: float = WAIT) -> Room | None:
        """The room for a new replay. Waits for one that is being opened, and gives up after a while."""
        self.prepare()
        opening = self.opening
        if opening:
            opening.wait(wait)
        return self._free()

    def promise(self) -> str | None:
        """What a replay that begins now would run on: Meko's name, nothing yet, or no room at all."""
        room = self._free()
        return room.meko.name if room else "" if self.opening else None

    def keep(self, room: Room) -> None:
        """Somebody is using this room, so it should not close on them."""
        left = room.until - time.monotonic()
        if left < SOON and room.last - room.until > 30 and not room.asking:
            room.asking = True
            threading.Thread(target=self._keep, args=(room,), daemon=True).start()

    def _keep(self, room: Room) -> None:
        given = self._ask(keep=room.name)
        if given.get("seconds"):
            room.lasts(given["seconds"], given["longest"])
        room.asking = False
