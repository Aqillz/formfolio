import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function createDemo() {
  const doc = await PDFDocument.create();
  doc.setTitle("Workshop intake");
  const page = doc.addPage([490, 530]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.21, 0.25);
  const rule = rgb(0.42, 0.5, 0.5);
  const text = (label, x, y, size = 11, font = regular) =>
    page.drawText(label, { x, y, size, font, color: ink });
  const box = (x, y, width, height) =>
    page.drawRectangle({
      x,
      y,
      width,
      height,
      borderColor: rule,
      borderWidth: 0.7,
    });
  const line = (x, y, endX, endY) =>
    page.drawLine({
      start: { x, y },
      end: { x: endX, y: endY },
      color: rule,
      thickness: 0.7,
    });
  text("COMMUNITY REPAIR WORKSHOP", 36, 488, 10, bold);
  text("Equipment intake", 36, 455, 26, bold);
  text("Complete one form for each item dropped off.", 36, 432);
  line(36, 414, 454, 414);
  text("Contact name", 36, 387);
  box(36, 351, 198, 29);
  text("Phone number", 256, 387);
  box(256, 351, 198, 29);
  text("Received on (DDMMYYYY)", 36, 325);
  for (let i = 0; i < 8; i++) box(36 + i * 15, 302, 15, 15);
  text("Services requested", 36, 276, 11, bold);
  box(36, 250, 12, 12);
  text("Inspection", 55, 251);
  box(184, 250, 12, 12);
  text("Repair", 203, 251);
  box(317, 250, 12, 12);
  text("Cleanup", 336, 251);
  text("Equipment and condition", 36, 222, 11, bold);
  text("Item", 43, 196);
  text("Condition at intake", 239, 196);
  for (const y of [188, 166, 144]) line(36, y, 454, y);
  for (const x of [36, 232, 454]) line(x, 144, x, 188);
  text("Notes", 36, 119, 11, bold);
  box(36, 44, 418, 66);
  return doc.save();
}
