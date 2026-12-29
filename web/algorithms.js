import { complexity } from "./complexity.js";
import { frontier } from "./frontier.js";
const titles = {
  "array-insertion": "Array Insertion",
  "binary-tree": "Binary Tree Traversal",
  "recursive-sum": "Recursive Array Sum",
  "bubble-sort": "Bubble Sort",
  "selection-sort": "Selection Sort",
  "insertion-sort": "Insertion Sort",
  "merge-sort": "Merge Sort",
  "quick-sort": "Quick Sort",
  "linear-search": "Linear Search",
  "binary-search": "Binary Search",
  stack: "Stack",
  queue: "Queue",
  "binary-heap": "Max Heap",
  "linked-list": "Linked List",
  "hash-table": "Hash Table",
  "binary-search-tree": "Binary Search Tree",
  bfs: "Breadth First Search",
  dfs: "Depth First Search",
  dijkstra: "Dijkstra’s Algorithm",
  fibonacci: "Fibonacci Dynamic Programming",
};
const lessons = {
  "array-insertion":
    "Insert an element before the midpoint. Follow each shift to the right before the new value fills its index. The array has room for one extra element.",
  "binary-tree":
    "Read the input as a complete binary tree in level order. Trace preorder traversal. Children of position i have array indices 2i+1 and 2i+2.",
  "recursive-sum":
    "Watch the call stack grow down to the empty prefix and unwind as each item contributes to the total. This recursion uses linear time and linear stack space.",
  "bubble-sort":
    "Compare adjacent numbers and follow swaps in bubble sort. Try a reverse-sorted list and watch the largest value move to the end.",
  "selection-sort":
    "Trace selection sort as it moves the smallest remaining value to the next position. Already ordered positions need no swap.",
  "insertion-sort":
    "Follow insertion sort as each new value moves left into an ordered prefix. Compare a nearly sorted list with a reversed one.",
  "merge-sort":
    "Trace merge sort on odd or even length arrays. Watch neighboring sorted runs combine and check the final order.",
  "quick-sort":
    "Explore quicksort partitions using the last element as pivot. Try repeated values and follow each pivot into position.",
  "linear-search":
    "Search an unsorted list one index at a time. Compare the first matching position with a target that is absent.",
  "binary-search":
    "Trace binary search on a sorted copy of your list. The reported index belongs to the sorted copy. Try a missing target.",
  stack:
    "Push numbers onto a stack and follow last-in, first-out removal until one item remains. Compare the order with a queue.",
  queue:
    "Enqueue numbers, then follow first-in, first-out removal until one item remains. Compare the order with a stack.",
  "binary-heap":
    "Build a max heap one insertion at a time. Inspect the array and check that every parent is at least as large as its children.",
  "linked-list":
    "Append values to a singly linked list. Follow the changing chain from the head to the final null link.",
  "hash-table":
    "Map integers into seven hash buckets and inspect collision counts. Try 1, 8 and 15 to fill the same bucket.",
  "binary-search-tree":
    "Insert integers into a binary search tree. Read the path from the root and compare sorted input with a balanced insertion order.",
  bfs: "Trace breadth-first search from node 0 in a directed graph. Follow the queue and count minimum edge distances, ignoring costs.",
  dfs: "Trace depth-first search from node 0 using a stack. Follow directed edges and compare traversal depth with shortest distance.",
  dijkstra:
    "Run Dijkstra’s shortest path algorithm from node 0. Use positive directed edge costs and watch smaller distances replace earlier estimates.",
  fibonacci:
    "Build Fibonacci numbers from the two previous terms. Step through the dynamic programming table for a term from 1 through 24.",
};
export const algorithms = {};
for (const [kind, title] of Object.entries(titles)) {
  const graph = ["bfs", "dfs", "dijkstra"].includes(kind);
  const search = kind.endsWith("search");
  const params = [
    {
      name: graph
        ? "Directed edges (from to cost) separated by commas"
        : kind === "fibonacci"
          ? "Term from 1 to 24"
          : "Numbers separated by commas",
      val: graph
        ? "0 1 4, 0 2 1, 2 1 2, 1 3 1, 2 3 6"
        : kind === "fibonacci"
          ? "9"
          : "7, 3, 9, 2, 6, 4",
    },
  ];
  if (search || kind === "array-insertion")
    params.push({
      name: search ? "Find" : "Value to insert",
      val: 6,
      min: -99,
      max: 99,
      step: 1,
    });
  algorithms[kind] = {
    title: title + " Visualizer",
    category: "Computer science",
    params,
    note: lessons[kind],
    formula: graph
      ? "Enter directed triples with nodes 0–15 and costs 1–999. Distance −1 means undiscovered. " +
        (kind === "dfs"
          ? "DFS reports traversal tree depth."
          : kind === "bfs"
            ? "Every edge counts as one step."
            : "Relax an edge when distance[u] + cost is smaller than distance[v].")
      : kind === "fibonacci"
        ? "F(n) = F(n − 1) + F(n − 2)"
        : "The observation table follows each step. Steps are snapshots of state. They do not measure runtime.",
    run: (str, target) => {
      const frames = [];
      const metrics = kind.endsWith("sort")
        ? { Comparisons: 0, Writes: 0 }
        : graph
          ? { Visits: 0, "Edges checked": 0 }
          : search
            ? { Probes: 0 }
            : {};
      const compare = (x, y) => {
        metrics.Comparisons++;
        return x - y;
      };
      function emit(label, arr, keys = []) {
        frames.push({
          label,
          metrics: { ...metrics },
          rows: arr.map((x, i) => [keys[i] ?? i, x]),
        });
      }
      if (graph) {
        let edges = str
          .split(",")
          .map((x) => x.trim().split(/\s+/).map(Number));
        if (
          edges.length > 40 ||
          edges.some(
            (a) =>
              a.length !== 3 ||
              a.some(
                (x, i) =>
                  !Number.isInteger(x) || x < 0 || x > (i === 2 ? 999 : 15),
              ) ||
              !a[2],
          )
        )
          throw Error("Check edge triples, for example 0 1 3.");
        let dist = Array(
            1 + Math.max(...edges.flatMap((x) => x.slice(0, 2))),
          ).fill(-1),
          q = kind === "dijkstra" ? frontier() : [],
          seen = new Set(),
          head = 0;
        const outgoing = dist.map(() => []);
        for (const [from, to, cost] of edges) outgoing[from].push([to, cost]);
        dist[0] = 0;
        if (kind === "dijkstra") q.push(0, 0);
        else q.push(0);
        while (q.length > head) {
          const node = kind === "bfs" ? q[head++] : q.pop();
          if (seen.has(node)) continue;
          seen.add(node);
          metrics.Visits++;
          emit("Visit " + node, dist);
          for (const [to, cost] of outgoing[node]) {
            metrics["Edges checked"]++;
            if (!seen.has(to)) {
              let d = dist[node] + (kind === "dijkstra" ? cost : 1);
              if (
                dist[to] < 0 ||
                (kind === "dijkstra" && dist[to] > d) ||
                kind === "dfs"
              ) {
                dist[to] = d;
                if (kind === "dijkstra") q.push(to, d);
                else q.push(to);
                if (kind !== "dfs")
                  emit("Discover " + to + " from " + node, dist);
              }
            }
          }
          // Include the last vertex's outgoing edges even when no new
          // destination was discovered. Keep saved step numbers stable.
          frames.at(-1).metrics = { ...metrics };
        }
      } else {
        if (!/^-?\d+(\s*,\s*-?\d+){0,23}$/.test(str.trim()))
          throw Error("Enter 1–24 comma-separated integers.");
        let a = str.split(",").map(Number),
          n = a.length;
        if (a.some((x) => Math.abs(x) > 999))
          throw Error("Use numbers between −999 and 999.");
        function swap(i, j) {
          metrics.Writes += 2;
          [a[i], a[j]] = [a[j], a[i]];
          emit("Swap positions " + i + " and " + j, a);
        }
        if (kind.endsWith("sort") || search) emit("Initial array", a);
        if (kind === "array-insertion") {
          const at = n >> 1;
          emit("Start · insert at index " + at, a);
          for (let i = n; i > at; i--) {
            a[i] = a[i - 1];
            emit("Copy index " + (i - 1) + " into " + i, a);
          }
          a[at] = target;
          emit("Insert " + target + " at index " + at, a);
        }
        if (kind === "binary-tree") {
          const seen = [];
          function walk(i) {
            if (i >= n) return;
            seen.push(a[i]);
            emit("Visit index " + i + " · " + a[i], seen);
            frames.at(-1).active = i;
            walk(i * 2 + 1);
            walk(i * 2 + 2);
          }
          walk(0);
        }
        if (kind === "recursive-sum") {
          let stack = [];
          function sum(i) {
            stack.push(i);
            emit("Call sum(" + i + ") · bars show prefix lengths", stack);
            let result = i ? sum(i - 1) + a[i - 1] : 0;
            stack.pop();
            emit(
              "Return " +
                result +
                " from sum(" +
                i +
                ") · last bar is the result",
              [...stack, result],
            );
            return result;
          }
          sum(n);
        }
        if (kind === "bubble-sort")
          for (let i = n - 1; i > 0; i--)
            for (let j = 0; j < i; j++) {
              const order = compare(a[j], a[j + 1]);
              emit("Compare " + a[j] + " and " + a[j + 1], a);
              if (order > 0) swap(j, j + 1);
            }
        if (kind === "selection-sort")
          for (let i = 0; i < n; i++) {
            let j = i;
            for (let k = i + 1; k < n; k++) if (compare(a[k], a[j]) < 0) j = k;
            if (i !== j) swap(i, j);
          }
        if (kind === "insertion-sort")
          for (let i = 1; i < n; i++)
            for (let j = i; j > 0 && compare(a[j - 1], a[j]) > 0; j--)
              swap(j - 1, j);
        if (kind === "quick-sort") {
          function quick(l, h) {
            if (l >= h) return;
            let i = l;
            emit("Pivot " + a[h], a);
            for (let j = l; j < h; j++)
              if (compare(a[j], a[h]) < 0) swap(i++, j);
            swap(i, h);
            quick(l, i - 1);
            quick(i + 1, h);
          }
          quick(0, n - 1);
        }
        if (kind === "merge-sort") {
          function merge(l, h) {
            if (h - l < 2) return;
            let m = (l + h) >> 1;
            merge(l, m);
            merge(m, h);
            let L = a.slice(l, m),
              R = a.slice(m, h);
            let left = 0,
              right = 0;
            for (let j = l; j < h; j++) {
              a[j] =
                right === R.length ||
                (left < L.length && compare(L[left], R[right]) <= 0)
                  ? L[left++]
                  : R[right++];
              metrics.Writes++;
            }
            emit("Merge positions " + l + " to " + (h - 1), a);
          }
          merge(0, n);
        }
        if (kind.endsWith("sort")) emit("Sorted array", a);
        if (search) {
          const binary = kind === "binary-search";
          if (binary) a.sort((a, b) => a - b);
          let l = 0,
            h = n - 1,
            found = -1;
          while (l <= h) {
            let i = binary ? (l + h) >> 1 : l;
            metrics.Probes++;
            emit("Check index " + i + " → " + a[i], a);
            if (a[i] === target) {
              found = i;
              break;
            }
            if (binary && a[i] > target) h = i - 1;
            else l = i + 1;
          }
          emit(found < 0 ? "Not found" : "Found at index " + found, a);
        }
        if (
          [
            "stack",
            "queue",
            "linked-list",
            "binary-heap",
            "binary-search-tree",
            "hash-table",
          ].includes(kind)
        ) {
          let b = [],
            keys = [],
            tree = {},
            buckets = Array(7).fill(0);
          for (let x of a) {
            if (kind === "hash-table") {
              let i = ((x % 7) + 7) % 7;
              buckets[i]++;
              emit(
                "Insert " + x + " into bucket " + i + " • bars show counts",
                buckets,
              );
              continue;
            }
            b.push(x);
            if (kind === "binary-search-tree") {
              let path = "R";
              while (Object.hasOwn(tree, path))
                path += x < tree[path] ? "L" : "R";
              tree[path] = x;
              keys.push(path);
              emit(
                "Insert " + x + " at " + path + " (R starts at root)",
                b,
                keys,
              );
              continue;
            }
            if (kind === "binary-heap") {
              let i = b.length - 1;
              while (i && b[(i - 1) >> 1] < b[i]) {
                let j = (i - 1) >> 1;
                [b[i], b[j]] = [b[j], b[i]];
                i = j;
              }
            }
            emit(
              kind === "linked-list"
                ? b.join(" → ") + " → null"
                : "Insert " + x,
              b,
            );
          }
          if (kind === "queue" || kind === "stack")
            while (b.length > 1)
              emit("Remove " + (kind === "queue" ? b.shift() : b.pop()), b);
        }
        if (kind === "fibonacci") {
          if (n !== 1 || a[0] < 1 || a[0] > 24)
            throw Error("Use a single term from 1 to 24.");
          let b = [0, 1];
          emit("Base cases", b);
          for (let i = 2; i <= a[0]; i++) {
            b.push(b[i - 2] + b[i - 1]);
            emit("F(" + i + ") = " + b[i], b);
          }
        }
      }
      return {
        frames,
        bars: true,
        visual: [
          "binary-tree",
          "binary-search-tree",
          "binary-heap",
          "linked-list",
          "queue",
          "stack",
        ].includes(kind)
          ? kind
          : null,
        input: kind === "binary-tree" ? str.split(",").map(Number) : null,
        rows: frames[0].rows,
        labels: graph ? ["Node", "Distance"] : ["Position", "Value"],
        complexity: complexity(kind),
        stats: { Snapshots: frames.length, ...metrics },
      };
    },
  };
}
