import { readJSON, write, forget } from "./storage.js";
import {
  createIcons,
  Search,
  Moon,
  Sun,
  Menu,
  Play,
  Pause,
  StepForward,
  RotateCcw,
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  ChartSpline,
  PenLine,
  ListChecks,
  Orbit,
  Download,
  Plus,
  ChevronRight,
  X,
  Save,
  Star,
  Trash2,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Link,
  Table,
  Image,
  Sigma,
  Maximize,
  Settings,
  BookOpen,
  Printer,
  Share2,
  History,
  Columns2,
  Folder,
  FileText,
} from "lucide";
export const icons = (root = document) =>
  createIcons({
    root,
    icons: {
      Search,
      Moon,
      Sun,
      Menu,
      Play,
      Pause,
      StepForward,
      RotateCcw,
      ArrowRight,
      ArrowUpRight,
      CheckCircle: CircleCheck,
      ChartSpline,
      PenLine,
      ListChecks,
      Orbit,
      Download,
      Plus,
      ChevronRight,
      X,
      Save,
      Star,
      Trash2,
      Undo2,
      Redo2,
      Bold,
      Italic,
      Underline,
      Link,
      Table,
      Image,
      Sigma,
      Maximize,
      Settings,
      BookOpen,
      Printer,
      Share2,
      History,
      Columns2,
      Folder,
      FileText,
    },
    nameAttr: "data-i",
  });
export const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)],
  app = $("#app"),
  { page, user, catalog, plans, github, access } = JSON.parse(
    $("#context").textContent,
  ),
  dialog = $("dialog");
export const e = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const icon = (name, label, id = name, style = "icon") =>
  `<button type="button" id="${id}" class="${style}" aria-label="${e(label)}" title="${e(label)}"><i data-i="${name}"></i></button>`;
export const field = (key, label, val = "", type = "text", attr = "") =>
  `<label>${e(label)}${type === "area" ? `<textarea name="${key}" ${attr}>${e(val)}</textarea>` : `<input type="${type}" name="${key}" value="${e(val)}" ${attr}>`}</label>`;
export const options = (items, val) =>
  items
    .map((item) => {
      let [id, title] = Array.isArray(item) ? item : [item, item];
      return `<option value="${e(id)}" ${id == val ? "selected" : ""}>${e(title)}</option>`;
    })
    .join("");
export const select = (key, label, items, val) =>
  `<label>${e(label)}<select name="${key}">${options(items, val)}</select></label>`;
export const form = (id, body, label) =>
  `<form id="${id}" class="stack">${body}<button class="primary">${label}</button><span role="alert"></span></form>`;
export function modal(title, body) {
  dialog.innerHTML = `<div class="bar"><h2 id="modalTitle">${e(title)}</h2>${icon("X", "Close")}</div>${body}<div role="alert" class="warn" id="error"></div>`;
  if (!dialog.open) dialog.showModal();
  $("#X").onclick = () => dialog.close();
  icons(dialog);
  dialog.querySelector("input,textarea,select")?.focus();
}
let timer;
export function toast(t) {
  if (dialog.open) {
    $("#error").textContent = t;
    return;
  }
  $("#message").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#message").textContent = ""), 5500);
}
export function on(selector, fn, event = "click") {
  let el = typeof selector === "string" ? $(selector) : selector;
  if (!el) return;
  el.addEventListener(event, async (ev) => {
    if (event === "submit") ev.preventDefault();
    try {
      await fn(ev);
    } catch (x) {
      toast(x.message);
    }
  });
}
export function submit(selector, fn) {
  on(
    selector,
    async (ev) => {
      let f = ev.target,
        button = f.querySelector("button:not([type=button])");
      if (button) button.disabled = true;
      try {
        await fn(Object.fromEntries(new FormData(f)), f);
      } finally {
        if (button) button.disabled = false;
      }
    },
    "submit",
  );
}
export async function api(path, data = {}, blob = false) {
  // A stalled exchange must release the editor's single in-flight request.
  // Its commit status is unknown, so the next sync will poll before publishing.
  const res = await fetch("/api/" + path, {
    signal: path === "sync" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(20000) : undefined,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken":
        document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1] || "",
    },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => ({}))).error ||
        "Request failed. Reload and try again.",
    );
  return blob ? res.blob() : res.json();
}
export const files = (action, data = {}) => api("files", { action, ...data });
export function table(headers, rows) {
  return (
    '<div class="scroll" tabindex="0"><table><thead><tr>' +
    headers.map((h) => '<th scope="col">' + e(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr>" + r.map((x) => "<td>" + e(x) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
export function download(name, data, type = "text/plain") {
  let a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    data instanceof Blob ? data : new Blob([data], { type }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const csv = (name, rows) =>
  download(
    name + ".csv",
    rows
      .map((r) =>
        r
          .map(
            (x) =>
              '"' +
              (typeof x === "string" && /^\s*[=+@-]/.test(x) ? "'" : "") +
              String(x).replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n"),
    "text/csv",
  );
export const readFile = (file) =>
  new Promise((resolve, reject) => {
    if (!file || file.size > 4500000)
      return reject(Error("Choose a file under 4.5 MB."));
    let reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
export const scanLanguages = [
  ["eng", "English"],
  ["hin", "Hindi · हिन्दी"],
  ["mar", "Marathi · मराठी"],
  ["deu", "German · Deutsch"],
  ["fra", "French · Français"],
  ["spa", "Spanish · Español"],
];
export const scanField = (key) =>
  select(key, "Language for scanned PDF pages", scanLanguages, "eng");
export const scanLabel = (body) =>
  scanLanguages.find(([code]) => code === body.ocrLanguage)?.[1] || "English";
export async function convert(file, ocrLanguage = "eng") {
  return api("convert", {
    action: "import",
    ocrLanguage,
    ext: file.name.split(".").pop().toLowerCase(),
    data: (await readFile(file)).split(",")[1],
  });
}
export function transfer(body, path = "/tools/academic-report-maker/") {
  if (!write("transfer", JSON.stringify(body), true))
    throw Error("Tab storage unavailable. Download a copy or reduce the document size and try again.");
  location.assign(path);
}
export function take() {
  const b = readJSON("transfer", null, true);
  forget("transfer", true);
  return b;
}
export function login() {
  app.innerHTML =
    '<div class="panel"><h2>Sign in to continue</h2><p>Save your work and access your classes across devices.</p><a href="/account/" class="btn primary">' +
    (access === "members" ? "Sign in" : "Sign in or create account") + "</a></div>";
  write("next", location.pathname + location.hash, true);
}
// Keep notebook notes and the assignment context out of simulation links.
export function simulationPath(file) {
  const path = file.body?.path;
  const lab = typeof path === "string" && catalog.find(x =>
    x.type === "lab" && (path === x.path || path.startsWith(x.path + "?")));
  if (!lab || file.kind !== "simulation" || file.trash)
    throw Error("This experiment is unavailable.");
  if (file.body.notebook) return lab.path + "?notebook=" + encodeURIComponent(file.id);
  if (path === lab.path && Array.isArray(file.body.params))
    return path + "?v=" + encodeURIComponent(JSON.stringify(file.body.params));
  return path;
}

export function openFile(f) {
  return (
    (f.kind === "slides"
      ? "/tools/academic-presentation/"
      : f.kind === "rubric"
        ? "/tools/academic-rubric-calculator/"
        : f.kind === "references"
          ? "/tools/citation-generator/"
          : "/tools/academic-report-maker/") +
    "?file=" +
    f.id
  );
}
export const query = new URLSearchParams(location.search);
export function recentTools(add = false) {
  const key = "recent" + (user?.id || 0);
  let paths = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(saved))
      paths = saved.filter((path) => catalog.some((c) => c.path === path));
  } catch {
    /* Ignore invalid browser history. */
  }
  if (add) paths.unshift(page.path);
  const unique = [...new Set(paths)].slice(0, 6);
  if (add)
    try {
      localStorage.setItem(key, JSON.stringify(unique));
    } catch {
      /* History is optional. */
    }
  return unique;
}
function normalized(value) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
let catalogIndex;
const indexed = (x) => ({
  ...x,
  key: normalized([x.title, x.group, x.path, x.key].join(" ")),
});
function searchCatalog() {
  return (catalogIndex ??= catalog.map(indexed));
}
if ("requestIdleCallback" in window)
  window.requestIdleCallback(searchCatalog, { timeout: 2000 });
export function search() {
  if (dialog.open) return;
  modal(
    "Find tools and files",
    '<input autofocus aria-label="Search" aria-controls="results" type="search" placeholder="Search by title or subject"><div class="findSummary"><small role="status" id="findCount"></small><small>↑ ↓ Move · Enter Open</small></div><div id="results"></div>',
  );
  const input = $("dialog input"),
    results = $("#results");
  const actions = [
    {
      title: "New document",
      path: "/tools/academic-report-maker/?new=1",
      group: "Create",
    },
    { title: "My workspace", path: "/workspace/", group: "Files" },
    {
      title: "Switch theme",
      action: () => $("#theme").click(),
      group: "Appearance",
    },
  ].filter(
    (x) =>
      !x.path?.includes("?") ||
      catalog.some((c) => c.path === x.path.split("?")[0]),
  );
  const entries = [...actions.map(indexed), ...searchCatalog()];
  let count = 8;
  function refresh() {
    const terms = normalized(input.value).split(" ");
    const matches = entries.filter((x) =>
      terms.every((t) => x.key.includes(t)),
    );
    $("#findCount").textContent = matches.length
      ? matches.length === 1
        ? "1 result"
        : Math.min(count, matches.length) + " of " + matches.length + " results"
      : "No matches";
    const shown = matches.slice(0, count);
    results.innerHTML =
      shown
        .map((x, i) => {
          const body =
            "<span>" +
            e(x.title) +
            "</span><small>" +
            e(x.group || "Page") +
            "</small>";
          return x.action
            ? '<button type="button" data-pick="' +
                i +
                '">' +
                body +
                "</button>"
            : '<a href="' + e(x.path) + '">' + body + "</a>";
        })
        .join("") || "<p>Try a shorter title or a subject like Physics.</p>";
    for (const button of results.querySelectorAll("button")) {
      on(button, async () => {
        const action = shown[Number(button.dataset.pick)].action;
        await action();
        if (input.isConnected) dialog.close();
      });
    }
    if (matches.length > count) {
      const more = document.createElement("button");
      more.textContent = "Show more results";
      more.onclick = () => {
        const start = count;
        count += 16;
        refresh();
        results.children[start]?.focus();
      };
      results.append(more);
    }
  }
  input.oninput = () => {
    count = 16;
    refresh();
  };
  function navigate(ev) {
    if (ev.isComposing || ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey)
      return;
    const items = [input, ...results.querySelectorAll("a,button")];
    if (ev.key === "Enter" && ev.target === input) {
      ev.preventDefault();
      items[1]?.click();
    }
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const delta = ev.key === "ArrowDown" ? 1 : -1;
      items[
        (items.indexOf(ev.target) + delta + items.length) % items.length
      ].focus();
    }
  }
  input.onkeydown = results.onkeydown = navigate;
  refresh();
  if (user)
    files("list")
      .then((x) => {
        if (!input.isConnected || !dialog.open) return;
        const saved = x.items
          .filter((f) => !f.trash)
          .map((f) =>
            indexed({
              title: f.title,
              group: "My files",
              key: [f.tags, f.folder, f.kind].join(" "),
              ...(f.kind === "simulation"
                ? {
                    action: async () => {
                      const path = simulationPath(await files("get", { id: f.id }));
                      if (input.isConnected && dialog.open)
                        location.assign(path);
                    },
                  }
                : { path: openFile(f) }),
            }),
          );
        entries.splice(actions.length, 0, ...saved);
        // A late account response must not change the target under a keyboard user.
        if (document.activeElement === input) refresh();
        else input.addEventListener("focus", refresh, { once: true });
      })
      .catch((x) => {
        if (input.isConnected && dialog.open) toast(x.message);
      });
}
