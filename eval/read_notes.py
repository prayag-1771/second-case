"""How well are the invented notes read, by rules alone and with a model?

Run: python eval/read_notes.py            rules only
     MODEL_URL=... MODEL_NAME=... python eval/read_notes.py
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
from second_case.reader import SIGNS, Model, by_rules, find_medicine, read_note  # noqa: E402
from second_case.signals import without_identity  # noqa: E402


ROOT = Path(__file__).parents[1]
model = Model.from_env()


class Once:
    """Asks the model once per note, so "model alone" and "together" judge the same answer."""

    name = model.name if model else ""
    seen: dict = {}
    tokens = 0

    def read(self, note):
        if note not in self.seen:
            self.seen[note] = model.read(note)
            Once.tokens += self.seen[note][1]
        return self.seen[note]


def score(title, notes):
    once, right, missed = Once(), {}, {}
    for n in notes:
        text = without_identity(n["note"])
        readings = {"rules": by_rules(text)}
        if model:
            both = read_note(text, once)
            said = once.read(text)[0]
            readings["model"] = type(both)(said.get("sign") if said.get("sign") in SIGNS else "", find_medicine(str(said.get("medicine") or "")))
            readings["both, as the app does"] = both
        for name, f in readings.items():
            r = right.setdefault(name, [0, 0])
            r[0] += f.sign == n["sign"]
            r[1] += f.medicine == n["medicine"]
            if f.sign != n["sign"]:
                missed.setdefault(name, []).append(("missed " if n["sign"] else "false alarm ") + text[:45])
    print(f"{title}: {len(notes)} notes")
    for name, (sign, medicine) in right.items():
        print(f"  {name}: sign {sign}, medicine {medicine}", *(f"\n      {m}" for m in missed.get(name, [])))


started = time.time()
if "--fresh" not in sys.argv:
    score("The replay's notes, used while writing the rules", json.loads((ROOT / "data/district.json").read_text(encoding="utf-8"))["notes"])
if "--replay" not in sys.argv:
    score("Fresh notes, written after the rules", json.loads((ROOT / "eval/fresh_notes.json").read_text(encoding="utf-8")))
if model:
    print(f"{model.name}: {Once.tokens} tokens, {time.time() - started:.0f} s")
