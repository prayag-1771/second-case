"""Does the shared memory find the right cases, and how much text does that save?

Fills one datapack with 300 invented signals, then asks the watcher's question 20 times.
Run with a self-hosted Meko server set in .env: python eval/search_quality.py
"""
import random
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")
import os  # noqa: E402

from second_case.access import DISTRICT, Desk, Packs  # noqa: E402
from second_case.meko import CLOUD_URL, LocalMeko, MekoCloud  # noqa: E402
from second_case.reader import MEDICINES, SIGNS  # noqa: E402
from second_case.signals import Signal  # noqa: E402

key, url = os.environ.get("MEKO_API_KEY"), os.environ.get("MEKO_MCP_URL") or CLOUD_URL
if key and url == CLOUD_URL:
    sys.exit("This would use up a free cloud allowance. Point MEKO_MCP_URL at a self-hosted server.")
meko = MekoCloud(key, url) if key else LocalMeko()
packs = Packs(meko, f"sc-eval-{time.time_ns()}-")
sharer, watcher = Desk("signal_sharer", packs, "civil"), Desk("watcher", packs)
r = random.Random(1)
signals = []
for i in range(300):
    s = Signal(f"{r.getrandbits(32):08X}", 1, r.choice(["civil", "asha", "devli", "sanj"]), r.choice(list(SIGNS)), r.choice(["under 5", "5 to 12", "over 12"]),
               r.choice([*MEDICINES, ""]), f"{r.choice('ABCD')}{r.choice('KLMN')}{r.randint(100, 104)}", r.randint(1, 45))
    s = Signal(**{**s.asdict(), "batch": s.batch if s.medicine else ""})
    signals.append(s)
    sharer.call("memory_add", DISTRICT, text=s.sentence(), metadata=s.asdict())
tokens = lambda texts: sum(len(t) for t in texts) // 4  # noqa: E731
right = shown = sent = 0
spent = []
for _ in range(20):
    s = r.choice([x for x in signals if x.medicine])
    started = time.time()
    hits = watcher.call("context_search", DISTRICT, query=f"{SIGNS[s.sign]['name']} after {s.medicine}", limit=10)["results"]["memory"]
    spent.append(time.time() - started)
    shown += len(hits)
    right += sum(h["metadata"].get("sign") == s.sign and h["metadata"].get("medicine") == s.medicine for h in hits)
    sent += tokens(h["memory"] for h in hits)
everything = tokens(s.sentence() for s in signals)
print(f"{meko.name}: {right} of {shown} results had the same sign and medicine ({right / max(1, shown):.0%}).")
print(f"Each question read about {sent // 20} tokens, instead of {everything} for all 300 signals ({1 - sent / 20 / everything:.0%} less). Typical search {sorted(spent)[10] * 1000:.0f} ms.")
if key:
    setup = meko.call("conversation_create", agent_id="setup", session_id="second-case-setup", title="Second Case: setting up")["id"]
    meko.call("datapack_delete", datapack_id=packs.id(DISTRICT), conversation_id=setup)
