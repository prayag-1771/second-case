"""When is a doctor called about one bad medicine, and how often for nothing?

Compares the app's own rule with the same rule without the hospitals' counts of who took the medicine
and stayed well, with a stricter rule, and with each hospital on its own. Uses the simulated districts
of districts.py, where every rate is an assumption. Batch numbers, which the app also compares, are left
out. Writes data/evidence.json, which the page draws. Takes about a minute.

    python research/rules.py
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "research")]
import districts  # noqa: E402
from second_case.district import RARE, WINDOW, chance  # noqa: E402

DISTRICTS, YEARS, DAYS = 1000, 1000, 300
SIZES = (4, 12, 40)
# name: (hospitals needed, similar patients needed at one of them, whether chance is weighed at two hospitals)
RULES = {"app": (2, 1, True), "shared2": (2, 1, False), "shared3": (3, 1, False), "alone2": (1, 2, False)}


def calls(ill, took, hospitals, alike, weigh):
    """Every (day, medicine) a doctor is called about. One call keeps that medicine quiet for the window."""
    recent, made, quiet = [], [], {}
    for day, hospital, medicine, _ in ill:
        if medicine < 0:
            continue  # the note names no medicine
        recent = [r for r in recent if r[0] > day - WINDOW] + [(day, hospital, medicine)]
        at = [h for _, h, m in recent if m == medicine]
        if len(set(at)) < hospitals or max(map(at.count, set(at))) < alike or quiet.get(medicine, -999) >= day - WINDOW:
            continue
        if weigh and len(set(at)) == 2 and chance(len(at), len(recent), int(took[medicine]), int(took.sum())) >= RARE:
            continue
        made.append((day, medicine))
        quiet[medicine] = day
    return made


def measure(hospitals):
    found, bad = {}, [districts.run(seed, True, DAYS, hospitals) for seed in range(DISTRICTS)]
    quiet = [districts.run(10000 + seed, False, 365, hospitals) for seed in range(YEARS)]
    took = [districts.taken(seed, share, hospitals, WINDOW) for seed, (_, share, _) in enumerate(bad + quiet)]
    for name, rule in RULES.items():
        by = []  # how many patients had fallen ill by the day of the first call about the right medicine
        for (ill, _, culprit), t in zip(bad, took):
            day = next((d for d, m in calls(ill, t, *rule) if m == culprit), None)
            if day is not None:
                by.append(sum(1 for e in ill if e[3] and e[0] <= day))
        false = np.mean([len(calls(ill, t, *rule)) for (ill, _, _), t in zip(quiet, took[DISTRICTS:])])
        found[name] = {"called": len(by), "median": int(np.median(by)), "most": int(np.ceil(np.percentile(by, 90))), "false": round(float(false), 1),
                       "by": [sum(1 for i in by if i <= n) for n in range(21)]}
    return found


def main():
    with ProcessPoolExecutor(3) as pool:
        sizes = dict(zip(SIZES, pool.map(measure, SIZES)))
    result = {"districts": DISTRICTS, "years": YEARS, "hospitals": 12, "rules": sizes[12]}
    result["sizes"] = [{"hospitals": n, **{k: sizes[n][k]["median"] for k in ("app", "alone2")}, "false": sizes[n]["app"]["false"]} for n in SIZES]
    for name, r in result["rules"].items():
        print(f"{name:8s} called in {r['called']} of {DISTRICTS}, median patient {r['median']}, nine in ten by patient {r['most']}, false calls a year {r['false']}")
    print("by number of hospitals:", result["sizes"])
    (ROOT / "data/evidence.json").write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
