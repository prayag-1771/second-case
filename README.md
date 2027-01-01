<div align="center">

<a href="https://second-case.vercel.app"><img src="docs/banner.webp" alt="Second Case. The first case is a mystery. The second should be an alarm. Behind the words, a model of a district where red lines join two hospitals through one shared memory" width="100%"></a>

<p>
<a href="https://second-case.vercel.app"><img src="https://img.shields.io/badge/Try_it_live-1b4a3a?style=for-the-badge" alt="Try it live"></a>
<a href="https://youtu.be/AhHo0ekg40Y"><img src="https://img.shields.io/badge/Watch_the_film-b5352a?style=for-the-badge" alt="Watch the film, 2:41"></a>
<a href="docs/second-case-presentation.pdf"><img src="https://img.shields.io/badge/Presentation-2c8a64?style=for-the-badge" alt="Presentation"></a>
<a href="docs/how-it-uses-meko.md"><img src="https://img.shields.io/badge/How_it_uses_Meko-566a5e?style=for-the-badge" alt="How it uses Meko"></a>
<a href="docs/results.md"><img src="https://img.shields.io/badge/What_we_measured-b5352a?style=for-the-badge" alt="What we measured"></a>
</p>

**One sick child looks like bad luck. Two, at two hospitals, after the same syrup, is an alarm.**<br>
Every hospital gets AI agents that share one governed memory, so the second case calls a doctor.<br>
The patients' notes never leave their hospital.

</div>

![The real page on day 8: a note without a medicine arrives, the agent asks the nurse, the syrup matches a case at another hospital, and a doctor is called](docs/day-8.webp)

## The problem

- **Chhindwara, India, 2025.** A poisoned cough syrup destroyed children's kidneys. They were taken to different hospitals. From the first death to the ban, it took [a month](https://newsonair.gov.in/madhya-pradesh-bans-coldrif-cough-syrup-following-childrens-deaths-from-kidney-failure/).
- **The Gambia, 2022.** [66 people died](https://www.cdc.gov/mmwr/volumes/72/wr/mm7209a1.htm) after four syrups of one maker.

Each hospital held one piece. Nobody saw the pattern, and hospitals cannot simply share their patients' notes.

## How it works

<table>
<tr>
<td width="50%" valign="top"><img src="docs/signal.webp" alt="At Civil Hospital three agents work on a note whose name and phone number are blacked out. The note stays there. The signal holds only sign, medicine, batch, day and age group"><br><b>1. The note stays, a signal goes out.</b> Agents read the doctor's note in English or Hindi. Only the sign, medicine, batch, day and age group leave the hospital, sealed with its key.</td>
<td width="50%" valign="top"><img src="docs/chance.webp" alt="646 dots, one for each patient who took a medicine: 44 took the syrup and 602 took something else. Two of the three ill patients are among the 44"><br><b>2. A match is weighed against chance.</b> Many children take a cough syrup. So the watcher asks every hospital for one number: how many took it and are fine?</td>
</tr>
<tr>
<td valign="top"><img src="docs/letter.webp" alt="The finished letter to the Drugs Control Officer, and the lesson Meko keeps for every hospital: confirmed, almost no urine after Zukovin, batch ZK207"><br><b>3. A doctor decides.</b> One click writes the letter, stops the sale and teaches every hospital's agents. If nobody decides for a day, the alarm moves on by itself.</td>
<td valign="top"><img src="docs/shop.webp" alt="A family's phone: they choose the medicine, type the batch number and read in English and Hindi that they should stop giving it"><br><b>4. The agents look for everybody else.</b> Hospitals call families who were given the same syrup and are still well. Shops count bottles, and a code on the counter lets any family check their own.</td>
</tr>
</table>

**And next time, one case is enough.** On day 24 a patient falls ill after a different syrup of the same maker. The memory knows that maker, and a doctor is called at once.

## What Meko does here

| Part of Meko | Its job in Second Case |
|---|---|
| **Datapacks** | One for each hospital and one for the district. Each agent opens only its own, and every refused try is logged |
| **Conversations and decision traces** | Every step of every agent, with its reason, its plan, what counted and what was left out. The auditor reads them back |
| **Memory** | Cases stay in their hospital, anonymous signals go to the district |
| **Context search** | One question brings back similar signals by meaning. The watcher reads 292 tokens instead of 8,635 |
| **Promotion to shared knowledge** | A doctor's decision or a laboratory result changes what every hospital's agents do next, with no change of code |
| **Knowledge files** | The WHO alert, which tells the doctor what to test for, and a file on past outbreaks |
| **Self-learning** | Meko listed four questions it had answered badly. We filed one document, it asked again, and all four improved |
| **Artifacts** | The letter that asks to hold the sale, with a hash that shows any change |
| **Token tracking** | What each note cost to read |
| **Postgres** | Exact counts beside the search, so no case is missed ([what we tested](docs/how-it-uses-meko.md#exact-counts-in-sql)) |

[One alarm, followed through every call to Meko](docs/how-it-uses-meko.md)

## What we measured

| Question | Result |
|---|---|
| How many patients fall ill before a doctor is called? | **4** with Second Case, **8** at a hospital alone (median of 1,000 simulated districts with 12 hospitals) |
| How many false alarms? | **1.2 a year** in a district. Without the question "how many took it and are fine?" it would be 4.4 |
| Does it miss emergencies in notes it has never seen? | Rules alone found **30 of 34**, in English, Hindi and both |
| Can names or phone numbers get out? | **0 of 36,847** notes in 100 invented districts |
| Can someone forge a signal, or open what is not theirs? | **0 of 1,016** forged signals counted, **0 of 2,000** closed datapacks opened |
| Can a note give the agents orders? | **0 of 1,870** such notes were read differently |
| Does it run on Meko's cloud? | Yes. The whole story took 168 calls, typically 0.5 seconds each |

The simulations rest on assumed rates, and in a small district of four hospitals sharing is no faster than one hospital alone. [Every number, how to repeat it, and what it does not show](docs/results.md)

## For the judges

| You look for | See it in a minute |
|---|---|
| **Use of Meko** | The [front page](https://second-case.vercel.app) lists every call to Meko as it happens. [What each part does](docs/how-it-uses-meko.md), and the [saved run on Meko's cloud](data/cloud_run.json) |
| **Impact** | The [district doctor's desk](https://second-case.vercel.app/desk/?at=district): press "Fill in 8 days", then confirm. Then sit at Sanjeevani Hospital or at a shop |
| **Technical work** | Press "Closed" under [Shared memory](https://second-case.vercel.app/#memory), or "Change the medicine on the way" under [Privacy](https://second-case.vercel.app/#privacy). Tests in [`tests/`](tests), attacks in [`eval/whole_system.py`](eval/whole_system.py) |
| **Innovation** | Hospitals warn each other without showing a single patient, and the memory gets faster with every decision |
| **Presentation** | [The presentation](docs/second-case-presentation.pdf) |

**Challenge 6, Patient Context, Governed:**

| Asked for | Where it is |
|---|---|
| Invented patient records in governed datapacks | Four hospitals' notes, one datapack each ([data](data/district.json)) |
| Several care agents that work together | Note reader, medicine checker, signal sharer, watcher, auditor ([agents](docs/how-it-works.md#the-five-agents)) |
| Each agent opens only its own datapacks | [`second_case/access.py`](second_case/access.py) |
| Traces as the audit trail | "Why a doctor was called" on the front page |
| A demo of the separation | "Closed" buttons on the front page: the server refuses and logs the try |
| An audit of one decision | [Day 8, step by step](docs/how-it-uses-meko.md#one-alarm-step-by-step) |
| Finding missing information | The note of day 8 names no medicine, so the agent asks the nurse |

## Run it

You need Python 3.11 or newer.

```
git clone https://github.com/prayag-1771/second-case
cd second-case
pip install -r requirements.txt
python -m second_case.app
```

Open http://127.0.0.1:8200. Without any settings it runs on a small stand-in for Meko that follows the same rules.

To use Meko, copy `.env.example` to `.env` and set `MEKO_API_KEY`. That is all for [Meko's cloud](https://mekodata.ai). For a server of your own, set `MEKO_MCP_URL` too.

```
python -m pytest tests
```

<details>
<summary>More settings: your own Meko server, a language model, Postgres, the public copy, changing the page</summary>

- **Your own Meko server.** Install Meko on Linux, macOS or WSL from its [GitHub page](https://github.com/yugabyte/meko) and run `meko start`. Then set `MEKO_MCP_URL=http://127.0.0.1:7777/mcp` and `MEKO_API_KEY` to the output of `meko token`.
- **A language model.** Any model with an OpenAI-style address works, also a free one on your own computer. Set `MODEL_URL`, `MODEL_NAME` and `MODEL_KEY`. Without one, plain rules read the notes.
- **Postgres.** Set `DATABASE_URL`. Without it, the exact counts use SQLite.
- **The public copy.** Its pages are on Vercel and its server is on Render's free plan. When somebody visits, a small machine with a real Meko server starts in about five seconds, and it is thrown away afterwards ([how the rooms work](docs/how-it-works.md#the-public-copy)). After a quiet time the first visit can wait up to a minute.
- **Changing the page.** The source is in `ui/` and the built page is in `web/`. You need Node 22 only for this: `npm install`, then `npm run build`.

</details>

## How it is built

![Each hospital has its own datapack with a note reader, a medicine checker and a signal sharer. A sealed signal goes to the district datapack on Meko. A watcher compares it, asks every hospital how many took the medicine, and calls a doctor at the second case. The doctor's decision goes back to Meko as a lesson and starts the calls to families and shops. An auditor reads the trail](docs/architecture.webp)

| Folder | What is in it |
|---|---|
| [`second_case/`](second_case) | The agents, the access rules, the Meko client and the web server (Python) |
| [`ui/`](ui) | The front page with its 3D district, the desk, and the page for families |
| [`eval/`](eval), [`research/`](research) | Everything we measured, ready to repeat |
| [`tests/`](tests) | 50 tests. One plays the whole story on a real Meko server |
| [`room/`](room) | The short-lived Meko servers behind the public copy |

## Safety and limits

- **Every patient, hospital, shop and medicine here is invented.** It is not a medical device and must not be used to treat anyone.
- A language model may read notes. Plain code decides when to call a doctor, and a doctor decides every alarm.
- The app never says that a medicine is safe. It only says whether there is an alarm.
- The desk has no sign-in, because this is a practice district. In real use each hospital would hold its own Meko account and key.
- No real hospital's software has been connected. The [FHIR R4](docs/how-it-works.md#nobody-types-a-note-twice) import was tried with invented records and the example of the Indian standard.

## License

MIT. The built page also contains three.js (MIT), qrcode-generator (MIT) and the fonts Public Sans, Source Code Pro and Noto Sans Devanagari (SIL Open Font License, texts in `web/fonts/`).
