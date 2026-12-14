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
export const icons = () =>
  createIcons({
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
  { page, user, catalog, plans, github } = JSON.parse(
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
  icons();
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
  const res = await fetch("/api/" + path, {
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
export async function convert(file) {
  return api("convert", {
    action: "import",
    ext: file.name.split(".").pop().toLowerCase(),
    data: (await readFile(file)).split(",")[1],
  });
}
export function transfer(body, path = "/tools/academic-report-maker/") {
  sessionStorage.setItem("transfer", JSON.stringify(body));
  location.assign(path);
}
export function take() {
  let b = JSON.parse(sessionStorage.getItem("transfer") || "null");
  sessionStorage.removeItem("transfer");
  return b;
}
export function login() {
  app.innerHTML =
    '<div class="panel"><h2>Sign in to continue</h2><p>Save your work and access your classes across devices.</p><a href="/account/" class="btn primary">Sign in or create account</a></div>';
  sessionStorage.next = location.pathname + location.hash;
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
export function search() {
  modal(
    "Find tools and files",
    '<input aria-label="Search" type="search" placeholder="Try “motion” or “report”"><div id="results"></div>',
  );
  let input = $("dialog input"),
    entries = [{ path: "/workspace/", title: "My workspace" }, ...catalog];
  function refresh() {
    $("#results").innerHTML =
      entries
        .filter((x) =>
          x.title.toLowerCase().includes(input.value.toLowerCase()),
        )
        .slice(0, 16)
        .map(
          (x) =>
            '<a class="listlink" href="' +
            e(x.path) +
            '">' +
            e(x.title) +
            "</a>",
        )
        .join("") || "No matches";
  }
  input.oninput = refresh;
  refresh();
  if (user)
    files("list")
      .then((x) => {
        if (!input.isConnected) return;
        entries.unshift(
          ...x.items
            .filter((f) => !f.trash && f.kind !== "simulation")
            .map((f) => ({ path: openFile(f), title: f.title })),
        );
        refresh();
      })
      .catch((x) => toast(x.message));
}
