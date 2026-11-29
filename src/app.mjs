import * as pdfjs from "./vendor/pdf.mjs";
import { detectFields, extractGeometry } from "./detect.mjs";
import { exportPdf, fromViewport, toViewport } from "./pdf.mjs";
import * as drafts from "./storage.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "./vendor/pdf.worker.mjs",
  import.meta.url,
).href;
const $ = (id) => document.getElementById(id);
const element = (tag, value) => {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  return node;
};
function button(text, handler) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", handler);
  return node;
}
function notice(text, error = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
}
let record;
let pdf;
let page = 0;
let viewport;
let changing = false;
let edit;
let dirty = false;
const overlay = $("overlay");
const canvas = $("canvas");
const help = $("field-help");
const defaults = (field) =>
  field.initial ?? (["checkbox", "radio"].includes(field.type) ? false : "");
const protectChanges = () =>
  !dirty || confirm("Discard unsaved changes to this entry?");
window.addEventListener("beforeunload", (event) => {
  if (dirty) event.preventDefault();
});
function setBusy(value) {
  changing = value;
  for (const id of [
    "upload",
    "demo",
    "recent",
    "add",
    "save",
    "export",
    "prev",
    "next",
  ])
    $(id).disabled = value;
  if (!value && pdf) {
    $("prev").disabled = page === 0;
    $("next").disabled = page === pdf.numPages - 1;
  }
}

async function refreshRecent() {
  const select = $("recent");
  select.replaceChildren(new Option("Saved documents", ""));
  for (const id of await drafts.keys()) {
    const name = id.slice(65);
    select.append(new Option(name, id));
  }
}
refreshRecent().catch(() =>
  notice("Browser storage is unavailable. You can still export PDFs.", true),
);

async function openFile(bytes, name, saved) {
  if (changing) return;
  setBusy(true);
  notice("Reading document…");
  let next;
  try {
    if (bytes.byteLength > 15 * 1024 * 1024)
      throw new Error("Choose a PDF smaller than 15 MB.");
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const id = digest + ":" + name;
    next = await pdfjs.getDocument({
      data: bytes.slice(),
      isEvalSupported: false,
      standardFontDataUrl: new URL("./vendor/standard_fonts/", import.meta.url)
        .href,
      cMapUrl: new URL("./vendor/cmaps/", import.meta.url).href,
      cMapPacked: true,
    }).promise;
    if (next.numPages > 30)
      throw new Error("Choose a PDF with 30 pages or fewer.");
    const previous = saved ?? (await drafts.get(id).catch(() => undefined));
    const fields = [];
    if (!previous) {
      for (let i = 0; i < next.numPages; i++) {
        const pdfPage = await next.getPage(i + 1);
        const [operatorList, content, annotations] = await Promise.all([
          pdfPage.getOperatorList({
            annotationMode: pdfjs.AnnotationMode.DISABLE,
          }),
          pdfPage.getTextContent(),
          pdfPage.getAnnotations(),
        ]);
        fields.push(
          ...detectFields({
            ...extractGeometry(operatorList, pdfjs.OPS),
            items: content.items,
            annotations,
            view: pdfPage.view,
            page: i,
          }),
        );
      }
    }
    await pdf?.destroy();
    pdf = next;
    record = previous ?? {
      id,
      name,
      bytes,
      fields,
      values: Object.fromEntries(fields.map((f) => [f.id, defaults(f)])),
    };
    page = 0;
    dirty = false;
    edit = null;
    $("filename").textContent = name;
    for (const id of ["pages", "sheet", "add", "actions"]) $(id).hidden = false;
    $("empty-preview").hidden = true;
    await showPage();
    showFields();
    notice(
      previous
        ? "Saved entry restored."
        : record.fields.length
          ? "Review the highlighted fields before filling the form."
          : "No fields detected. Use Add field to mark the areas you want to fill.",
    );
  } catch (error) {
    if (next && next !== pdf) await next.destroy();
    notice(
      error.name === "PasswordException"
        ? "Password-protected PDFs are unsupported."
        : error.message,
      true,
    );
  } finally {
    setBusy(false);
  }
}

async function showPage() {
  const pdfPage = await pdf.getPage(page + 1);
  const base = pdfPage.getViewport({ scale: 1 });
  viewport = base;
  const scale = Math.min(2, 1600 / Math.max(base.width, base.height));
  const renderView = pdfPage.getViewport({ scale });
  canvas.width = Math.ceil(renderView.width);
  canvas.height = Math.ceil(renderView.height);
  $("sheet").style.maxWidth = base.width + "px";
  const rendering = pdfPage.render({
    canvasContext: canvas.getContext("2d"),
    viewport: renderView,
  });
  await rendering.promise;
  $("page").textContent = `${page + 1} / ${pdf.numPages}`;
  showOverlay();
}

function percentBox(node, [x, y, w, h]) {
  Object.assign(node.style, {
    left: (x / viewport.width) * 100 + "%",
    top: (y / viewport.height) * 100 + "%",
    width: (w / viewport.width) * 100 + "%",
    height: (h / viewport.height) * 100 + "%",
  });
}
function showOverlay() {
  overlay.replaceChildren();
  overlay.classList.toggle("drawing", Boolean(edit?.drawing));
  for (const field of record.fields.filter((field) => field.page === page)) {
    const marker = button("", () => $(field.id)?.focus());
    marker.className = "marker";
    marker.title = field.label;
    marker.setAttribute("aria-label", field.label);
    marker.dataset.field = field.id;
    percentBox(marker, toViewport(viewport, field.box));
    overlay.append(marker);
  }
}
function changeValue(field, value) {
  for (const other of record.fields) {
    if (other.id === field.id) record.values[other.id] = value;
    else if (field.native && field.native === other.native) {
      if (field.type === "radio")
        record.values[other.id] = other.option === field.option;
      else record.values[other.id] = value;
      const input = $(other.id);
      if (input?.type === "checkbox" || input?.type === "radio")
        input.checked = record.values[other.id];
      else if (input) input.value = value;
    }
  }
  dirty = true;
}

function showFields() {
  const fields = record.fields.filter((field) => field.page === page);
  $("count").textContent =
    `${fields.length} on this page · ${record.fields.length} total`;
  help.textContent = edit?.drawing
    ? "Drag a rectangle over the document. You can also enter a box as percentages using the keyboard."
    : fields.length
      ? "Select a highlight to jump to its field."
      : "No fields on this page. Add a field to get started.";
  const container = $("fields");
  container.replaceChildren();
  for (const field of fields) {
    const wrapper = element("div");
    wrapper.className = "field";
    const row = element("div");
    row.className = "row";
    const label = element(
      "label",
      field.type === "radio"
        ? field.label + " · " + (field.optionLabel || field.option)
        : field.label,
    );
    label.htmlFor = field.id;
    row.append(label);
    if (!field.native) row.append(button("Edit", () => openEditor(field)));
    const input = element(
      field.type === "multiline"
        ? "textarea"
        : field.type === "select"
          ? "select"
          : "input",
    );
    input.id = field.id;
    if (field.type === "checkbox" || field.type === "radio") {
      input.type = field.type;
      if (field.type === "radio") input.name = field.native;
      input.checked = Boolean(record.values[field.id]);
    } else {
      if (field.type === "select") {
        input.append(
          new Option("Select an option", ""),
          ...(field.options ?? []).map(
            (option) => new Option(option.label, option.value),
          ),
        );
      }
      if (field.maxLength) input.maxLength = field.maxLength;
      input.value = record.values[field.id] ?? "";
    }
    input.addEventListener("input", () =>
      changeValue(
        field,
        ["radio", "checkbox"].includes(field.type)
          ? input.checked
          : input.value,
      ),
    );
    const marker = overlay.querySelector(`[data-field="${field.id}"]`);
    input.addEventListener("focus", () => marker?.classList.add("active"));
    input.addEventListener("blur", () => marker?.classList.remove("active"));
    wrapper.append(row, input);
    container.append(wrapper);
  }
}

function exitEditor() {
  edit = null;
  $("edit").replaceChildren();
  showOverlay();
  showFields();
}

function openEditor(field) {
  edit = { drawing: true };
  showOverlay();
  showFields();
  const form = element("form");
  form.className = "editor";
  const label = element("input");
  label.required = true;
  label.maxLength = 100;
  label.value = field?.label ?? "";
  const type = element("select");
  type.append(
    new Option("Text", "text"),
    new Option("Multi-line text", "multiline"),
    new Option("Checkbox", "checkbox"),
  );
  type.value = field?.type ?? "text";
  function labeled(text, input) {
    const wrapper = element("label", text);
    wrapper.append(input);
    form.append(wrapper);
  }
  labeled("Field label", label);
  labeled("Field type", type);
  const box = element("input");
  box.required = true;
  box.placeholder = "10, 20, 35, 8";
  labeled("Position (% from left, top, width, height)", box);
  const toPercent = ([x, y, w, h]) =>
    [
      x / viewport.width,
      y / viewport.height,
      w / viewport.width,
      h / viewport.height,
    ]
      .map((value) => +(value * 100).toFixed(2))
      .join(", ");
  if (field) box.value = toPercent(toViewport(viewport, field.box));
  edit.setBox = (coordinates) => {
    box.value = toPercent(coordinates);
  };
  const apply = element("button", "Apply field");
  apply.className = "primary";
  form.append(apply, button("Cancel", exitEditor));
  if (field)
    form.append(
      button("Remove field", () => {
        record.fields = record.fields.filter((item) => item !== field);
        delete record.values[field.id];
        dirty = true;
        exitEditor();
      }),
    );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const parts = box.value
      .split(",")
      .map((value) => (value.trim() === "" ? NaN : Number(value)));
    const [x, y, w, h] = parts;
    if (
      parts.length !== 4 ||
      !parts.every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x + w > 100.02 ||
      y + h > 100.02
    ) {
      notice("Enter four percentages for a box inside the PDF page.", true);
      return;
    }
    const coords = fromViewport(
      viewport,
      (x * viewport.width) / 100,
      (y * viewport.height) / 100,
      (w * viewport.width) / 100,
      (h * viewport.height) / 100,
    );
    if (coords[2] < 3 || coords[3] < 3) {
      notice(
        "The field box must be at least 3 PDF points wide and high.",
        true,
      );
      return;
    }
    const revised = {
      ...field,
      id: field?.id ?? "f-" + crypto.randomUUID(),
      page,
      box: coords,
      label: label.value.trim() || "Field",
      type: type.value,
    };
    if (!field) record.fields.push(revised);
    else record.fields[record.fields.indexOf(field)] = revised;
    if (!field || field.type !== revised.type)
      record.values[revised.id] = defaults(revised);
    dirty = true;
    exitEditor();
    notice("Field updated. Save the entry to keep the changes.");
    $(revised.id)?.focus();
  });
  $("edit").replaceChildren(form);
  label.focus();
}

let drag;
function dragPoint(event) {
  const rect = overlay.getBoundingClientRect();
  return [
    Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) *
      viewport.width,
    Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) *
      viewport.height,
  ];
}
overlay.addEventListener("pointerdown", (event) => {
  if (!edit?.drawing || event.button !== 0) return;
  overlay.setPointerCapture(event.pointerId);
  const selection = element("div");
  selection.className = "selection";
  overlay.append(selection);
  drag = { start: dragPoint(event), selection };
});
function dragBox(event) {
  const [a, b] = drag.start;
  const [c, d] = dragPoint(event);
  return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
}
overlay.addEventListener("pointermove", (event) => {
  if (drag) percentBox(drag.selection, dragBox(event));
});
overlay.addEventListener("pointerup", (event) => {
  if (!drag) return;
  const box = dragBox(event);
  if (box[2] >= 3 && box[3] >= 3) edit?.setBox(box);
  drag.selection.remove();
  drag = null;
});
overlay.addEventListener("pointercancel", () => {
  drag?.selection.remove();
  drag = null;
});

$("upload").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file && protectChanges()) {
    if (file.size > 15 * 1024 * 1024)
      notice("Choose a PDF smaller than 15 MB.", true);
    else await openFile(new Uint8Array(await file.arrayBuffer()), file.name);
  }
});
$("demo").onclick = async () => {
  if (!protectChanges()) return;
  try {
    const response = await fetch("./demo.pdf");
    if (!response.ok) throw new Error("The demo PDF could not be loaded.");
    await openFile(
      new Uint8Array(await response.arrayBuffer()),
      "Workshop intake.pdf",
    );
  } catch (error) {
    notice(error.message, true);
  }
};
$("recent").onchange = async (event) => {
  const id = event.target.value;
  event.target.value = "";
  if (!id || !protectChanges()) return;
  try {
    const saved = await drafts.get(id);
    if (saved) await openFile(saved.bytes, saved.name, saved);
  } catch (error) {
    notice(error.message, true);
  }
};
async function navigate(change) {
  if (changing) return;
  setBusy(true);
  exitEditor();
  page += change;
  try {
    await showPage();
    showFields();
  } catch (error) {
    notice(error.message, true);
  } finally {
    setBusy(false);
  }
}
$("prev").onclick = () => navigate(-1);
$("next").onclick = () => navigate(1);
$("add").onclick = () => openEditor();
$("save").onclick = async () => {
  try {
    await drafts.save(record);
    dirty = false;
    await refreshRecent();
    notice("Entry saved in this browser.");
  } catch (error) {
    notice(
      "Could not save the entry. Browser storage may be full or disabled.",
      true,
    );
  }
};
$("export").onclick = async () => {
  setBusy(true);
  try {
    const bytes = await exportPdf(record.bytes, record.fields, record.values);
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/pdf" }),
    );
    const link = element("a");
    link.href = url;
    link.download = record.name.replace(/\.pdf$/i, "") + " - completed.pdf";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notice("Completed PDF exported.");
  } catch (error) {
    notice(error.message, true);
  } finally {
    setBusy(false);
  }
};
