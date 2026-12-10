'use strict';
// The tasks waiting for a slot, in the order they start: highest priority first, then the lowest
// sequence number (the order of their add() calls). A binary heap; each task keeps its index in
// `lineIndex` so that a cancelled task can be taken out.

function before(a, b) {
  if (a.priority !== b.priority) return a.priority > b.priority;
  return a.seq < b.seq;
}

class PriorityLine {
  constructor() {
    this._heap = [];
  }

  get size() {
    return this._heap.length;
  }

  push(task) {
    task.lineIndex = this._heap.length;
    this._heap.push(task);
    this._up(task.lineIndex);
  }

  /** The next task to start, or undefined. */
  peek() {
    return this._heap[0];
  }

  /** Takes out and returns the next task to start, or undefined. */
  shift() {
    const heap = this._heap;
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      last.lineIndex = 0;
      this._down(0);
    }
    top.lineIndex = -1;
    return top;
  }

  /** Takes a task out wherever it is. False when it is not in the line. */
  remove(task) {
    const heap = this._heap;
    const i = task.lineIndex;
    if (typeof i !== 'number' || i < 0 || heap[i] !== task) return false;
    const last = heap.pop();
    if (i < heap.length) {
      heap[i] = last;
      last.lineIndex = i;
      this._down(i);
      this._up(last.lineIndex);
    }
    task.lineIndex = -1;
    return true;
  }

  _swap(i, j) {
    const heap = this._heap;
    [heap[i], heap[j]] = [heap[j], heap[i]];
    heap[i].lineIndex = i;
    heap[j].lineIndex = j;
  }

  _up(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(this._heap[i], this._heap[parent])) return;
      this._swap(i, parent);
      i = parent;
    }
  }

  _down(i) {
    const heap = this._heap;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let first = i;
      if (left < heap.length && before(heap[left], heap[first])) first = left;
      if (right < heap.length && before(heap[right], heap[first])) first = right;
      if (first === i) return;
      this._swap(i, first);
      i = first;
    }
  }
}

module.exports = { PriorityLine };
