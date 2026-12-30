"""Writes the invented district used in the demo and the tests. Every person, hospital,
shop and medicine is made up. Phone numbers use a range that is not in use."""
import json
from pathlib import Path

# In the order of the lanes on the board. The first two hold the matching cases, so no other note lies under the thread.
HOSPITALS = {"civil": "Civil Hospital, Neemgarh", "devli": "Devli Health Centre", "asha": "Asha Children's Clinic", "sanj": "Sanjeevani Hospital"}

# day, hospital, note, and what a careful doctor would say: sign, medicine, batch
NOTES = [
    (1, "asha", "Name: Kabir Demo, 6y M, ph 99999 00011. Cough and cold 3 days, chest clear. Tuvelix DX 5 ml TDS. Review if fever.", "", "Tuvelix DX", ""),
    (1, "civil", "Name: Meera Demo, 34y F. Loose motions since morning, thoda kam peshab but improved after ORS. No medicine taken.", "", "", ""),
    (2, "devli", "Name: Ishaan Demo, 3y M. Bukhar aur khansi. Febzano 5 ml diya. Urine o/p adequate.", "", "Febzano", ""),
    (3, "sanj", "Name: Farhan Demo, 61y M. Known CKD on dialysis since 2023, reduced urine as before. Routine visit.", "", "", ""),
    (4, "civil", "Name: Tara Demo, 4y F, ph 99999 00012. Fever 3 days ago, now vomiting. Nil urine output since yesterday morning, puffy face. Mother gave zukovinn syrup, batch ZK-207, from local shop.", "kidney", "Zukovin", "ZK207"),
    (5, "asha", "Name: Riya Demo, 7y F. Vomiting and loose motions 2 days, reduced urine since morning. On Brompira 5 ml for cough.", "kidney", "Brompira", ""),
    (6, "devli", "Name: Sunil Demo, 45y M. Back pain after lifting. Creat 1.1. Rest advised.", "", "", ""),
    (7, "sanj", "Name: Zoya Demo, 5y F. Khansi, Zukovin se aaram hai. Peshab theek. Follow up not needed.", "", "Zukovin", ""),
    (8, "devli", "Name: Arjun Demo, 3y M, Reg no 4471. Bachhe ne kal se susu nahi kiya, ulti ho rahi hai, sust hai. Khansi ki dawa pi thi, naam yaad nahi.", "kidney", "", ""),
    (9, "civil", "Name: Leela Demo, 70y F. Catheter blocked, no urine in bag. Flushed, now draining.", "", "", ""),
    (10, "asha", "Name: Dev Demo, 8y M. Ear pain. Febzano for fever. Urine output normal.", "", "Febzano", ""),
    (12, "sanj", "Name: Nikhil Demo, 29y M. Fever with body pain, dengue NS1 sent. Drinking well, passing urine well.", "", "", ""),
    (14, "asha", "नाम: अनन्या डेमो, बच्ची 4 साल, फोन 99999 00013। दो दिन से पेशाब नहीं हुआ, चेहरे पर सूजन। खांसी के लिए ज़ुकोविन सिरप, बैच ZK 207।", "kidney", "Zukovin", "ZK207"),
    (15, "civil", "Name: Omkar Demo, 38y M. Severe dehydration after food poisoning, oliguria. Now passing urine normally after drip.", "", "", ""),
    (16, "devli", "Name: Pooja Demo, 6y F. Dry cough. Kolvanta 5 ml BD. No red flags.", "", "Kolvanta", ""),
    (18, "sanj", "Name: Vihaan Demo, 2y M, ph 99999 00014. Referred: oliguria, vomiting, creatinine rising 4.8. Took Zukovin (zk-207) x4 days.", "kidney", "Zukovin", "ZK207"),
    (20, "asha", "Name: Sana Demo, 9y F. Cold. Tuvelix DX at night. Urine normal.", "", "Tuvelix DX", ""),
    (22, "devli", "Name: Harsh Demo, 5y M. Anuric since last night, swelling of face. Zukovin syrup, bottle brought, batch ZK 207.", "kidney", "Zukovin", "ZK207"),
    (24, "sanj", "Name: Gita Demo, 52y F. Reduced urine 2 days, on Kolvanta for cough, also painkillers daily for knee.", "kidney", "Kolvanta", ""),
]
ANSWERS = {8: "Maa bottle le aayi: Zukovin, batch ZK-207"}
DELIVERIES = [
    ("Neem Medical", "Bus Stand", "Sharda Pharma Agency", "Zukovin", "ZK207", 48, -6),
    ("Devli Drug House", "Devli Market", "Sharda Pharma Agency", "Zukovin", "ZK207", 36, -5),
    ("Station Chemist", "Station Road", "Sharda Pharma Agency", "Zukovin", "ZK207", 24, -5),
    ("Asha Pharmacy", "Clinic Lane", "City Wholesale", "Zukovin", "ZK198", 60, -20),
    ("Asha Pharmacy", "Clinic Lane", "Sharda Pharma Agency", "Zukovin", "ZK207", 12, -4),
    ("Lake Medicos", "Lake Road", "City Wholesale", "Zukovin", "ZK198", 40, -22),
    ("Neem Medical", "Bus Stand", "City Wholesale", "Tuvelix DX", "TV311", 60, -12),
    ("Station Chemist", "Station Road", "City Wholesale", "Kolvanta", "KV120", 30, -9),
    ("Lake Medicos", "Lake Road", "City Wholesale", "Febzano", "FB410", 50, -15),
]

# Every shop has a desk of its own, and what an invented shopkeeper counts there for practice.
SHOPS = {"neem": "Neem Medical", "drug-house": "Devli Drug House", "station": "Station Chemist", "asha-pharmacy": "Asha Pharmacy", "lake": "Lake Medicos"}
COUNTS = {"neem": {"shelf": 17, "back": 0}, "drug-house": {"shelf": 9, "back": 2}, "station": {"shelf": 20, "back": 0}, "asha-pharmacy": {"shelf": 5, "back": 1}}
# Who makes which medicine, as the drug licence office lists it.
MAKERS = {"Zukovin": "Telvane Pharma", "Kolvanta": "Telvane Pharma", "Tuvelix DX": "Nimbra Labs", "Brompira": "Nimbra Labs", "Febzano": "Kosmira Care"}
# How many patients each hospital saw with each medicine in the 45 days before day 1. None of them was ill with it.
TAKEN = {
    "civil": {"Zukovin": 14, "Kolvanta": 11, "Tuvelix DX": 74, "Brompira": 38, "Febzano": 82},
    "devli": {"Zukovin": 9, "Kolvanta": 7, "Tuvelix DX": 41, "Brompira": 23, "Febzano": 47},
    "asha": {"Zukovin": 8, "Kolvanta": 6, "Tuvelix DX": 39, "Brompira": 31, "Febzano": 44},
    "sanj": {"Zukovin": 10, "Kolvanta": 9, "Tuvelix DX": 58, "Brompira": 26, "Febzano": 63},
}

if __name__ == "__main__":
    district = {
        "about": "An invented district. No real person, hospital, shop or medicine.",
        "last_day": 24, "hospitals": HOSPITALS, "shops": SHOPS, "counts": COUNTS,
        "notes": [dict(zip(("day", "hospital", "note", "sign", "medicine", "batch"), n)) for n in NOTES],
        "answers": {str(k): v for k, v in ANSWERS.items()},
        "deliveries": [dict(zip(("shop", "area", "wholesaler", "medicine", "batch", "packs", "day"), d)) for d in DELIVERIES],
        "makers": MAKERS, "taken": TAKEN,
    }
    path = Path(__file__).with_name("district.json")
    path.write_text(json.dumps(district, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(NOTES)} notes, {len(DELIVERIES)} deliveries")
