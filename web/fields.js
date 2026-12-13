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
export function refreshFields(editor, labels) {
  const tr = editor.state.tr;
  let seq = 0;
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
export function pageNotes() {
  return [...document.querySelectorAll('.tiptap [data-academic="footnote"]')]
    .map((x, i) => "<li>" + e(x.dataset.note) + "</li>")
    .join("");
}
