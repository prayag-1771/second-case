# How Second Case uses Meko

This page follows one alarm from a doctor's note to a letter. The quotes are from runs on a real Meko server, on our own computer and on Meko's cloud. All people, hospitals and medicines are invented.

```mermaid
flowchart LR
  subgraph H1[Civil Hospital datapack]
    N1[Note reader] --> S1[Signal sharer]
  end
  subgraph H2[Devli Health Centre datapack]
    N2[Note reader] --> M2[Medicine checker] --> S2[Signal sharer]
  end
  S1 -- anonymous signal --> D[(District datapack)]
  S2 -- anonymous signal --> D
  D --> W[Watcher] --> A{Second similar case?}
  A -- yes --> DR[Doctor decides]
  DR -- lesson and letter --> D
  A -- who else was given it? --> N1 & N2
  AU[Auditor] -- reads the trail --> D
```

## Who can open what

There are five datapacks: one per hospital and one for the district.

| Agent | Own hospital | Other hospitals | District |
|---|---|---|---|
| Note reader | reads, writes | closed | closed |
| Medicine checker | reads, writes | closed | closed |
| Signal sharer | reads | closed | writes |
| Watcher | closed | closed | reads, writes |
| Auditor | closed | closed | reads |

An agent reaches the memory only through its desk (`second_case/access.py`). The desk refuses a datapack or a kind of use that is not on the agent's list, and records the attempt. You can try it on the front page under "What is shared, and who can open it". The refused attempt then stands in the list of calls beside the district.

In this demo all five datapacks belong to one Meko account, so the desk in our code is what keeps the agents apart. In real use each hospital would hold its own account and its own key.

## One alarm, step by step

**Day 4, Civil Hospital.** The note reader removes the name, phone and record number, reads the note, and keeps it in the hospital's own memory (`memory_add`). When a doctor writes the note at the desk, the doctor checks the reading first. Until then nothing is kept, and a correction goes into the hospital's own trail (`conversation_add_message`). The signal sharer sends this to the district and nothing else:

> Day 4: a patient under 5 with almost no urine, after Zukovin batch ZK207. Seen at hospital civil.

The watcher searches the shared memory (`context_search`) and writes its step down (`conversation_add_message`):

> **No alarm. This is remembered as the first case of its kind here.** One patient can have many causes.

**Day 5, Asha Children's Clinic.** Another child has the same sign after a different medicine. No alarm.

**Day 8, Devli Health Centre.** The note has the sign but no medicine: the mother does not remember the name. The medicine checker asks the nurse to look at the bottle. The answer is Zukovin, batch ZK207. The watcher compares:

> **Second case. 2 patients at 2 hospitals took Zukovin. A doctor must check.**
> The same sign after the same medicine at two hospitals that do not share notes. If the medicine had nothing to do with it, this would happen about once in 75 times.
> Counted: Devli Health Centre day 8, Civil Hospital day 4.
> Left out: Asha Children's Clinic day 5, took Brompira.

**Could it be chance?** Before the watcher calls, it asks every hospital how many of its patients took each medicine, ill or well. Each signal sharer answers in one conversation, with sealed numbers and nothing else (`conversation_add_message`, read back with `conversation_get`):

> Day 8: hospital civil saw 220 patients who took a medicine on the list: Brompira 38, Febzano 82, Kolvanta 11, Tuvelix DX 74, Zukovin 15.

Together, 44 of 646 patients took Zukovin, and so did 2 of the 3 who fell ill. By chance alone that happens about once in 75 times.

If that were likely, the watcher would write down why it does not call, and weigh the next case again. Then it asks the shared guide what helps (`knowledgebase_search`) and shows the passage to the doctor, who sees at once which test to ask for. The guide is the WHO alert on contaminated syrups, uploaded once (`knowledgebase_upload_document`).

**Who else was given it?** At once, the note reader of every hospital searches its own old notes (`memory_search`). Sanjeevani's agent finds a note of day 7: "5y F. Khansi, Zukovin se aaram hai. Peshab theek. Follow up not needed." The child had no sign, so no signal had been sent. The hospital sees the case number and calls the family. To the district goes only a signed count, in a conversation that hospitals can write to and not read:

> Day 8: hospital sanj found 1, reached 0, ill 0, safe 0.

The watcher opens that conversation (`conversation_get`), checks each seal and adds up:

> **All 4 hospitals searched their own notes. 1 more patient was given it, and not ill then.**

Each call to the family is written into the hospital's own trail by the medicine checker, and a new count goes out. A family that is well is called again after 7 days.

**If the doctor does not answer.** On day 9 the watcher looks for a decision, finds none and writes into the same trail:

> **No, not since day 8. The state doctor is called too, and 4 shops are asked to put it aside until a doctor decides.** A few days without one medicine can be made good. Another sick child cannot.

So the trail also shows how long an alarm was left alone, and who ended that.

**The doctor confirms.** The letter to the Drugs Control Officer is kept as an artifact (`artifact_put`), and its hash goes into the trail. The lesson is promoted from memory to shared knowledge (`memory_promote`):

> Confirmed: almost no urine after Zukovin, batch ZK207. 2 patients at 2 hospitals by day 8. One new case is enough to call a doctor.

**The laboratory answers.** When the doctor enters the result, the lesson is promoted again with it. A harmful liquid makes one case enough for the maker's other medicines too. If nothing harmful was found, the watcher takes the lesson back.

**The shops count.** The watcher writes each count into the same trail:

> Neem Medical was sent 48: 17 on the shelf, 0 brought back, 31 still out.

**Day 14, Asha Children's Clinic.** One child arrives with the same sign and medicine. The watcher finds the lesson in the shared knowledge and does not wait for a second:

> **One case is enough: doctors have already confirmed Zukovin. A doctor must check now.**

If the doctor had turned the alarm down, the lesson would say so, and the watcher would wait for a third hospital.

**Day 24, Sanjeevani Hospital.** A patient has the same sign after Kolvanta, a medicine that has never been part of an alarm. The shared knowledge says who makes it:

> **One case is enough: Kolvanta comes from the same maker as Zukovin, which doctors have confirmed. A doctor must check now.**

**If a signal is changed on the way.** Each hospital signs its signals with its own key. The watcher checks every seal and ignores a signal that does not fit, and writes that into the trail. "Change the medicine on the way" on the front page tries it on the real signal of day 4.

**Afterwards.** The auditor reads every step back with `conversation_get`: what was asked, what was searched, what counted, what was left out and why.

## Why shared memory and not a shared database

- The watcher asks by meaning, in one call, and gets signals and lessons together.
- Lessons change what the agents do next, without a code change.
- An old note can answer a question that nobody had when it was written.
- The trail is written by the same calls that do the work, so it cannot drift from what happened.

Exact counting still uses SQL. Search finds what is similar, and SQL makes sure no case is missed. Each cloud datapack has its own Postgres database for this.

## The memory finds out what it does not know

Meko scores every answer it gives from its knowledge. `eval/cloud_run.py --learn` uses that loop on Meko's cloud:

1. The watcher asks questions about past poisonings. Four get a weak answer.
2. Meko's self-learning lists them (`selflearning_query_log`).
3. One document about past outbreaks is filed ([data/past-outbreaks.md](../data/past-outbreaks.md), with its sources).
4. Meko asks the same questions again (`selflearning_verify`). All four went from low to mid, for example from 0.37 to 0.63.

So the list of weak questions tells a health office which guide is missing. The code is in `second_case/learning.py`.

## Exact counts in SQL

Search finds what is similar, and SQL makes sure that no case is missed. The app keeps signals, counts and bottles in Postgres if `DATABASE_URL` is set, and in SQLite if not. The same queries gave the same answers on a plain Postgres 16. We could not try the Postgres database inside a Meko cloud datapack, because the cloud offered our key no database tools.

## What we learned about Meko's cloud

- It writes conversation turns in the background. So the watcher waits until every hospital's number has arrived before it adds them up.
- `context_search` answered from memories and left the shared knowledge out. So the watcher also asks `knowledgebase_search` for what doctors have settled.
- A promoted lesson cannot be deleted. A newer lesson that says "Cleared:" overrules it.

All measurements are in [results.md](results.md).
