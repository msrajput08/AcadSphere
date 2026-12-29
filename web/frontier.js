// Stable minimum-priority queue. Store distances at insertion time so a
// later relaxation cannot invalidate the heap order.
export function frontier() {
  const heap = [];
  let order = 0;
  const before = (a, b) =>
    a.cost < b.cost || (a.cost === b.cost && a.order < b.order);
  return {
    get length() {
      return heap.length;
    },
    push(vertex, cost) {
      const entry = { vertex, cost, order: order++ };
      let i = heap.length;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (!before(entry, heap[parent])) break;
        heap[i] = heap[parent];
        i = parent;
      }
      heap[i] = entry;
    },
    pop() {
      const min = heap[0],
        last = heap.pop();
      if (!heap.length) return min?.vertex;
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let j = 2 * i + 1;
        if (j + 1 < heap.length && before(heap[j + 1], heap[j])) j++;
        if (!before(heap[j], last)) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = last;
      return min.vertex;
    },
  };
}
