import { field, select, convert, e } from "./ui.js";
import { inspectColumns, series, graphData } from "./graph-data.js";

export function graphFields(seed) {
  return (
    field(
      "x",
      "Horizontal label",
      seed?.labels[0] ?? "Time (s)",
      "text",
      'maxlength="48"',
    ) +
    field(
      "y",
      "Vertical label",
      seed?.labels[1] ?? "Temperature (°C)",
      "text",
      'maxlength="34"',
    ) +
    field(
      "pairs",
      "One x,y pair per line",
      seed?.rows.map((row) => row.join(",")).join("\n") ??
        "0,20\n1,25\n2,33\n3,35",
      "area",
    ) +
    field(
      "data",
      "Import CSV or XLSX (active worksheet)",
      "",
      "file",
      'accept=".csv,.xlsx"',
    ) +
    '<div class="stack" id="mapping" hidden></div><small role="status" id="mappingStatus"></small>'
  );
}

// Leave the draft alone until the user confirms a valid column mapping.
export function graphControls(container, invalidate, ready) {
  const find = (s) => container.querySelector(s);
  const pairs = find("[name=pairs]"),
    x = find("[name=x]"),
    y = find("[name=y]"),
    file = find("[name=data]"),
    mapping = find("#mapping"),
    status = find("#mappingStatus");
  let revision = 0,
    pending = false;
  function clear() {
    revision++;
    pending = false;
    file.value = "";
    mapping.hidden = true;
    mapping.replaceChildren();
    status.textContent = "";
  }
  [x, y, pairs].forEach((input) =>
    input.addEventListener("input", () => {
      clear();
      invalidate();
    }),
  );
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    clear();
    pending = true;
    invalidate();
    const id = revision;
    status.textContent = "Reading worksheet…";
    mapping.hidden = false;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel import";
    cancel.onclick = () => {
      clear();
      ready();
    };
    mapping.append(cancel);
    try {
      if (!/\.(csv|xlsx)$/i.test(selected.name))
        throw Error("Choose CSV or XLSX.");
      const result = await convert(selected);
      if (id !== revision || !container.isConnected) return;
      const doc = new DOMParser().parseFromString(result.html, "text/html");
      const rows = Array.from(doc.querySelectorAll("tr"), (r) =>
        Array.from(r.cells, (c) => c.textContent.trim()),
      );
      const info = inspectColumns(rows);
      const options = Array.from({ length: info.width }, (_, i) => [
        i,
        i + 1 + " · " + (rows[0][i] || "Blank").slice(0, 45),
      ]);
      mapping.innerHTML =
        '<label><input name="hasHeader" type="checkbox" ' +
        (info.header ? "checked" : "") +
        "> First row contains axis labels</label>" +
        select("horizontal", "X column · first row", options, info.x) +
        select("vertical", "Y column · first row", options, info.y) +
        '<div id="sampleRows"></div><button id="applyData" type="button">Use selected columns</button>';
      mapping.append(cancel);
      const apply = find("#applyData"),
        sample = find("#sampleRows");
      function preview() {
        const cols = [
            +find("[name=horizontal]").value,
            +find("[name=vertical]").value,
          ],
          header = find("[name=hasHeader]").checked;
        apply.disabled = true;
        sample.replaceChildren();
        try {
          const values = series(rows, ...cols, header);
          const labels = cols.map((c, i) =>
            header ? rows[0][c] || ["x", "y"][i] : ["x", "y"][i],
          );
          sample.innerHTML =
            "<small>" +
            e(labels.join(" / ")) +
            "</small><br>" +
            values
              .slice(0, 3)
              .map((r) => e(r.join(", ")))
              .join("<br>");
          status.textContent =
            values.length + " pairs ready. Applying replaces the data above.";
          apply.disabled = false;
          apply.onclick = () => {
            x.value = labels[0];
            y.value = labels[1];
            pairs.value = values.map((row) => row.join(",")).join("\n");
            clear();
            ready();
          };
        } catch (error) {
          status.textContent = error.message;
        }
      }
      mapping.onchange = preview;
      preview();
    } catch (error) {
      if (id === revision) status.textContent = error.message;
    }
  };
  return () => {
    if (pending) throw Error("Apply or cancel the worksheet import first.");
    return graphData(pairs.value, x.value, y.value);
  };
}

export async function png(svg) {
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 1120;
  canvas.height = 576;
  canvas.getContext("2d").drawImage(image, 0, 0, 1120, 576);
  return canvas.toDataURL();
}
