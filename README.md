# Second Case

**The first case is a mystery. The second case should be an alarm.**

In September 2025, a contaminated cough syrup in Chhindwara, India gave children kidney failure. It was about a month before the syrup was stopped. One sick child looks like bad luck. The pattern only shows when a few cases are seen together, and the children may be at different hospitals.

Second Case gives each hospital a team of agents that share one governed memory. Patient notes stay inside the hospital. Only an anonymous signal goes out: the sign, the medicine, the batch and the day. When a second similar case appears at another hospital, a doctor is called.

![The case board on day 8: two matching cases at two hospitals, joined by a red thread, and a doctor is called](docs/board.webp)

In the replay, a doctor is called on day 8, at the second sick child. Each hospital alone notices nothing in 24 days.

![What stays and what leaves: the note with the name and phone crossed out stays at the hospital, and only five fixed fields go to the district](docs/signal.webp)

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

How the watcher uses the shared memory, measured on a real Meko server holding 300 signals (`python eval/search_quality.py`):

| | Result |
|---|---|
| Results that match the sign and medicine asked about | 200 of 200 |
| Text the watcher has to read per question | about 292 tokens instead of 8,635 |
| Time per search | about 0.17 seconds |

[docs/how-it-uses-meko.md](docs/how-it-uses-meko.md) follows one alarm through every step.

## Run it

You need Python 3.11 or newer.

```
pip install -r requirements.txt
python -m second_case.app
```

Open http://127.0.0.1:8200/. The replay starts by itself, and every visitor gets their own. Try a note of your own too: choose a hospital at the top right. With no settings, it runs on a small stand-in for Meko that follows the same rules, so you can try it at once.

**With Meko.** Copy `.env.example` to `.env`, then either:

- **Your own server (free, what we tested on).** Install Meko on Linux, macOS or WSL from its [GitHub page](https://github.com/yugabyte/meko), run `meko start`, and set `MEKO_MCP_URL=http://127.0.0.1:7777/mcp` and `MEKO_API_KEY` to the output of `meko token`.
- **Meko cloud.** Set only `MEKO_API_KEY`. The app keeps to five datapacks, inside the free plan. We have not tested the cloud yet.

**With a language model.** Any model with an OpenAI-style address works, including a free one on your own computer. Set `MODEL_URL` and `MODEL_NAME`. Without one, plain rules read the notes.

**With Postgres.** Set `DATABASE_URL`. Each cloud datapack has its own connection string. Without it, the exact counts use SQLite.

```
python -m pytest tests
```

19 tests. One plays the whole story on a real Meko server, and is skipped if none is set.

**To change the page.** Its source is in `ui/` and the built page is in `web/`, so you need Node 22 only for this: `npm install`, then `npm run build`. It uses GSAP for movement and three.js for the bottle. Without a graphics card the bottle is a drawing, and with reduced motion switched on nothing moves.

## What the tests show

**Sharing against not sharing.** 400 simulated districts with 12 hospitals and one bad product:

| | Outbreaks noticed |
|---|---|
| Each hospital alone | 171 of 400 |
| Hospitals sharing signals | 397 of 400 |

With the rule "similar cases at two hospitals", the warning comes at a median of three patients, with about four false calls a year in each simulated district. The rates are assumptions, listed in `research/`.

**Reading notes.** 14 fresh notes written after the rules, read by a small free model (Gemma, on a laptop):

| | Signs read correctly | Emergencies missed | False signs |
|---|---|---|---|
| Rules alone | 11 of 14 | 3 | 0 |
| Model alone | 11 of 14 | 0 | 3 |
| Both, as the app does | 12 of 14 | 0 | 2 |

A false sign at one hospital does not call a doctor by itself. Run it with `python eval/read_notes.py --fresh`.

## Privacy and safety

- Names, phone numbers and record numbers are removed before a note is kept.
- A signal is built from fixed fields, so no text from a note can slip into it.
- Each hospital signs its signals. A signal with the wrong seal is ignored and shown in the trail.
- An agent that tries to open a datapack outside its list is refused, and the attempt is recorded.

## Limits

- All patients, hospitals, shops and medicines here are invented, and the simulations use assumed rates.
- The removal of names follows patterns and can miss an unusual one. That is why notes never leave the hospital.
- It is not a medical device and must not be used to treat anyone.

## License

MIT for our code. The built page also contains three.js (MIT), GSAP ([its own free license](https://gsap.com/standard-license)) and the fonts Archivo, Kalam and Courier Prime (SIL Open Font License, texts in `web/fonts/`).
