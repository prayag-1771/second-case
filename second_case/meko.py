"""Talking to Meko, the shared memory.

MekoCloud calls the real server over MCP. LocalMeko answers the same tool names with the
same reply shapes from a file on this computer, so the project runs and is tested without
an account. It is a stand-in: its search is plain word matching, not Meko's.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import re
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

CLOUD_URL = "https://mcp.mekodata.ai/mcp"


class MekoError(RuntimeError):
    """The memory refused or could not be reached. An empty search is not an error."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class MekoCloud:
    """A small MCP client over streamable HTTP."""

    name = "Meko"

    def __init__(self, key: str, url: str = CLOUD_URL, client=None):
        import httpx

        self.url = url
        self.http = client or httpx.Client(timeout=60, transport=httpx.HTTPTransport(retries=2))
        self.lost = False  # whether the server itself has gone, and not only refused something
        self.headers = {
            "Authorization": f"Bearer {key}",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "second-case/0.1",
        }
        self.count = 0
        self.lock = threading.Lock()
        self._greet()

    def _greet(self) -> None:
        self.headers.pop("Mcp-Session-Id", None)
        self._rpc("initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": {"name": "second-case", "version": "0.1"},
        })
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _post(self, url: str, **what):
        import httpx

        try:
            return self.http.post(url, **what)
        except httpx.HTTPError as error:
            self.lost = True
            raise MekoError("Meko could not be reached.") from error

    def _send(self, body: dict):
        reply = self._post(self.url, json=body, headers=self.headers)
        if reply.status_code == 404 and self.headers.get("Mcp-Session-Id") and body["method"] == "tools/call":
            # The server has forgotten this session, for example after a restart. Greet it again.
            self._greet()
            reply = self._post(self.url, json=body, headers=self.headers)
        if reply.status_code == 401:
            raise MekoError("Meko did not accept the key. Check MEKO_API_KEY in .env.")
        if reply.status_code >= 400:
            self.lost = reply.status_code in (404, 410) or reply.status_code >= 500
            raise MekoError(f"Meko answered {reply.status_code}.")
        self.lost = False
        session = reply.headers.get("mcp-session-id")
        if session:
            self.headers["Mcp-Session-Id"] = session
        return reply

    def _rpc(self, method: str, params: dict) -> dict:
        """One question to the server. A question that changes nothing is asked again if the server stumbles."""
        safe = method != "tools/call" or params["name"].endswith(("_search", "_get", "_status", "_log", "_all"))
        for wait in (1, 3, None) if safe else (None,):
            try:
                return self._once(method, params)
            except MekoError as error:
                if wait is None or not re.search(r"answered 50[234]", str(error)):
                    raise
                time.sleep(wait)

    def _once(self, method: str, params: dict) -> dict:
        with self.lock:
            self.count += 1
            number = self.count
        reply = self._send({"jsonrpc": "2.0", "id": number, "method": method, "params": params})
        if "text/event-stream" in reply.headers.get("content-type", ""):
            events = [json.loads(line[5:]) for line in reply.text.splitlines() if line.startswith("data:") and line[5:].strip()]
            message = next((e for e in events if e.get("id") == number), None)
        else:
            message = reply.json()
        if not message or "error" in message:
            raise MekoError(str((message or {}).get("error", "Meko sent no answer."))[:300])
        return message["result"]

    def call(self, tool: str, **args) -> dict:
        result = self._rpc("tools/call", {"name": tool, "arguments": {k: v for k, v in args.items() if v is not None}})
        text = "".join(part.get("text", "") for part in result.get("content", []))
        if result.get("isError"):
            raise MekoError(f"{tool}: {text[:300]}")
        try:
            answer = json.loads(text)
        except ValueError:
            raise MekoError(f"{tool}: {text[:300]}") from None
        if isinstance(answer, dict) and answer.get("error"):
            raise MekoError(f"{tool}: {answer.get('detail') or answer['error']}")
        return answer

    def upload(self, filename: str, content: bytes, datapack_id: str, conversation_id: str, agent_id: str) -> str:
        """Add a file to the datapack's knowledge. Meko answers with an address to send it to."""
        offer = self.call("knowledgebase_upload_document", filename=filename, size=len(content), content_hash=hashlib.sha256(content).hexdigest(),
                          content_head_base64=base64.b64encode(content[:3072]).decode(), datapack_id=datapack_id, conversation_id=conversation_id, agent_id=agent_id)
        if not offer.get("already_uploaded"):
            sent = self._post(offer["url"], data=offer.get("fields") or {}, files={"file": (filename, content)})
            if sent.status_code >= 400:
                raise MekoError(f"The file was not accepted ({sent.status_code}).")
        return offer.get("key", "")


def _words(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", text.lower())


class LocalMeko:
    """The stand-in. Keeps everything in memory, and in one JSON file when given a path."""

    name = "a stand-in for Meko"

    def __init__(self, path: Path | None = None):
        self.path = path
        self.lock = threading.RLock()
        self.data = {"datapacks": {}, "memories": [], "promoted": [], "conversations": {}, "artifacts": {}, "tokens": []}
        if path and path.exists():
            self.data = json.loads(path.read_text(encoding="utf-8"))

    def call(self, tool: str, **args) -> dict:
        run = getattr(self, f"_{tool}", None)
        if run is None:
            raise MekoError(f"Unknown tool {tool}")
        with self.lock:
            pack = args.get("datapack_id")
            if pack and pack not in self.data["datapacks"]:
                raise MekoError(f"{tool}: no datapack {pack}")
            # The same rules the real server has, so a test here means something there.
            if tool != "conversation_create" and not args.get("conversation_id"):
                raise MekoError(f"{tool}: Pass conversation_id from the stored chat")
            if tool in ("conversation_get", "conversation_add_message"):
                chat = self.data["conversations"].get(args["conversation_id"])
                if chat is None or chat["agent_id"] != args.get("agent_id") or chat["pack"] != pack:
                    raise MekoError(f"{tool}: this agent has no such conversation in this datapack")
            if not isinstance(args.get("metadata", ""), str):
                raise MekoError(f"{tool}: metadata must be a JSON string")
            answer = run(**args)
            if self.path and not tool.endswith(("search", "get", "list", "get_all")):
                self.path.parent.mkdir(parents=True, exist_ok=True)
                self.path.write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")
            return json.loads(json.dumps(answer))

    # Datapacks
    def _datapack_search(self, name="", **_):
        found = [{"datapack_id": i, "datapack_name": n} for i, n in self.data["datapacks"].items() if not name or n == name]
        return {"datapacks": found, "has_more": False, "next_cursor": ""}

    def _datapack_create(self, name, **_):
        pack = str(uuid.uuid4())
        self.data["datapacks"][pack] = name
        return {"datapack_id": pack, "datapack_name": name}

    # Memories
    def _memory_add(self, text, datapack_id, agent_id="", conversation_id="", metadata=None, **_):
        memory = {
            "id": str(uuid.uuid4()), "memory": text, "metadata": json.loads(metadata) if metadata else {},
            "agent_id": agent_id, "run_id": conversation_id, "created_at": _now(), "pack": datapack_id,
        }
        self.data["memories"].append(memory)
        return {"results": [{"id": memory["id"], "memory": text, "event": "ADD"}]}

    def _rank(self, rows, query, limit):
        """Word matching with rarer words counting more."""
        wanted = set(_words(query))
        bags = [set(_words(r["memory"])) for r in rows]
        weight = {w: math.log(1 + len(rows) / (1 + sum(w in b for b in bags))) for w in wanted}
        total = sum(weight.values()) or 1
        scored = [(sum(weight[w] for w in wanted & bag) / total, r) for bag, r in zip(bags, rows)]
        scored = sorted((s for s in scored if s[0] > 0.05), key=lambda s: -s[0])[:limit]
        return [{**{k: v for k, v in r.items() if k != "pack"}, "score": round(s, 4)} for s, r in scored]

    def _memory_search(self, query, datapack_id, limit=10, **_):
        return {"results": self._rank([m for m in self.data["memories"] if m["pack"] == datapack_id], query, limit)}

    def _context_search(self, query, datapack_id, limit=10, **_):
        private = [m for m in self.data["memories"] if m["pack"] == datapack_id]
        shared = [m for m in self.data["promoted"] if m["pack"] == datapack_id]
        memory, knowledge = self._rank(private, query, limit), self._rank(shared, query, limit)
        return {
            "results": {
                "memory": memory,
                "knowledge_base": [{"id": r["id"], "chunk_text": r["memory"], "score": r["score"]} for r in knowledge],
                "conversation": {"results": []},
            },
        }

    def _knowledgebase_search(self, query, datapack_id, limit=10, **_):
        shared = [m for m in self.data["promoted"] if m["pack"] == datapack_id]
        return {"results": [{"id": r["id"], "chunk_text": r["memory"]} for r in self._rank(shared, query, limit)]}

    def _memory_get_all(self, datapack_id, promoted=False, page=1, page_size=20, **_):
        rows = [m for m in self.data["promoted" if promoted else "memories"] if m["pack"] == datapack_id][::-1]
        shown = [{"id": m["id"], "data": m["memory"], "agent_id": m["agent_id"], "created_at": m["created_at"]} for m in rows]
        key = "promoted_memories" if promoted else "memories"
        return {key: shown[(page - 1) * page_size:page * page_size], "total": len(rows), "page": page,
                "total_pages": max(1, math.ceil(len(rows) / page_size))}

    def _memory_promote(self, memory_ids, datapack_id, **_):
        moved = [m for m in self.data["memories"] if m["id"] in memory_ids and m["pack"] == datapack_id]
        self.data["memories"] = [m for m in self.data["memories"] if m not in moved]
        self.data["promoted"] += moved
        return {"promoted": [m["id"] for m in moved]}

    # Conversations
    def _conversation_create(self, agent_id, session_id, datapack_id="", title="", metadata=None, **_):
        for c in self.data["conversations"].values():
            if (c["session"], c["pack"], c["agent_id"]) == (session_id, datapack_id, agent_id):
                return {k: c[k] for k in ("id", "agent_id", "title")}
        c = {"id": uuid.uuid4().hex, "agent_id": agent_id, "title": title, "session": session_id, "pack": datapack_id,
             "metadata": json.loads(metadata) if metadata else {}, "messages": []}
        self.data["conversations"][c["id"]] = c
        return {k: c[k] for k in ("id", "agent_id", "title")}

    def _conversation_add_message(self, conversation_id, input, output, agent_id="", reasoning="", plan=None, metadata=None, **_):
        c = self.data["conversations"][conversation_id]
        message = {"message_id": str(uuid.uuid4()), "conversation_id": conversation_id, "input": input, "output": output,
                   "reasoning": reasoning, "plan": plan or [], "metadata": json.loads(metadata) if metadata else {}, "created_at": _now()}
        c["messages"].append(message)
        return {"message_id": message["message_id"], "conversation_id": conversation_id}

    def _conversation_get(self, conversation_id, include_messages=False, **_):
        c = self.data["conversations"][conversation_id]
        return {"id": c["id"], "title": c["title"], "agent_id": c["agent_id"], "metadata": c["metadata"],
                "messages": c["messages"] if include_messages else []}

    def _track_token_usage(self, conversation_id, name, input_tokens=0, output_tokens=0, total_tokens=0, model="", **_):
        self.data["tokens"].append({"conversation_id": conversation_id, "name": name, "total": total_tokens or input_tokens + output_tokens, "model": model})
        return {"ok": True}

    # Files
    def upload(self, filename: str, content: bytes, datapack_id: str, conversation_id: str, agent_id: str) -> str:
        """Each section of the file becomes one passage that a search can return."""
        with self.lock:
            sections = [s.strip() for s in content.decode("utf-8").split("\n## ")[1:]]
            self.data["promoted"] += [{"id": str(uuid.uuid4()), "memory": s, "metadata": {"file": filename}, "agent_id": agent_id,
                                       "run_id": conversation_id, "created_at": _now(), "pack": datapack_id} for s in sections]
        return filename

    def _artifact_put(self, filename, content_base64, content_type, datapack_id, **_):
        content = base64.b64decode(content_base64)
        digest = hashlib.sha256(content).hexdigest()
        self.data["artifacts"][digest] = {"filename": filename, "content_base64": content_base64, "content_type": content_type, "pack": datapack_id}
        return {"content_hash": digest, "filename": filename, "size_bytes": len(content)}

    def _artifact_get(self, content_hash, **_):
        found = self.data["artifacts"].get(content_hash)
        if found is None:
            raise MekoError("No such file")
        return {"content_hash": content_hash, **{k: v for k, v in found.items() if k != "pack"}}
