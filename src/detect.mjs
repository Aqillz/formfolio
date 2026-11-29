const MIN_WIDTH = 9;
const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;

export function extractGeometry(list, ops) {
  let matrix = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const lines = [];
  const rectangles = [];
  const point = (x, y) => [
    matrix[0] * x + matrix[2] * y + matrix[4],
    matrix[1] * x + matrix[3] * y + matrix[5],
  ];
  const line = (a, b) => {
    if (lines.length < 3500 && (near(a[0], b[0], 0.5) || near(a[1], b[1], 0.5)))
      lines.push([a, b]);
  };
  for (const [index, op] of list.fnArray.entries()) {
    const args = list.argsArray[index];
    if (op === ops.save || op === ops.paintFormXObjectBegin) stack.push(matrix);
    if (op === ops.restore || op === ops.paintFormXObjectEnd)
      matrix = stack.pop() ?? matrix;
    const transform =
      op === ops.transform
        ? args
        : op === ops.paintFormXObjectBegin
          ? args[0]
          : null;
    if (transform) {
      const [a, b, c, d, x, y] = transform;
      const [p, q, r, s] = matrix;
      matrix = [
        p * a + r * b,
        q * a + s * b,
        p * c + r * d,
        q * c + s * d,
        ...point(x, y),
      ];
    }
    if (op !== ops.constructPath) continue;
    const [path, coords] = args;
    let cursor = 0;
    let current;
    let start;
    for (const command of path) {
      if (command === ops.rectangle) {
        const [x, y, width, height] = coords.slice(cursor, cursor + 4);
        cursor += 4;
        const corners = [
          point(x, y),
          point(x + width, y),
          point(x + width, y + height),
          point(x, y + height),
        ];
        corners.forEach((corner, i) => line(corner, corners[(i + 1) % 4]));
        if (
          near(corners[0][1], corners[1][1], 0.5) &&
          near(corners[1][0], corners[2][0], 0.5)
        ) {
          const [a, c] = [corners[0], corners[2]];
          rectangles.push([
            Math.min(a[0], c[0]),
            Math.min(a[1], c[1]),
            Math.abs(c[0] - a[0]),
            Math.abs(c[1] - a[1]),
          ]);
        }
        current = start = corners[0];
      } else if (command === ops.moveTo || command === ops.lineTo) {
        const next = point(coords[cursor++], coords[cursor++]);
        if (command === ops.lineTo && current) line(current, next);
        else start = next;
        current = next;
      } else if (command === ops.closePath && start && current) {
        line(current, start);
        current = start;
      } else if ([ops.curveTo, ops.curveTo2, ops.curveTo3].includes(command)) {
        cursor += command === ops.curveTo ? 6 : 4;
        current = point(coords[cursor - 2], coords[cursor - 1]);
      }
    }
  }
  return { lines, rectangles };
}

function findLabel([x, y, w, h], items, choice) {
  const aligned = items.filter(
    (t) => Math.abs(t.y - (y + h / 2)) < Math.max(9, Math.min(h / 2, 16)),
  );
  const right = aligned
    .filter((t) => t.x >= x + w - 1 && t.x - x - w < 55)
    .sort((a, b) => a.x - b.x)[0];
  const left = aligned
    .filter((t) => t.x + t.w <= x + 3 && x - t.x - t.w < 125)
    .sort((a, b) => b.x + b.w - a.x - a.w)[0];
  const above = items
    .filter(
      (t) =>
        t.y >= y + h && t.y - y - h < 32 && t.x < x + w && t.x + t.w >= x - 12,
    )
    .sort((a, b) => a.y - b.y || Math.abs(a.x - x) - Math.abs(b.x - x))[0];
  return (choice ? (right ?? left ?? above) : (left ?? above))?.str.replace(
    /:\s*$/,
    "",
  );
}

export function detectFields({
  lines,
  rectangles,
  items,
  annotations = [],
  view,
  page,
}) {
  const fields = [];
  const text = items
    .filter((t) => t.str?.trim())
    .map((t) => ({
      str: t.str.trim(),
      x: t.transform[4],
      y: t.transform[5],
      w: t.width,
    }));
  const [left, bottom, right, top] = view;
  const add = (box, type, extras = {}) => {
    const [x, y, w, h] = box;
    if (
      x < left - 1 ||
      y < bottom - 1 ||
      x + w > right + 1 ||
      y + h > top + 1 ||
      w < 3 ||
      h < 3
    )
      return;
    if (
      !extras.native &&
      fields.some((f) => {
        const [a, b, c, d] = f.box;
        const overlap =
          Math.max(0, Math.min(x + w, a + c) - Math.max(x, a)) *
          Math.max(0, Math.min(y + h, b + d) - Math.max(y, b));
        return overlap / Math.min(w * h, c * d) > 0.7;
      })
    )
      return;
    fields.push({
      page,
      box,
      type,
      label: findLabel(box, text, type === "checkbox") ?? "",
      ...extras,
    });
  };
  for (const item of annotations) {
    const [x, y, r, t] = item.rect ?? [];
    const type =
      item.fieldType === "Tx"
        ? item.multiLine
          ? "multiline"
          : "text"
        : item.fieldType === "Btn" && item.checkBox
          ? "checkbox"
          : item.fieldType === "Ch" && !item.multiSelect
            ? "select"
            : item.fieldType === "Btn" && item.radioButton
              ? "radio"
              : null;
    if (type && item.fieldName && !item.readOnly && !item.password) {
      add([x, y, r - x, t - y], type, {
        label: item.alternativeText || item.fieldName,
        native: item.fieldName,
        option: item.buttonValue,
        optionLabel:
          type === "radio"
            ? findLabel([x, y, r - x, t - y], text, true)
            : undefined,
        options: item.options?.map((o) => ({
          value: o.exportValue,
          label: o.displayValue,
        })),
        initial:
          type === "checkbox"
            ? item.fieldValue !== "Off" && Boolean(item.fieldValue)
            : type === "radio"
              ? item.fieldValue === item.buttonValue
              : Array.isArray(item.fieldValue)
                ? (item.fieldValue[0] ?? "")
                : (item.fieldValue ?? ""),
      });
    }
  }

  const horizontal = lines
    .filter(
      ([a, b]) => near(a[1], b[1], 0.5) && Math.abs(a[0] - b[0]) >= MIN_WIDTH,
    )
    .map(([a, b]) => [Math.min(a[0], b[0]), Math.max(a[0], b[0]), a[1]]);
  const vertical = lines
    .filter(([a, b]) => near(a[0], b[0], 0.5) && Math.abs(a[1] - b[1]) >= 8)
    .map(([a, b]) => [Math.min(a[1], b[1]), Math.max(a[1], b[1]), a[0]]);
  const occupied = ([x, y, w, h]) =>
    text.some(
      (t) =>
        t.x < x + w - 3 && t.x + t.w > x + 3 && t.y > y + 2 && t.y < y + h - 2,
    );
  const candidates = [...rectangles];
  for (const [a, b, y] of horizontal.slice(0, 300)) {
    const crosses = vertical
      .filter(
        ([lo, hi, x]) => lo <= y + 1 && hi >= y - 1 && x >= a - 1 && x <= b + 1,
      )
      .sort((p, q) => p[2] - q[2])
      .filter((row, i, all) => !i || !near(row[2], all[i - 1][2], 0.7));
    for (let i = 1; i < crosses.length; i++) {
      const [lo1, hi1, x1] = crosses[i - 1];
      const [lo2, hi2, x2] = crosses[i];
      const next = horizontal.reduce(
        (best, [l, r, z]) =>
          z > y + 7 &&
          z < best &&
          z <= Math.min(hi1, hi2) + 1 &&
          y >= Math.max(lo1, lo2) - 1 &&
          l <= x1 + 1 &&
          r >= x2 - 1
            ? z
            : best,
        Infinity,
      );
      if (Number.isFinite(next)) candidates.push([x1, y, x2 - x1, next - y]);
    }
  }
  const smallBoxes = candidates.filter(
    ([, , w, h]) => w >= 7 && h >= 7 && w <= 17 && h <= 17 && near(w, h, 4),
  );
  for (const box of candidates.sort((a, b) => a[2] * a[3] - b[2] * b[3])) {
    if (fields.length >= 150) break;
    const [x, y, w, h] = box;
    if (w < 7 || h < 7 || h > 180 || occupied(box)) continue;
    const square = smallBoxes.includes(box);
    const adjacent =
      square &&
      smallBoxes.some(
        ([a, b, c, d]) =>
          near(y, b, 2) &&
          near(h, d, 2) &&
          (near(a + c, x, 2) || near(x + w, a, 2)),
      );
    const type =
      square && !adjacent
        ? "checkbox"
        : h > 32 && w > 55
          ? "multiline"
          : "text";
    add(box, type, adjacent ? { maxLength: 1 } : {});
  }
  for (const [a, b, y] of horizontal) {
    if (fields.length >= 150) break;
    const box = [a, y + 1, b - a, 16];
    if (
      b - a >= 30 &&
      b - a < (right - left) * 0.82 &&
      y > bottom + 15 &&
      !occupied(box) &&
      findLabel(box, text, false)
    )
      add(box, "text");
  }
  fields.sort(
    (a, b) =>
      Math.round((b.box[1] + b.box[3]) / 6) -
        Math.round((a.box[1] + a.box[3]) / 6) || a.box[0] - b.box[0],
  );
  const labels = new Map();
  for (const [index, field] of fields.entries()) {
    field.id = `p${page + 1}-f${index + 1}`;
    field.label ||= `Field ${index + 1}`;
    if (!field.native) {
      const count = (labels.get(field.label) ?? 0) + 1;
      labels.set(field.label, count);
      if (count > 1) field.label += ` (${count})`;
    }
  }
  return fields;
}
