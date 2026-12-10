# Routing

A **route** takes a shipment from its `from` depot to its `to` depot over one to three lanes, never passing
the same depot twice.

## Departures and arrivals of one lane

- A lane **departs** on a day when that weekday is in its `departs` list **and** the day is a working day at
  the lane's origin depot.
- Goods that are ready at the origin at time T on day D take the first departure day that is D or later
  where they make the cutoff (`calendar.md`): D itself only if T is at or before the lane's cutoff time,
  otherwise the first departure day after D.
- The search looks at most 60 days ahead of D. A lane with no departure in that window cannot be used.
- A departure on day D **arrives** after `transitDays` working days at the lane's **destination** depot:
  the arrival day is D plus `transitDays` working days, counted with the destination's calendar.
- On a route of several lanes, the shipment is ready at each intermediate depot at 08:00 on its arrival day
  there, and takes that depot's next lane as above.

## Choosing the route

tidelane schedules every possible route (one to three lanes, no depot twice) from the shipment's `ready`
time, without looking at vehicle capacity, and takes:
1. the earliest arrival day at `to` (the **ETA**);
2. on a tie, the route with fewer lanes;
3. then the shorter total distance (sum of `km`);
4. then the route whose depot codes, joined with `-`, come first in plain character order.

If no route exists `route` throws `NO_ROUTE`; if routes exist but none has a departure in the 60-day window it
throws `NO_DEPARTURE`.

## Example

A shipment ready at Lisbon on Wednesday 2026-06-17 at 15:00 for Madrid: lane LIS-MAD runs Monday to Friday
with 2 transit days, so it leaves on Wednesday 17 June (15:00 is before the 16:00 cutoff) and arrives on
Friday 19 June. Ready at 16:30, it would leave on Thursday 18 June and arrive on Monday 22 June.
