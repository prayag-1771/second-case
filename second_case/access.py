"""Who may open which datapack, and the desk every agent works at.

Each access level is its own datapack. An agent has no other way to the memory than its
desk, and the desk refuses a pack or a kind of use that is not on the agent's list. Refusals
are kept, so they can be shown.
"""
from __future__ import annotations

import json

from .meko import MekoError

DISTRICT = "district-signals"


def notes_of(hospital: str) -> str:
    return f"hospital-{hospital}"


# "own" is the agent's own hospital. Agents that serve the district have no hospital.
RULES = {
    "note_reader": {"own": {"read", "write"}},
    "medicine_checker": {"own": {"read", "write"}},
    "signal_sharer": {"own": {"read"}, DISTRICT: {"write"}},
    "watcher": {DISTRICT: {"read", "write"}},
    "auditor": {DISTRICT: {"read"}},
}
WRITES = ("add", "create", "put", "promote", "update", "track")


class NotAllowed(PermissionError):
    pass


class Packs:
    """Finds or creates each datapack once and remembers its id."""

    def __init__(self, meko, prefix: str = "second-case-"):
        self.meko, self.prefix, self.ids = meko, prefix, {}

    def id(self, name: str) -> str:
        if name not in self.ids:
            full = self.prefix + name
            found = [d for d in self.meko.call("datapack_search", name=full)["datapacks"] if d["datapack_name"] == full]
            self.ids[name] = (found[0] if found else self.meko.call("datapack_create", name=full))["datapack_id"]
        return self.ids[name]


class Desk:
    """One agent's access to the shared memory."""

    def __init__(self, agent: str, packs: Packs, hospital: str | None = None, refusals: list | None = None):
        if agent not in RULES:
            raise ValueError(agent)
        self.agent, self.packs, self.hospital = agent, packs, hospital
        self.refusals = refusals if refusals is not None else []

    def may(self, pack: str, use: str) -> bool:
        rules = RULES[self.agent]
        allowed = set(rules.get(pack, ()))
        if self.hospital and pack == notes_of(self.hospital):
            allowed |= set(rules.get("own", ()))
        return use in allowed

    def call(self, tool: str, pack: str, **args) -> dict:
        use = "write" if any(w in tool for w in WRITES) else "read"
        if not self.may(pack, use):
            self.refusals.append({"agent": self.agent, "pack": pack, "tool": tool})
            raise NotAllowed(f"{self.agent} may not {use} {pack}")
        if isinstance(args.get("metadata"), dict):
            args["metadata"] = json.dumps(args["metadata"], ensure_ascii=False)
        return self.packs.meko.call(tool, datapack_id=self.packs.id(pack), agent_id=self.agent, **args)

    def thread(self, pack: str, session: str, title: str) -> str:
        return self.call("conversation_create", pack, session_id=session, title=title)["id"]

    def write_turn(self, pack: str, thread: str, asked: str, did: str, why: str, steps: list[str], facts: dict) -> None:
        """Keep one step of the decision trail: what was asked, done, why, and on what."""
        self.call("conversation_add_message", pack, conversation_id=thread, input=asked, output=did, reasoning=why, plan=steps, metadata=facts)


__all__ = ["DISTRICT", "Desk", "MekoError", "NotAllowed", "Packs", "RULES", "notes_of"]
