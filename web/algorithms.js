const titles = {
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
  if (search) params.push({ name: "Find", val: 6, min: -99, max: 99, step: 1 });
  algorithms[kind] = {
    title: title + " Visualizer",
    category: "Computer science",
    params,
    note: graph
      ? "Start at node 0. Use integers from 0 to 15 for nodes and positive costs. BFS and DFS ignore weights."
      : kind === "binary-search"
        ? "The array is sorted first. Each comparison discards half of the remaining interval."
        : kind === "hash-table"
          ? "Inspect seven buckets with separate chaining. Enter integers."
          : "Step through operations on a small input and inspect the state after each change.",
    formula: graph
      ? "Columns show node and distance from start, −1 means undiscovered. DFS reports traversal tree distance."
      : kind === "fibonacci"
        ? "F(n) = F(n − 1) + F(n − 2)"
        : "Bar position follows the data structure. Step counts are snapshots, not runtime measurements.",
    run: (str, target) => {
      let frames = [];
      function emit(label, arr, keys = []) {
        frames.push({ label, rows: arr.map((x, i) => [keys[i] ?? i, x]) });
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
          q = [0],
          seen = new Set();
        dist[0] = 0;
        while (q.length) {
          if (kind === "dijkstra") q.sort((a, b) => dist[a] - dist[b]);
          let node = kind === "dfs" ? q.pop() : q.shift();
          if (seen.has(node)) continue;
          seen.add(node);
          emit("Visit " + node, dist);
          for (let [from, to, cost] of edges)
            if (from === node && !seen.has(to)) {
              let d = dist[from] + (kind === "dijkstra" ? cost : 1);
              if (
                dist[to] < 0 ||
                (kind === "dijkstra" && dist[to] > d) ||
                kind === "dfs"
              ) {
                dist[to] = d;
                q.push(to);
                if (kind !== "dfs")
                  emit("Discover " + to + " from " + node, dist);
              }
            }
        }
      } else {
        if (!/^-?\d+(\s*,\s*-?\d+){0,23}$/.test(str.trim()))
          throw Error("Enter 1–24 comma-separated integers.");
        let a = str.split(",").map(Number),
          n = a.length;
        if (a.some((x) => Math.abs(x) > 999))
          throw Error("Use numbers between −999 and 999.");
        function swap(i, j) {
          [a[i], a[j]] = [a[j], a[i]];
          emit("Swap positions " + i + " and " + j, a);
        }
        if (kind.endsWith("sort") || search) emit("Initial array", a);
        if (kind === "bubble-sort")
          for (let i = n - 1; i > 0; i--)
            for (let j = 0; j < i; j++) {
              emit("Compare " + a[j] + " and " + a[j + 1], a);
              if (a[j] > a[j + 1]) swap(j, j + 1);
            }
        if (kind === "selection-sort")
          for (let i = 0; i < n; i++) {
            let j = a.indexOf(Math.min(...a.slice(i)), i);
            if (i !== j) swap(i, j);
          }
        if (kind === "insertion-sort")
          for (let i = 1; i < n; i++)
            for (let j = i; j > 0 && a[j - 1] > a[j]; j--) swap(j - 1, j);
        if (kind === "quick-sort") {
          function quick(l, h) {
            if (l >= h) return;
            let i = l;
            emit("Pivot " + a[h], a);
            for (let j = l; j < h; j++) if (a[j] < a[h]) swap(i++, j);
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
            for (let j = l; j < h; j++)
              a[j] =
                !R.length || (L.length && L[0] <= R[0]) ? L.shift() : R.shift();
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
        rows: frames[0].rows,
        labels: graph ? ["Node", "Distance"] : ["Position", "Value"],
        stats: { Snapshots: frames.length },
      };
    },
  };
}
