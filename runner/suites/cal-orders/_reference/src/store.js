'use strict';
// An in-memory store of orders. It gives ids "o1", "o2", ... and hands out copies, never its own records.

const copy = (rec) => JSON.parse(JSON.stringify(rec));

function createStore() {
  const records = new Map();
  let next = 1;
  return {
    /** Saves a new record and returns it with its id. */
    insert(rec) {
      const id = `o${next++}`;
      const saved = { ...copy(rec), id };
      records.set(id, saved);
      return copy(saved);
    },

    /** The record with this id, or null. */
    get(id) {
      return records.has(id) ? copy(records.get(id)) : null;
    },

    /** All records, in the order they were inserted. */
    all() {
      return [...records.values()].map(copy);
    },

    /** Replaces the whole record. Returns the new record, or null if there is none with this id. */
    replace(id, rec) {
      if (!records.has(id)) return null;
      const saved = { ...copy(rec), id };
      records.set(id, saved);
      return copy(saved);
    },

    /** Changes the given fields and keeps the others. Returns the new record, or null if there is none. */
    patch(id, fields) {
      if (!records.has(id)) return null;
      const saved = { ...records.get(id), ...copy(fields), id };
      records.set(id, saved);
      return copy(saved);
    },
  };
}

module.exports = { createStore };
