import { Node, Extension } from "@tiptap/core";
import { $, on, toast, e, field, select } from "./ui.js";
const attr = (k) => ({
  default: "",
  parseHTML: (el) => el.getAttribute("data-" + k) || "",
  renderHTML: (a) => (a[k] ? { ["data-" + k]: a[k] } : {}),
});
export const Anchor = Extension.create({
  name: "targetIds",
  addGlobalAttributes() {
    return [
      {
        types: ["heading", "paragraph"],
        attributes: { anchor: attr("anchor") },
      },
    ];
  },
});
export const Field = Node.create({
  name: "academic",
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      academic: attr("academic"),
      target: attr("target"),
      note: attr("note"),
      label: {
        default: "",
        rendered: false,
        parseHTML: (el) => el.textContent,
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-academic]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      { ...HTMLAttributes, title: node.attrs.note || node.attrs.label },
      String(node.attrs.label || "Missing reference"),
    ];
  },
  renderText({ node }) {
    return node.attrs.label;
  },
});
export function insertField(editor, academic, label, target = "", note = "") {
  editor
    .chain()
    .focus()
    .insertContent({
      type: "academic",
      attrs: { academic, label, target, note },
    })
    .run();
}
function targets(editor) {
  let found = [],
    section = 0;
  editor.state.doc.forEach((n, pos) => {
    if (
      n.type.name === "heading" ||
      (n.type.name === "paragraph" && /^(Figure|Table) \d+/.test(n.textContent))
    ) {
      let text = "";
      n.forEach((c) => {
        if (c.isText) text += c.text;
      });
      found.push({
        pos,
        node: n,
        value: n.type.name === "heading" ? "§" + ++section + " " + text : text,
        anchor: n.attrs.anchor,
      });
    }
  });
  return found;
}
export function refer(editor, ask) {
  const options = targets(editor);
  if (!options.length) return toast("Add a heading or numbered caption first.");
  ask(
    "Cross-reference",
    select(
      "target",
      "Heading or caption",
      options.map((x, i) => [String(i), x.value]),
    ),
    ({ target }) => {
      const x = options[+target],
        id = x.anchor || crypto.randomUUID();
      if (!x.anchor)
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(x.pos, null, {
            ...x.node.attrs,
            anchor: id,
          }),
        );
      insertField(editor, "reference", x.value, id);
    },
  );
}
// Generated indexes are atomic fields. Never include another field's
// generated text in a title (including when the caret sits in a heading).
export function indexLabels(editor) {
  const groups = { contents: [], figures: [], tables: [] };
  for (const { node, value } of targets(editor)) {
    if (node.type.name === "heading") {
      const depth = node.attrs.level;
      groups.contents.push("  ".repeat(depth - 1) + value);
    } else if (value.startsWith("Figure ")) groups.figures.push(value);
    else groups.tables.push(value);
  }
  return Object.fromEntries(
    Object.entries(groups).map(([type, lines]) => [type, lines.join("\n")]),
  );
}
export function refreshFields(editor, labels) {
  const tr = editor.state.tr;
  let seq = 0,
    end = 0;
  const lists = indexLabels(editor);
  const targetsById = new Map(
    targets(editor)
      .filter((x) => x.anchor)
      .map((x) => [x.anchor, x.value]),
  );
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name !== "academic") return;
    let { academic, target, label } = n.attrs,
      next =
        academic === "footnote"
          ? String(++seq)
          : academic === "endnote"
            ? "[" + ++end + "]"
            : Object.hasOwn(lists, academic)
              ? lists[academic] || "No entries"
              : academic === "reference"
                ? targetsById.get(target) || "Missing target"
                : labels && academic === "citation"
                  ? labels.get(target) || "Missing citation"
                  : labels && academic === "bibliography"
                    ? labels.get("bib") || "No references"
                    : label;
    if (next !== label)
      tr.setNodeMarkup(pos, null, { ...n.attrs, label: next });
  });
  if (tr.docChanged) editor.view.dispatch(tr.setMeta("addToHistory", false));
}
export function jump(editor, event) {
  const el = event.target.closest('[data-academic="reference"]');
  if (!el) return;
  let t = targets(editor).find((x) => x.anchor === el.dataset.target);
  if (t) editor.commands.focus(t.pos + 1, { scrollIntoView: true });
  else toast("The original heading or caption is missing.");
}
// Indent child paragraphs by two spaces per level. Keep existing plain notes
// readable in old files and in text-only exports. No HTML from the author.
export function noteBody(text = "") {
  const root = [],
    stack = [root];
  for (const line of text.split("\n")) {
    const depth = Math.min(
      4,
      Math.floor(line.match(/^ */)[0].length / 2),
      root.length ? stack.length : 0,
    );
    if (!depth) {
      stack.length = 1;
      root.push(line);
      continue;
    }
    stack.length = depth;
    const item = [line.slice(depth * 2)];
    stack.at(-1).push(item);
    stack.push(item);
  }
  function render(items) {
    let html = "",
      list = false;
    for (const item of items) {
      if (Array.isArray(item)) {
        if (!list) html += '<ol class="subnotes">';
        html += "<li>" + render(item) + "</li>";
        list = true;
      } else {
        if (list) html += "</ol>";
        else if (html) html += "<br>";
        html += e(item);
        list = false;
      }
    }
    return html + (list ? "</ol>" : "");
  }
  return render(root);
}
export function noteList(editor, kind, edit) {
  let number = 0;
  const rows = document.createDocumentFragment();
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "academic" || node.attrs.academic !== kind) return;
    number++;
    const row = document.createElement("li");
    row.innerHTML = noteBody(node.attrs.note);
    if (editor.isEditable && edit) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "editNote noprint";
      button.textContent = "Edit";
      button.setAttribute("aria-label", "Edit " + kind + " " + number);
      button.onclick = () => edit(kind, { node, pos });
      row.append(button);
    }
    rows.append(row);
  });
  return rows;
}
