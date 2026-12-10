This repository is `tidelane`, the planning and billing library of our pallet network, with a small command line tool (see README.md). The files in `docs/` are the rules of the business and the contract of the library: where the code and the docs disagree, the docs are right.

Your job: find and fix the causes of the four problems reported below. Everything the docs describe must keep working, and `npm test` must still pass. The tables in `data/` and the docs are correct: do not change them. No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

These come from support tickets and team chat. They say what people saw, not what causes it. The people who wrote them do not know the code: where they guess at a cause, the guess may be wrong. A cause may sit far from where the problem shows, and one problem may have more than one cause. Fix the causes, not the examples: the rules in the docs must hold for every input they cover, not only for the cases below.

1. **Finance:** "Ribeira Texteis disputes the late-delivery credit on their September invoice. Shipment RT-2207 (5 pallets of 120x80x110 cm, 300 kg each, Lisbon to Madrid) left Lisbon on the LIS-MAD lane on Tuesday 8 September. It was promised for Thursday 10 September and delivered on Tuesday 15 September. The invoice shows freight 474.05 and a credit of -94.81. Ribeira says the credit should be -142.22. Please check who is right, and fix whatever is wrong."

2. **Porto depot, operations:** "Shipment PF-5531 for Portofix (4 pallets of 120x80x130 cm, 350 kg each, Porto to Sevilla) was ready at our depot on Wednesday 20 May at 16:20. tidelane planned it via Madrid, leaving on Friday 22 May, with an ETA of Wednesday 27 May. Our cutoff in Porto is 17:00, so it should have left the same day for Lisbon and reached Sevilla on Monday 25 May. Shipments that are ready before 16:00 get planned fine. It is exactly one hour, so my guess is summer time: the planner must be reading our local times as UTC."

3. **Safety officer:** "On Thursday 14 May the load plan put two Quimiber shipments from Lisbon to Madrid in the same trailer: S-1043 (2 pallets of 120x80x110 cm, 520 kg each, class 5.1, oxidizer, ready at 09:10) and S-1047 (6 pallets of 120x80x120 cm, 410 kg each, class 3, flammable liquid, ready at 11:30). These classes must never travel together. On other days the plan does keep such shipments apart, so it does not happen every time."

4. **Accounting:** "Shipment AV-3310 for Atlantico Vinhos (8 pallets of 120x80x140 cm, 610 kg each, Porto to Madrid, left Porto on the OPO-MAD lane on Wednesday 28 October, promised for Friday 30 October) was delivered on Saturday 31 October. It is on no invoice: not on Atlantico's October invoice, and not on November's either. I think tidelane skips deliveries made on a weekend."
