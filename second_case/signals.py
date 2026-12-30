"""The only things that leave a hospital: a small signed signal with no identity in it, and signed counts."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import asdict, dataclass, replace

from .reader import SIGNS


class Sealed:
    """Signed with its hospital's key, so nobody else can send one, or change one on the way."""

    def asdict(self) -> dict:
        return asdict(self)

    def body(self) -> str:
        return json.dumps({k: v for k, v in asdict(self).items() if k != "seal"}, sort_keys=True)

    def _sign(self, key: bytes) -> str:
        return hmac.new(key, self.body().encode(), hashlib.sha256).hexdigest()

    def sealed(self, key: bytes):
        return replace(self, seal=self._sign(key))

    def genuine(self, key: bytes | None) -> bool:
        return key is not None and hmac.compare_digest(self.seal, self._sign(key))


@dataclass(frozen=True)
class Signal(Sealed):
    case: str       # a random code that means nothing outside the hospital
    version: int    # rises when the hospital learns more, such as the medicine
    hospital: str
    sign: str
    age_band: str
    medicine: str
    batch: str
    day: int
    seal: str = ""

    def sentence(self) -> str:
        """What goes into the shared memory, in words that can be searched by meaning."""
        medicine = f"after {self.medicine}" + (f" batch {self.batch}" if self.batch else "") if self.medicine else "medicine not known yet"
        return f"Day {self.day}: a patient {self.age_band} with {SIGNS[self.sign]['name']}, {medicine}. Seen at hospital {self.hospital}. Case {self.case}."


@dataclass(frozen=True)
class Count(Sealed):
    """What a hospital says about the families it calls after an alarm: numbers, and nothing else."""
    alarm: str
    hospital: str
    day: int
    found: int      # patients who were given the medicine and were not ill when they were seen
    reached: int    # families who answered a call
    ill: int        # of those, patients who are ill now and are on their way
    safe: int       # of those, still well at the second call, or their bottle is from another batch
    seal: str = ""

    def sentence(self) -> str:
        return f"Day {self.day}: hospital {self.hospital} found {self.found}, reached {self.reached}, ill {self.ill}, safe {self.safe}."


@dataclass(frozen=True)
class Taken(Sealed):
    """How many patients a hospital saw with each medicine in the last weeks, ill or well. The watcher
    needs it to tell a harmful medicine from one that nearly everybody takes."""
    hospital: str
    day: int
    patients: dict[str, int]
    seal: str = ""

    def sentence(self) -> str:
        return f"Day {self.day}: hospital {self.hospital} saw {sum(self.patients.values())} patients who took a medicine on the list: " + ", ".join(f"{m} {n}" for m, n in sorted(self.patients.items())) + "."


def without_identity(note: str) -> str:
    """The note as the hospital's own memory keeps it: no name, phone or record number."""
    text = re.sub(r"(?i)\b(name|patient|pt name|naam|नाम)\s*[:\-]\s*[^,.;\n]+[,.;]?\s*", "", note)
    text = re.sub(r"(?i)\b(s/o|d/o|w/o|c/o(?=\s+[A-Z][a-z]+\s+[A-Z]))\s*[^,.;\n]+[,.;]?\s*", "", text)
    text = re.sub(r"(?i)\b(uhid|mrn|opd|ipd|reg)\s*(no)?\.?\s*[:#\-]?\s*[\w/-]*\d[\w/-]*[,.;]?\s*", "", text)
    text = re.sub(r"(?i)\b(ph|phone|mob|mobile|फोन)?\.?\s*[:\-]?\s*(\+?91[\s-]?)?\d{5}[\s-]?\d{5}\b[,.;]?\s*", " ", text)
    return re.sub(r"\s+", " ", text).strip()
