import { PDFDocument, StandardFonts, rgb, degrees } from "./vendor/pdf-lib.mjs";

export function fromViewport(viewport, x, y, width, height) {
  const [a, b] = viewport.convertToPdfPoint(x, y);
  const [c, d] = viewport.convertToPdfPoint(x + width, y + height);
  return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
}

export function toViewport(viewport, [x, y, w, h]) {
  const [a, b, c, d] = viewport.convertToViewportRectangle([
    x,
    y,
    x + w,
    y + h,
  ]);
  return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
}

function wrap(value, font, size, width) {
  const result = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
        continue;
      }
      if (line) result.push(line);
      line = "";
      for (const ch of word) {
        if (line && font.widthOfTextAtSize(line + ch, size) > width) {
          result.push(line);
          line = "";
        }
        line += ch;
      }
    }
    result.push(line);
  }
  return result;
}

export async function exportPdf(bytes, fields, values) {
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const color = rgb(0.04, 0.22, 0.38);
  const native = new Map();
  for (const field of fields) {
    if (field.native) {
      const group = native.get(field.native) ?? [];
      group.push(field);
      native.set(field.native, group);
      continue;
    }
    const value = values[field.id];
    if (!value) continue;
    const page = pages[field.page];
    const [x, y, w, h] = field.box;
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const [width, height] = angle % 180 ? [h, w] : [w, h];
    const position = (u, v) => {
      if (angle === 90) return { x: x + w - v, y: y + u };
      if (angle === 180) return { x: x + w - u, y: y + h - v };
      if (angle === 270) return { x: x + v, y: y + h - u };
      return { x: x + u, y: y + v };
    };
    if (field.type === "checkbox") {
      const size = Math.min(width, height) * 0.2;
      const middle = [width / 2, height / 2];
      for (const slope of [-1, 1]) {
        page.drawLine({
          start: position(middle[0] - size, middle[1] - size * slope),
          end: position(middle[0] + size, middle[1] + size * slope),
          color,
          thickness: 1.2,
        });
      }
      continue;
    }
    const string = String(value);
    const padding = Math.min(3, width * 0.1, height * 0.1);
    let size = Math.min(11, height - 2 * padding);
    let rows;
    try {
      do {
        rows =
          field.type === "multiline"
            ? wrap(string, font, size, width - 2 * padding)
            : [string.replace(/\s+/g, " ")];
        if (
          rows.length * size * 1.15 <= height - 2 * padding &&
          rows.every(
            (row) => font.widthOfTextAtSize(row, size) <= width - 2 * padding,
          )
        )
          break;
        size -= 0.5;
      } while (size >= 4);
    } catch {
      throw new Error(
        `“${field.label}” contains characters unsupported by the export font. Use Latin characters.`,
      );
    }
    if (size < 4)
      throw new Error(
        `“${field.label}” is too long for the PDF field. Shorten it or enlarge the box.`,
      );
    const baseline =
      field.type === "multiline"
        ? height - padding - size
        : (height - size) / 2 + size * 0.2;
    rows.forEach((row, index) =>
      page.drawText(row, {
        ...position(padding, baseline - index * size * 1.15),
        font,
        size,
        color,
        rotate: degrees(angle),
      }),
    );
  }
  if (native.size) {
    const form = doc.getForm();
    for (const [name, group] of native) {
      if (
        group.every(
          (field) => (values[field.id] ?? field.initial) === field.initial,
        )
      )
        continue;
      const [first] = group;
      const value = values[first.id] ?? first.initial;
      try {
        if (first.type === "text" || first.type === "multiline")
          form.getTextField(name).setText(value || undefined);
        if (first.type === "checkbox") {
          const checkbox = form.getCheckBox(name);
          if (value) checkbox.check();
          else checkbox.uncheck();
        }
        if (first.type === "select") {
          const field = form.getField(name);
          if (!value) field.clear();
          else {
            const option = first.options?.find((item) => item.value === value);
            field.select(option?.label ?? value);
          }
        }
        if (first.type === "radio") {
          const radio = form.getRadioGroup(name);
          const selected = group.find((field) => values[field.id]);
          if (selected) {
            const states = radio.acroField
              .getOnValues()
              .map((value) => value.decodeText());
            const option =
              radio.getOptions()[states.indexOf(selected.option)] ??
              selected.option;
            radio.select(option);
          } else radio.clear();
        }
        if (first.type === "checkbox" || first.type === "radio")
          form.getField(name).updateAppearances();
        else form.getField(name).updateAppearances(font);
      } catch {
        throw new Error(
          `Could not export “${first.label}”. Check the value and use Latin characters.`,
        );
      }
    }
  }
  return doc.save({ updateFieldAppearances: false });
}
