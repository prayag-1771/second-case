"""Simulated districts: ordinary illness everywhere and, in some, one bad medicine.

Every rate is an assumption. A hospital's note names the right medicine in 55 of 100 cases, no medicine
in 35 and a wrong one in 10. Each district has 15 cough medicines, some much more common than others.
"""
import numpy as np

MEDICINES = 15
ORDINARY = 0.12   # patients a day with this sign for some other reason, in the whole district
HARMED = 0.6      # patients a day who are given the bad medicine and will fall ill 3 to 7 days later
VISITS = 8        # patients a day at each hospital who took a medicine on the list, nearly all of them well


def run(seed: int, bad: bool, days: int, hospitals: int):
    """Returns the ill patients as (day, hospital, medicine or -1, harmed), how common each medicine is, and
    which one is bad."""
    r = np.random.default_rng(seed)
    share, crowd = r.dirichlet(np.ones(MEDICINES) * 4), r.dirichlet(np.ones(hospitals) * 3)
    culprit, ill = int(r.integers(MEDICINES)), []
    for day in range(days):
        for _ in range(r.poisson(ORDINARY)):
            ill.append((day, int(r.choice(hospitals, p=crowd)), int(r.choice(MEDICINES, p=share)), 0))
        if bad:
            for _ in range(r.poisson(HARMED)):
                ill.append((day + int(r.integers(3, 8)), int(r.choice(hospitals, p=crowd)), culprit, 1))
    ill.sort(key=lambda e: e[0])
    written = []
    for day, hospital, took, harmed in ill:
        luck = r.random()
        written.append((day, hospital, took if luck < 0.55 else -1 if luck < 0.9 else int(r.integers(MEDICINES)), harmed))
    return written, share, culprit


def taken(seed: int, share, hospitals: int, days: int):
    """How many patients the hospitals together saw with each medicine in the last `days` days."""
    return np.random.default_rng(seed).multinomial(hospitals * VISITS * days, share)
