'use strict';
// One vehicle of one departure, filling up as shipments are planned (docs/consolidation.md).
const { canShare } = require('../dg/segregation');

class Vehicle {
  constructor(lane, day, number) {
    this.lane = lane;
    this.day = day;
    this.number = number;
    this.kg = 0;
    this.litres = 0;
    this.quarters = 0;
    this.shipments = []; // normalized shipments, in loading order
  }

  /** Would `shipment` still fit by weight, volume and floor positions? */
  hasRoomFor(shipment) {
    const type = this.lane.vehicle;
    return (
      this.kg + shipment.grossKg <= type.maxKg &&
      this.litres + shipment.litres <= type.maxLitres &&
      this.quarters + shipment.quarters <= type.quarters
    );
  }

  /** May `shipment` travel with every shipment already on board (dangerous goods)? */
  allowsGoodsOf(shipment) {
    if (shipment.dgClasses.length === 0) return true;
    return this.shipments.every((other) => canShare(other.dgClasses, shipment.dgClasses));
  }

  canTake(shipment) {
    return this.hasRoomFor(shipment) && this.allowsGoodsOf(shipment);
  }

  add(shipment) {
    this.kg += shipment.grossKg;
    this.litres += shipment.litres;
    this.quarters += shipment.quarters;
    this.shipments.push(shipment);
  }

  /** Undo add() of the most recently added shipment `shipment`. */
  remove(shipment) {
    const i = this.shipments.lastIndexOf(shipment);
    if (i < 0) return;
    this.shipments.splice(i, 1);
    this.kg -= shipment.grossKg;
    this.litres -= shipment.litres;
    this.quarters -= shipment.quarters;
  }
}

/** Does `shipment` fit in an empty vehicle of `lane` at all? */
function fitsEmptyVehicle(lane, shipment) {
  const type = lane.vehicle;
  return shipment.grossKg <= type.maxKg && shipment.litres <= type.maxLitres && shipment.quarters <= type.quarters;
}

module.exports = { Vehicle, fitsEmptyVehicle };
