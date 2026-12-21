import {
  $,
  api,
  e,
  dialog,
  field,
  form,
  on,
  submit,
  table,
  toast,
  openFile,
} from "./ui.js";
import { achievement } from "./bands.js";

const send = (action, id, body = {}) => api("classes", { action, id, ...body });
const stamp = (date) => new Date(date).toLocaleString();

function feedbackTable(rubric, submission, notes) {
  return (
    table(
      ["Criterion", "Mark", "Level", "Feedback"],
      rubric.map((r, i) => [
        r.label,
        (submission.scores[i] ?? "Pending") + " / " + r.max,
        achievement(r, submission.scores[i]) || "—",
        notes[i] || "—",
      ]),
    ) +
    (submission.feedback
      ? '<p class="feedbackText">' + e(submission.feedback) + "</p>"
      : "")
  );
}

// Work with visible, normalized text only. Match paragraphs in order, without
// a document-sized edit matrix. Preserve the original snapshots for inspection.
function paragraphs(html, clean) {
  const tpl = document.createElement("template");
  tpl.innerHTML = clean(html);
  const root = tpl.content;
  root
    .querySelectorAll("[data-latex]")
    .forEach((el) => (el.textContent = el.dataset.latex));
  root
    .querySelectorAll("img")
    .forEach((el) => el.replaceWith(" [Image: " + el.alt + "] "));
  root
    .querySelectorAll("p,li,td,th,h1,h2,h3,h4,h5,h6,br,div,pre,blockquote")
    .forEach((el) => el.after("\n"));
  return root.textContent
    .split(/\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function comparison(before, after) {
  let i = 0,
    j = 0;
  const changes = [];
  while (i < before.length || j < after.length) {
    if (before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    const at = i,
      to = j;
    let advance = 24,
      next = 24;
    // Prefer a nearby common paragraph if text was inserted or removed.
    for (let x = 0; x < 24 && i + x < before.length; x++) {
      for (
        let y = 0;
        y < 24 && j + y < after.length && x + y < advance + next;
        y++
      ) {
        if (before[i + x] === after[j + y]) {
          advance = x;
          next = y;
          break;
        }
      }
    }
    i = Math.min(before.length, i + advance);
    j = Math.min(after.length, j + next);
    const a = before.slice(at, i).join("\n"),
      b = after.slice(to, j).join("\n");
    let start = 0,
      end = 0;
    while (start < Math.min(a.length, b.length) && a[start] === b[start])
      start++;
    while (
      end < Math.min(a.length, b.length) - start &&
      a.at(-1 - end) === b.at(-1 - end)
    )
      end++;
    const side = (text, tag) =>
      !text
        ? "<small>—</small>"
        : e(text.slice(0, start)) +
          "<" +
          tag +
          ">" +
          e(text.slice(start, text.length - end)) +
          "</" +
          tag +
          ">" +
          e(text.slice(text.length - end));
    changes.push(
      '<div class="attemptPair"><div>' +
        side(a, "del") +
        "</div><div>" +
        side(b, "ins") +
        "</div></div>",
    );
  }
  return changes.join("") || "<p>No text changes detected.</p>";
}

export function reviewPanel(task, data, teacher) {
  const { submission: s, latest, enrolled, draft, notes } = data;
  const earlier = task.submissions.some(
    (row) => row.uid === s.uid && row.attempt === s.attempt - 1,
  );
  let html = earlier
    ? '<details id="attemptChanges"><summary>Compare attempts ' +
      (s.attempt - 1) +
      " and " +
      s.attempt +
      '</summary><div class="attempts" role="status">Loading previous attempt…</div></details>'
    : "";
  if (!teacher || !latest || !enrolled) {
    html += feedbackTable(task.rubric, s, notes);
    if (!teacher && latest && enrolled && s.status === "revision") {
      html +=
        '<button id="reviseCopy" class="primary">Revise a private copy</button>' +
        '<p class="hint">Your previous submission and any newer work in your original file will stay unchanged.</p>';
    }
    if (teacher && draft) {
      html +=
        "<details><summary>Private draft from this attempt</summary>" +
        feedbackTable(task.rubric, draft, draft.notes) +
        "</details>";
    }
    return html;
  }
  const values = draft || { ...s, notes, revision: s.status === "revision" };
  const redraw =
    s.status !== "submitted"
      ? "<details><summary>Feedback currently visible to the student</summary>" +
        feedbackTable(task.rubric, s, notes) +
        "</details>"
      : "";
  return (
    html +
    redraw +
    form(
      "grade",
      '<div class="bar"><h3>Rubric feedback</h3><output id="gradeTotal"></output></div>' +
        task.rubric
          .map(
            (x, i) =>
              '<div class="markCriterion">' +
              field(
                "score" + i,
                x.label + " / " + x.max,
                values.scores[i] ?? "",
                "number",
                'required min="0" step="' +
                  (x.bands ? "1" : ".01") +
                  '" max="' +
                  x.max +
                  '"',
              ) +
              "<small>" +
              e(x.levels) +
              '</small><output id="gradeLevel' +
              i +
              '"></output>' +
              field(
                "note" + i,
                "Comment on " + x.label,
                values.notes[i] || "",
                "area",
                'rows="2" maxlength="1000" placeholder="Optional next step or evidence"',
              ) +
              "</div>",
          )
          .join("") +
        field(
          "feedback",
          "Overall feedback",
          values.feedback,
          "area",
          'required maxlength="6000"',
        ) +
        '<label><input name="revision" type="checkbox" ' +
        (values.revision ? "checked" : "") +
        '> Request a revision</label><small role="status" id="gradeSaved"></small>',
      "Return feedback",
    ) +
    '<div class="actions"><button id="saveReview">Save private draft</button>' +
    '<button id="discardReview" ' +
    (draft ? "" : "hidden") +
    ">Discard private draft</button></div>"
  );
}

export function bindReview(task, data, clean, reload, onDraft) {
  const { submission: s } = data;
  const previous = task.submissions.find(
    (row) => row.uid === s.uid && row.attempt === s.attempt - 1,
  );
  const changes = $("#attemptChanges");
  if (changes && previous) {
    let pending = false;
    on(
      changes,
      async () => {
        if (pending || !changes.open) return;
        pending = true;
        const target = changes.querySelector(".attempts");
        try {
          const before = await send("review", previous.id);
          if (!target.isConnected) return;
          target.innerHTML =
            "<h4>Previous feedback</h4>" +
            feedbackTable(task.rubric, before.submission, before.notes) +
            '<p class="hint">Text changes only. Check graphics, sources and layout separately.</p>' +
            '<div class="attemptPair"><strong>Previous</strong><strong>Current</strong></div>' +
            comparison(
              paragraphs(before.body.html, clean),
              paragraphs(data.body.html, clean),
            );
        } catch (err) {
          pending = false;
          target.textContent = err.message + " Close and reopen to retry.";
        }
      },
      "toggle",
    );
  }
  on("#reviseCopy", async (ev) => {
    const button = ev.currentTarget;
    button.disabled = true;
    try {
      const file = await send("revise", s.id);
      location.assign(
        openFile(file) + "&assignment=" + encodeURIComponent(task.id),
      );
    } finally {
      button.disabled = false;
    }
  });
  const f = $("#grade");
  if (!f) return;
  const status = $("#gradeSaved"),
    discard = $("#discardReview"),
    total = $("#gradeTotal");
  const read = () => ({
    scores: task.rubric.map((_, i) =>
      f.elements["score" + i].value === ""
        ? null
        : f.elements["score" + i].valueAsNumber,
    ),
    feedback: f.elements.feedback.value,
    notes: task.rubric.map((_, i) => f.elements["note" + i].value),
    revision: f.elements.revision.checked,
  });
  const sum = (ns) => Number(ns.reduce((a, b) => a + (b || 0), 0).toFixed(3));
  const possible = sum(task.rubric.map((r) => r.max));
  function update() {
    const { scores } = read();
    total.textContent =
      sum(scores) +
      " / " +
      possible +
      " · " +
      scores.filter((x) => x != null).length +
      " of " +
      scores.length +
      " marked";
    task.rubric.forEach((r, i) => {
      f.querySelector("#gradeLevel" + i).textContent = achievement(
        r,
        scores[i] ?? undefined,
      );
    });
  }
  update();
  let version = data.version,
    timer,
    busy = Promise.resolve(),
    finalizing = false;
  let saved = JSON.stringify(read());
  status.textContent = data.saved
    ? "Private draft restored · " + stamp(data.saved)
    : "Drafts save privately. Only returned feedback is shared.";
  const protect = (ev) => {
    if (JSON.stringify(read()) !== saved) {
      ev.preventDefault();
      ev.returnValue = true;
    }
  };
  window.addEventListener("beforeunload", protect);
  function flush() {
    clearTimeout(timer);
    // Queue writes. Acknowledging an older edit must not clear newer changes.
    busy = busy
      .catch(() => {})
      .then(async () => {
        const value = read(),
          snapshot = JSON.stringify(value);
        if (snapshot === saved) return;
        if (
          value.scores.some(
            (x, i) => x !== null && !f.elements["score" + i].validity.valid,
          )
        )
          throw Error("Check marks before saving this draft.");
        status.textContent = "Saving privately…";
        const response = await send("save_review", s.id, { ...value, version });
        version = response.version;
        saved = snapshot;
        discard.hidden = false;
        const badge = document.querySelector('[data-draft-for="' + s.id + '"]');
        if (badge) badge.hidden = false;
        onDraft();
        status.textContent =
          JSON.stringify(read()) === saved
            ? "Private draft saved · " + stamp(response.saved)
            : "Unsaved edits";
      });
    return busy;
  }
  const failure = (err) => {
    status.textContent = "Draft not saved. " + err.message;
    if (!dialog.open || !f.isConnected) toast(status.textContent);
  };
  on(
    f,
    () => {
      update();
      clearTimeout(timer);
      status.textContent = "Unsaved edits";
      timer = setTimeout(() => flush().catch(failure), 800);
    },
    "input",
  );
  on("#saveReview", () => flush().catch(failure));
  async function finish(action) {
    if (finalizing) return;
    finalizing = true;
    clearTimeout(timer);
    const value = read();
    const controls = [...f.elements, discard, $("#saveReview"), $("#X")].filter(
      (el) => el && "disabled" in el,
    );
    controls.forEach((el) => (el.disabled = true));
    try {
      await busy.catch(() => {});
      const result = await send(action, s.id, { ...value, version });
      if (result) saved = JSON.stringify(value);
      dialog.close();
      await reload();
    } catch (err) {
      finalizing = false;
      controls.forEach((el) => (el.disabled = false));
      status.textContent = err.message;
      throw err;
    }
  }
  submit("#grade", () => finish("grade"));
  on(discard, () => {
    if (
      confirm(
        "Discard your private draft? Returned feedback will stay unchanged.",
      )
    )
      return finish("discard_review");
  });
  const close = async () => {
    if (finalizing) return;
    try {
      await flush();
      if (f.isConnected && JSON.stringify(read()) === saved) dialog.close();
    } catch (err) {
      failure(err);
      if (confirm("Draft could not be saved. Close and lose unsaved edits?"))
        dialog.close();
    }
  };
  const cancel = (ev) => {
    ev.preventDefault();
    close();
  };
  $("#X").onclick = close;
  dialog.addEventListener("cancel", cancel);
  dialog.addEventListener(
    "close",
    () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", protect);
      dialog.removeEventListener("cancel", cancel);
    },
    { once: true },
  );
}
