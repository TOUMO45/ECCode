'use strict';
// Possible routes: sequences of 1 to 3 lanes from one depot to another, never visiting a depot twice.

const MAX_LEGS = 3;

/** Every simple path of lanes from `from` to `to`, at most `maxLegs` long, in a fixed (lane id) order. */
function simplePaths(catalog, from, to, maxLegs = MAX_LEGS) {
  const out = [];
  const visited = new Set([from]);
  const path = [];
  const walk = (at) => {
    for (const lane of catalog.lanesFrom(at)) {
      if (visited.has(lane.to)) continue;
      path.push(lane);
      if (lane.to === to) {
        out.push([...path]);
      } else if (path.length < maxLegs) {
        visited.add(lane.to);
        walk(lane.to);
        visited.delete(lane.to);
      }
      path.pop();
    }
  };
  walk(from);
  return out;
}

/** 'LIS-MAD-SEV' for a path of lanes LIS-MAD, MAD-SEV: the depot codes joined with '-'. */
function pathKey(lanes) {
  return [lanes[0].from, ...lanes.map((l) => l.to)].join('-');
}

module.exports = { simplePaths, pathKey, MAX_LEGS };
