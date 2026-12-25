"""When is a doctor called about one bad medicine? The app's own rule against each hospital alone.

Uses the simulated districts of second_case.py. Every rate there is an assumption, and batch numbers,
which the app also compares, are left out. Writes data/evidence.json, which the page draws.

    python research/rules.py
"""
import contextlib
import io
import json
from pathlib import Path

import numpy as np

with contextlib.redirect_stdout(io.StringIO()):
    import second_case as district

DISTRICTS, YEARS, DAYS, WINDOW = 400, 300, 45, 45
SIZES = (4, 12, 40)
# name: (hospitals needed, similar patients needed at one of them)
RULES = {"shared2": (2, 1), "shared3": (3, 1), "alone2": (1, 2), "alone3": (1, 3)}


def calls(events, hospitals, alike):
    """Every (day, medicine) a doctor is called about. One call keeps that medicine quiet for the window."""
    recent, made, quiet = [], [], {}
    for day, hospital, medicine, _ in events:
        if medicine < 0:
            continue  # the note names no medicine
        recent = [r for r in recent if r[0] > day - WINDOW] + [(day, hospital, medicine)]
        at = [h for _, h, m in recent if m == medicine]
        if len(set(at)) >= hospitals and max(map(at.count, set(at))) >= alike and quiet.get(medicine, -999) < day - WINDOW:
            made.append((day, medicine))
            quiet[medicine] = day
    return made


def patients_by(rule, outbreaks):
    """How many patients had fallen ill by the day of the first call about the right medicine."""
    ill = []
    for events, _, bad in outbreaks:
        day = next((d for d, m in calls(events, *rule) if m == bad), None)
        if day is not None:
            ill.append(sum(1 for e in events if e[3] and e[0] <= day))
    return ill


def measure(hospitals, rules):
    district.SITES = hospitals
    outbreaks = [district.run(seed, True, DAYS) for seed in range(DISTRICTS)]
    years = [district.run(10000 + seed, False, 365)[0] for seed in range(YEARS)]
    found = {}
    for name in rules:
        ill = patients_by(RULES[name], outbreaks)
        found[name] = {"called": len(ill), "median": int(np.median(ill)), "most": int(np.percentile(ill, 90)), "false": round(float(np.mean([len(calls(y, *RULES[name])) for y in years])), 1),
                       "by": [sum(1 for i in ill if i <= n) for n in range(21)]}
    return found


def main():
    result = {"districts": DISTRICTS, "years": YEARS, "hospitals": 12, "rules": measure(12, RULES)}
    result["sizes"] = [{"hospitals": n, **{k: v["median"] for k, v in measure(n, ("shared2", "alone2")).items()}} for n in SIZES]
    for name, r in result["rules"].items():
        print(f"{name:8s} called in {r['called']} of {DISTRICTS}, median patient {r['median']}, nine in ten by patient {r['most']}, false calls a year {r['false']}")
    print("median patient by number of hospitals:", result["sizes"])
    Path(__file__).parents[1].joinpath("data/evidence.json").write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
