"""Reads a visit's record as a hospital's own software writes it, so that nobody types a note twice.

The format is FHIR R4, which India's digital health mission also uses (its "OPConsultRecord"). Such a
record is a bundle of small parts. Only what a doctor would write in a note is taken from it: the
complaints, the findings, the doctor's own words, the medicines, and the age. The patient's name,
phone, address and numbers are read for one reason only: to cut them out of the doctor's words.
"""
from __future__ import annotations

import base64
import binascii
import html
import re
from dataclasses import replace
from datetime import date

from .reader import SIGNS, Facts, find_batch, find_medicine
from .signals import without_identity

MOST = 2000  # letters in a note
SNOMED, ICD, LOINC = "http://snomed.info/sct", "http://hl7.org/fhir/sid/icd-10", "http://loinc.org"
SIGN_CODES = {
    (SNOMED, "2472002"): "kidney",     # anuria
    (SNOMED, "83128009"): "kidney",    # oliguria
    (SNOMED, "718403007"): "kidney",   # decreased urine output
    (SNOMED, "14669001"): "kidney",    # acute kidney injury
    (ICD, "R34"): "kidney",            # anuria and oliguria
    (ICD, "N17"): "kidney",            # acute renal failure
    (SNOMED, "15203004"): "vision",    # sudden visual loss
}
CREATININE = {"2160-0": 1.0, "14682-9": 1 / 88.4}  # by mass and by moles, each to mg/dL
HISTORY = {"371529009"}  # the section for old illnesses
NOT_SO = {"entered-in-error", "refuted", "cancelled", "not-taken", "not-done", "stopped"}


class NotARecord(ValueError):
    pass


def _parts(record) -> list[dict]:
    """Every resource in the bundle, also the ones that stand inside another."""
    if not isinstance(record, dict) or record.get("resourceType") != "Bundle" or not isinstance(record.get("entry"), list):
        raise NotARecord("Please send the visit as a FHIR R4 bundle")
    parts = []
    for entry in record["entry"][:400]:
        resource = entry.get("resource") if isinstance(entry, dict) else None
        if isinstance(resource, dict):
            parts.append({**resource, "_url": entry.get("fullUrl") or ""})
            parts += [{**c, "_url": f"#{c.get('id')}"} for c in _dicts(resource, "contained")]
    return parts


def _dicts(of: dict, key: str) -> list[dict]:
    value = of.get(key)
    return [v for v in (value if isinstance(value, list) else [value]) if isinstance(v, dict)]


def _codes(concept: dict) -> set[tuple[str, str]]:
    return {(str(c.get("system")), str(c.get("code"))) for c in _dicts(concept, "coding")}


def _words(concept: dict) -> str:
    """What a coded field means in words."""
    return str(concept.get("text") or next((c["display"] for c in _dicts(concept, "coding") if c.get("display")), "")).strip()


def _so(part: dict) -> bool:
    """Whether a part still stands. A refuted illness or a cancelled medicine must not count."""
    status = {str(part.get("status"))} | {code for key in ("verificationStatus",) for c in _dicts(part, key) for _, code in _codes(c)}
    return not status & NOT_SO


def _plain(markup: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", " ", markup))).strip()


def _own_words(parts: list[dict]) -> list[str]:
    """Free text a doctor wrote: the sections of the report, attached plain text, and remarks."""
    found = []
    for part in parts:
        kind = part.get("resourceType")
        if kind == "Composition":
            found += [_plain(str(t.get("div", ""))) for s in _dicts(part, "section") for t in _dicts(s, "text")]
        elif kind == "DocumentReference" and _so(part):
            for file in (a for c in _dicts(part, "content") for a in _dicts(c, "attachment")):
                if str(file.get("contentType", "")).startswith("text/") and file.get("data"):
                    try:
                        found.append(_plain(base64.b64decode(str(file["data"])).decode("utf-8")))
                    except (binascii.Error, UnicodeDecodeError):
                        continue
        if kind in ("Condition", "Observation", "Encounter", "MedicationStatement", "MedicationRequest"):
            found += [str(n["text"]).strip() for n in _dicts(part, "note") if n.get("text")]
    return [f for f in dict.fromkeys(found) if f]


def _identity(parts: list[dict]) -> list[str]:
    """Names, phones, addresses and numbers of the people in the record, longest first."""
    known = set()
    for part in parts:
        if part.get("resourceType") not in ("Patient", "RelatedPerson", "Practitioner"):
            continue
        for name in _dicts(part, "name"):
            whole = [str(name.get("text") or ""), str(name.get("family") or ""), *map(str, name.get("given") or [])]
            known.update(whole + [w for text in whole for w in text.split()])
        known.update(str(x.get("value") or "") for key in ("telecom", "identifier") for x in _dicts(part, key))
        known.update(str(text) for a in _dicts(part, "address") for text in [a.get("text"), *(a.get("line") or [])] if text)
    return sorted((k.strip() for k in known if len(k.strip()) > 2 and k.strip(".").lower() not in ("dr", "mrs", "master", "baby")), key=len, reverse=True)


def _without(text: str, identity: list[str]) -> str:
    for known in identity:
        edge = r"\b" if known.isascii() and known[0].isalnum() and known[-1].isalnum() else ""
        text = re.sub(edge + re.escape(known) + edge, "", text, flags=re.I)
    return re.sub(r"\s+([,.;:])", r"\1", re.sub(r"\s+", " ", text)).strip(" ,;:")


def _age(parts: list[dict]) -> int | None:
    """Whole years on the day of the visit."""
    born = next((str(p.get("birthDate")) for p in parts if p.get("resourceType") == "Patient" and p.get("birthDate")), "")
    seen = next((str(when) for p in parts for when in ((p.get("period") or {}).get("start") if p.get("resourceType") == "Encounter" else None, p.get("date") if p.get("resourceType") == "Composition" else None) if when), "")
    numbers = [[int(n) for n in re.findall(r"\d+", text[:10])] for text in (born, seen or date.today().isoformat())]
    if not numbers[0] or not numbers[1]:
        return None
    (year, *birthday), (now, *today) = numbers
    age = now - year - (1 if birthday and today[:len(birthday)] < birthday else 0)
    return age if 0 <= age < 120 else None


def _medicine(part: dict, parts: list[dict]) -> tuple[str, str]:
    """The name and the batch of the medicine that a part is about."""
    named = " ".join(_words(c) for c in _dicts(part, "medicationCodeableConcept"))
    batch = ""
    for ref in (str(r.get("reference") or "") for r in _dicts(part, "medicationReference")):
        stands = next((p for p in parts if p.get("resourceType") == "Medication" and ref and (p["_url"] == ref or ref == f"Medication/{p.get('id')}")), None)
        if stands:
            named = named or " ".join(_words(c) for c in _dicts(stands, "code"))
            batch = next((str(b["lotNumber"]) for b in _dicts(stands, "batch") if b.get("lotNumber")), "")
    return named, batch


def read_record(record) -> tuple[str, dict]:
    """The visit as a short note without a name, and the facts that stood in fields of their own."""
    parts = _parts(record)
    of = {kind: [p for p in parts if p.get("resourceType") == kind and _so(p)] for kind in ("Condition", "Observation", "Patient")}
    old = {str(e.get("reference")) for p in parts if p.get("resourceType") == "Composition" for s in _dicts(p, "section")
           if any(code in HISTORY for c in _dicts(s, "code") for _, code in _codes(c)) for e in _dicts(s, "entry")}
    past = [p for p in of["Condition"] if p["_url"] in old or f"Condition/{p.get('id')}" in old]
    now = [p for p in of["Condition"] if p not in past]
    signs = [SIGN_CODES[key] for p in now + of["Observation"] for field in ("code", "valueCodeableConcept") for c in _dicts(p, field) for key in _codes(c) if key in SIGN_CODES]

    findings = []
    for p in of["Observation"]:
        for of_what in _dicts(p, "code"):
            amount = next(iter(_dicts(p, "valueQuantity")), {})
            value = amount.get("value")
            factor = next((CREATININE[code] for system, code in _codes(of_what) if system == LOINC and code in CREATININE), None)
            if factor and isinstance(value, (int, float)):
                findings.append(f"Creatinine {round(value * factor, 1)}")
                continue
            says = str(p.get("valueString") or " ".join(_words(v) for v in _dicts(p, "valueCodeableConcept")) or (f"{value} {amount.get('unit') or ''}" if value is not None else "")).strip()
            findings.append(f"{_words(of_what)}{': ' if says else ''}{says}")

    taken, given = [], []
    for p in parts:
        if _so(p) and p.get("resourceType") in ("MedicationStatement", "MedicationAdministration", "MedicationDispense", "MedicationRequest"):
            name, batch = _medicine(p, parts)
            if name:
                (given if p["resourceType"] == "MedicationRequest" else taken).append((name, batch))
    identity = _identity(parts)
    words = [_without(without_identity(text), identity) for text in _own_words(parts)]
    age = _age(parts)
    sex = {"female": "F", "male": "M"}.get(str(next((p.get("gender") for p in of["Patient"]), "")), "")

    says = lambda found: ", ".join(n + (f" batch {b}" if b else "") for n, b in dict.fromkeys(found))  # noqa: E731
    lines = [f"{age}y {sex}".strip() if age is not None else "", ", ".join(dict.fromkeys(_words(c) for p in now for c in _dicts(p, "code") if _words(c))), ", ".join(filter(None, findings)), *words,
             f"Took {says(taken)}" if taken else "", f"Prescribed now: {says(given)}" if given else "", f"Earlier illnesses: {', '.join(_words(c) for p in past for c in _dicts(p, 'code'))}" if past else ""]
    note = " ".join(line if line[-1] in ".!?।" else f"{line}." for line in lines if line)
    if not (now or findings or words or taken or given):
        raise NotARecord("This record has no complaint, finding, medicine or remark in it")

    # What the patient took before counts first. A medicine that was prescribed now cannot be the cause.
    before = [(find_medicine(name), batch) for name, batch in taken]
    medicine, batch = next(((m, b) for m, b in before if m), ("", ""))
    medicine = medicine or find_medicine(" ".join(words))
    sign = signs[0] if signs and not re.search(SIGNS[signs[0]]["no"], note.lower()) else ""
    return note[:MOST], {"sign": sign, "medicine": medicine, "batch": re.sub(r"[^A-Z0-9]", "", batch.upper())[:14] or find_batch(" ".join([says(taken), *words])), "age": age, "prescribed": find_medicine(says(given)) if given else ""}


def settle(facts: Facts, known: dict) -> Facts:
    """Put the record's own fields over what was read in the words."""
    sign = known["sign"] or facts.sign
    return replace(facts, sign=sign, medicine=known["medicine"] or ("" if sign and known["prescribed"] else facts.medicine), batch=known["batch"],
                   age=facts.age if known["age"] is None else known["age"], read_by=f"the hospital's record, and {facts.read_by}")


__all__ = ["NotARecord", "read_record", "settle"]
