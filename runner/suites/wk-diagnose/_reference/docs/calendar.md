# Calendars, working days and cutoffs

## Local time, no time zones

Every date and time in tidelane is the local wall-clock time of the depot where it happens: a `ready` time
at Porto is Porto time, an arrival at Madrid is a Madrid date. Our depots, drivers and customers all work in
local time, so tidelane never converts between time zones, and the server's time zone must not change any
result. (The 2024 API took UTC timestamps; that ended with version 2.)

## Working days

A day is a **working day at a depot** when it is Monday to Friday and not one of that depot's holidays.

A depot's holidays are:
- the national holidays of its country (`holidays.json`, `national`), plus
- its own local holidays (`holidays.json`, `local`, under its code).

A local holiday belongs to its depot only. For example, 24 June is a local holiday at Porto; at Lisbon it
is an ordinary working day.

Counting rules, used by routing and invoicing:
- **Adding n working days** to a day D at a depot gives the n-th working day after D at that depot
  (D itself is not counted, whether or not it is a working day). Adding 0 gives D.
- **Working days between** a day A and a later day B at a depot is the number of working days at that
  depot that are after A and on or before B. When B is not after A it is 0.

## Months

A month `YYYY-MM` runs from its first day to its last day, both included: 28 or 29 days for February (29
in leap years), 30 for April, June, September and November, 31 for the others.

## Cutoff times

Each lane departure has a **cutoff time**. Goods can leave on a departure day only if they are ready at the
lane's origin depot **at or before** the cutoff time on that day (or on an earlier day). Goods ready after
the cutoff can leave on the next departure day at the earliest.

The cutoff time of a lane is, in order of precedence:
1. the lane's own `cutoff`, if it has one;
2. else the origin depot's `cutoff`, if it has one;
3. else the network default, `defaults.cutoff` in `depots.json` (16:00 in our data).

Our depots' cutoffs differ: for example Porto's is 17:00 and Barcelona's 15:30, while Lisbon has none and
uses 16:00. Times are compared as local times at that depot (see above).

When a shipment arrives at a depot partway through its route, it is ready there at **08:00** on its
arrival day.
