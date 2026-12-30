# How Second Case works

- [The pages](#the-pages)
- [The five agents](#the-five-agents)
- [When is a doctor called?](#when-is-a-doctor-called)
- [If nobody decides](#if-nobody-decides)
- [After the alarm: reach everyone](#after-the-alarm-reach-everyone)
- [What the laboratory finds](#what-the-laboratory-finds)
- [Nobody types a note twice](#nobody-types-a-note-twice)
- [Privacy](#privacy)
- [The public copy](#the-public-copy)

## The pages

**The front page** (`/`) plays 24 days in a small invented district, so you can watch the agents work. It shows a live model of the district, every call to the shared memory, a timeline that compares sharing with each hospital alone, and the reasons behind each alarm.

**The desk** (`/desk/`) is the page for daily work. You choose where you sit.

| Where you sit | What you do there |
|---|---|
| At one of four hospitals | Write a doctor's note, or let the hospital's own software send it. Check what the agents read, answer their questions, see which medicines to stop, and call the families who were given one |
| As the district doctor | See which alarms wait, what counted, what was left out and how likely chance is. Confirm and print the letter, or turn the alarm down with a reason. Follow the calls and the bottles until everyone is safe, and enter what the laboratory found |
| As the state doctor | See the alarms that nobody decided for a day, and decide them |
| At one of five medicine shops | See what to put aside or stop selling, count the bottles, and print a notice for the counter in English and Hindi |

**The family's page** (`/check/`) opens from the code on a shop's notice. A family enters the medicine and the batch number, and reads whether there is an alarm, in English and Hindi. It asks for no name, and it never says that a medicine is safe.

![The hospital's desk: a doctor's note, what the agents read from it to check, and what stays and what goes to the district](hospital.webp)

Nothing is kept or sent until the doctor who wrote the note has checked it.

## The five agents

| Agent | Job | Datapacks it can open |
|---|---|---|
| Note reader | Reads a doctor's note in English, Hindi or both. After an alarm, searches the old notes for others who were given the medicine | its own hospital's notes |
| Medicine checker | Sees that the medicine is missing and asks the nurse. Keeps what each called family said | its own hospital's notes |
| Signal sharer | Sends the anonymous, sealed signal, the number of patients who took each medicine, and later the number of families reached | reads its hospital, writes to the district |
| Watcher | Compares each new signal with everything the district remembers, weighs chance, and passes an alarm on when nobody decides | district only |
| Auditor | Shows why a doctor was called | district, read only |

A language model may read the notes. Plain code decides when to call a doctor, and a doctor decides every alarm. The only thing that happens without a doctor is the request to put a medicine aside, when nobody has decided for a day.

## When is a doctor called?

1. **Two hospitals, same serious sign, same medicine, and batches that do not differ.** One case alone only waits as a signal.
2. **It must be unlikely to be chance.** A medicine that many children take is also taken by children who fall ill for other reasons. So the watcher asks every hospital how many of its patients took each medicine, ill or well. Only sealed numbers leave a hospital. If the medicine had nothing to do with it, how often would so many of the ill patients have taken it? If that is rarer than 1 in 50, a doctor is called. Otherwise the watcher writes down why not, and weighs the next case again.
3. **After a confirmed alarm, one case is enough**, for the same medicine and for the other medicines of the same maker. In The Gambia four syrups of one maker were contaminated at the same time ([CDC](https://www.cdc.gov/mmwr/volumes/72/wr/mm7209a1.htm)).
4. **After an alarm that a doctor turned down**, it takes a third hospital to call again.

If the hospitals have counted fewer than 100 patients, nobody can say how common a medicine is. Then the cases stand on their own, and a doctor is called.

![The district doctor's desk: 2 ill of 44 who took Zukovin against 1 ill of 602 who took another medicine](odds.webp)

## If nobody decides

Noticing is not enough. An alarm here cannot get stuck on one desk:

1. **The same day** it goes to the district doctor.
2. **The next day**, if nobody has decided, the watcher calls the state doctor too. Hospitals are told to give something else, and the shops that were sent the batch are asked to put it aside. Everyone sees since when it waits.
3. **Any decision ends it.** If a doctor turns the alarm down, the shops read that they can sell the medicine again.

A false alarm can keep a good medicine off the shelf for a few days, and one press ends that. A few days without one syrup can be made good.

## After the alarm: reach everyone

The next sick child already has the bottle at home.

1. **Find who else was given it.** Every hospital's note reader searches its own old notes for the medicine. It lists the patients who were not ill when they were seen, so the hospital finds the family in its own register.
2. **Call them, twice.** The desk shows what to say in English and Hindi, and takes one of three answers: well, ill, or no answer. A family that is well is called again after 7 days. In The Gambia, half of the children with known dates stopped passing urine within 5 days of the first symptom, and three in four within 7 days ([CDC](https://www.cdc.gov/mmwr/volumes/72/wr/mm7209a1.htm)).
3. **Count every bottle.** Each shop says how many are on its shelf and how many came back. The rest is still out.
4. **Let families ask.** The notice on the counter has a code that opens the family's page for this medicine and batch.

![A hospital's desk after the alarm: one family to call, what to say in English and Hindi, and the answers to choose from](families.webp)

The district's doctor sees numbers only: how many families each hospital found, reached and found safe, and how many bottles are still out. Who the families are never leaves their hospital.

![The district doctor's desk after confirming: families reached, shops that have counted, and bottles still out](follow-up.webp)

## What the laboratory finds

The doctor enters the result at the desk.

- **A harmful liquid.** The lesson is made stronger, and the maker's other medicines are named so that they are tested too.
- **Nothing harmful.** The alarm is over, the shops can sell the medicine again, and the agents take back what they had learned from it. One case no longer calls a doctor.

## Nobody types a note twice

A hospital that already writes its visits on a computer can let that software send them. Each hospital's desk has an address for this, and it takes the standard format for health records, FHIR R4, which [India's digital health mission](https://nrces.in/ndhm/fhir/r4/) uses too. The record becomes a short note without a name and waits for the doctor's check:

```
curl -H "content-type: application/fhir+json" --data @data/records/coded.json <the address on the hospital's desk>
```

> 4y M. Anuria, Vomiting. Creatinine 4.1. Took Zukovin syrup batch ZK-207. Prescribed now: Febzano.

It keeps apart what the patient took before and what was prescribed now, because a medicine given for the sign cannot be its cause. It leaves out what a doctor has ruled out, and old illnesses do not count as signs. "Send a practice record" on the desk tries it with one press.

## Privacy

- Names, phone numbers and record numbers are removed before a note is kept. This follows patterns and can miss an unusual name. That is why notes never leave the hospital.
- A signal is built from fixed fields, so no text from a note can slip into it.
- Each hospital seals its signals and its counts with its own key. One with the wrong seal is ignored.
- A hospital sees only its own families. A shop sees only its own bottles and no patient at all.
- An agent that tries to open a datapack outside its list is refused, and the attempt stands in the log.

## The public copy

Its pages are on Vercel and its server is on Render's free plan, which is too slow for Meko. So when somebody visits, the server has a room opened (`room/`):

1. A small machine starts from a prepared picture: Meko installed, the five datapacks made, the guide known. That takes about five seconds.
2. Its only door takes calls that carry the room's own key. The machine cannot reach the internet, so nothing a visitor writes can leave it.
3. Everybody who plays at that time shares the room, and each replay keeps its own mark. The room closes about ten minutes after the last use, or after 44 minutes at most, and all of its memory is gone.

If no room can be had, the replay runs on the stand-in and the page says so. To run such a copy yourself, link a Vercel project, make the picture with `room/make.mjs`, and publish with `ui/publish.mjs`. Each file says what it needs. Then set `ROOM_URL` and `ROOM_KEY` for the server.
