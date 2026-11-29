import { copyFile, cp, mkdir, writeFile } from "node:fs/promises";
import { createDemo } from "./demo.mjs";

await cp("src", "dist", { recursive: true });
await mkdir("dist/vendor", { recursive: true });

const vendorFiles = {
  "pdfjs-dist/build/pdf.mjs": "pdf.mjs",
  "pdfjs-dist/build/pdf.worker.mjs": "pdf.worker.mjs",
  "pdfjs-dist/LICENSE": "PDFJS-LICENSE",
  "pdf-lib/dist/pdf-lib.esm.min.js": "pdf-lib.mjs",
  "pdf-lib/LICENSE.md": "PDF-LIB-LICENSE",
};

await Promise.all([
  ...Object.entries(vendorFiles).map(([source, file]) =>
    copyFile(`node_modules/${source}`, `dist/vendor/${file}`),
  ),
  cp("node_modules/pdfjs-dist/standard_fonts", "dist/vendor/standard_fonts", {
    recursive: true,
  }),
  cp("node_modules/pdfjs-dist/cmaps", "dist/vendor/cmaps", { recursive: true }),
  writeFile("dist/demo.pdf", await createDemo()),
]);
