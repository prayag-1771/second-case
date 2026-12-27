# Second Case

**The first case is a mystery. The second case should be an alarm.**

**Try it: [second-case.vercel.app](https://second-case.vercel.app)**, on a real Meko server that opens when you visit.

In September 2025, a contaminated cough syrup gave children in Chhindwara, India, kidney failure. They were taken to several hospitals, and about a month passed between the first death and the ban on its sale ([Newslaundry](https://www.newslaundry.com/2025/10/07/4-ml-of-poison-four-times-a-day-inside-the-coldrif-tragedy-that-took-17-children-2), [All India Radio](https://newsonair.gov.in/madhya-pradesh-bans-coldrif-cough-syrup-following-childrens-deaths-from-kidney-failure/)). One sick child looks like bad luck. The pattern only shows when a few cases are seen together, and the children may be at different hospitals.

Second Case gives each hospital a team of agents that share one governed memory. Patient notes stay inside the hospital. Only an anonymous signal goes out: the sign, the medicine, the batch and the day. When a second similar case appears at another hospital, a doctor is called.

If nobody has decided by the next day, the alarm does not stay with one person. A second doctor is called, and the shops are asked to put the medicine aside.

Then the agents help to reach everybody else who was given the medicine, before they fall ill.

![Day 8 of the replay: a model of the district, where red lines join two hospitals through the shared memory, next to the live list of calls the agents made to Meko](docs/replay.webp)

In the replay, a doctor is called on day 8, at the second sick child. Each hospital alone notices nothing in 24 days.

On the same day, a third hospital's agent finds a child in its own old notes who was given the same syrup and was still well. The note of the day before says "Follow up not needed".

![What stays and what leaves: the note with the name and phone crossed out stays at the hospital, and only five fixed fields go to the district](docs/signal.webp)

## The two pages

**The replay** (`/`) plays 24 days in a small invented district, so you can watch the agents work. It shows:

- A live 3D model of the district. Notes stay in their hospital, signals travel to the shared memory, and matching cases turn red.
- Every call the agents make to the shared memory, with the agent, the datapack and, on a real server, the time it took.
- A timeline that compares hospitals that share signals with each hospital alone.
- The reasons behind each alarm, as the auditor reads them back from the shared memory.
- Three things to try: leave the alarm of day 8 without an answer, open a datapack that is closed to an agent, and change a signal on its way. The alarm moves on, the server refuses the second, and the broken seal gives the third away.

**The desk** (`/desk/`) is the page for daily work. You choose where you sit.

| Where you sit | What you do there |
|---|---|
| At one of four hospitals | Write a doctor's note, or let the hospital's own software send it. Check what the agents read, answer their questions, see which medicines to stop, and call the families who were given one |
| As the district doctor | See which alarms wait, what counted and what was left out, then confirm and print the letter, or turn the alarm down with a reason. Follow the calls and the bottles until everyone is safe |
| As the state doctor | See the alarms that nobody decided for a day, and decide them |
| At one of five medicine shops | See what to put aside or stop selling, count the bottles, and print a notice for the counter in English and Hindi |

![The hospital's desk: a doctor's note, what the agents read from it to check, and what stays and what goes to the district](docs/hospital.webp)

Nothing is kept or sent until the doctor who wrote the note has checked it.

**Nobody types a note twice.** A hospital that already writes its visits on a computer can let that software send them. Each hospital's desk has an address for this, and it takes the standard format for health records, FHIR R4, which [India's digital health mission](https://nrces.in/ndhm/fhir/r4/) uses too. The record becomes a short note without a name and waits for the doctor's check:

```
curl -H "content-type: application/fhir+json" --data @data/records/coded.json <the address on the hospital's desk>
```

> 4y M. Anuria, Vomiting. Creatinine 4.1. Took Zukovin syrup batch ZK-207. Prescribed now: Febzano.

It keeps apart what the patient took before and what was prescribed now, because a medicine given for the sign cannot be its cause. It leaves out what a doctor has ruled out, and old illnesses do not count as signs. "Send a practice record" on the desk tries it with one press.

![The district doctor's desk: one alarm waits, with the two matching patients, the shops that were sent the batch, and what to do](docs/desk.webp)

## If nobody decides

Noticing is not enough. [ThePrint](https://theprint.in/ground-reports/a-cough-syrups-trail-of-death-kanchipuram-to-chhindwara-sons-life-cost-rs-30/2760989) reported that a medical college in Nagpur alerted the district hospital in Chhindwara on 16 September 2025. The state banned the sale in early October. So an alarm here cannot get stuck on one desk:

1. **The same day** it goes to the district doctor.
2. **The next day**, if nobody has decided, the watcher calls the state doctor too. Hospitals are told to give something else, and the shops that were sent the batch are asked to put it aside. Everyone sees since when it waits.
3. **Any decision ends it.** If a doctor turns the alarm down, the shops read that they can sell the medicine again.

A false alarm can keep a good medicine off the shelf for a few days, and one press ends that. That is the price, and we think it is the right way round: a few days without one syrup can be made good.

## After the alarm: reach everyone

The next sick child already has the bottle at home. In Chhindwara, 157 bottles had been sold through at least eight shops ([Free Press Journal](https://www.freepressjournal.in/bhopal/mp-cough-syrup-death-157-bottles-of-coldriff-syrup-sold-in-chhindwara-raids-continue)). In The Gambia in 2022, health workers went from house to house to collect the syrups ([CDC](https://www.cdc.gov/mmwr/volumes/72/wr/mm7209a1.htm)).

1. **Find who else was given it.** Every hospital's note reader searches its own old notes for the medicine. It lists the patients who were not ill when they were seen, with the case number, so the hospital finds the family in its own register.
2. **Call them, twice.** The desk shows what to say in English and Hindi, and takes one of three answers: well, ill, or no answer. A family that is well is called again after 7 days. In The Gambia, half of the children with known dates stopped passing urine within 5 days of the first symptom, and three in four within 7 days ([CDC](https://www.cdc.gov/mmwr/volumes/72/wr/mm7209a1.htm)).
3. **Count every bottle.** Each shop says how many are on its shelf and how many came back. The rest is still out.

![A hospital's desk after the alarm: one family to call, what to say in English and Hindi, and the answers to choose from](docs/families.webp)

The district's doctor sees numbers only: how many families each hospital found, reached and found safe, and how many bottles are still out. Who the families are never leaves their hospital.

![The district doctor's desk after confirming: one of one family reached, three of four shops have counted, and up to 72 bottles still out](docs/follow-up.webp)

## The agents

| Agent | Job | Datapacks it can open |
|---|---|---|
| Note reader | Reads a doctor's note in English, Hindi or both. After an alarm, searches the old notes for others who were given the medicine | its own hospital's notes |
| Medicine checker | Sees that the medicine is missing and asks the nurse. Keeps what each called family said | its own hospital's notes |
| Signal sharer | Sends the anonymous, signed signal, and later the number of families reached | reads its hospital, writes to the district |
| Watcher | Compares each new signal with everything the district remembers. Passes an alarm on when nobody decides. Adds up the families and the bottles | district signals only |
| Auditor | Shows why a doctor was called | district signals, read only |

A language model reads the notes. Plain code decides when to call a doctor, and a doctor decides every alarm. The only thing that happens without a doctor is the request to put a medicine aside, when nobody has decided for a day.

## How Meko is used

| Part of Meko | What it does here |
|---|---|
| Datapacks | One per hospital and one for the district, so access is separated by design |
| Memory | Each case in its hospital, each anonymous signal in the district |
| Memory search | After an alarm, each hospital finds its old notes that name the medicine |
| Context search | The watcher looks for similar cases by meaning, and for lessons |
| Knowledge files | The WHO alert on contaminated syrups, uploaded once and quoted on every matching alarm |
| Promotion | A doctor's decision becomes shared knowledge. After a confirmed case, one new case is enough to call a doctor. After a false alarm, it waits for a third hospital |
| Conversations | Every step with its reason, its plan, what counted and what was left out. Hospitals send their signed counts in one that only the watcher and the auditor can read |
| Artifacts | The letter asking the Drugs Control Officer to hold the sale |
| Postgres | Exact counts of signals, which shops were sent the batch, and the bottles they counted |
| Token tracking | The tokens each note took to read (Meko cloud only) |

![Five datapacks, what each agent may open, and what the calls are for. The watcher tried to open a hospital's notes and was refused](docs/memory.webp)

How the watcher uses the shared memory, measured on a real Meko server holding 300 signals (`python eval/search_quality.py`):

| | Result |
|---|---|
| Results that match the sign and medicine asked about | 200 of 200 |
| Text the watcher has to read per question | about 292 tokens instead of 8,635 |
| Time per search | about 0.17 seconds |

A whole run of the 24 days on a real Meko server took 125 calls and 12 seconds, typically 51 ms a call, with the calls to the families and the bottle counts. One attempt to open a closed datapack was refused. Asked again at the end, Meko still held every step behind the alarm and the letter. Every call is in [data/real_run.json](data/real_run.json), and `python eval/real_run.py` repeats it.

[docs/how-it-uses-meko.md](docs/how-it-uses-meko.md) follows one alarm through every step.

## Run it

You need Python 3.11 or newer.

```
pip install -r requirements.txt
python -m second_case.app
```

Open http://127.0.0.1:8200/ for the replay, which starts by itself, or http://127.0.0.1:8200/desk/ to use the desk. "Fill in 8 days" on the desk brings you straight to the first alarm. Every visitor gets their own district, shared by both pages. With no settings, it runs on a small stand-in for Meko that follows the same rules, so you can try it at once.

**The public copy runs on a real Meko server.** Its pages are on Vercel and its server is on Render's free plan, which is too slow for Meko. So when somebody visits, the server has a room opened (`room/`):

1. A small machine starts on Vercel from a prepared picture: Meko installed, the five datapacks made, the guide known. That takes about five seconds.
2. Its only door takes calls that carry the room's own key. The machine cannot reach the internet, so nothing a visitor writes can leave it.
3. Everybody who plays at that time shares the room, and each replay keeps its own mark. The room closes about ten minutes after the last use, or after 44 minutes at most, and all of its memory is gone.

If no room can be had, the replay runs on the stand-in and the page says so. Render's server sleeps when nobody visits, so the first visit after a quiet time can wait up to a minute.

To run such a copy yourself, link a Vercel project, make the picture with `room/make.mjs`, and publish with `ui/publish.mjs`. Each file says what it needs. Then set `ROOM_URL` and `ROOM_KEY` for the server.

**With Meko.** Copy `.env.example` to `.env`, then either:

- **Your own server (free, what we tested on).** Install Meko on Linux, macOS or WSL from its [GitHub page](https://github.com/yugabyte/meko), run `meko start`, and set `MEKO_MCP_URL=http://127.0.0.1:7777/mcp` and `MEKO_API_KEY` to the output of `meko token`.
- **Meko cloud.** Set only `MEKO_API_KEY`. The app keeps to five datapacks, inside the free plan. We have not tested the cloud yet.

**With a language model.** Any model with an OpenAI-style address works, including a free one on your own computer. Set `MODEL_URL` and `MODEL_NAME`. Without one, plain rules read the notes.

**With Postgres.** Set `DATABASE_URL`. Each cloud datapack has its own connection string. Without it, the exact counts use SQLite.

```
python -m pytest tests
```

42 tests. One plays the whole story on a real Meko server, and is skipped if none is set.

**To change the page.** Its source is in `ui/` and the built page is in `web/`, so you need Node 22 only for this: `npm install`, then `npm run build`. The district is drawn with three.js. If the browser cannot draw it, the timeline takes its place, and with reduced motion switched on nothing moves.

## What the tests show

**Sharing against not sharing.** 400 simulated districts with 12 hospitals and one bad medicine. When is a doctor called about the right one?

| Rule | Median | Nine in ten districts | False calls a year |
|---|---|---|---|
| **Similar cases at two hospitals** (what the app does) | **patient 4** | by patient 6 | 4.4 |
| Similar cases at three hospitals (after a doctor turned an alarm down) | patient 6 | by patient 10 | 0.5 |
| Each hospital alone, two similar cases of its own | patient 8 | by patient 14 | 0.7 |

Sharing calls early and pays for it with about four false calls a year, and a doctor checks each one. It helps more in a larger district:

| Hospitals | Sharing | Each hospital alone |
|---|---|---|
| 4 | patient 4 | patient 5 |
| 12 | patient 4 | patient 8 |
| 40 | patient 3 | patient 12 |

The rates in the simulation are assumptions, listed in `research/second_case.py`. Batch numbers, which the app also compares, are left out. `python research/rules.py` repeats it in about ten seconds.

![The same results on the page: with sharing, half of the districts had called a doctor by the 4th patient, and without it by the 8th](docs/evidence.webp)

**Reading notes.** 14 fresh notes written after the rules, read by a small free model (Gemma, on a laptop):

| | Signs read correctly | Emergencies missed | False signs |
|---|---|---|---|
| Rules alone | 11 of 14 | 3 | 0 |
| Model alone | 11 of 14 | 0 | 3 |
| Both, as the app does | 12 of 14 | 0 | 2 |

A false sign at one hospital does not call a doctor by itself. Run it with `python eval/read_notes.py --fresh`.

## Privacy and safety

- Names, phone numbers and record numbers are removed before a note is kept. The desk shows what stays and what goes before anything is saved.
- When the doctor corrects a reading, the correction is written into the hospital's own trail.
- A signal is built from fixed fields, so no text from a note can slip into it.
- Each hospital signs its signals and its counts. One with the wrong seal is ignored.
- A hospital sees only its own families, and a shop sees only its own bottles and no patient at all.
- An agent that tries to open a datapack outside its list is refused, and the attempt stands in the log on the front page.

## Limits

- All patients, hospitals, shops and medicines here are invented, and the simulations use assumed rates.
- Records from hospital software were tried with our own two invented ones, which pass a public FHIR R4 validator, and with the example of the Indian standard. No real hospital's software has been connected. Hospitals that work on paper still type one short line.
- Somebody who was never seen at a hospital is in no note. For them there is the shop's notice, and the count of bottles still out.
- The desk has no sign-in. You pick a seat from a list, because this is a practice district.
- The removal of names follows patterns and can miss an unusual one. That is why notes never leave the hospital.
- It is not a medical device and must not be used to treat anyone.

## License

MIT for our code. The built page also contains three.js (MIT) and the fonts Public Sans, Source Code Pro and Noto Sans Devanagari (SIL Open Font License, texts in `web/fonts/`).
