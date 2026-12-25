# Second Case

**The first case is a mystery. The second case should be an alarm.**

In September 2025, children in Chhindwara, India died of kidney failure after taking a contaminated cough syrup. The first death was on 4 September. The crackdown on the syrup came in the first week of October. One sick child looks like bad luck. It takes several, seen together, to suspect a medicine, and they rarely all go to one hospital.

Second Case gives each hospital a team of agents that share one governed memory. Patient notes stay inside the hospital. Only an anonymous signal goes out: the sign, the medicine, the batch and the day. When a second similar case appears at another hospital, a doctor is called.

![The case board: five matching cases at four hospitals joined by a red thread](docs/board.png)

In the replay, a doctor is called on day 8, at the second sick child. Each hospital alone notices nothing in 24 days.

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
| Promotion | A doctor's decision becomes shared knowledge. After a confirmed case, one new case is enough to call a doctor. After a false alarm, it waits for a third hospital |
| Conversations | Every step with its reason, its plan, what counted and what was left out |
| Artifacts | The letter asking the Drugs Control Officer to hold the sale |
| Postgres | Exact counts of signals, and which shops were sent the batch |
| Token tracking | Every model call, and the tokens a search saved |

> **Status:** the app runs today on a local stand-in that answers the same tool calls as Meko. The client for the real server is written and tested against a fake server. It has not been run on a live Meko account yet.

## Run it

You need Python 3.11 or newer.

```
pip install -r requirements.txt
python -m second_case.app
```

Open http://127.0.0.1:8200/ and press "Play to the next alarm". To use Meko, a Postgres database or a language model, copy `.env.example` to `.env` and fill in what you have. Any model with an OpenAI-style address works, including a free one on your own computer.

```
python -m pytest tests
```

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

MIT
