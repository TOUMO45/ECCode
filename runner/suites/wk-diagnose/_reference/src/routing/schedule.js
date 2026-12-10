'use strict';
// Departures and arrivals of a lane (docs/routing.md, docs/calendar.md).
const { weekday } = require('../calendar/days');

const HORIZON_DAYS = 60;
const ARRIVAL_READY_MINUTES = 8 * 60; // ready at an intermediate depot at 08:00 on the arrival day

/** Does `lane` run on `day`? Its weekday must be listed and the day a working day at the origin. */
function departsOn(catalog, lane, day) {
  return lane.departWeekdays.has(weekday(day)) && catalog.calendar(lane.from).isWorkingDay(day);
}

/**
 * The departure days goods ready at `readyAt` ({ day, minutes }, local time at lane.from) can take, in
 * order, up to HORIZON_DAYS after the ready day. The ready day itself only counts when the goods are
 * ready at or before the lane's cutoff.
 */
function* departures(catalog, lane, readyAt) {
  const first = readyAt.minutes <= lane.cutoffMinutes ? readyAt.day : readyAt.day + 1;
  for (let day = first; day <= readyAt.day + HORIZON_DAYS; day++) {
    if (departsOn(catalog, lane, day)) yield day;
  }
}

/** The first departure day goods ready at `readyAt` can take, or null. */
function firstDeparture(catalog, lane, readyAt) {
  for (const day of departures(catalog, lane, readyAt)) return day;
  return null;
}

/** Arrival day of a departure: transitDays working days later, at the destination's calendar. */
function arrivalDay(catalog, lane, departDay) {
  return catalog.calendar(lane.to).addWorkingDays(departDay, lane.transitDays);
}

/** When goods arriving on `day` are ready for their next lane. */
function readyAfterArrival(day) {
  return { day, minutes: ARRIVAL_READY_MINUTES };
}

/**
 * Schedules a path of lanes without capacity: each lane's first departure, from `readyAt`.
 * -> [{ lane, departDay, arriveDay }], or null when some lane has no departure in the window.
 */
function scheduleCapacityFree(catalog, lanes, readyAt) {
  const legs = [];
  let ready = readyAt;
  for (const lane of lanes) {
    const departDay = firstDeparture(catalog, lane, ready);
    if (departDay === null) return null;
    const arriveDay = arrivalDay(catalog, lane, departDay);
    legs.push({ lane, departDay, arriveDay });
    ready = readyAfterArrival(arriveDay);
  }
  return legs;
}

module.exports = { HORIZON_DAYS, ARRIVAL_READY_MINUTES, departsOn, departures, firstDeparture, arrivalDay, readyAfterArrival, scheduleCapacityFree };
