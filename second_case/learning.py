"""The memory finds out what it could not answer, and gets better.

Meko Cloud keeps every search with how well it was answered: high, mid or low. The watcher asks for the
weak ones, files a document that answers them, and has Meko ask the same questions again. The self-hosted
server does not have these tools yet, so this runs on the cloud only.
"""
from __future__ import annotations

import time

from .access import DISTRICT, Desk


def ask(watcher: Desk, thread: str, questions: list[str]) -> list[dict]:
    """What a doctor may want to know, asked of the shared memory in one search each."""
    found = []
    for q in questions:
        hits = watcher.call("context_search", DISTRICT, query=q, limit=5, conversation_id=thread)["results"]
        found.append({"question": q, "passages": len(hits.get("knowledge_base") or [])})
    return found


def weak(watcher: Desk, last: str = "1d") -> list[dict]:
    """The questions that the memory answered badly, newest first."""
    log = watcher.call("selflearning_query_log", DISTRICT, last=last, band="all")
    return [q for q in log["rows"] if q.get("band") != "high"]


def again(watcher: Desk, log_id: str, wait: float = 60) -> dict:
    """Ask one question again after something was added, and say how the answer changed."""
    until = time.time() + wait
    while True:
        said = watcher.call("selflearning_verify", DISTRICT, log_id=log_id)
        if not said.get("indexing") or time.time() > until:
            return said
        time.sleep(6)
