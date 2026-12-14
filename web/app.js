import {
  $,
  all,
  page,
  icons,
  on,
  app,
  user,
  search,
  api,
  toast,
} from "./ui.js";
on("#menu", () => {
  let open = $("#nav").classList.toggle("open");
  $("#menu").setAttribute("aria-expanded", open);
});
on("#theme", () => {
  localStorage.theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  theme();
});
function theme() {
  document.documentElement.dataset.theme = localStorage.theme || "light";
  $("#theme").innerHTML =
    '<i data-i="' + (localStorage.theme === "dark" ? "Sun" : "Moon") + '"></i>';
  icons();
}
theme();
on("#search", search);
on(
  document,
  (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      search();
    }
  },
  "keydown",
);
if ($("#filter")) {
  const cards = all("#cards a");
  for (let v of [...new Set(cards.map((c) => c.dataset.group))].sort())
    $("#subject").add(new Option(v, v));
  $("#filter").oninput = $("#subject").onchange = () => {
    for (let c of cards)
      c.hidden =
        !c.textContent
          .toLowerCase()
          .includes($("#filter").value.toLowerCase()) ||
        (!!$("#subject").value && c.dataset.group !== $("#subject").value);
    $("#nothing").hidden = cards.some((c) => !c.hidden);
  };
}
if (page.group) {
  let key = "recent" + (user?.id || 0);
  localStorage[key] = JSON.stringify(
    [...new Set([page.path, ...JSON.parse(localStorage[key] || "[]")])].slice(
      0,
      6,
    ),
  );
}
if (localStorage.analytics === "yes")
  api("visit", { path: page.path }).catch(() => {});
async function boot() {
  if (!app) return;
  let type = page.type;
  if (["home", "lab", "graph", "chem", "elements"].includes(type))
    await (await import("./lab.js")).start();
  else if (["editor", "slides", "template", "equation"].includes(type))
    await (await import("./editor.js")).start();
  else if (type === "refs") await (await import("./refs.js")).start();
  else if (["checker", "rubric", "classes", "join"].includes(type))
    await (await import("./review.js")).start();
  else await (await import("./account.js")).start();
  icons();
  app.dataset.state = "ready";
  app.setAttribute("aria-busy", "false");
}
boot().catch((x) => {
  console.error(x);
  if (app) {
    app.dataset.state = "error";
    app.setAttribute("aria-busy", "false");
    app.textContent = "Could not open this tool. " + x.message;
  }
  toast(x.message);
});
if (
  app &&
  ["editor", "template", "lab", "checker", "rubric"].includes(page.type)
) {
  const helper = document.createElement("button");
  helper.id = "coach";
  helper.className = "small";
  helper.textContent = "Study coach";
  app.after(helper);
  on(helper, async () => (await import("./coach.js")).coach(page.type));
}
