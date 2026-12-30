"""Who may open which datapack, and the desk every agent works at.

Each access level is its own datapack. An agent has no other way to the memory than its
desk, and the desk refuses a pack or a kind of use that is not on the agent's list. Refusals
are kept, so they can be shown.
"""
from __future__ import annotations

import json
import time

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
WRITES = ("add", "create", "put", "promote", "update", "track", "verify")
NAMELESS = ("selflearning_", "track_")  # tools that take no agent's name, only the conversation

UPLOAD = "knowledgebase_upload_document"


class NotAllowed(PermissionError):
    pass


class Packs:
    """Finds or creates each datapack once and remembers its id."""

    def __init__(self, meko, prefix: str = "second-case-"):
        self.meko, self.prefix, self.ids = meko, prefix, {}
        self.session = ""  # added to conversation names, to keep one replay apart from another
        self.desks: dict[tuple, str] = {}  # each agent's standing conversation in a datapack
        self.log: list[dict] = []  # every call an agent made to the shared memory, for the page
        self.day = 0  # the day of the replay, so each call can say when it was made

    def run(self, agent: str, pack: str, tool: str, work):
        """Do one call and note who made it, on which datapack, on which day, and how long it took."""
        started = time.perf_counter()
        answer = work()
        self.log.append({"agent": agent, "pack": pack, "tool": tool, "day": self.day, "ms": round((time.perf_counter() - started) * 1000)})
        return answer

    def refused(self, agent: str, pack: str, tool: str) -> None:
        """An attempt that never reached the memory. It stands in the same log as the calls that did."""
        self.log.append({"agent": agent, "pack": pack, "tool": tool, "day": self.day, "refused": True})

    def id(self, name: str) -> str:
        if name not in self.ids:
            full = self.prefix + name
            # Meko files every call under a conversation, also the ones that look for a datapack.
            setup = self.meko.call("conversation_create", agent_id="setup", session_id="second-case-setup", title="Second Case: setting up")["id"]
            found = [d for d in self.meko.call("datapack_search", name=full, conversation_id=setup)["datapacks"] if d["datapack_name"] == full]
            self.ids[name] = (found[0] if found else self.meko.call("datapack_create", name=full, conversation_id=setup))["datapack_id"]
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
            self._refuse(pack, use, tool)
        if isinstance(args.get("metadata"), dict):
            args["metadata"] = json.dumps(args["metadata"], ensure_ascii=False)
        # Meko lets only a conversation's own agent open it, so a reader names the owner.
        owner = args.pop("owner", self.agent)
        if tool != "conversation_create" and not args.get("conversation_id"):
            args["conversation_id"] = self.standing(pack)
        packs = self.packs
        if not tool.startswith(NAMELESS):
            args["agent_id"] = owner
        return packs.run(self.agent, pack, tool, lambda: packs.meko.call(tool, datapack_id=packs.id(pack), **args))

    def _refuse(self, pack: str, use: str, tool: str) -> None:
        self.refusals.append({"agent": self.agent, "pack": pack, "tool": tool})
        self.packs.refused(self.agent, pack, tool)
        raise NotAllowed(f"{self.agent} may not {use} {pack}")

    def upload(self, pack: str, filename: str, content: bytes) -> str:
        if not self.may(pack, "write"):
            self._refuse(pack, "write", UPLOAD)
        packs, thread = self.packs, self.standing(pack)
        return packs.run(self.agent, pack, UPLOAD, lambda: packs.meko.upload(filename, content, packs.id(pack), thread, self.agent))

    def standing(self, pack: str) -> str:
        """This agent's own conversation for its everyday work in a datapack."""
        key = (self.agent, self.hospital, pack)
        if key not in self.packs.desks:
            session = "-".join(filter(None, ("desk", self.agent, self.hospital))) + self.packs.session
            made = self.packs.meko.call("conversation_create", datapack_id=self.packs.id(pack), agent_id=self.agent, session_id=session, title=f"{self.agent.replace('_', ' ')} at work")
            self.packs.desks[key] = made["id"]
        return self.packs.desks[key]

    def thread(self, pack: str, session: str, title: str) -> str:
        """This agent's own conversation about one thing. The same session gives the same one."""
        return self.call("conversation_create", pack, session_id=f"{self.agent}-{session}{self.packs.session}", title=title)["id"]

    def write_turn(self, pack: str, thread: str, asked: str, did: str, why: str, steps: list[str], facts: dict) -> None:
        """Keep one step of the decision trail: what was asked, done, why, and on what."""
        self.call("conversation_add_message", pack, conversation_id=thread, input=asked, output=did, reasoning=why, plan=steps, metadata=facts)


__all__ = ["DISTRICT", "Desk", "MekoError", "NotAllowed", "Packs", "RULES", "notes_of"]
