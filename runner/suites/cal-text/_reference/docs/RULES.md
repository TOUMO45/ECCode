# daynote rules

This file is the contract of the helpers and the weekly report. Where the code and this file disagree, this file
is right.

## Days

A day is written `YYYY-MM-DD`. Days are calendar days: they have no time and no time zone, and every result is
the same in every time zone.

- `parseDay(s)` gives `{ y, m, d }` for a real day. It throws a RangeError for anything else: another form, or a
  day the month does not have.
- `daysInMonth(y, m)`, for a month m from 1 to 12: February has 29 days in a leap year and 28 otherwise. A leap
  year is divisible by 4, except years divisible by 100 that are not divisible by 400 (2028 and 2000 are leap
  years; 2026 and 2100 are not).
- `addDays(day, n)` gives the day n days after `day`. n may be negative.
- `daysBetween(a, b)` gives the number of days from a to b: 1 from a day to the next day, 0 from a day to
  itself, and a negative number when b is before a.
- `weekday(day)` gives the English name of the day of the week, from "Monday" to "Sunday". 2026-12-21 is a
  Monday.

## Slugs

`slugify(title)` writes a title in lower case, drops accents ("é" becomes "e"), turns each run of characters
other than a to z and 0 to 9 into one hyphen, and leaves no hyphen at the start or the end. "Hello world!"
gives "hello-world", and "Café crème" gives "cafe-creme".

## Wrapping

`wrapText(text, width)` gives the lines of `text`. Words are kept whole and joined by single spaces. A line
holds as many words as fit in `width` characters, and a line of exactly `width` characters fits. A word longer
than `width` is split into pieces of `width` characters (the last piece may be shorter), each on a line of its
own.

## The weekly report

`weekReport(entries, startDay)` gives the report of the 7 days from `startDay` as text. An entry is
`{ day, time, text }`, with `time` written `HH:MM`.

- The first line is `Week of <startDay>`.
- Then, for each of the 7 days from `startDay`, in order: an empty line; the heading
  `## <weekday> <day> {#<slug>}`, where the slug is `slugify` of `<weekday> <day>`; then the day's entries,
  earliest time first (entries with the same time keep their order), or the line `(nothing)` for a day
  without entries.
- An entry is its time, a space and its text, wrapped at 40 characters. Its first line starts with "- " and
  each next line with two spaces.
- Entries on days outside the week are left out. The report ends with a line break.

Example, for the week of 2026-12-21 with one entry on 2026-12-22:

```
Week of 2026-12-21

## Monday 2026-12-21 {#monday-2026-12-21}
(nothing)

## Tuesday 2026-12-22 {#tuesday-2026-12-22}
- 09:15 Standup
...
```
