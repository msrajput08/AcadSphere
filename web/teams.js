import {
  api,
  app,
  field,
  select,
  form,
  submit,
  e,
  on,
  all,
  modal,
  dialog,
  toast,
  files,
  table,
  csv,
} from "./ui.js";
const call = (action, data = {}) => api("teams", { action, ...data });
const identity = (t = {}) =>
  field(
    "name",
    "Team or institution name",
    t.name,
    "text",
    'required maxlength="140"',
  ) + field("mark", "Short name", t.mark, "text", 'required maxlength="12"');
export async function start() {
  const { teams } = await call("list");
  app.innerHTML =
    '<div class="split"><section class="panel stack"><h2>Your teams</h2>' +
    (teams
      .map(
        (t) =>
          '<button data-team="' +
          t.id +
          '">' +
          e(t.mark) +
          " · " +
          e(t.name) +
          " · " +
          e(t.role) +
          "</button>",
      )
      .join("") ||
      "<p>Create a team or join with a one-use code from an administrator.</p>") +
    form(
      "joinTeam",
      field("code", "Invitation code", "", "text", "required"),
      "Join team",
    ) +
    '</section><section class="panel stack"><h2>New workspace</h2><p>Keep shared learning materials separate from personal files. Only linked classes contribute to team analytics.</p>' +
    form("newTeam", identity(), "Create team") +
    "</section></div>";
  for (const [key, action] of [
    ["joinTeam", "accept"],
    ["newTeam", "create"],
  ])
    submit("#" + key, async (d) => detail((await call(action, d)).id));
  all("[data-team]").forEach((b) => on(b, () => detail(b.dataset.team)));
}

function compactTotals(headings, rows) {
  return (
    '<div class="compactTotals">' +
    rows
      .map(
        ([name, ...values]) =>
          "<h4>" +
          e(name) +
          "</h4><dl>" +
          values
            .map(
              (value, i) =>
                "<dt>" + e(headings[i + 1]) + "</dt><dd>" + e(value) + "</dd>",
            )
            .join("") +
          "</dl>",
      )
      .join("") +
    "</div>"
  );
}
function departmentReport(t, manage, own) {
  if (!manage && !t.departments.length) return "";
  const stats = t.departments.map((g) => {
    const classes = t.classes.filter((c) => c.department === g.id);
    return [
      g.name,
      ...(manage ? [t.roster.filter((s) => s.department === g.id).length] : []),
      classes.length,
      ...["received", "expected", "graded"].map((k) =>
        classes.reduce((n, c) => n + c[k], 0),
      ),
    ];
  });
  const columns = [
    "Department",
    ...(manage ? ["Members"] : []),
    "Classes",
    "Received",
    "Expected",
    "Graded",
  ];
  return (
    '<section class="panel stack gap" id="departments"><div class="bar"><h2>Academic departments</h2>' +
    (manage ? '<button id="addDepartment">New department</button>' : "") +
    "</div>" +
    (stats.length
      ? "<p>Totals include linked classes assigned to each department. Each assignment counts the latest attempt per enrolled student.</p>" +
        '<div class="byTask">' +
        table(columns, stats) +
        compactTotals(columns, stats) +
        "</div>" +
        '<div class="actions"><button id="departmentExport">Export department totals</button>' +
        (manage
          ? [
              ...(t.roster.some(
                (s) => own || ["student", "educator"].includes(s.role),
              )
                ? ['<button id="departmentRoster">Assign members</button>']
                : []),
              ...(t.classes.length
                ? ['<button id="departmentClasses">Assign classes</button>']
                : []),
              '<button id="departmentEdit">Manage departments</button>',
            ].join("")
          : "") +
        "</div>"
      : "<p>Group members and linked classes to compare submission totals. Department assignment does not grant access to student work.</p>") +
    "</section>"
  );
}
function departmentControls(t, manage, own, refresh) {
  const rows = t.departments.map((g) => [g.id, g.name]);
  const nameInput = (value = "") =>
    field("name", "Department name", value, "text", 'required maxlength="100"');
  on("#departmentExport", () =>
    csv(
      "department-totals",
      Array.from(document.querySelectorAll("#departments tr"), (r) =>
        Array.from(r.cells, (c) => c.textContent),
      ),
    ),
  );
  if (!manage) return;
  on("#addDepartment", () => {
    modal(
      "New department",
      form("newDepartment", nameInput(), "Create department"),
    );
    submit("#newDepartment", (d) => refresh("department_create", d));
  });
  on("#departmentEdit", () => {
    modal(
      "Manage departments",
      '<div class="stack">' +
        t.departments
          .map(
            (g) =>
              '<div class="bar item"><span>' +
              e(g.name) +
              '</span><button data-dept="' +
              g.id +
              '">Edit</button></div>',
          )
          .join("") +
        "</div>",
    );
    all("[data-dept]").forEach((b) =>
      on(b, () => {
        const department = b.dataset.dept,
          g = t.departments.find((x) => x.id === department);
        const busy = [...t.roster, ...t.classes].some(
          (x) => x.department === department,
        );
        modal(
          "Edit department",
          form("renameDepartment", nameInput(g.name), "Save name") +
            (own
              ? busy
                ? "<p>Reassign members and classes before deleting this department.</p>"
                : '<details><summary>Remove empty department</summary><button id="deleteDepartment">Confirm deletion</button></details>'
              : ""),
        );
        submit("#renameDepartment", (d) =>
          refresh("department_rename", { department, ...d }),
        );
        on("#deleteDepartment", () =>
          refresh("department_delete", { department }),
        );
      }),
    );
  });
  for (const [label, action, items] of [
    [
      "members",
      "roster",
      t.roster.filter((s) => own || ["educator", "student"].includes(s.role)),
    ],
    ["classes", "classes", t.classes],
  ]) {
    on(
      action === "classes" ? "#departmentClasses" : "#departmentRoster",
      () => {
        modal(
          "Assign " + label,
          form(
            "assignDepartment",
            select("department", "Move to", [...rows, ["", "Unassigned"]]) +
              '<fieldset class="stack"><legend>Choose up to 100 ' +
              label +
              "</legend>" +
              items
                .map(
                  (x) =>
                    '<label class="bar"><span>' +
                    e(x.name) +
                    " · " +
                    e(x.role || x.subject) +
                    " · " +
                    e(
                      t.departments.find((g) => g.id === x.department)?.name ||
                        "Unassigned",
                    ) +
                    '</span><input type="checkbox" name="item" value="' +
                    x.id +
                    '"></label>',
                )
                .join("") +
              "</fieldset>",
            "Save assignment",
          ),
        );
        submit("#assignDepartment", (d, f) =>
          refresh("department_" + action, {
            department: d.department || null,
            items: new FormData(f).getAll("item"),
          }),
        );
      },
    );
  }
}
async function detail(id) {
  const t = await call("detail", { id }),
    manage = t.roster.length > 0,
    own = t.role === "owner",
    teach = ["owner", "admin", "educator"].includes(t.role);
  let roles = [...(own ? ["admin", "analyst"] : []), "educator", "student"];
  const items = teach
    ? (await files("list")).items.filter((f) => !f.trash)
    : [];
  const courses = teach
    ? (await api("classes", { action: "list" })).items.filter((c) => c.owner)
    : [];
  const unit = (x) =>
    t.departments.find((g) => g.id === x.department)?.name || "Unassigned";
  const collections = t.resources
    .map(
      (r) =>
        '<div class="bar item"><span>' +
        e(r.title) +
        " · " +
        e(r.kind) +
        '</span><div class="actions"><button data-copy="' +
        r.id +
        '">Save a copy</button>' +
        (r.manage
          ? '<button data-withdraw="' + r.id + '">Withdraw</button>'
          : "") +
        "</div></div>",
    )
    .join("");
  const headings = [
    "Assignment",
    "Received",
    "Outstanding",
    "Late",
    "Revisions requested",
    "Graded",
    "Mean (%)",
  ];
  const rows = (c) =>
    c.assignments.map((a) => [
      a.title,
      a.received,
      a.outstanding,
      a.late,
      a.revising,
      a.graded,
      a.mean ?? "Pending",
    ]);
  app.innerHTML =
    '<div class="panel bar"><div><small>' +
    e(t.mark) +
    " · " +
    e(t.role) +
    "</small><h2>" +
    e(t.name) +
    "</h2>" +
    t.count +
    " of " +
    t.limit +
    ' seats</div><button id="allTeams">All teams</button></div>' +
    '<div class="split gap"><section class="panel stack"><h2>Learning materials</h2>' +
    (collections || "<p>No materials shared yet.</p>") +
    (items.length
      ? form(
          "publish",
          select(
            "file",
            "Share a resource",
            items.map((f) => [f.id, f.title + " · " + f.kind]),
          ) +
            "<small>Everyone on this team can copy the latest version, including lab notes and recorded runs. To share inputs alone, choose a file created with Save setup. Withdrawing a resource leaves existing copies in place.</small>",
          "Share with team",
        )
      : "") +
    "</section>" +
    '<section class="panel stack"><h2>Class progress</h2>' +
    (t.classes.length
      ? '<button id="classTotals">Export assignment totals (CSV)</button>' +
        t.classes
          .map(
            (c) =>
              '<div class="item"><h3>' +
              e(c.name) +
              "</h3><small>" +
              e(c.subject) +
              (t.departments.length ? " · " + e(unit(c)) : "") +
              "</small>" +
              "<p>" +
              c.students +
              " enrolled · " +
              c.received +
              " of " +
              c.expected +
              " submissions · " +
              c.graded +
              ' graded</p><progress aria-label="Completion" value="' +
              c.received +
              '" max="' +
              Math.max(1, c.expected) +
              '"></progress><p>Mean of latest final marks · ' +
              (c.mean == null ? "Pending" : c.mean + "%") +
              "</p>" +
              (c.assignments.length
                ? '<details class="byTask"><summary>By assignment</summary>' +
                  table(headings, rows(c)) +
                  compactTotals(headings, rows(c)) +
                  "</details>"
                : "") +
              (teach
                ? '<button data-detach="' + c.id + '">Disconnect</button>'
                : "") +
              "</div>",
          )
          .join("")
      : "<p>Class owners may share aggregate completion and grading data with team administrators. Student work stays in the class.</p>") +
    (courses.length
      ? form(
          "attach",
          select(
            "course",
            "Course",
            courses.map((c) => [c.id, c.name]),
          ),
          "Share class totals",
        )
      : "") +
    "</section></div>" +
    departmentReport(t, manage, own) +
    (manage
      ? '<div class="split gap"><section class="panel stack"><h2>Membership</h2><button id="rosterCSV">Export roster CSV</button><p>Analysts see class totals and shared resources. Educators can publish materials and connect classes. Administrators also manage membership.</p>' +
        t.roster
          .map(
            (s) =>
              '<div class="bar item"><span>' +
              e(s.name) +
              " · " +
              e(s.role) +
              (t.departments.length ? " · " + e(unit(s)) : "") +
              "</span>" +
              (s.role === "owner" ||
              (!own && ["admin", "analyst"].includes(s.role))
                ? ""
                : '<button data-seat="' + s.id + '">Manage</button>') +
              "</div>",
          )
          .join("") +
        form(
          "invite",
          select("role", "Invite as", roles, "student"),
          "Issue one-use code",
        ) +
        t.invites
          .map(
            (i) =>
              '<div class="bar">' +
              e(i.role) +
              " · expires " +
              e(new Date(i.expires).toLocaleString()) +
              '<button data-revoke="' +
              i.id +
              '">Revoke</button></div>',
          )
          .join("") +
        '</section><section class="panel stack">' +
        (own
          ? "<h2>Team settings</h2>" +
            form(
              "settings",
              identity(t) +
                field(
                  "limit",
                  "Seat limit",
                  t.limit,
                  "number",
                  'min="' + t.count + '" max="' + t.seats + '" required',
                ),
              "Save settings",
            )
          : "") +
        "<h2>Recent activity</h2>" +
        table(
          ["Action", "Time"],
          t.audit.map((a) => [a.code, new Date(a.created).toLocaleString()]),
        ) +
        "</section></div>"
      : "");
  on("#classTotals", () =>
    csv("assignment-totals", [
      ["Class", ...headings],
      ...t.classes.flatMap((c) => rows(c).map((r) => [c.name, ...r])),
    ]),
  );
  on("#rosterCSV", () =>
    csv("team-roster", [
      ["Member", "Role", "Department"],
      ...t.roster.map((x) => [x.name, x.role, unit(x)]),
    ]),
  );
  on("#allTeams", start);
  const refresh = async (action, d) => {
    const result = await call(action, { id, ...d });
    dialog.close();
    await detail(id);
    return result;
  };
  departmentControls(t, manage, own, refresh);
  for (const key of ["publish", "attach", "settings"])
    submit("#" + key, (d) => refresh(key, d));
  submit("#invite", async (d) => {
    const { code } = await refresh("invite", d);
    modal(
      "One-use invitation",
      field(
        "inviteCode",
        "Share privately. Expires in 24 hours.",
        code,
        "text",
        "readonly",
      ),
    );
  });
  for (const op of ["copy", "withdraw", "revoke", "detach"])
    all("[data-" + op + "]").forEach((b) =>
      on(b, async () => {
        await refresh(op, {
          [op === "revoke"
            ? "invite"
            : op === "detach"
              ? "course"
              : "resource"]: b.dataset[op],
        });
        if (op === "copy") toast("Copy added to your workspace");
      }),
    );
  all("[data-seat]").forEach((b) =>
    on(b, () => {
      const seat = b.dataset.seat,
        s = t.roster.find((x) => x.id === seat);
      modal(
        "Manage " + s.name,
        form(
          "changeRole",
          select("role", "Role", roles, s.role),
          "Change role",
        ) +
          '<details><summary>Remove from team</summary><p>Access to resources will end immediately. Existing copies remain.</p><button id="confirmRemove">Confirm removal</button></details>',
      );
      submit("#changeRole", (d) => refresh("role", { seat, ...d }));
      on("#confirmRemove", () => refresh("remove", { seat }));
    }),
  );
}
