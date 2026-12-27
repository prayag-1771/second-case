"""Runs once inside a new room, before its picture is taken: makes the five datapacks and gives the
district its guide, with the same code that the app uses."""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))
from second_case.access import DISTRICT, notes_of  # noqa: E402
from second_case.district import District  # noqa: E402
from second_case.meko import MekoCloud, MekoError  # noqa: E402
from second_case.records import Records  # noqa: E402

hospitals = json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))["hospitals"]
key = Path("/vercel/meko-data/client.token").read_text().strip()
d = District(MekoCloud(key, "http://127.0.0.1:7777/mcp"), Records(), hospitals)
for pack in (DISTRICT, *map(notes_of, hospitals)):
    d.packs.id(pack)
watcher = d.desk("watcher")
for _ in range(120):
    try:
        d.teach("guide.md", (ROOT / "data/guide.md").read_bytes())
        if watcher.call("knowledgebase_search", DISTRICT, query="almost no urine after a syrup")["results"]:
            break
    except MekoError:
        pass  # its search is still starting
    time.sleep(1)
else:
    sys.exit("Meko never found the guide")
Path("/vercel/room.json").write_text(json.dumps({"pack": d.packs.id(DISTRICT), "conversation": watcher.standing(DISTRICT), "packs": d.packs.ids}))
print("five datapacks and the guide are ready")
