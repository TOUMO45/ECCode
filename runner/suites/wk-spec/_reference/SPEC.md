# Larkspur Works: monthly billing rules (version 3)

Larkspur Works is a co-working space in one building. Members book rooms by the quarter hour, buy day passes,
and pay a monthly plan that includes room credits. At the end of each month every account gets one invoice.

This document is the complete rule set for that invoice. There is no other source: no older implementation, no
reference data. Rules are numbered (R1, R2, ...). Section 15 says which rule wins when two seem to apply, and
section 14 says exactly where and how amounts are rounded. Section 17 works through three examples.

## 1. The function

**R1.** `index.js` at the repository root exports a function `invoice(input)` as CommonJS
(`module.exports = { invoice }`). It takes one input object (section 3) and returns either an invoice
(section 13) or an error (section 4). It never throws. It does not read the clock, the environment, files or
the network: the same input always gives the same output. It does not change its input.

**R2.** All money is in integer minor units (cents) of the account's currency. Every price in this document is
in minor units, and the numbers are the same for every currency.

## 2. Calendar and time

**R3.** A *date* is a string `YYYY-MM-DD`. A *time* is a string `YYYY-MM-DDTHH:MM` (24-hour clock, no seconds,
no time zone). Both must be real Gregorian calendar dates (leap years included: February has 29 days in years
divisible by 4, except years divisible by 100 that are not divisible by 400). In a time, HH is 00 to 23 and MM is
00 to 59. All times are wall-clock times in the building, and every day has exactly 24 hours.

**R4.** Saturday and Sunday are *weekend days*. A *holiday* is any date listed in `input.holidays`. A *workday*
is a date that is neither a weekend day nor a holiday.

**R5.** The building opens at 07:00 and closes at 22:00.

**R6.** *Peak time* is from 09:00 (inclusive) to 17:00 (exclusive) on a workday. All other time is *off-peak*,
including all of every weekend day and every holiday.

**R7.** The time between two times is counted in whole minutes. It may span several days, months or years (a
booking may be cancelled in the month before it starts).

## 3. Input

```json
{
  "month": "2027-03",
  "currency": "EUR",
  "account": {
    "plan": "core",
    "seats": 2,
    "members": ["ana"],
    "carryover": [{ "credits": 12, "expires": "2027-03-10" }],
    "promo": null
  },
  "holidays": ["2027-03-17"],
  "events": [
    { "type": "booking", "id": "b1", "member": "ana", "room": "pod",
      "start": "2027-03-02T08:50", "end": "2027-03-02T09:20", "checkedIn": true },
    { "type": "day_pass", "member": "ana", "date": "2027-03-04" },
    { "type": "plan_change", "date": "2027-03-16", "plan": "flex" }
  ]
}
```

**R8.** `month` is the billing month, `YYYY-MM` (MM is 01 to 12). The invoice covers the calendar days of that
month.

**R9.** `currency` is `"EUR"`, `"GBP"` or `"CHF"`.

**R10.** `account.plan` is the plan in effect at the start of the month: `"payg"`, `"flex"`, `"core"` or
`"team"` (section 5).

**R11.** `account.seats` is an integer of at least 1. It is required when `account.plan` is `"team"`, and
ignored (not checked) for every other plan.

**R12.** `account.members` is a non-empty array of distinct, non-empty strings: the people who may book. A
`"team"` account may list any number of members; any other account must list exactly one.

**R13.** `account.carryover` is an array (it may be empty) of *carry-in buckets*: credits left over from earlier
months, each `{ "credits": <integer of at least 1>, "expires": <date> }`. Every bucket's expiry date lies in the
billing month.

**R14.** `account.promo` is `null`, `"HALFFEE"` or `"ROOMS15"` (section 11). It may be absent, which means `null`.

**R15.** `holidays` is an array of dates (it may be empty). Dates outside the billing month are allowed and have
no effect. A date may appear more than once.

**R16.** `events` is an array (it may be empty). Each event is one of these, with its fields in this order:

| `type` | fields | meaning |
|---|---|---|
| `"booking"` | `id` (non-empty string), `member` (string), `room` (`"pod"`, `"huddle"`, `"board"` or `"studio"`), `start` (time), `end` (time), `checkedIn` (boolean), `cancelledAt` (time; optional) | a room booking from `start` to `end`. `checkedIn` is true when the member showed up. `cancelledAt` is when the member cancelled; absent or `null` means not cancelled. |
| `"day_pass"` | `member` (string), `date` (date) | a day pass for that member on that date |
| `"plan_change"` | `date` (date), `plan` (a plan name) | the account switches to `plan` from the start of `date` |

**R17.** Keys that this section does not name are ignored, at every level.

## 4. Errors

**R18.** When the input is invalid, `invoice` returns exactly `{ "error": { "code": <code>, "path": <path> } }`,
with no other keys. The path names the offending value as JavaScript would write it: `"month"`,
`"account.members"`, `"account.carryover[1].expires"`, `"holidays[0]"`, `"events[3].start"`, `"events[3]"`.
The whole input is `""`.

**R19.** The checks run in the order below, and the first one that fails is the error returned. Unless a check
names another code, its code is `"INVALID_INPUT"` and its path is the value it checks.

1. The input is an object (not `null`, not an array); otherwise the path is `""`.
2. `month` (R8). Then `currency` (R9). Then `account` is an object.
3. `account.plan` (R10). Then `account.seats`, only when the plan is `"team"` (R11).
4. `account.members` (R12). Every problem with the members (not an array, empty, an item that is not a
   non-empty string, a duplicate, the wrong count for the plan) has the path `"account.members"`.
5. `account.carryover` is an array. Then each bucket in order: it is an object (path
   `"account.carryover[i]"`); its `credits` (R13); its `expires` is a date; its `expires` lies in the billing
   month, else code `"OUT_OF_MONTH"` (same path).
6. `account.promo` (R14).
7. `holidays` is an array. Then each item in order is a date (path `"holidays[i]"`).
8. `events` is an array. Then each event in array order, with all of R20's checks for one event done before
   the next event is looked at.

**R20.** For the event at index `i`, in this order:

1. It is an object, else path `"events[i]"`. Its `type` is one of the three types, else path
   `"events[i].type"`.
2. Its fields, in the order of the table in R16, each as R16 describes it, with path `"events[i].<field>"`.
3. Its `member` (bookings and day passes) is one of `account.members`, else code `"UNKNOWN_MEMBER"`, path
   `"events[i].member"`.
4. Its date (for a booking, the date of `start`; otherwise `date`) lies in the billing month, else code
   `"OUT_OF_MONTH"`, path `"events[i].start"` for a booking and `"events[i].date"` otherwise.
5. A booking's `start` and `end` are on the same date, `start` is at or after 07:00, `end` is at or before
   22:00, and `end` is after `start`; else code `"BAD_TIME"`, path `"events[i]"`.
6. A booking with a `cancelledAt` must not have `checkedIn` true, else code `"CONFLICT"`, path `"events[i]"`.
7. A booking's `id` is not the `id` of an earlier booking, else code `"DUPLICATE_ID"`, path `"events[i].id"`.
8. A booking does not overlap an earlier booking, else code `"OVERLAP"`, path `"events[i]"`. Two bookings
   overlap when they have the same member, neither has a `cancelledAt`, and each starts before the other ends.
   Bookings that only touch (one ends when the other starts) do not overlap.
9. A day pass is not for the same member and date as an earlier day pass, else code `"CONFLICT"`, path
   `"events[i]"`.
10. A plan change is not allowed, code `"CONFLICT"`, path `"events[i]"`, when: an earlier event is a plan
    change (a month has at most one); or its `plan` is the same as `account.plan`; or `account.plan` or its
    `plan` is `"team"`.

"Earlier" always means a lower index in `events`, whatever the dates.

## 5. Plans

| plan | monthly fee | credits per month | carry-over cap | room discount | monthly minimum |
|---|---|---|---|---|---|
| `payg` | 0 | 0 | 0 | 0 % | 1000 |
| `flex` | 9900 | 40 | 20 | 0 % | none |
| `core` | 24900 | 160 | 80 | 10 % | none |
| `team` | 19900 per seat | 120 per seat | 60 per seat | 15 % | none |

For a team account, each per-seat amount is multiplied by `account.seats`.

**R21.** The month is split into *plan segments*. Without a plan change there is one segment: the whole month,
on `account.plan`. A plan change on date D makes two: `account.plan` from the 1st to the day before D, and the
new plan from D to the last day of the month. A segment of zero days (a change on the 1st) does not exist: it
has no fee line and grants nothing.

**R22.** The *plan in effect* on a date is the plan of the segment that contains it.

**R23.** Each segment is charged a plan fee of round(monthly fee × days in the segment / days in the month).

**R24.** Each segment grants floor(credits per month × days in the segment / days in the month) credits. A team
account has one segment, so it gets the whole per-seat amount times its seats.

## 6. Bookings and blocks

| room | minimum blocks | credits per block, off-peak | credits per block, peak | cash per block, off-peak | cash per block, peak |
|---|---|---|---|---|---|
| `pod` | 1 | 1 | 2 | 245 | 395 |
| `huddle` | 2 | 2 | 3 | 610 | 915 |
| `board` | 4 | 5 | 8 | 1490 | 2235 |
| `studio` | 8 | (never) | (never) | 1975 | 1975 |

**R25.** Each booking first gets a *status*, from its fields alone:
- `checkedIn` is true: *used*.
- it has a `cancelledAt` at least 1440 minutes (24 hours) before `start`: *free cancellation*.
- it has a `cancelledAt` at least 120 minutes but less than 1440 minutes before `start`: *late cancellation*.
- anything else (not checked in, and either not cancelled, or cancelled less than 120 minutes before `start`,
  or at or after `start`): *no-show*.

**R26.** A free cancellation has no effect on the invoice at all, except that its member counts as active
(R51).

**R27.** The day is divided into 15-minute *clock blocks* that start at :00, :15, :30 and :45. A booking
*spans* every clock block that it overlaps by at least one minute: from the block that contains `start` to the
block that contains the booking's last minute (`end` minus one minute). For example, 08:50 to 09:20 spans the
blocks that start at 08:45, 09:00 and 09:15: three blocks, not two.

**R28.** If a booking spans fewer blocks than its room's minimum, blocks are added right after its last
spanned block until it has the minimum. Added blocks are treated exactly like spanned blocks in every rule
(peak or off-peak, credits, day-pass cover, discounts, fees). They may run past closing time.

**R29.** A booking's spanned blocks and added blocks together are its *billed blocks*.

**R30.** A billed block is *peak* if its start time is peak time (R6), and *off-peak* otherwise. Its credit cost
and its cash price come from the room table, for peak or off-peak.

**R31.** Blocks belong to bookings, not to the clock: when two bookings of one member span the same clock
block, each bills it.

## 7. Paying for blocks

**R32.** Bookings whose status is used or no-show are paid one at a time in *booking order*: by `start`, and for
equal starts by `id` (ascending, comparing strings by UTF-16 code units, as JavaScript's `<` does). Within a
booking, its billed blocks are paid in time order.

**R33.** A billed block of a `pod` or `huddle` booking is *covered by a day pass* when the booking's member has a
day pass for the booking's date. A covered block costs nothing: no credits and no cash.

**R34.** Any other block of a `pod`, `huddle` or `board` booking is paid with credits when both are true at the
moment it is paid:
- the credits usable on the booking's date (R38) add up to at least the block's credit cost; and
- in a team account, the member's limit (R40) allows the block's whole credit cost.

Otherwise it is paid in cash, at its cash price. Each block is decided on its own: after one block is paid in
cash, a later block that costs fewer credits may still be paid with credits.

**R35.** A `studio` block is always paid in cash.

**R36.** A block is paid entirely with credits or entirely in cash, never partly with each.

## 8. Credits

**R37.** Credits sit in *buckets*: each carry-in bucket (R13) and each segment's grant (R24).

**R38.** A carry-in bucket is *usable* for blocks on dates up to and including its expiry date. A segment's
grant is usable for blocks on dates from that segment's first day to the end of the month.

**R39.** A block's credit cost is taken from the usable buckets in this order: carry-in buckets by expiry date,
earliest first (equal dates: in the order of `account.carryover`), then grants in segment order. One block may
take credits from several buckets.

**R40.** In a team account, the credits that one member uses in the month, from all buckets together, may not
exceed floor(40 % of (all carried-in credits + all granted credits)). Other accounts have no member limit.

**R41.** At the end of the month, the credits left in carry-in buckets *expire*. The credits left in grants are
*carried out* up to the carry-over cap of the plan in effect on the last day of the month (for a team account,
the per-seat cap times its seats); the rest are *forfeited*. Carried-out credits expire on the last day of the
following month.

## 9. Cancellations and no-shows

**R42.** A late cancellation is charged a late-cancel fee: round(half of the cash price of all its billed blocks
(R29, R30)), but at most 4000. The fee is always cash: it never uses credits, ignores day passes, and gets no
room discount.

**R43.** A no-show booking is paid like a used booking (sections 7 and 8, R47, R48). On top of that it is
charged a no-show fee of 1500.

**R44.** The first no-show of each member in the month, in booking order (R32), is charged no no-show fee. Each
later no-show of that member is.

## 10. Day passes and the daily cap

**R45.** A day pass costs 3500 on a workday and 2500 on a weekend day or a holiday. It is paid in cash and gets no
discount.

**R46.** *Daily cap.* For a member and a date on which that member has no day pass, add up the booking-line
amounts (R48, so after the room discount) of that member's `pod` and `huddle` bookings on that date. If the sum
is more than the price a day pass would have that date (R45), a daily-cap line takes off the difference. Only
booking lines count: no fees, and no `board` or `studio` bookings.

## 11. Discounts and promos

**R47.** The *room discount* of the plan in effect on a booking's date applies to the cash paid for that
booking's `pod`, `huddle` and `board` blocks. It never applies to `studio`, to fees or to day passes.

**R48.** A booking's line amount: gross = the sum of the cash prices of its blocks paid in cash; discount =
round(gross × room discount), where the room discount is 0 for a `studio` booking (R47); amount = gross −
discount.

**R49.** Promo codes, each giving one promo line with a negative amount:
- `"HALFFEE"`: minus round(50 % of the sum of the plan-fee lines). Extra seats are not plan fees.
- `"ROOMS15"`: minus round(15 % of (the sum of the booking-line amounts plus the sum of the daily-cap line
  amounts, which are negative)). Booking lines of every room count, `studio` included.

When the promo amount is 0, there is no promo line.

## 12. Team seats

**R50.** Team accounts pay for their seats through the plan fee (19900 per seat).

**R51.** A member is *active* in the month when at least one booking (of any status, free cancellations
included) or day pass names them. If a team account has more active members than seats, it is charged one extra-
seats line of 9950 × (active members − seats). Extra seats add no credits and do not change the member limit.

## 13. The invoice

**R52.** *Minimum.* If the plan in effect on the last day of the month has a monthly minimum (only `payg`), and
the sum of all the other lines is more than 0 and less than the minimum, a minimum line adds the difference.

**R53.** The subtotal is the sum of the amounts of all lines.

**R54.** Tax is round(subtotal × rate): EUR 21 %, GBP 20 %, CHF 8.1 %.

**R55.** In CHF, subtotal + tax is rounded to the nearest multiple of 5: when its remainder after division by 5
is 1 or 2 it rounds down, when it is 3 or 4 it rounds up. `rounding` is the change this makes (from -2 to +2).
In EUR and GBP, `rounding` is 0.

**R56.** total = subtotal + tax + rounding.

**R57.** The invoice has exactly this shape (this one is the invoice for the input of section 3 without its
events):

```json
{
  "month": "2027-03",
  "currency": "EUR",
  "lines": [
    { "kind": "plan_fee", "ref": "core", "credits": 0, "amount": 24900 }
  ],
  "subtotal": 24900,
  "tax": 5229,
  "rounding": 0,
  "total": 30129,
  "credits": {
    "carriedIn": 12, "granted": 160, "used": 0, "expired": 12,
    "forfeited": 80, "carriedOut": 80, "carriedOutExpires": "2027-04-30"
  }
}
```

`month` and `currency` repeat the input. Every line has exactly the four keys `kind`, `ref`, `credits` and
`amount`. `credits` is the number of credits that line used: only booking lines use credits, every other line
has 0.

**R58.** The line kinds:

| kind | one line for | ref | amount | present when |
|---|---|---|---|---|
| `plan_fee` | each plan segment | the plan name | R23 | always (one per segment) |
| `extra_seats` | the account | `null` | R51 | more active members than seats |
| `day_pass` | each day pass | `"<member>/<date>"` | R45 | always |
| `booking` | each used or no-show booking | the booking `id` | R48 | always, even when the amount is 0 |
| `late_cancel` | each late cancellation | the booking `id` | R42 | always |
| `no_show_fee` | each charged no-show fee | the booking `id` | 1500 | the fee is charged (R44) |
| `daily_cap` | a member and a date | `"<member>/<date>"` | minus the excess (R46) | the sum is over the price |
| `promo` | the account | the promo code | minus the discount (R49) | the discount is not 0 |
| `minimum` | the account | `null` | R52 | R52 applies |

**R59.** The lines are in this order: plan fees (in segment order); extra seats; day passes (by date, then by
member); then for each used, no-show or late-cancelled booking in booking order (R32), its `booking` or
`late_cancel` line followed by its `no_show_fee` line if it has one; then daily caps (by date, then by member);
then the promo; then the minimum. "By member" compares ids as R32 does.

**R60.** The `credits` object (all integers except `carriedOutExpires`):
- `carriedIn`: the sum of the carry-in buckets;
- `granted`: the sum of the segments' grants;
- `used`: credits used by booking lines;
- `expired`, `forfeited`, `carriedOut`: as R41 defines them;
- `carriedOutExpires`: the date credits carried out expire (R41), or `null` when `carriedOut` is 0.

So `carriedIn + granted = used + expired + forfeited + carriedOut`.

## 14. Rounding

**R61.** `round(x)` takes an exact non-negative value and gives the nearest integer; a value exactly halfway
rounds up (122.5 becomes 123). `floor(x)` gives the largest integer not above x. Compute these values exactly:
8.1 % of 1000 is exactly 81, never 80.99999. A negative line amount (daily cap, promo) is computed as a positive
amount, rounded, then negated.

**R62.** Amounts are rounded only where a rule says round or floor (R23, R24, R40, R42, R48, R49, R54), and the
CHF total (R55). Nothing else is rounded: sums are exact sums of already-rounded amounts.

## 15. Precedence

**R63.** The invoice is computed in this order. Each step uses the results of the steps before it and never
changes them:
1. validation (section 4): an error ends here, and nothing else is computed;
2. plan segments, plan fees and grants (section 5);
3. each booking's status (R25);
4. late-cancel fees (R42);
5. the used and no-show bookings in booking order: billed blocks, day-pass cover, credits, cash, room
   discount (sections 6 to 8, R47, R48);
6. no-show fees (R43, R44);
7. day passes and daily caps (R45, R46);
8. extra seats (R51);
9. the promo (R49);
10. the minimum (R52);
11. subtotal, tax, CHF rounding and total (R53 to R56);
12. the month-end credits (R41, R60).

**R64.** When two rules seem to apply to the same thing, the one higher in this list wins:
1. A validation error: there is no invoice.
2. A free cancellation: the booking only makes its member active (R26).
3. Studio: never credits, never covered by a day pass, never a room discount, never in a daily cap (but in
   ROOMS15, R49).
4. Day-pass cover: a covered block uses no credits and no cash, even when credits are available, and its
   member has no daily cap that date. (A late-cancel fee still ignores day passes, R42.)
5. The team member limit: a block that would take the member over the limit is paid in cash, even when the
   buckets hold enough credits.
6. Credits before cash: a block that can be paid with credits is paid with credits.

## 16. Things that are not errors

**R65.** These are valid and follow the rules above: an account with no events; a booking whose `cancelledAt`
is after its `start` (a no-show); a holiday on a weekend; a carry-in bucket for a `payg` account; a
plan change on the 1st of the month (R21); a team account with more members than seats.

## 17. Worked examples

These examples show some rules at work. They are not a test suite: most rules are not shown here.

### Example A: blocks, peak and a minimum

A checked-in `board` booking on Tuesday 2027-03-09 (a workday) from 16:20 to 16:50, on a `payg` account (no
credits, no room discount).
- It spans the blocks at 16:15, 16:30 and 16:45 (R27): 3 blocks, all peak.
- The board minimum is 4 (R28), so the block at 17:00 is added. It is off-peak (R6).
- Cash: 2235 + 2235 + 2235 + 1490 = 8195, so the booking line is 8195.
- Had it been paid with credits, it would have cost 8 + 8 + 8 + 5 = 29 credits.

### Example B: credits, block by block

A `core` account (one segment, 160 credits granted) has one carry-in bucket of 3 credits expiring 2027-03-05.
On Thursday 2027-03-04 it uses a `pod` from 08:45 to 09:15 (checked in): blocks at 08:45 (off-peak, 1 credit)
and 09:00 (peak, 2 credits).
- 08:45: 1 credit from the carry-in bucket (2 left in it).
- 09:00: 2 credits from the carry-in bucket (0 left).
- Nothing else is booked. At month end: `carriedIn` 3, `granted` 160, `used` 3, `expired` 0, 160 grant
  credits left, of which 80 are carried out (core's cap) and 80 forfeited.

Had the bucket held 2 credits, 08:45 would take 1 from it, and 09:00 would take 1 from it and 1 from the grant
(R39).

### Example C: a small invoice in CHF

A `payg` account, currency CHF, month 2027-06, no promo. One booking: `huddle`, Saturday 2027-06-05 from 10:00
to 10:30, checked in.
- Lines: `plan_fee` "payg" 0. The booking spans 2 off-peak blocks: 610 + 610 = 1220; payg has no credits and no
  discount, so the booking line is 1220 with 0 credits. The daily cap that Saturday is 2500, not reached.
- Subtotal 1220 (the payg minimum of 1000 is already met). Tax: 8.1 % of 1220 = 98.82, rounded to 99.
- 1220 + 99 = 1319, which is 4 above 1315 and 1 below 1320: the total is 1320 and `rounding` is 1.
