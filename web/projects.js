import {
  $,
  e,
  on,
  files,
  api,
  toast,
  field,
  select,
  form,
  submit,
  modal,
  dialog,
  user,
  all,
} from "./ui.js";
import { localTime, instant, alertFor, includesPath } from "./agenda.js";
import { reminders } from "./progress.js";

export function organizeProjects(folders, items, schedule, refresh, render) {
  const filter = $("#filterFiles");
  const stored = "read-deadlines:" + user.id;
  let seen = new Set();
  try {
    seen = new Set(JSON.parse(localStorage.getItem(stored) || "[]"));
  } catch {}
  function openFolder(path) {
    filter.value = "Folder / " + path;
    $("#term").value = "";
    render();
    filter.focus();
  }
  const byPath = new Map(folders.map((f) => [f.path, f]));
  const active = () => byPath.get(filter.value.slice(9));
  function edit(folder, project) {
    const parent = active()?.path;
    const path = folder?.path || (parent ? parent + " / " : "");
    const title = project ? "project" : "folder";
    modal(
      (folder ? "Edit " : "New ") + title,
      form(
        "folderForm",
        field(
          "path",
          "Folder path",
          path,
          "text",
          'maxlength="250" required placeholder="Physics / Week 1"',
        ) +
          "<small>Separate levels with a slash. Changing a path moves all its nested folders and files, including Trash.</small>" +
          (project
            ? field(
                "goal",
                "Project goal",
                folder?.goal,
                "area",
                'maxlength="700"',
              ) +
              field(
                "due",
                "Deadline in your local time",
                localTime(folder?.due),
                "datetime-local",
              ) +
              select(
                "lead",
                "Remind me",
                [
                  [1, "1 hour before"],
                  [6, "6 hours before"],
                  [24, "1 day before"],
                  [48, "2 days before"],
                  [168, "1 week before"],
                ],
                folder?.lead || 24,
              ) +
              '<label><input type="checkbox" name="complete" ' +
              (folder?.complete ? "checked" : "") +
              "> Project complete</label>"
            : ""),
        folder ? "Save changes" : "Create " + title,
      ),
    );
    submit("#folderForm", async (d) => {
      const args = {
        path: d.path,
        project,
        goal: d.goal || "",
        due: instant(d.due),
        lead: Number(d.lead || 24),
        complete: !!d.complete,
      };
      if (folder)
        Object.assign(args, { id: folder.id, version: folder.version });
      const { path } = await files(
        folder ? "folder_change" : "folder_create",
        args,
      );
      dialog.close();
      await refresh(path);
      $("#filterFiles").focus();
    });
  }
  on("#newFolder", () => edit(null, false));
  on("#newProject", () => edit(null, true));
  async function share(folder, candidates) {
    const { teams } = await api("teams", { action: "list" });
    const available = teams.filter((t) =>
      ["owner", "admin", "educator"].includes(t.role),
    );
    if (!available.length) {
      modal(
        "Share files with a team",
        '<p>Create a team or join as an educator or administrator to share resources.</p><a class="btn" href="/teams/">Open teams</a>',
      );
      return;
    }
    modal(
      "Share files with a team",
      form(
        "shareFiles",
        select(
          "team",
          "Workspace",
          available.map((t) => [t.id, t.name + " · " + t.mark]),
        ) +
          "<p>Team members can copy the latest version of selected files, including speaker notes and recorded lab observations. Class links in lab notebooks stay private. The project goal, deadline and future files stay private. Moving a file does not withdraw it. Withdraw through Teams. Existing copies remain.</p>" +
          '<fieldset class="fileChoices"><legend>Choose up to 25 files</legend>' +
          candidates
            .map(
              (f, index) =>
                '<label><input type="checkbox" value="' +
                index +
                '"> ' +
                e(f.title) +
                " <small>" +
                e(f.kind + " · v" + f.revision + " · " + f.folder) +
                "</small></label>",
            )
            .join("") +
          "</fieldset>",
        "Share selected files",
      ),
    );
    submit("#shareFiles", async (d) => {
      const selection = all("#shareFiles input:checked").map((n) => {
        const { id, title, revision } = candidates[Number(n.value)];
        return { id, title, revision };
      });
      if (!selection.length || selection.length > 25)
        throw Error("Choose one to 25 files.");
      await api("teams", {
        action: "publish_selection",
        id: d.team,
        folder: folder.id,
        version: folder.version,
        selection,
      });
      dialog.close();
      toast("Selected files are available in Teams.");
    });
  }
  function foldersView() {
    const current = active();
    const panel = $("#folderDetails");
    if (!current) {
      panel.replaceChildren();
      return;
    }
    const parts = current.path.split(" / ");
    const parents = parts
      .slice(0, -1)
      .map(
        (part, i) =>
          '<button type="button" data-parent="' +
          i +
          '">' +
          e(part) +
          "</button>",
      );
    panel.innerHTML =
      '<div class="folderPath"><button id="filesRoot">All files</button>' +
      parents.join("") +
      '</div><div class="bar"><h3>' +
      e(parts.at(-1)) +
      '</h3><button id="editFolder">Edit ' +
      (current.project ? "project" : "folder") +
      "</button></div>" +
      (current.project
        ? "<p>" +
          e(current.goal) +
          "</p><small>" +
          (current.complete
            ? "Completed"
            : current.due
              ? "Due " + new Date(current.due).toLocaleString()
              : "Ongoing") +
          "</small>"
        : '<button id="makeProject">Add project details</button>') +
      (!folders.some((f) => f.path.startsWith(current.path + " / ")) &&
      !items.some((f) => f.folder === current.path)
        ? ' <button id="removeFolder">Remove empty folder</button>'
        : "");
    const choices = items.filter(
      (f) => !f.trash && includesPath(f.folder, current.path),
    );
    if (choices.length) {
      const button = document.createElement("button");
      button.id = "shareFolder";
      button.textContent = "Share selected files";
      panel.append(button);
      on(button, () => share(current, choices));
    }
    on("#filesRoot", () => {
      filter.value = "All files";
      render();
      filter.focus();
    });
    for (const b of all("[data-parent]"))
      on(b, () =>
        openFolder(parts.slice(0, Number(b.dataset.parent) + 1).join(" / ")),
      );
    on("#editFolder", () => edit(current, current.project));
    on("#makeProject", () => edit(current, true));
    on("#removeFolder", () => {
      modal(
        "Remove this empty folder?",
        form(
          "confirmFolder",
          "<p>" +
            e(current.path) +
            " and any project settings for it will be removed.</p>",
          "Remove",
        ),
      );
      submit("#confirmFolder", async () => {
        await files("folder_remove", {
          id: current.id,
          version: current.version,
        });
        dialog.close();
        await refresh(parts.slice(0, -1).join(" / "));
        $("#filterFiles").focus();
      });
    });
  }

  const dateKey = (t) => localTime(t.due).slice(0, 10);
  const alerts = () =>
    schedule
      .map((t) => ({ event: t, reason: alertFor(t) }))
      .filter((a) => a.reason);
  const token = (a) => [a.event.id, a.event.due, a.reason].join("|");
  function count() {
    const unread = alerts().filter((a) => !seen.has(token(a))).length;
    $("#openAlerts").textContent =
      "Notifications" + (unread ? " (" + unread + ")" : "");
  }
  function entry(t, label) {
    const time = new Date(t.due).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    return (
      '<div class="agendaEntry"><small>' +
      e(label) +
      " · " +
      e(time) +
      "</small>" +
      (t.project
        ? '<button data-project="' + e(t.path) + '">' + e(t.title) + "</button>"
        : '<a href="/classes/">' + e(t.title) + "</a>") +
      "</div>"
    );
  }
  function connect() {
    for (const b of all("dialog [data-project]"))
      on(b, () => {
        dialog.close();
        openFolder(b.dataset.project);
      });
  }
  function notifications() {
    const notices = alerts();
    modal(
      "Notifications",
      "<p>Deadline and feedback updates appear when you open the workspace. Read marks stay on this device.</p>" +
        (notices.some((a) => !seen.has(token(a)))
          ? '<button id="markRead">Mark all as read</button>'
          : "") +
        (notices
          .map((a) =>
            entry(
              a.event,
              (seen.has(token(a)) ? "Read · " : "New · ") + a.reason,
            ),
          )
          .join("") || "<p>You’re caught up.</p>"),
    );
    on("#markRead", () => {
      seen = new Set(notices.map(token));
      try {
        localStorage.setItem(stored, JSON.stringify([...seen].slice(-2000)));
      } catch {}
      count();
      notifications();
      $("#X").focus();
    });
    connect();
  }
  count();
  on("#openAlerts", notifications);
  const today = localTime(new Date()).slice(0, 10);
  let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  function showMonth() {
    const y = month.getFullYear(),
      m = month.getMonth(),
      first = (month.getDay() + 6) % 7,
      n = new Date(y, m + 1, 0).getDate();
    const days = new Map();
    for (const t of schedule) {
      const k = dateKey(t);
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(t);
    }
    const label = month.toLocaleString(undefined, {
      month: "long",
      year: "numeric",
    });
    let grid = "";
    for (let i = 1; i <= n; i++) {
      const key = localTime(new Date(y, m, i, 12)).slice(0, 10),
        tasks = days.get(key);
      grid +=
        '<button type="button" ' +
        (i === 1 ? 'style="grid-column:' + (first + 1) + '" ' : "") +
        (key === today ? 'aria-current="date" ' : "") +
        'data-day="' +
        key +
        '" aria-label="' +
        e(
          i +
            " " +
            label +
            ", " +
            (tasks?.length || 0) +
            (tasks?.length === 1 ? " deadline" : " deadlines"),
        ) +
        '">' +
        i +
        (tasks
          ? '<strong aria-hidden="true" data-count="' +
            (tasks.length > 9 ? "9+" : tasks.length) +
            '"></strong>'
          : "") +
        "</button>";
    }
    modal(
      "Academic calendar",
      '<div class="bar"><button id="prevMonth" aria-label="Previous month">←</button><strong role="status">' +
        e(label) +
        '</strong><button id="nextMonth" aria-label="Next month">→</button></div><div class="monthDays">' +
        ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
          .map((d) => "<small>" + d + "</small>")
          .join("") +
        grid +
        '</div><p>Times use your device time zone. Import the calendar file to request reminders from your calendar app.</p><div class="actions"><button id="monthAll">Show month</button>' +
        (schedule.length
          ? '<button id="downloadAgenda">Export calendar</button>'
          : "") +
        '</div><div id="agendaList" aria-live="polite"></div>',
    );
    const show = (key) => {
      const matches = schedule.filter((t) =>
        key
          ? dateKey(t) === key
          : dateKey(t).slice(0, 7) === localTime(month).slice(0, 7),
      );
      for (const b of all("dialog [data-day]"))
        b.setAttribute("aria-pressed", String(key === b.dataset.day));
      $("#agendaList").innerHTML =
        matches
          .map((t) =>
            entry(
              t,
              t.owner
                ? "Teaching"
                : t.project
                  ? t.complete
                    ? "Completed"
                    : "Project"
                  : t.status || "Assignment",
            ),
          )
          .join("") ||
        "<p>No deadlines " + (key ? "on this day." : "this month.") + "</p>";
      connect();
    };
    for (const b of all("dialog [data-day]")) on(b, () => show(b.dataset.day));
    for (const [id, offset] of [
      ["#prevMonth", -1],
      ["#nextMonth", 1],
    ])
      on(id, () => {
        month = new Date(y, m + offset, 1);
        showMonth();
        $(id).focus();
      });
    on("#downloadAgenda", () => reminders(schedule));
    on("#monthAll", () => show());
    show();
  }
  on("#openAgenda", () => {
    showMonth();
    $("#nextMonth").focus();
  });
  return foldersView;
}
