# Dangerous goods

## Classes

A piece line may carry a dangerous goods class in `dg`. tidelane accepts these classes (as a string, or as a
number such as `3` or `5.1`):

| Class | Meaning |
|---|---|
| 2.1 | flammable gas |
| 2.2 | non-flammable, non-toxic gas |
| 2.3 | toxic gas |
| 3 | flammable liquid |
| 4.1 | flammable solid |
| 4.2 | spontaneously combustible |
| 4.3 | dangerous when wet |
| 5.1 | oxidizer |
| 5.2 | organic peroxide |
| 6.1 | toxic substance |
| 8 | corrosive |
| 9 | miscellaneous |

Any other value is `INVALID_SHIPMENT`. A shipment's classes are the classes of its lines.

## Segregation

Two classes in the table below **may not travel in the same vehicle**. A pair is incompatible in either
order: "3 with 5.1" also means "5.1 with 3".

| Class | May not travel with |
|---|---|
| 2.1 | 2.3, 5.1, 5.2 |
| 2.3 | 3 |
| 3 | 5.1, 5.2 |
| 4.1 | 5.1, 5.2 |
| 4.2 | 5.1, 5.2, 8 |
| 4.3 | 5.1, 8 |

Every other pair of classes may share a vehicle, and so may a class with itself. Goods without a class may
travel with anything.

- Two shipments may share a vehicle only if no class of one is incompatible with a class of the other.
- A single shipment whose own lines hold two incompatible classes is refused with `DG_CONFLICT`.

`dgCompatible(a, b)` in the API answers the question for two classes (`api.md`).
