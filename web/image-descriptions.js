import { closeHistory } from "@tiptap/pm/history";
import { dialog, modal, field, form, toast, submit } from "./ui.js";
import { descriptionHint } from "./document-access.js";

export function descriptions(editor, allowed) {
  const snapshot = editor.state.doc;
  const images = [];
  snapshot.descendants((node, pos) => {
    if (node.type.name === "image") images.push({ node, pos });
  });
  if (!images.length) return toast("There are no images here.");
  modal(
    "Image descriptions",
    form(
      "descriptions",
      "<p>Describe the information a reader would miss without the figure. For a chart, include the variables, units and main trend. Review the caption separately.</p>" +
        images
          .map(({ node }, i) => {
            const alt = node.attrs.alt || "";
            return (
              '<div class="item stack"><div data-figure-preview></div>' +
              field(
                "alt" + i,
                "Image " +
                  (i + 1) +
                  (descriptionHint(alt) ? " · " + descriptionHint(alt) : ""),
                alt,
                "area",
                'maxlength="1000"',
              ) +
              "</div>"
            );
          })
          .join(""),
      "Apply descriptions",
    ),
  );
  dialog.querySelectorAll("[data-figure-preview]").forEach((el, i) => {
    const src = images[i].node.attrs.src;
    if (!/^data:image\/(?:jpeg|png);base64,/i.test(src)) {
      el.textContent = "Preview unavailable. Check the original image.";
      return;
    }
    const preview = document.createElement("img");
    preview.alt = "";
    preview.src = src;
    preview.loading = "lazy";
    preview.style.cssText =
      "max-width:100%;max-height:180px;object-fit:contain";
    el.append(preview);
  });
  submit("#descriptions", (data) => {
    if (!allowed() || snapshot !== editor.state.doc)
      throw Error(
        "This document changed. Copy your descriptions and reopen the latest version.",
      );
    const tr = closeHistory(editor.state.tr);
    images.forEach(({ node, pos }, i) => {
      const text = data["alt" + i].trim();
      if (text === (node.attrs.alt || "")) return;
      if (!text || text.length > 1000)
        throw Error(
          "Enter a description of up to 1,000 characters for image " +
            (i + 1) +
            ".",
        );
      tr.setNodeMarkup(pos, null, { ...node.attrs, alt: text }, node.marks);
    });
    if (tr.docChanged) {
      editor.view.dispatch(tr);
      editor.view.dispatch(closeHistory(editor.state.tr));
    }
    dialog.close();
    editor.view.focus();
    toast(
      tr.docChanged
        ? "Image descriptions updated. Undo restores the previous text."
        : "No descriptions changed.",
    );
  });
}
