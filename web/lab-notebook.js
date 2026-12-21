import {
  $,
  user,
  e,
  table,
  csv,
  on,
  toast,
  files,
  simulationPath,
} from "./ui.js";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validStep = (n) => Number.isSafeInteger(n) && n >= 0;
const cell = (v) =>
  typeof v === "string" ||
  Number.isFinite(v) ||
  v == null ||
  typeof v === "boolean";
function validInputs(values, model) {
  model.upgradeInputs?.(values);
  return Array.isArray(values) &&
    values.length === model.params.length &&
    values.every(
      (v, i) =>
        typeof v === typeof model.params[i].val &&
        (typeof v === "string" ? v.length <= 350 : Number.isFinite(v)),
    );
}

function validRuns(list, model) {
  if (
    !Array.isArray(list) ||
    list.length > 60 ||
    JSON.stringify(list).length > 500000
  )
    return false;
  const labels = new Set();
  let rows = 0;
  for (const r of list) {
    if (
      !r ||
      !validInputs(r.params, model) ||
      !validStep(r.index) ||
      typeof r.note !== "string" ||
      r.note.length > 300 ||
      typeof r.stats !== "string" ||
      !cell(r.operation) ||
      !Array.isArray(r.labels) ||
      !r.labels.every(cell) ||
      !Array.isArray(r.rows) ||
      !r.rows.every((row) => Array.isArray(row) && row.every(cell))
    )
      return false;
    rows += r.rows.length;
    r.labels.forEach((label) => labels.add(label));
  }
  return rows * (labels.size + model.params.length + 5) <= 60000;
}

export async function loadNotebook(id, model) {
  if (!user) throw Error("Sign in to the account that saved this notebook.");
  if (!uuid.test(id)) throw Error("Check the notebook link.");
  const file = await files("get", { id });
  const book = file.body?.notebook;
  if (
    file.access !== "owner" ||
    !book ||
    book.version !== 1 ||
    simulationPath(file) !== location.pathname + "?notebook=" + id ||
    !(
      book.assignment === "" ||
      (typeof book.assignment === "string" && uuid.test(book.assignment))
    ) ||
    !validInputs(book.params, model) ||
    !validStep(book.index) ||
    !validRuns(book.runs, model)
  )
    throw Error(
      "This notebook is unavailable or uses different inputs. Open it from My files.",
    );
  return file;
}

// Observation rows belong to the exact parameter set and step that produced them.
export function notebook(slug, model, assignment, restore, file, currentStep) {
  const baseKey = [
    "lab-runs",
    user?.id || "guest",
    slug,
    assignment || "",
  ].join(":");
  const key = () =>
    file ? baseKey + ":" + file.id + ":" + file.revision : baseKey;
  const output = $("#recorded");
  output.insertAdjacentHTML(
    "beforebegin",
    '<label>Observation note<input id="trialNote" maxlength="300" placeholder="What changed in this run?"></label>',
  );
  const fields = model.params.map((p) => p.name);
  let runs = file?.body.notebook.runs.slice() || [];
  let dirty = false;
  let savedStep = file?.body.notebook;
  let stepChanged = false;
  function showStep(params, index) {
    if (!savedStep) return;
    const changed =
      index !== savedStep.index ||
      params.some((v, i) => v !== savedStep.params[i]);
    if (changed !== stepChanged) {
      stepChanged = changed;
      updateStatus();
    }
  }
  try {
    const cached = JSON.parse(sessionStorage.getItem(key()) || "null");
    if (validRuns(cached, model)) {
      runs = cached;
      dirty = true;
    }
  } catch {}
  if (user) {
    output.insertAdjacentHTML(
      "beforebegin",
      '<div class="stack" id="notebookTools"><label>Notebook title<input maxlength="200" id="bookTitle"></label>' +
        '<div class="actions"><button id="saveBook">Save notebook</button><button id="copyBook">Save a copy</button></div>' +
        '<small role="status" id="bookStatus"></small></div>',
    );
    $("#bookTitle").value =
      file?.title || (model.title + " · Lab notebook").slice(0, 200);
    on("#saveBook", () => save(false));
    on("#copyBook", () => save(true));
    on(
      "#bookTitle",
      () => {
        dirty = true;
        updateStatus();
      },
      "input",
    );
  }
  function updateStatus() {
    if (!user) return;
    $("#notebookTools").hidden = !file && !runs.length;
    $("#copyBook").hidden = !file;
    $("#saveBook").textContent = file ? "Save changes" : "Save notebook";
    $("#bookStatus").textContent =
      dirty || stepChanged
        ? "Unsaved changes in this tab. Save to keep runs, notes and the current step in My files."
        : "Saved to My files. Save again after recording more runs or changing the current step.";
  }
  async function save(copy) {
    const title = $("#bookTitle").value.trim();
    if (!title) throw Error("Enter a notebook title.");
    if ($("#trialNote").value.trim())
      throw Error(
        "Record the pending observation note or clear it before saving.",
      );
    if (!file && !runs.length)
      throw Error("Record a step before saving a notebook.");
    const step = currentStep();
    const body = {
      path:
        location.pathname +
        "?v=" +
        encodeURIComponent(JSON.stringify(step.params)),
      notebook: { version: 1, assignment, ...step, runs: runs.slice() },
    };
    const oldKey = key();
    const buttons = [$("#saveBook"), $("#copyBook")];
    buttons.forEach((button) => (button.disabled = true));
    try {
      const saved =
        file && !copy
          ? await files("save", {
              id: file.id,
              revision: file.revision,
              title,
              body,
            })
          : await files("create", { kind: "simulation", title, body });
      file = saved;
      savedStep = step;
      stepChanged = false;
      dirty =
        title !== $("#bookTitle").value.trim() ||
        runs.length !== body.notebook.runs.length ||
        runs.some((r, i) => r !== body.notebook.runs[i]);
      try {
        sessionStorage.removeItem(oldKey);
      } catch {}
      const retained = !dirty || persist();
      history.replaceState(null, "", simulationPath({ ...saved, body }));
      render(retained);
      toast(copy ? "Notebook copy saved." : "Notebook saved.");
    } finally {
      buttons.forEach((button) => (button.disabled = false));
    }
  }
  const inputs = (run) =>
    run.params.map((v, i) => model.params[i].choices?.[v] ?? v);
  function columns() {
    const keys = [...new Set(runs.flatMap((r) => r.labels))];
    const headings = [
      "Run",
      ...fields,
      "Step",
      "Operation",
      ...keys,
      "Summary",
      "Note",
    ];
    return [
      headings,
      ...runs.flatMap((r, i) =>
        r.rows.map((row) => [
          i + 1,
          ...inputs(r),
          r.index + 1,
          r.operation,
          ...keys.map((label) => row[r.labels.indexOf(label)] ?? ""),
          r.stats,
          r.note,
        ]),
      ),
    ];
  }
  function summary() {
    return runs.map((r, i) => [
      i + 1,
      fields.map((field, k) => field + " = " + inputs(r)[k]).join(", "),
      r.index + 1 + (r.operation ? " · " + r.operation : ""),
      r.stats || "See values below",
      r.note,
    ]);
  }
  function persist() {
    try {
      dirty = true;
      if (!file && !runs.length) sessionStorage.removeItem(key());
      else sessionStorage.setItem(key(), JSON.stringify(runs));
      return true;
    } catch {
      return false;
    }
  }
  function render(saved = true, selected = runs.length - 1) {
    updateStatus();
    $("#record").textContent = runs.length
      ? "Record current step (" + runs.length + ")"
      : "Record current step";
    if (!runs.length) {
      output.replaceChildren();
      return;
    }
    const [heads, ...rows] = columns();
    const options = runs
      .map(
        (r, i) =>
          '<option value="' +
          i +
          '">Run ' +
          (i + 1) +
          " · step " +
          (r.index + 1) +
          "</option>",
      )
      .join("");
    output.innerHTML =
      '<div class="stack notebook"><div class="bar"><strong>Simulated observations</strong>' +
      '<button id="downloadTrials">Export runs CSV</button></div>' +
      (saved && user
        ? ""
        : '<small role="status">' +
          (saved
            ? "Kept in this tab when inputs change. Export before closing."
            : "Browser storage is full. Save or export the current records before leaving.") +
          "</small>") +
      table(heads, rows) +
      '<div class="actions"><select aria-label="Recorded run" id="trialChoice">' +
      options +
      '</select><button id="replayTrial">Restore inputs</button><button id="removeTrial">Remove run</button></div>' +
      "<details><summary>Edit selected observation note</summary>" +
      '<label>Note for this run<input id="editTrialNote" maxlength="300"></label>' +
      '<button id="updateTrialNote">Apply note</button></details></div>';
    const choice = $("#trialChoice");
    choice.selectedIndex = Math.min(selected, runs.length - 1);
    const editNote = $("#editTrialNote");
    editNote.value = runs[choice.selectedIndex].note;
    on(
      choice,
      () => {
        editNote.value = runs[choice.selectedIndex].note;
      },
      "change",
    );
    on("#updateTrialNote", () => {
      const i = choice.selectedIndex;
      const updated = runs.slice();
      updated[i] = { ...runs[i], note: editNote.value.trim() };
      if (!validRuns(updated, model))
        throw Error("Shorten the note or export some runs first.");
      runs = updated;
      render(persist(), i);
      $("#trialChoice").focus();
      toast("Note applied to run " + (i + 1) + ".");
    });
    on("#downloadTrials", () =>
      csv(slug + "-runs", [
        ["Simulated data", model.title],
        [model.formula],
        ...columns(),
      ]),
    );
    on("#replayTrial", () => {
      const run = runs[choice.selectedIndex];
      restore(run.params, run.index);
      toast("Restored inputs for run " + (choice.selectedIndex + 1) + ".");
    });
    on("#removeTrial", () => {
      const i = choice.selectedIndex;
      if (!confirm("Remove run " + (i + 1) + " from your observations?"))
        return;
      runs.splice(i, 1);
      render(persist(), i);
    });
  }
  render();
  return {
    showStep,
    record(data, frame, params, index) {
      if (runs.length >= 60)
        throw Error(
          "Export your observations and remove a run before adding another.",
        );
      const rows = data.frames ? frame.rows : [frame.rows[index]];
      const run = {
        params: [...params],
        index,
        labels: [...data.labels],
        rows,
        operation: frame.label || "",
        stats: Object.entries(data.stats || {})
          .map(([k, v]) => k + " " + v)
          .join(" · "),
        note: $("#trialNote").value.trim(),
      };
      if (!validRuns([...runs, run], model))
        throw Error("Export these observations before recording more.");
      runs.push(run);
      $("#trialNote").value = "";
      render(persist());
    },
    observations(params) {
      return runs
        .filter((r) => r.params.every((v, i) => v === params[i]))
        .flatMap((r) => r.rows);
    },
    report() {
      if (!runs.length) return "";
      // Keep report tables narrow for PDF and Word. The CSV keeps all raw columns.
      return (
        "<p><strong>Simulated trials · " +
        e(model.title) +
        "</strong></p>" +
        table(["Run", "Inputs", "Step", "Result", "Note"], summary()) +
        "<p>Recorded values</p>" +
        table(
          ["Run", "Observed values"],
          runs.flatMap((r, i) =>
            r.rows.map((row) => [
              i + 1,
              r.labels.map((label, k) => label + " = " + row[k]).join(" · "),
            ]),
          ),
        )
      );
    },
  };
}
