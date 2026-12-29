import { read, write, forget } from "./storage.js";
import { includesPath, events } from "./agenda.js";
import { reminders, insight } from "./progress.js";
import {
  $,
  all,
  app,
  page,
  plans,
  github,
  access,
  user,
  files,
  api,
  field,
  form,
  submit,
  e,
  modal,
  dialog,
  login,
  download,
  select,
  openFile,
  simulationPath,
  options,
  toast,
  on,
  icons,
  icon,
  table,
  catalog,
  recentTools,
} from "./ui.js";
const roles = [
  ["student", "Student"],
  ["teacher", "Teacher"],
  ["researcher", "Researcher"],
];
const freeRelease = access === "public" || access === "members";
const agreement = '<label><input type="checkbox" name="adult" required> I am 18 or older and accept the <a href="/terms/" target="_blank" rel="noopener">terms</a> and <a href="/privacy/" target="_blank" rel="noopener">privacy notice</a>.</label>';
const newPassword = field("password", "Choose a password", "", "password",
  'required minlength="8" maxlength="1024" autocomplete="new-password" aria-describedby="passwordHint"') +
  '<small id="passwordHint">Use at least 8 characters. Avoid common passwords and personal details.</small>';
const auth = (action, d) => api("auth", { action, ...d });
const password = field(
    "password",
    "Password",
    "",
    "password",
    'required minlength="8"',
  ),
  email = field("email", "Email address", "", "email", 'required maxlength="150" autocomplete="email"');
const basics =
  field("name", "Display name", user?.name || "", "text", 'required maxlength="90" autocomplete="nickname"') +
  select("role", "Workspace role", roles, user?.role);
function afterLogin() {
  const path = read("next", true);
  forget("next", true);
  location.assign(
    /^\/(join|classes|shared|billing|workspace)\//.test(path)
      ? path
      : "/workspace/",
  );
}
function inbox(mode, address) {
  const reset = mode === "forgot";
  app.innerHTML =
    '<section class="panel compact stack authCard"><span class="authStep">' +
    (reset ? "Password recovery" : "Email verification") +
    '</span><h2 tabindex="-1">Check your inbox</h2><p>If eligible, <strong>' +
    e(address) + "</strong> will receive a link to " +
    (reset ? "reset your password." : "finish setting up your workspace.") +
    '</p><p>The link expires in one hour. Check your spam folder if it hasn’t arrived.</p>' +
    '<div class="actions"><button id="resend">Send again</button><button id="correct">Change email</button></div>' +
    '<div role="status" id="delivery"></div><a href="/account/">Back to sign in</a></section>';
  $(".authCard h2").focus();
  if (freeRelease && !reset && read("next", true)) {
    const back = document.createElement("button");
    back.className = "primary";
    back.textContent = "Already verified? Continue where you left off";
    back.onclick = afterLogin;
    $(".authCard").append(back);
  }
  const button = $("#resend");
  function cooldown() {
    const until = Date.now() + 60000;
    button.disabled = true;
    function tick() {
      if (!button.isConnected) return;
      const seconds = Math.ceil((until - Date.now()) / 1000);
      button.textContent = seconds > 0 ? "Send again in " + seconds + "s" : "Send again";
      if (seconds > 0) setTimeout(tick, 1000);
      else button.disabled = false;
    }
    tick();
  }
  cooldown();
  on(button, async () => {
    button.disabled = true;
    try {
      const result = await auth(reset ? "forgot" : "resend", { email: address });
      if (!button.isConnected) return;
      $("#delivery").textContent = result.message;
      cooldown();
    } catch (error) {
      button.disabled = false;
      if (button.isConnected) $("#delivery").textContent = error.message;
    }
  });
  on("#correct", () => account(mode, address));
}

function account(mode = "login", address = "") {
  const reg = mode === "register", forgot = mode === "forgot",
    resend = mode === "resend", loginMode = mode === "login";
  const title = reg ? (freeRelease ? "Create a free workspace" : "Create account")
    : forgot ? "Password recovery" : resend ? "Request a fresh link" : "Welcome back";
  const label = reg ? (freeRelease ? "Send verification link" : "Create account")
    : forgot ? "Email reset link" : resend ? "Resend verification link" : "Sign in";
  const intro = reg && freeRelease ? "Confirm your email, then choose your role and password."
    : resend ? "Enter the same email address you used to register."
    : access === "members" && loginMode ? "New signups are paused. Existing members can still sign in."
    : access === "private" ? "Private access for approved email addresses." : "";
  app.innerHTML =
    '<section class="panel compact stack authCard">' +
    (reg && freeRelease ? '<span class="authStep">Step 1 of 2 · Email</span>' : "") +
    "<h2>" + title + "</h2>" + (intro ? "<p>" + intro + "</p>" : "") +
    form("auth", (reg && !freeRelease ? basics : "") + email +
      (loginMode || (reg && !freeRelease) ? password : "") + (reg ? agreement : ""), label) +
    (github && loginMode
      ? '<button id="githubSignIn">Sign in with GitHub</button><small>Use a GitHub account you already linked.</small>'
      : "") +
    '<div class="actions">' +
    (loginMode && access === "members" ? "" : '<button id="other">' +
      (loginMode ? "Create account" : "Sign in") + "</button>") +
    (loginMode ? '<button id="forgot">Forgot password?</button>' : "") +
    '</div>' + (loginMode ? '<button class="link" id="unverified">Didn’t get a verification email?</button>' : "") +
    "</section>";
  const input = $("#auth [name=email]");
  input.value = address;
  if (address) input.focus();
  on("#githubSignIn", async () => location.assign((await auth("github")).url));
  on("#other", () => account(loginMode ? "register" : "login", input.value));
  on("#forgot", () => account("forgot", input.value));
  on("#unverified", () => account("resend", input.value));
  submit("#auth", async (d, f) => {
    const alert = f.querySelector("[role=alert]");
    alert.textContent = "";
    try {
      const res = await auth(mode, { ...d, adult: !!d.adult });
      if (!f.isConnected && res.message) return;
      if (res.message) {
        inbox(mode, d.email);
        toast(res.message);
        return;
      }
      afterLogin();
    } catch (error) {
      alert.textContent = error.message;
    }
  });
}
async function profile() {
  let sessions = await auth("sessions");
  app.innerHTML =
    '<div class="split"><div class="stack panel"><h2>Profile</h2><p>' +
    e(user.email) +
    "</p>" +
    form("profile", basics, "Save profile") +
    '<label><input id="analytics" type="checkbox" ' +
    (read("analytics") === "yes" ? "checked" : "") +
    '> Allow anonymous page counters on this device</label><a href="/billing/">' +
    (freeRelease ? "View workspace usage" : "Manage subscription") + "</a>" +
    (user.staff ? '<a href="/admin/">Administration</a>' : "") +
    '<button id="logout">Sign out</button><button id="export">Export account data</button></div><div class="panel stack"><h2>Security</h2>' +
    form(
      "pw",
      password +
        field("new", "New password", "", "password", 'required minlength="8"'),
      "Update password",
    ) +
    ((github || sessions.github) && !user.staff
      ? '<h3>GitHub sign-in</h3><button id="githubLink">' +
        (sessions.github ? "Disconnect GitHub" : "Connect GitHub") +
        "</button>"
      : "") +
    "<h3>Devices</h3>" +
    sessions.items
      .map(
        (x) =>
          '<div class="item"><small>' +
          e(x.agent) +
          "</small><br>" +
          (x.current
            ? "This session"
            : '<button data-revoke="' + x.id + '">Revoke</button>') +
          "</div>",
      )
      .join("") +
    (sessions.items.some((item) => !item.current)
      ? '<button id="revokeOthers">Sign out other devices</button>'
      : "") +
    '<button id="delete" class="warn">Delete account</button></div></div>';
  on(
    "#analytics",
    (ev) => {
      if (!write("analytics", ev.target.checked ? "yes" : "no")) {
        ev.target.checked = read("analytics") === "yes";
        toast("This browser could not save the preference.");
      }
    },
    "change",
  );
  on("#githubLink", () => {
    const remove = sessions.github;
    modal(
      remove ? "Disconnect GitHub?" : "Connect your GitHub account",
      form(
        "githubConfirm",
        "<p>" +
          (remove
            ? "This removes GitHub sign-in and signs out other devices. You can still use your email and password."
            : "Confirm your StudyQuire password. Choose your own account on GitHub. We store its numeric ID for sign-in and discard the access token.") +
          "</p>" +
          field(
            "password",
            "Current StudyQuire password",
            "",
            "password",
            'required autocomplete="current-password"',
          ),
        remove ? "Disconnect" : "Continue to GitHub",
      ),
    );
    submit("#githubConfirm", async (d) => {
      const res = await auth(remove ? "unlink_github" : "link_github", d);
      if (!remove) return location.assign(res.url);
      dialog.close();
      await profile();
      toast("GitHub disconnected. Other devices signed out.");
    });
  });
  submit("#profile", async (d) => {
    await auth("profile", d);
    location.assign("/workspace/");
  });
  submit("#pw", async (d) => {
    await auth("password", d);
    toast("Password updated");
    await profile();
  });
  on("#logout", async () => {
    await auth("logout");
    try { sessionStorage.clear(); } catch { /* Storage disabled. */ }
    location.assign("/");
  });
  on("#export", async () =>
    download("my-account.json", JSON.stringify(await auth("export"), null, 2)),
  );
  all("[data-revoke]").forEach((b) =>
    on(b, async () => {
      await auth("revoke", { id: b.dataset.revoke });
      profile();
    }),
  );
  on("#revokeOthers", () => {
    modal(
      "Sign out other devices?",
      form(
        "revokeConfirm",
        "<p>This device will stay signed in. Save changes on your other devices first.</p>" +
          field(
            "password",
            "Current password",
            "",
            "password",
            'required autocomplete="current-password"',
          ),
        "Sign out other devices",
      ),
    );
    submit("#revokeConfirm", async (d) => {
      await auth("revoke_others", d);
      dialog.close();
      await profile();
      toast("Other devices signed out.");
    });
  });
  on("#delete", () => {
    modal(
      "Permanently delete account?",
      form(
        "remove",
        "<p>This deletes your documents, revisions and submissions. Download a copy first.</p>" +
          password,
        "Delete permanently",
      ),
    );
    submit("#remove", async (d) => {
      await auth("delete", d);
      try { sessionStorage.clear(); } catch { /* Storage disabled. */ }
      location.assign("/");
    });
  });
}
async function workspace(path = "") {
  const { organizeProjects } = await import("./projects.js");
  let { items, used, quota, folders } = await files("list"),
    recent = recentTools();
  const { items: due } = await api("classes", { action: "deadlines" });
  const schedule = events(due, folders);
  let action =
    user.role === "teacher"
      ? ["/classes/", "Manage classes"]
      : user.role === "researcher"
        ? ["/tools/citation-generator/", "Manage references"]
        : ["/simulations/", "Run a simulation"];
  app.innerHTML = `<div class="bar panel"><div><div class="eyebrow">${e(user.role)}</div><h2>Welcome, ${e(user.name)}</h2><a href="/account/">Switch role</a> · <a href="/teams/">Teams</a></div><div class="actions"><a class="btn" href="${action[0]}">${action[1]}</a><a href="/tools/academic-report-maker/?new=1" class="btn primary">+ New document</a></div></div>
 <div class="labgrid gap"><div class="panel stack"><h3>Recent tools</h3>${
   recent
     .map((path) => catalog.find((x) => x.path === path))
     .filter(Boolean)
     .map((x) => '<a href="' + x.path + '">' + e(x.title) + "</a>")
     .join("") || '<a href="/tools/">Discover tools</a>'
 }<h3>Schedule</h3><div class="actions"><button id="openAgenda">Calendar</button><button id="openAlerts">Notifications</button></div>${
   schedule
     .filter((t) => !t.complete && Date.parse(t.due) > Date.now())
     .slice(0, 5)
     .map(
       (t) =>
         (t.project
           ? '<button class="projectJump" data-jump="' + e(t.path) + '">'
           : '<a href="/classes/">') +
         e(t.title) +
         "<br><small>" +
         new Date(t.due).toLocaleString() +
         " · " +
         e(t.owner ? "Teaching" : t.status || "Open") +
         (t.project ? "</small></button>" : "</small></a>"),
     )
     .join("") || '<a href="/classes/">Open classes</a>'
 }${schedule.length ? '<button id="calendar">Export deadlines (.ics)</button>' : ""}<small>${(used / 1e6).toFixed(2)} / ${quota / 1e6} MB in current files</small><progress aria-label="Storage used" value="${used}" max="${quota}"></progress></div>
 <div class="panel filesPanel"><div class="bar"><h3>Files</h3><div class="actions"><button id="newFolder">New folder</button><button id="newProject">New project</button></div></div><div class="row"><input class="grow" aria-label="Find files" id="term" placeholder="Search files, folders and tags"><select class="grow" id="filterFiles" aria-label="View files">${options(
   [
     "All files",
     "Favorites",
     "Trash",
     ...new Set(
       [...folders.map((f) => f.path), ...items.map((f) => f.folder)]
         .filter(Boolean)
         .map((x) => "Folder / " + x),
     ),
   ],
 )}</select></div><div id="folderDetails"></div><div id="items"></div></div></div>`;
  const showFolders = organizeProjects(
    folders,
    items,
    schedule,
    workspace,
    render,
  );
  on("#calendar", () => reminders(schedule));
  if (!path && location.hash === "#trash") {
    $("#filterFiles").value = "Trash";
    $("#filterFiles").focus();
  }
  on("#filterFiles", () => {
    if (location.hash === "#trash" && $("#filterFiles").value !== "Trash")
      history.replaceState(null, "", location.pathname);
  }, "change");
  if (path && folders.some((f) => f.path === path))
    $("#filterFiles").value = "Folder / " + path;
  for (const btn of all("[data-jump]"))
    on(btn, () => {
      $("#term").value = "";
      $("#filterFiles").value = "Folder / " + btn.dataset.jump;
      render();
      $("#filterFiles").focus();
    });
  if (plans[user.benefit].progress && due.some((x) => !x.owner)) insight(app);
  function render() {
    showFolders();
    let v = $("#filterFiles").value;
    let filtered = items.filter(
      (f) =>
        f.trash === (v === "Trash") &&
        (v !== "Favorites" || f.favorite) &&
        (!v.startsWith("Folder / ") || includesPath(f.folder, v.slice(9))) &&
        [f.title, f.folder, f.tags]
          .join(" ")
          .toLowerCase()
          .includes($("#term").value.toLowerCase()),
    );
    $("#items").innerHTML =
      filtered
        .map(
          (f) =>
            `<div class="item bar"><div class="grow">${f.trash ? e(f.title) : '<a data-open="' + f.id + '" href="' + (f.kind === "simulation" ? "#" : openFile(f)) + '">' + e(f.title) + "</a>"}<br><small>${e([f.kind, f.folder, f.tags, new Date(f.updated).toLocaleDateString()].filter(Boolean).join(" · "))}</small></div><div class="actions">${f.trash ? '<button data-restore="' + f.id + '">Restore</button><button data-purge="' + f.id + '">Erase</button>' : '<button data-edit="' + f.id + '">' + (f.favorite ? "★ " : "") + "Organize</button>"}</div></div>`,
        )
        .join("") ||
      '<p class="gap">No files here. Create a document or change your filter.</p>';
    filtered.forEach((f) => {
      let change = async (d) => {
        const changed = await files("organize", {
          id: f.id,
          previousFolder: f.folder,
          ...d,
        });
        dialog.close();
        await workspace(d.folder ? changed.folder : "");
      };
      if (f.kind === "simulation")
        on('[data-open="' + f.id + '"]', async (ev) => {
          ev.preventDefault();
          location.assign(simulationPath(await files("get", { id: f.id })));
        });
      on('[data-restore="' + f.id + '"]', () => change({ trash: false }));
      on('[data-purge="' + f.id + '"]', () => {
        modal(
          "Erase this file forever?",
          form("erase", "<p>This also erases all revisions.</p>", "Erase"),
        );
        submit("#erase", async () => {
          await files("purge", { id: f.id });
          dialog.close();
          workspace();
        });
      });
      on('[data-edit="' + f.id + '"]', () => {
        modal(
          "Organize file",
          form(
            "organize",
            field("title", "Title", f.title, "text", "required") +
              field(
                "folder",
                "Folder or project path",
                f.folder,
                "text",
                'maxlength="250" list="availablePaths" placeholder="Biology / Week 1"',
              ) +
              '<datalist id="availablePaths">' +
              options(folders.map((row) => row.path)) +
              "</datalist>" +
              field("tags", "Tags", f.tags) +
              '<label><input name="favorite" type="checkbox" ' +
              (f.favorite ? "checked" : "") +
              "> Favorite</label>",
            "Save",
          ) +
            '<p>Moving a file to Trash revokes its link and removes it from Teams. Saved copies stay with their owners.</p><button id="trash">Move to trash</button>',
        );
        submit("#organize", (d) => change({ ...d, favorite: !!d.favorite }));
        on("#trash", () => change({ trash: true }));
      });
    });
  }
  $("#filterFiles").onchange = $("#term").oninput = render;
  render();
}
export async function start() {
  let t = page.type;
  if (t === "account") {
    const result = location.hash;
    history.replaceState(null, "", location.pathname);
    if (user && result === "#signed-in") return afterLogin();
    if (user) await profile();
    else account(result === "#register" && access === "public" ? "register"
      : result === "#forgot" ? "forgot" : result === "#resend" ? "resend" : "login");
    if (result === "#github-error")
      toast(
        "GitHub sign-in failed. Use your email and password to check the link in your account.",
      );
    if (
      result === "#linked" &&
      user &&
      $("#githubLink")?.textContent === "Disconnect GitHub"
    )
      toast("GitHub connected.");
    return;
  }
  if (t === "reset" || t === "verify") {
    const [uid, token] = location.hash.slice(1).split("/");
    history.replaceState(null, "", location.pathname);
    const reset = t === "reset", finish = freeRelease && !reset;
    const retry = '<a href="/account/' + (reset ? "#forgot" : "#resend") + '">Request another link</a>';
    if (!uid || !token) {
      app.innerHTML = '<div class="panel compact stack"><h2>Open the link in your email</h2>' +
        '<p>This page needs your private link. Reopen the email or request a new one.</p>' + retry + "</div>";
      return;
    }
    if (user && finish) {
      app.innerHTML = '<div class="panel compact stack"><h2>You’re already signed in</h2>' +
        '<p>To create another account, sign out first and reopen the email link.</p><a href="/account/">Manage account</a></div>';
      return;
    }
    app.innerHTML =
      '<section class="panel compact stack authCard">' +
      (finish ? '<span class="authStep">Step 2 of 2 · Workspace</span><h2>Set up your workspace</h2>' : "") +
      form("confirm", (reset ? "<p>Resetting your password disconnects any linked GitHub account.</p>"
        : finish ? basics : "<p>Set the password for your verified account.</p>") +
        newPassword + (finish ? agreement : ""),
        reset ? "Set password" : finish ? "Confirm and open workspace" : "Confirm email") +
      retry + "</section>";
    submit("#confirm", async (d, f) => {
      const alert = f.querySelector("[role=alert]");
      alert.textContent = "";
      try {
        const result = await auth(t, { uid, token, ...d, adult: !!d.adult });
        if (result.signedIn) return afterLogin();
        location.assign("/account/");
      } catch (error) {
        alert.textContent = error.message;
      }
    });
    return;
  }
  if (t === "pricing") {
    const audiences = {
      free: ["Free", "Explore the labs and prepare a first report."],
      student: ["Student Pro", "Keep larger projects and source collections."],
      teacher: ["Teacher Pro", "Review work across several classes."],
      institution: ["Institution", "Manage multiple teams and assign seats."],
    };
    app.innerHTML =
      '<div class="plans' + (freeRelease ? ' compact freePlan' : '') + '">' +
      Object.entries(plans)
        .filter(([id]) => !freeRelease || id === "free")
        .map(([id, p]) => {
          const [name, summary] = audiences[id];
          const items = [
            ["File storage", p.storage + " MB"],
            ["Classes", p.classes],
            ["Account styles", p.profiles],
            [
              "Research bundle",
              p.research_export ? "Included" : "Individual exports",
            ],
            ["Personal progress", p.progress ? "Included" : "Class view only"],
            ["Returns per batch", p.return_batch],
            ["Daily conversion attempts", p.conversions],
            ["Teams", p.organizations ?? 1],
            ["Seats per team", p.seats || 20],
          ];
          return (
            '<section class="panel"><h2>' +
            name +
            "</h2><p>" +
            summary +
            "</p><strong>" +
            (id === "free"
              ? "No charge"
              : p.usd
                ? "$" + e(p.usd) + " or ₹" + e(p.inr) + " / month"
                : "By agreement") +
            "</strong><dl>" +
            items
              .map(
                ([k, v]) =>
                  "<div><dt>" + k + "</dt><dd>" + e(v) + "</dd></div>",
              )
              .join("") +
            '</dl><a href="' +
            (id === "free" ? (!user && access === "public" ? "/account/#register" : "/workspace/") : "/contact/") +
            '">' +
            (id === "free" ? (!user && access === "public" ? "Create free account" : "Open workspace") : "Ask about " + name) +
            " →</a></section>"
          );
        })
        .join("") +
      '</div><p class="planNote">File imports and exports processed by the server count toward the daily limit. It resets at midnight UTC. Classroom simulations work offline without a subscription. Paid checkout is unavailable to the public.</p>';
    return;
  }
  if (t === "contact") {
    app.innerHTML =
      '<div class="panel compact">' +
      form(
        "contact",
        email +
          field("topic", "Subject", "", "text", "required") +
          field("details", "Details", "", "area", "required"),
        "Submit request",
      ) +
      "</div>";
    submit("#contact", async (d) => {
      app.textContent = (await api("contact", d)).message;
    });
    return;
  }
  if (t === "status") {
    app.innerHTML = `
      <section class="panel serviceCheck" aria-labelledby="checkTitle">
        <div role="status" aria-atomic="true">
          <h2 id="checkTitle">Checking services…</h2>
          <dl>
            <div><dt>Website and database</dt><dd id="siteCheck">Checking</dd></div>
            <div><dt>Background services</dt><dd id="jobCheck">Checking</dd></div>
          </dl>
          <p id="checkAdvice"></p>
        </div>
        <div class="checkControls">
          <button class="primary" id="checkAgain">Check again</button>
          <small id="checkedAt"></small>
        </div>
      </section>`;
    async function probe(url, accept) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
        });
        if (res.status === 503) return "Delayed";
        return res.ok && accept(await res.json()) ? "Available" : "Unknown";
      } catch {
        return "Unknown";
      } finally {
        clearTimeout(timer);
      }
    }
    async function check() {
      $("#checkAgain").disabled = true;
      $("#checkTitle").textContent = "Checking services…";
      const [site, jobs] = await Promise.all([
        probe(
          "/health/",
          (h) => h.application === "online" && h.database === "connected",
        ),
        probe("/ready/", (h) => h.ready === true),
      ]);
      const ok = site === "Available" && jobs === "Available";
      const delayed = [site, jobs].includes("Delayed");
      $("#siteCheck").textContent = site;
      $("#jobCheck").textContent = jobs;
      $(".serviceCheck").dataset.state = ok ? "ok" : "warning";
      $("#checkTitle").textContent = ok
        ? "Service checks passed"
        : delayed
          ? "Some services are delayed"
          : "Couldn’t confirm service status";
      $("#checkAdvice").textContent = ok
        ? "These checks cover the website, database and scheduled tasks. Check your workspace to confirm a specific save or submission."
        : "Keep open drafts in their tabs and download a copy if possible. Check your submission history before trying again.";
      $("#checkedAt").textContent =
        "Checked at " + new Date().toLocaleTimeString();
      $("#checkAgain").disabled = false;
    }
    on("#checkAgain", check);
    return check();
  }
  if (!user) return login();
  if (t === "teams") return (await import("./teams.js")).start();
  if (t === "workspace") return workspace();
  if (freeRelease && t === "billing") {
    const usage = await files("usage");
    const { conversions, used, quota, classes, class_limit, trash } = usage;
    function meter(title, amount, max, format = String) {
      return '<div><div class="bar"><strong>' + title + '</strong><span>' +
        e(format(amount)) + " of " + e(format(max)) +
        '</span></div><progress class="usageMeter" aria-label="' + e(title) +
        '" value="' + e(amount) + '" max="' + e(max) + '"></progress></div>';
    }
    app.innerHTML = '<section class="panel compact stack">' +
      meter("Storage", used, quota, n => (n / 1e6).toFixed(2) + " MB") +
      (trash ? '<a href="/workspace/#trash">Review trash (' + trash + ')</a><small>Files in Trash still count towards your storage limit.</small>'
        : '<a href="/workspace/">Manage your files</a>') +
      meter("Daily file conversions", conversions.used, conversions.limit) +
      '<small>Imports and exports processed by the server count toward this limit. Resets ' +
      e(new Date(conversions.reset).toLocaleString()) + ' (your local time).</small>' +
      (user.role === "teacher" || classes ? meter("Classes you teach", classes, class_limit) +
        '<a href="/classes/">Manage classes</a>' : "") +
      '<a href="/account/">Account settings</a></section>';
    return;
  }
  let b = await api("billing", { action: "history" });
  const buttons = {
    reconcile: "Refresh subscription",
    portal: "Open billing portal",
    cancel: "Cancel at renewal",
    pause: "Pause at renewal",
    resume: "Resume now",
    retain: "Remove scheduled change",
    storage: "Buy " + b.addon + " MB once",
  };
  const button = (k) =>
    '<button data-action="' + k + '">' + buttons[k] + "</button>";
  const current =
    b.subscribed && (user.state === "active" || user.state === "trialing");
  app.innerHTML =
    '<div class="panel stack"><h2>' +
    e(user.plan) +
    " · " +
    e(user.state) +
    "</h2>" +
    "<p>File conversion attempts today · " +
    b.usage.used +
    " of " +
    b.usage.limit +
    " (" +
    e(b.usage.plan) +
    "). Resets at midnight UTC.</p>" +
    (b.cycle
      ? "<p>" +
        e(b.cycle) +
        " subscription" +
        (b.next_bill
          ? " · next bill " + e(new Date(b.next_bill).toLocaleDateString())
          : "") +
        "</p>"
      : "") +
    (b.scheduled
      ? "<p>Scheduled to " +
        e(b.scheduled) +
        (b.effective_at
          ? " on " + e(new Date(b.effective_at).toLocaleDateString())
          : "") +
        "</p>"
      : "") +
    (b.enabled
      ? "<p>Sandbox only. Changes appear after provider confirmation. Refresh to see the latest status.</p>" +
        (user.state === "past_due"
          ? "<p>Payment is overdue. Use the portal to update your payment method.</p>"
          : "") +
        (b.offers.length && !b.scheduled && (!b.subscribed || current)
          ? form(
              "pay",
              select(
                "offer",
                "Plan and billing period",
                b.offers.map(([p, c]) => [p + "/" + c, p + " · " + c]),
              ) + field("discount", "Discount code (optional)"),
              current ? "Preview change" : "Start sandbox checkout",
            )
          : "") +
        '<div class="actions">' +
        (b.portal ? button("portal") : "") +
        (b.subscribed ? button("reconcile") : "") +
        (current
          ? b.scheduled
            ? button("retain")
            : button("cancel") + button("pause")
          : user.state === "paused"
            ? button("resume")
            : "") +
        (b.addon ? button("storage") : "") +
        "</div>" +
        b.orders
          .map(
            (o) =>
              '<div class="bar item"><span>' +
              e(o.amount) +
              " · " +
              e(o.state) +
              " " +
              e(o.refunded) +
              " · " +
              e(new Date(o.changed).toLocaleDateString()) +
              "</span>" +
              (o.state === "completed"
                ? '<div class="actions"><button data-invoice="' +
                  o.id +
                  '">Invoice</button>' +
                  (!o.refunded || o.refunded === "rejected"
                    ? '<button data-refund="' +
                      o.id +
                      '">Request refund</button>'
                    : "") +
                  "</div>"
                : "") +
              "</div>",
          )
          .join("")
      : "<p>Paid plans are unavailable. No live transactions are enabled.</p>") +
    table(
      ["Event", "Status", "Total in minor units", "Time"],
      b.events.map((x) => [x.kind, x.state, x.amount, x.created]),
    ) +
    "</div>";
  const bill = async (d) => {
    let res = await api("billing", d);
    dialog.close();
    if (res.refreshed) location.reload();
    else if (res.url) location.assign(res.url);
    else toast("Awaiting confirmation from Paddle.");
  };
  submit("#pay", async (d) => {
    let [plan, cycle] = d.offer.split("/");
    const offer = { action: "checkout", plan, cycle, discount: d.discount };
    if (!current) return bill(offer);
    const preview = await api("billing", { ...offer, action: "preview" });
    const amount = (x) =>
      x?.currency && x.total != null
        ? x.total + " " + x.currency
        : "No amount returned";
    if (
      ![preview.now, preview.next, preview.recurring].some(
        (x) => x?.total != null && x?.currency,
      )
    )
      throw Error(
        "Paddle did not provide billing totals. Try again before changing plans.",
      );
    modal(
      "Review sandbox change",
      form(
        "switchPlan",
        "<p>" +
          e(plan) +
          " · " +
          e(cycle) +
          "</p>" +
          table(
            ["Period", "Provider total in minor units"],
            [
              ["Now", amount(preview.now)],
              ["Next bill", amount(preview.next)],
              ["Recurring", amount(preview.recurring)],
            ],
          ) +
          "<p>Proration applies to the next billing period. Totals may change before confirmation.</p>",
        "Confirm change",
      ),
    );
    submit("#switchPlan", () => bill(offer));
  });
  all("[data-action]")
    .filter((x) => Object.hasOwn(buttons, x.dataset.action))
    .forEach((x) =>
      on(x, () => {
        const action = x.dataset.action;
        if (action === "portal" || action === "reconcile")
          return bill({ action });
        modal(
          buttons[action],
          form(
            "confirmBilling",
            action === "storage"
              ? field("discount", "Discount code (optional)")
              : "<p>Confirm this change to your sandbox subscription.</p>",
            "Confirm",
          ),
        );
        submit("#confirmBilling", (d) => bill({ action, ...d }));
      }),
    );
  all("[data-invoice]").forEach((x) =>
    on(x, () => bill({ action: "invoice", order: x.dataset.invoice })),
  );
  all("[data-refund]").forEach((x) =>
    on(x, () => {
      modal(
        "Request a full refund",
        form(
          "refund",
          field("reason", "Reason", "", "area", "required maxlength=200") +
            "<p>A refund request does not cancel recurring billing.</p>",
          "Request refund",
        ),
      );
      submit("#refund", (d) =>
        bill({ action: "refund", order: x.dataset.refund, ...d }),
      );
    }),
  );
}
