# Second Case

**The first case is a mystery. The second case should be an alarm.**

In September 2025, children in Chhindwara, India died of kidney failure after taking a contaminated cough syrup. The first death was on 4 September. The crackdown on the syrup came in the first week of October. One sick child looks like bad luck. It takes several, seen together, to suspect a medicine, and they rarely all go to one hospital.

Second Case gives each hospital a team of agents that share one governed memory. Patient notes stay inside the hospital. Only an anonymous signal goes out: the kind of illness, the medicine and the week. When a second similar case appears at any other hospital, the shared memory connects the two and a doctor is asked to check.

> **Status:** being built for ContextCon. The research code below runs today. The agents and the dashboard are in progress.

## What the early tests show

Simulated districts with 12 hospitals and one bad product (`research/`):

| | Outbreaks noticed |
|---|---|
| Each hospital alone | 171 of 400 |
| Hospitals sharing signals | 397 of 400 |

With the rule "similar cases at two different hospitals", the warning comes at a median of three children, with about four false warnings a year in each simulated district. That is why a doctor always checks before anything is acted on.

```
pip install numpy
python research/second_case.py
python research/two_case_rule.py
```

## Planned design

| Agent | Job | What it may see |
|---|---|---|
| Note reader | Turns a doctor's note into a short summary | its own hospital's notes |
| Medicine checker | Notices when the medicine is missing and asks for it | its own hospital's notes |
| Signal sharer | Sends the anonymous signal | the summary, no identity |
| Watcher | Looks for a second similar case | shared signals only |
| Auditor | Shows why an alarm was raised | the decision trail |

The shared memory is [Meko](https://mekodata.ai). Each access level gets its own datapack, so the watcher cannot open a patient's notes.

## Limits

- All patients, hospitals and medicines in this repository are invented.
- It is not a medical device and must not be used to treat anyone.

## License

MIT
