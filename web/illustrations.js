import { $, field, modal, form, submit, dialog, e } from "./ui.js";
import { graphFields, graphControls, png } from "./graph-controls.js";
import { renderChart } from "./chart.js";
import { graphData } from "./graph-data.js";

function storedGraph(value) {
  try {
    const { rows, labels } = JSON.parse(value);
    if (
      !Array.isArray(rows) ||
      rows.length > 1000 ||
      !Array.isArray(labels) ||
      labels.length !== 2 ||
      rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== 2 ||
          row.some((x) => typeof x !== "number"),
      )
    )
      throw Error();
    return graphData(rows.map((r) => r.join(",")).join("\n"), ...labels);
  } catch {
    throw Error(
      "This figure has no usable dataset. Insert a new graph from the original observations.",
    );
  }
}
export function graphDialog(editor, insert) {
  const { doc, selection } = editor.state;
  const image =
    selection.node?.type.name === "image" && selection.node.attrs.plot
      ? selection.node
      : null;
  const seed = image ? storedGraph(image.attrs.plot) : null;
  modal(
    image ? "Edit graph" : "Graph from measurements",
    form(
      "plotForm",
      "<p>Data stays editable in this workspace. Word and PDF show a snapshot. Select a graph and choose this tool again to revise it.</p>" +
        graphFields(seed) +
        '<div aria-live="polite" id="plotPreview"></div>' +
        field(
          "alt",
          "Describe the trend",
          image?.attrs.alt ?? "",
          "text",
          "required maxlength=500",
        ) +
        (image
          ? ""
          : field("caption", "Caption", "", "text", "required maxlength=300")),
      image ? "Update graph" : "Insert graph",
    ),
  );
  const formNode = $("#plotForm"),
    preview = $("#plotPreview");
  const chart = (data, exporting) =>
    renderChart(
      { page: { type: "graph" }, e },
      data.rows,
      data.labels,
      0,
      false,
      exporting,
    );
  function draw() {
    try {
      preview.innerHTML = chart(read(), false);
      preview.querySelector("svg").style.maxWidth = "100%";
    } catch (error) {
      preview.textContent = error.message;
    }
  }
  const read = graphControls(formNode, draw, draw);
  draw();
  submit(formNode, async (d) => {
    const dataset = read(),
      alt = d.alt.trim();
    if (!alt || (!image && !d.caption.trim()))
      throw Error("Describe the figure and give it a caption.");
    const src = await png(chart(dataset, true));
    if (!dialog.open || !formNode.isConnected) return;
    if (
      !editor.isEditable ||
      editor.state.doc !== doc ||
      !selection.eq(editor.state.selection)
    )
      throw Error("The document changed. Reopen the graph tool.");
    if (JSON.stringify(read()) !== JSON.stringify(dataset))
      throw Error("Data changed. Review and submit again.");
    const attrs = { src, alt, plot: JSON.stringify(dataset) };
    if (image)
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(selection.from, null, {
          ...image.attrs,
          ...attrs,
        }),
      );
    else insert({ type: "image", attrs }, d.caption);
    dialog.close();
  });
}
