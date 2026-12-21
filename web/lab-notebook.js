import { $, user, e, table, csv, on, toast } from "./ui.js";

// Observation rows belong to the exact parameter set and step that produced them.
export function notebook(slug, model, assignment, restore) {
  const key = ["lab-runs", user?.id || "guest", slug, assignment || ""].join(":");
  const output = $("#recorded");
  output.insertAdjacentHTML("beforebegin", '<label>Observation note<input id="trialNote" maxlength="300" placeholder="What changed in this run?"></label>');
  const fields = model.params.map(p => p.name);
  let runs = [];
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || "[]");
    if (Array.isArray(cached) && cached.length <= 60 && cached.every(r =>
      Array.isArray(r.params) && r.params.length === fields.length &&
      r.params.every((v,i) => typeof v === typeof model.params[i].val) &&
      Array.isArray(r.labels) && Array.isArray(r.rows) && r.rows.every(Array.isArray) &&
      Number.isInteger(r.index) && typeof r.note === "string" && typeof r.stats === "string"
    )) runs = cached;
  } catch {}
  const inputs = run => run.params.map((v,i) => model.params[i].choices?.[v] ?? v);
  function columns() {
    const keys = [...new Set(runs.flatMap(r => r.labels))];
    const headings = ["Run", ...fields, "Step", "Operation", ...keys, "Summary", "Note"];
    return [headings, ...runs.flatMap((r,i) => r.rows.map(row => [
      i + 1, ...inputs(r), r.index + 1, r.operation,
      ...keys.map(label => row[r.labels.indexOf(label)] ?? ""), r.stats, r.note,
    ]))];
  }
  function summary() {
    return runs.map((r,i) => [
      i+1, fields.map((field,k) => field + " = " + inputs(r)[k]).join(", "),
      (r.index + 1) + (r.operation ? " · " + r.operation : ""),
      r.stats || "See values below", r.note,
    ]);
  }
  function persist() {
    try {
      if (!runs.length) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(runs));
      return true;
    } catch { return false; }
  }
  function render(saved = true) {
    $("#record").textContent = runs.length ? "Record current step (" + runs.length + ")" : "Record current step";
    if (!runs.length) { output.replaceChildren(); return; }
    const [heads, ...rows] = columns();
    const options = runs.map((r,i) =>
      '<option value="' + i + '">Run ' + (i+1) + ' · step ' + (r.index+1) + '</option>').join("");
    output.innerHTML = '<div class="stack notebook"><div class="bar"><strong>Simulated observations</strong>' +
      '<button id="downloadTrials">Export runs CSV</button></div>' +
      '<small role="status">' + (saved ? "Kept in this tab when inputs change. Export before closing." :
        "Browser storage is full. Export the current records before leaving.") + '</small>' +
      table(heads, rows) +
      '<div class="actions"><select aria-label="Recorded run" id="trialChoice">' + options +
      '</select><button id="replayTrial">Restore inputs</button><button id="removeTrial">Remove run</button></div></div>';
    const choice = $("#trialChoice");
    choice.selectedIndex = runs.length - 1;
    on("#downloadTrials", () => csv(slug + "-runs", [["Simulated data", model.title], [model.formula], ...columns()]));
    on("#replayTrial", () => {
      const run = runs[choice.selectedIndex];
      restore(run.params, run.index);
      toast("Restored inputs for run " + (choice.selectedIndex + 1) + ".");
    });
    on("#removeTrial", () => {
      const i = choice.selectedIndex;
      if (!confirm("Remove run " + (i+1) + " from your observations?")) return;
      runs.splice(i,1);
      render(persist());
    });
  }
  render();
  return {
    record(data, frame, params, index) {
      if (runs.length >= 60) throw Error("Export your observations and remove a run before adding another.");
      const rows = data.frames ? frame.rows : [frame.rows[index]];
      const run = {
        params: [...params], index, labels: [...data.labels], rows,
        operation: frame.label || "",
        stats: Object.entries(data.stats || {}).map(([k,v]) => k + " " + v).join(" · "),
        note: $("#trialNote").value.trim(),
      };
      if (JSON.stringify([...runs,run]).length > 500000) throw Error("Export these observations before recording more.");
      runs.push(run);
      $("#trialNote").value = "";
      render(persist());
    },
    observations(params) {
      return runs.filter(r => r.params.every((v,i) => v === params[i])).flatMap(r => r.rows);
    },
    report() {
      if (!runs.length) return "";
      // Keep report tables narrow for PDF and Word. The CSV keeps all raw columns.
      return '<p><strong>Simulated trials · ' + e(model.title) + '</strong></p>' +
        table(["Run","Inputs","Step","Result","Note"],summary()) +
        '<p>Recorded values</p>' + table(["Run","Observed values"], runs.flatMap((r,i) =>
          r.rows.map(row => [i+1, r.labels.map((label,k) => label + " = " + row[k]).join(" · ")])));
    },
  };
}
