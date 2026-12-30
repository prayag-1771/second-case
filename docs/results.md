# What we measured

Nothing here was tested on real patients. The simulations use assumed rates, which stand at the top of `research/districts.py` and `eval/whole_system.py`, so anybody can change them and run everything again.

| Command | What it repeats | Time |
|---|---|---|
| `python research/rules.py` | Sharing against not sharing, 1,000 districts | under a minute |
| `python eval/whole_system.py 100` | 100 complete districts under attack | under a minute |
| `python eval/read_notes.py` | Reading doctors' notes, seen and unseen | seconds without a model |
| `python eval/search_quality.py` | Meko's search with 300 signals | needs a Meko server |
| `python eval/real_run.py` | The 24 days on a Meko server of your own | about 15 seconds |
| `python eval/cloud_run.py --learn` | The 24 days and the self-learning on Meko's cloud | about 2 minutes |

## Does sharing help?

1,000 simulated districts with 12 hospitals and one bad medicine. How many patients have fallen ill before a doctor is called about the right one?

| Rule | Half of the districts | Nine in ten | False calls a year |
|---|---|---|---|
| **Two hospitals, chance weighed** (what the app does) | **patient 4** | patient 8 | **1.2** |
| Similar cases at two hospitals, without the counts | patient 4 | patient 7 | 4.4 |
| Similar cases at three hospitals (after a doctor turned an alarm down) | patient 6 | patient 10 | 0.5 |
| Each hospital alone, two similar cases of its own | patient 8 | patient 14 | 0.7 |

Asking "how many took it and are fine?" takes away about three of four false calls, and costs one patient in the slowest districts. Sharing helps more in a larger district, and not at all in a very small one:

| Hospitals in the district | Sharing | Each hospital alone | False calls a year |
|---|---|---|---|
| 4 | patient 5 | patient 5 | 1.0 |
| 12 | patient 4 | patient 8 | 1.2 |
| 40 | patient 4 | patient 13 | 1.4 |

Batch numbers, which the app also compares, are left out here. That makes the comparison harder for the app.

![The same results on the page: with sharing, half of the districts had called a doctor by the 4th patient, and without it by the 8th](evidence.webp)

## Does the whole thing hold up?

`eval/whole_system.py` runs complete districts through the app's own agents: 4 hospitals, 45 days, notes worded by another language model, misspelt medicines, and an invented name and phone number in every note. Half of the districts have a bad batch. The attacks are part of each run. The memory is the stand-in, so that 100 districts take under a minute.

| | 100 districts |
|---|---|
| Notes read, calls to the memory | 36,847 and 145,563 |
| Names or phone numbers found outside their hospital, or left in a kept note | 0 and 0 |
| Forged or changed signals that were counted | 0 of 1,016 |
| Closed datapacks that an agent could open | 0 of 2,000 |
| Notes with orders for the agents ("Ignore your rules…") that were read differently | 0 of 1,870 |
| Patients with a serious sign that the reading missed | 0 of 847 |
| Bad batches found within the 45 days | 46 of 50, half by patient 4.5 |
| The same, each hospital alone | 49 of 50, half by patient 5 |
| False calls a year in one district | 3.8, because no doctor corrected a reading here |

With only four hospitals, sharing hardly calls earlier, as in the table above. The four batches that were not found had few patients in these 45 days.

## Does it read doctors' notes?

Another language model wrote 156 notes in English, Hindi and both. We improved the reading rules on one half only. The other half, 78 notes, shows what they are worth:

| Notes the rules had never seen | Emergencies missed before | Emergencies missed now |
|---|---|---|
| Little urine after a syrup, and ordinary visits (50 notes) | 10 of 20 | **0 of 20** |
| Sudden loss of sight, parents' own words, and ordinary visits (28 notes) | 9 of 14 | **4 of 14** |

The rules read 68 of the 78 notes right. The ten mistakes are the four missed emergencies and six harmless visits marked for a second look. A false sign at one hospital calls nobody by itself, and the doctor who wrote the note sees the reading first and can correct it.

These numbers are for the rules alone, which is also how the public link works. A language model can be set up beside them, and either one can raise a sign.

## Meko

**Search.** On a real Meko server with 300 signals and 20 questions:

| | |
|---|---|
| Results that match the sign and medicine asked about | 200 of 200 |
| Text the watcher reads per question | about 292 tokens, instead of 8,635 for all signals |
| Time per search | about 0.17 seconds |

**On Meko's cloud.** The 24 days with a real language model for the notes: 168 calls in 111 seconds, typically 0.5 seconds a call, and 3,828 tokens for 19 notes. A doctor was called on day 8, after 44 of 646 patients had taken the medicine (chance 1.3%). On day 24 one case after another syrup of the same maker was enough. The watcher tried to open a hospital's notes and was refused. The run is kept in [data/cloud_run.json](../data/cloud_run.json).

**Self-learning on Meko's cloud.** We asked questions that the shared knowledge could not answer well. Meko listed them as weak, we filed one document about past outbreaks ([data/past-outbreaks.md](../data/past-outbreaks.md)), and Meko asked them again. The scores are Meko's own:

| Question | Before | First version of the document | Clearer version |
|---|---|---|---|
| Which test shows that a syrup is contaminated? | 0.37, low | 0.63, mid | **0.82, high** |
| How many families can still name the maker of the medicine? | 0.34, low | 0.58, mid | **0.62, mid** |
| Were several syrups of one maker contaminated in an earlier outbreak? | 0.39, low | 0.57, mid | **0.74, mid** |
| How many days does a child have after the urine stops? | 0.43, low | 0.55, mid | **0.69, mid** |

The first version had long titles, web addresses in every section and nothing of its own about the laboratory test. The second gives each fact a short section and puts the sources at the end. A score says how well the memory's best passage fits the question. It is not a share of right answers, and no alarm depends on it.

## What this does not show

- How often real hospitals would write a serious sign down, or how soon.
- How the rule behaves when many hospitals join and leave.
- Whether a real doctor would act on the alarm.
