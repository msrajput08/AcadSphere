// Bounds describe the algorithm being taught. The saved animation frames
// would otherwise dominate both the operation count and space usage.
const costs = {
  "array-insertion": [
    "n",
    "1",
    "The suffix to the right of the midpoint moves once. The input has a spare slot.",
  ],
  "binary-tree": [
    "n",
    "log n",
    "The traversal visits each node once. The complete tree has logarithmic height. Output is excluded.",
  ],
  "recursive-sum": [
    "n",
    "n",
    "One pending addition per call stays on the stack until the empty prefix returns.",
  ],
  "bubble-sort": [
    "n²",
    "1",
    "This version always makes n(n−1)/2 comparisons, even on sorted input.",
  ],
  "selection-sort": [
    "n²",
    "1",
    "Each pass scans the unsorted suffix for its first minimum. At most n−1 swaps are needed.",
  ],
  "insertion-sort": [
    "n²",
    "1",
    "Each swap removes one inversion. A sorted list needs only n−1 comparisons.",
  ],
  "merge-sort": [
    "n log n",
    "n",
    "Two sorted runs merge by comparing their front values. The largest merge holds n temporary items.",
  ],
  "quick-sort": [
    "n²",
    "n",
    "The last value is the pivot. Sorted or identical input leaves a one-sided partition. Balanced splits take O(n log n) time and O(log n) stack space.",
  ],
  "linear-search": [
    "n",
    "1",
    "A missing value requires visiting every position.",
  ],
  "binary-search": [
    "log n",
    "1",
    "Each probe discards at least half the remaining positions. This bound starts after sorting the copy.",
  ],
  stack: [
    "n",
    "n",
    "The full run pushes n items and pops n−1. Each operation takes constant amortized time.",
  ],
  queue: [
    "n",
    "n",
    "The queue holds n items before removal. This bound assumes a front index for constant-time removal.",
  ],
  "binary-heap": [
    "n log n",
    "n",
    "Each insertion can climb the height of the heap. This is repeated insertion, not bottom-up heap building.",
  ],
  "linked-list": [
    "n",
    "n",
    "With a tail pointer each append adds one node in constant time.",
  ],
  "hash-table": [
    "n",
    "1",
    "This experiment increments one of seven counters per key. It does not store keys or resolve collisions.",
  ],
  "binary-search-tree": [
    "n²",
    "n",
    "Sorted insertion can create a chain. Inserting into a balanced tree takes logarithmic time per key.",
  ],
  bfs: [
    "V + E",
    "V",
    "Each vertex enters the queue once. Each outgoing edge of a reachable vertex is inspected once.",
  ],
  dfs: [
    "V + E",
    "V + E",
    "The stack can contain repeated destinations until their first visit. Each outgoing edge is inspected once.",
  ],
  dijkstra: [
    "(V + E) log(E + 2)",
    "V + E",
    "A min-heap holds candidate distances. Better paths insert new entries. Old entries are skipped after the vertex is settled.",
  ],
  fibonacci: [
    "n",
    "n",
    "The table stores terms 0 through n and uses one addition per term after the base cases.",
  ],
};
export function complexity(kind) {
  const [time, space, reason] = costs[kind];
  const cost = {
    time: "O(" + time + ")",
    space: "O(" + space + ")",
    reason,
    scope:
      (["bfs", "dfs", "dijkstra"].includes(kind)
        ? "V counts vertices and E counts directed edges. The adjacency list is input."
        : "n is the input length or Fibonacci term.") +
      " Worst case for the full algorithm, counting working storage including built structures. Drawing and stored snapshots are excluded.",
  };
  cost.summary =
    "Time " +
    cost.time +
    " · Space " +
    cost.space +
    ". " +
    reason +
    " " +
    cost.scope;
  return cost;
}
