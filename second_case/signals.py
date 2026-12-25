"""The only thing that leaves a hospital: a small signed signal with no identity in it."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import asdict, dataclass

from .reader import SIGNS

FIELDS = ("case", "version", "hospital", "sign", "age_band", "medicine", "batch", "day")


@dataclass(frozen=True)
class Signal:
    case: str       # a random code that means nothing outside the hospital
    version: int    # rises when the hospital learns more, such as the medicine
    hospital: str
    sign: str
    age_band: str
    medicine: str
    batch: str
    day: int
    seal: str = ""

    def body(self) -> str:
        return json.dumps({f: getattr(self, f) for f in FIELDS}, sort_keys=True)

    def sealed(self, key: bytes) -> "Signal":
        return Signal(**{f: getattr(self, f) for f in FIELDS}, seal=hmac.new(key, self.body().encode(), hashlib.sha256).hexdigest())

    def genuine(self, key: bytes | None) -> bool:
        return key is not None and hmac.compare_digest(self.seal, hmac.new(key, self.body().encode(), hashlib.sha256).hexdigest())

    def sentence(self) -> str:
        """What goes into the shared memory, in words that can be searched by meaning."""
        medicine = f"after {self.medicine}" + (f" batch {self.batch}" if self.batch else "") if self.medicine else "medicine not known yet"
        return f"Day {self.day}: a patient {self.age_band} with {SIGNS[self.sign]['name']}, {medicine}. Seen at hospital {self.hospital}. Case {self.case}."

    def asdict(self) -> dict:
        return asdict(self)


def without_identity(note: str) -> str:
    """The note as the hospital's own memory keeps it: no name, phone or record number."""
    text = re.sub(r"(?i)\b(name|patient|pt name|naam|नाम)\s*[:\-]\s*[^,.;\n]+[,.;]?\s*", "", note)
    text = re.sub(r"(?i)\b(s/o|d/o|w/o|c/o(?=\s+[A-Z][a-z]+\s+[A-Z]))\s*[^,.;\n]+[,.;]?\s*", "", text)
    text = re.sub(r"(?i)\b(uhid|mrn|opd|ipd|reg)\s*(no)?\.?\s*[:#\-]?\s*[\w/-]*\d[\w/-]*[,.;]?\s*", "", text)
    text = re.sub(r"(?i)\b(ph|phone|mob|mobile|फोन)?\.?\s*[:\-]?\s*(\+?91[\s-]?)?\d{5}[\s-]?\d{5}\b[,.;]?\s*", " ", text)
    return re.sub(r"\s+", " ", text).strip()
