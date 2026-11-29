import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, degrees } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { detectFields, extractGeometry } from "../dist/detect.mjs";
import { exportPdf, fromViewport, toViewport } from "../dist/pdf.mjs";
import { createDemo } from "../scripts/demo.mjs";

async function inspect(bytes, handler) {
  const document = await pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    standardFontDataUrl: "./node_modules/pdfjs-dist/standard_fonts/",
  }).promise;
  try {
    return await handler(await document.getPage(1));
  } finally {
    await document.destroy();
  }
}
async function extract(page) {
  const [operators, content, annotations] = await Promise.all([
    page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }),
    page.getTextContent(),
    page.getAnnotations(),
  ]);
  return detectFields({
    ...extractGeometry(operators, pdfjs.OPS),
    items: content.items,
    annotations,
    view: page.view,
    page: 0,
  });
}
test("detects printed text fields, segmented digits, choices and table cells", async () => {
  const fields = await inspect(await createDemo(), extract);
  assert.equal(fields.length, 18);
  assert.equal(fields.filter((f) => f.maxLength === 1).length, 8);
  assert.equal(fields.filter((f) => f.type === "checkbox").length, 3);
  assert.deepEqual(
    fields.find((f) => f.label === "Contact name")?.box,
    [36, 351, 198, 29],
  );
  assert.ok(fields.some((f) => f.type === "multiline" && f.label === "Notes"));
  assert.equal(fields.filter((f) => [144, 166].includes(f.box[1])).length, 4);
});
test("stamps the value in the correct box and keeps original searchable content", async () => {
  const original = await createDemo();
  const fields = await inspect(original, extract);
  const contact = fields.find((field) => field.label === "Contact name");
  const completed = await exportPdf(original, fields, {
    [contact.id]: "Danial Aqil",
  });
  await inspect(completed, async (page) => {
    const items = (await page.getTextContent()).items;
    assert.ok(items.some((item) => item.str === "Equipment intake"));
    const value = items.find((item) => item.str === "Danial Aqil");
    assert.ok(value);
    assert.ok(Math.abs(value.transform[4] - 39) < 0.2);
    assert.ok(value.transform[5] > 351 && value.transform[5] < 380);
  });
});
test("keeps a rotated, cropped page and positions text within the reviewed box", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([460, 510]);
  page.setCropBox(14, 31, 390, 412);
  page.setRotation(degrees(90));
  const original = await doc.save();
  const intended = [40, 55, 125, 28];
  const box = await inspect(original, (p) =>
    fromViewport(p.getViewport({ scale: 1 }), ...intended),
  );
  const field = { id: "r", page: 0, label: "Rotated field", type: "text", box };
  const completed = await exportPdf(original, [field], { r: "Rotated answer" });
  await inspect(completed, async (exported) => {
    assert.equal(exported.rotate, 90);
    assert.deepEqual(exported.view, [14, 31, 404, 443]);
    assert.deepEqual(
      toViewport(exported.getViewport({ scale: 1 }), box),
      intended,
    );
    const value = (await exported.getTextContent()).items.find(
      (item) => item.str === "Rotated answer",
    );
    assert.ok(value);
    const point = exported
      .getViewport({ scale: 1 })
      .convertToViewportPoint(...value.transform.slice(4));
    assert.ok(Math.abs(point[0] - 43) < 0.3);
    assert.ok(point[1] > 55 && point[1] < 83);
    assert.ok(value.transform[1] > 0);
  });
});
test("fills native text, checkbox, radio and dropdown fields", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([390, 280]);
  const form = doc.getForm();
  form
    .createTextField("name")
    .addToPage(page, { x: 20, y: 230, width: 140, height: 24 });
  form
    .createCheckBox("approved")
    .addToPage(page, { x: 20, y: 180, width: 15, height: 15 });
  const radio = form.createRadioGroup("delivery");
  radio.addOptionToPage("pickup", page, {
    x: 20,
    y: 130,
    width: 15,
    height: 15,
  });
  radio.addOptionToPage("mail", page, { x: 50, y: 130, width: 15, height: 15 });
  const select = form.createDropdown("status");
  select.setOptions(["New", "Ready"]);
  select.addToPage(page, { x: 20, y: 80, width: 120, height: 22 });
  const bytes = await doc.save();
  const fields = await inspect(bytes, extract);
  assert.equal(fields.length, 5);
  assert.equal(fields.filter((field) => field.native).length, 5);
  const values = Object.fromEntries(
    fields.map((field) => [
      field.id,
      {
        name: "Danial",
        approved: true,
        status: "Ready",
        delivery: field.option === "1",
      }[field.native],
    ]),
  );
  const output = (
    await PDFDocument.load(await exportPdf(bytes, fields, values))
  ).getForm();
  assert.equal(output.getTextField("name").getText(), "Danial");
  assert.equal(output.getCheckBox("approved").isChecked(), true);
  assert.equal(output.getRadioGroup("delivery").getSelected(), "mail");
  assert.deepEqual(output.getDropdown("status").getSelected(), ["Ready"]);
});
test("rejects overflow and unsupported glyphs before returning a PDF", async () => {
  const bytes = await createDemo();
  const field = {
    id: "tiny",
    page: 0,
    label: "Tiny box",
    box: [40, 40, 12, 14],
    type: "text",
  };
  await assert.rejects(
    exportPdf(bytes, [field], { tiny: "Too much information" }),
    /too long/,
  );
  await assert.rejects(
    exportPdf(bytes, [field], { tiny: "🙂" }),
    /unsupported/,
  );
});
