# Second Case

**The first case is a mystery. The second case should be an alarm.**

**Try it: [second-case.vercel.app](https://second-case.vercel.app)**

In September 2025, a contaminated cough syrup gave children in Chhindwara, India, kidney failure. They were taken to several hospitals, and about a month passed between the first death and the ban on its sale ([Newslaundry](https://www.newslaundry.com/2025/10/07/4-ml-of-poison-four-times-a-day-inside-the-coldrif-tragedy-that-took-17-children-2), [All India Radio](https://newsonair.gov.in/madhya-pradesh-bans-coldrif-cough-syrup-following-childrens-deaths-from-kidney-failure/)). One sick child looks like bad luck. The pattern only shows when a few cases are seen together, and the children may be at different hospitals.

Second Case gives each hospital a team of agents that share one governed memory. Patient notes stay inside the hospital. Only an anonymous signal goes out: the sign, the medicine, the batch and the day. When a second similar case appears at another hospital, a doctor is called.

![Day 8 of the replay: a model of the district, where red lines join two hospitals through the shared memory, and a box that says a doctor is called and why](docs/replay.webp)

In the replay, a doctor is called on day 8, at the second sick child. Each hospital alone notices nothing in 24 days.

![What stays and what leaves: the note with the name and phone crossed out stays at the hospital, and only five fixed fields go to the district](docs/signal.webp)

## The two pages

**The replay** (`/`) plays 24 days in a small invented district, so you can watch the agents work. It shows:

- A live 3D model of the district. Notes stay in their hospital, signals travel to the shared memory, and matching cases turn red.
- Every call the agents make to the shared memory, with the agent and the datapack. Beside it stands the same list from a whole run on a real Meko server, with the time each call took.
- A timeline that compares hospitals that share signals with each hospital alone.
- The reasons behind each alarm, as the auditor reads them back from the shared memory.
- **Write a patient yourself.** Pick a hospital, write any note in English, Hindi or both, and check what the agents read. Then write a similar patient at another hospital, and see whether a doctor is called.
- Two more things to try: open a datapack that is closed to an agent, and change a signal on its way. The server refuses the first, and the broken seal gives the second away.

**The desk** (`/desk/`) is the page for daily work. You choose where you sit.

| Where you sit | What you do there |
|---|---|
| At one of four hospitals | Write a doctor's note, check what the agents read, answer their questions, see which medicines to stop, find an earlier patient |
| As the district doctor | See which alarms wait, what counted and what was left out, then confirm and print the letter, or turn the alarm down with a reason |

![The hospital's desk: a doctor's note, what the agents read from it to check, and what stays and what goes to the district](docs/hospital.webp)

Nothing is kept or sent until the doctor who wrote the note has checked it.

![The district doctor's desk: one alarm waits, with the two matching patients, the shops that were sent the batch, and what to do](docs/desk.webp)

## The agents

| Agent | Job | Datapacks it can open |
|---|---|---|
| Note reader | Reads a doctor's note in English, Hindi or both | its own hospital's notes |
| Medicine checker | Sees that the medicine is missing and asks the nurse | its own hospital's notes |
| Signal sharer | Sends the anonymous, signed signal | reads its hospital, writes to the district |
| Watcher | Compares each new signal with everything the district remembers | district signals only |
| Auditor | Shows why a doctor was called | district signals, read only |

A language model reads the notes. Plain code decides when to call a doctor, and a doctor decides every alarm. Nothing is sent anywhere automatically.

## How Meko is used

| Part of Meko | What it does here |
|---|---|
| Datapacks | One per hospital and one for the district, so access is separated by design |
| Memory | Each case in its hospital, each anonymous signal in the district |
| Context search | The watcher looks for similar cases by meaning, and for lessons |
| Knowledge files | The WHO alert on contaminated syrups, uploaded once and quoted on every matching alarm |
| Promotion | A doctor's decision becomes shared knowledge. After a confirmed case, one new case is enough to call a doctor. After a false alarm, it waits for a third hospital |
| Conversations | Every step with its reason, its plan, what counted and what was left out |
| Artifacts | The letter asking the Drugs Control Officer to hold the sale |
| Postgres | Exact counts of signals, and which shops were sent the batch |
| Token tracking | The tokens each note took to read (Meko cloud only) |

![Five datapacks, what each agent may open, and what the calls are for. The watcher tried to open a hospital's notes and was refused](docs/memory.webp)

How the watcher uses the shared memory, measured on a real Meko server holding 300 signals (`python eval/search_quality.py`):

| | Result |
|---|---|
| Results that match the sign and medicine asked about | 200 of 200 |
| Text the watcher has to read per question | about 292 tokens instead of 8,635 |
| Time per search | about 0.17 seconds |

A whole run of the 24 days on a real Meko server took 101 calls and 11 seconds, typically 55 ms a call. One attempt to open a closed datapack was refused. Asked again at the end, Meko still held every step behind the alarm and the letter. Every call is in [data/real_run.json](data/real_run.json), the front page shows them under "On real Meko", and `python eval/real_run.py` repeats it.

![The calls of the run on a real Meko server: the day, the agent, the operation, the datapack and the time each one took](docs/real-run.webp)

[docs/how-it-uses-meko.md](docs/how-it-uses-meko.md) follows one alarm through every step.

## Run it

You need Python 3.11 or newer.

```
pip install -r requirements.txt
python -m second_case.app
```

Open http://127.0.0.1:8200/ for the replay, which starts by itself, or http://127.0.0.1:8200/desk/ to use the desk. "Fill in 8 days" on the desk brings you straight to the first alarm. Every visitor gets their own district, shared by both pages. With no settings, it runs on a small stand-in for Meko that follows the same rules, so you can try it at once.

The public copy keeps its pages on Vercel (`ui/vercel.json`) and its server on Render's free plan. That server is too small for Meko, so the public copy uses the stand-in. It also sleeps when nobody visits, so the first visit after a quiet time can wait up to a minute.

**With Meko.** Copy `.env.example` to `.env`, then either:

- **Your own server (free, what we tested on).** Install Meko on Linux, macOS or WSL from its [GitHub page](https://github.com/yugabyte/meko), run `meko start`, and set `MEKO_MCP_URL=http://127.0.0.1:7777/mcp` and `MEKO_API_KEY` to the output of `meko token`.
- **Meko cloud.** Set only `MEKO_API_KEY`. The app keeps to five datapacks, inside the free plan. We have not tested the cloud yet.

**With a language model.** Any model with an OpenAI-style address works, including a free one on your own computer. Set `MODEL_URL` and `MODEL_NAME`. Without one, plain rules read the notes.

**With Postgres.** Set `DATABASE_URL`. Each cloud datapack has its own connection string. Without it, the exact counts use SQLite.

```
python -m pytest tests
```

23 tests. One plays the whole story on a real Meko server, and is skipped if none is set.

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
- Each hospital signs its signals. A signal with the wrong seal is ignored and shown in the trail.
- An agent that tries to open a datapack outside its list is refused, and the attempt stands in the log on the front page.

## Limits

- All patients, hospitals, shops and medicines here are invented, and the simulations use assumed rates.
- The desk has no sign-in. You pick a seat from a list, because this is a practice district.
- The removal of names follows patterns and can miss an unusual one. That is why notes never leave the hospital.
- It is not a medical device and must not be used to treat anyone.

## License

MIT for our code. The built page also contains three.js (MIT) and the fonts Inter, Source Code Pro and Noto Sans Devanagari (SIL Open Font License, texts in `web/fonts/`).
