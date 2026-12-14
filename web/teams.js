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
            "<small>Everyone on this team can copy the latest version. Withdrawing it does not remove saved copies.</small>",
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
              "</h3><p>" +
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
                  '<div class="compactTotals">' +
                  rows(c)
                    .map(
                      ([name, ...values]) =>
                        "<h4>" +
                        e(name) +
                        "</h4><dl>" +
                        values
                          .map(
                            (value, i) =>
                              "<dt>" +
                              e(headings[i + 1]) +
                              "</dt><dd>" +
                              e(value) +
                              "</dd>",
                          )
                          .join("") +
                        "</dl>",
                    )
                    .join("") +
                  "</div>" +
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
    (manage
      ? '<div class="split gap"><section class="panel stack"><h2>Membership</h2><button id="rosterCSV">Export roster CSV</button><p>Analysts see class totals and shared resources. Educators can publish materials and connect classes. Administrators also manage membership.</p>' +
        t.roster
          .map(
            (s) =>
              '<div class="bar item"><span>' +
              e(s.name) +
              " · " +
              e(s.role) +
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
      ["Member", "Role"],
      ...t.roster.map((x) => [x.name, x.role]),
    ]),
  );
  on("#allTeams", start);
  const refresh = async (action, d) => {
    const result = await call(action, { id, ...d });
    dialog.close();
    await detail(id);
    return result;
  };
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
