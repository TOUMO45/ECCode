# Load planning (consolidation)

`plan(catalog, shipments)` decides, for a batch of shipment requests, which vehicle of which departure
carries each shipment on each lane of its route.

## Steps

1. Every request is checked and measured (`units.md`). One invalid request makes the whole call throw (with
   its error code); two requests with the same `id` throw `INVALID_SHIPMENT`.
2. Shipments are taken one at a time in **loading order**: `express` before `standard`; then earlier `ready`
   first; then by `id` in plain character order.
3. Each shipment's lanes are those of its route (`routing.md`). The route is chosen without capacity; the
   plan keeps those lanes and only moves departure days.
4. For each lane of the route in turn, the shipment takes the **earliest departure** it can make (cutoff
   rules as in `routing.md`) on which one of the lane's vehicles can take it. Vehicles of a departure are
   numbered 1 to `vehicles`; the shipment goes into the lowest-numbered vehicle that can take it. If no
   vehicle of that departure can, it tries the next departure, up to 60 days ahead.
5. Arrival days follow from the departure days actually used, as in `routing.md`. On the next lane the
   shipment is ready at 08:00 on that arrival day.

## When a vehicle can take a shipment

All of these must hold after adding the shipment to what the vehicle already carries:
- total gross weight (kg) at most the vehicle type's `maxKg`;
- total volume (litres) at most `maxLitres`;
- total floor positions at most `positions` (counted in quarters);
- the dangerous goods rules allow the shipment to travel with **every** shipment already in the vehicle
  (`dangerous-goods.md`).

## Shipments that cannot be planned

A shipment is left out of the plan, and listed in `unplanned` with a reason, when:
- `NO_ROUTE` / `NO_DEPARTURE`: routing fails for it (`routing.md`);
- `TOO_LARGE`: it exceeds an empty vehicle of one of its lanes (weight, volume or positions);
- `NO_CAPACITY`: some lane of its route has no departure within 60 days that can take it.

A shipment left out takes no room in any vehicle.

## Result

```json
{
  "loads": [
    { "lane": "LIS-MAD", "date": "2026-05-14", "vehicle": 1, "shipments": ["S-1", "S-2"],
      "kg": 1830, "litres": 9120, "positions": 7.5 }
  ],
  "shipments": {
    "S-1": { "legs": [ { "lane": "LIS-MAD", "from": "LIS", "to": "MAD", "depart": "2026-05-14",
                         "arrive": "2026-05-18", "vehicle": 1 } ],
             "eta": "2026-05-18" }
  },
  "unplanned": [ { "id": "S-9", "reason": "TOO_LARGE" } ]
}
```

- `loads`: one entry per vehicle that carries at least one shipment, sorted by `date`, then `lane`, then
  `vehicle`. `shipments` lists the ids in the order they were loaded. `positions` is the floor positions
  used (quarters / 4).
- `shipments`: every planned shipment, with the legs and ETA of the plan (which can be later than the
  capacity-free ETA of `route`).
- `unplanned`: in loading order.
