# Formfolio

Formfolio turns searchable PDFs into reusable digital forms. It detects candidate fields, lets you review and fill them, and writes answers into a copy of the original PDF. PDFs and saved entries stay in your browser.

[Live demo](https://aqillz.github.io/formfolio/) · [Source repository](https://github.com/Aqillz/formfolio) · [Danial Aqil](https://danial-aqil.vercel.app/)

## Try Formfolio

1. Select **Try sample form** to open the workshop intake example, or use **Upload PDF** to open a searchable PDF.
2. Review the highlighted fields. Select **Edit** to adjust a printed field or **Add field** to create one.
3. Enter your answers. Select **Save entry** to reopen the draft from **Saved documents** in the same browser.
4. Select **Export PDF** to download a completed copy.

## Run locally

Requires Node.js 22 or newer. GitHub Actions uses Node.js 24.

```sh
npm ci
npm run build
npm start
```

Open Formfolio in your browser. [Local app](http://127.0.0.1:4173/)

## Architecture

| Stage            | Implementation                                                                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read and preview | PDF.js renders the source PDF and extracts PDF operators, searchable text and AcroForm widgets.                                                             |
| Detect           | The detector prefers native widgets and infers printed inputs from vector rectangles, underlines, and table grids. Nearby text supplies candidate labels.   |
| Review and fill  | A responsive page preview displays detected boxes. Drag a rectangle or enter percentages to add or reposition a printed field.                              |
| Persist          | IndexedDB stores one saved entry for each combination of PDF contents and filename. Source bytes, field definitions, and answers remain on the device.      |
| Export           | pdf-lib loads the original bytes. Printed fields become positioned PDF text and vector marks. Native widgets receive values and updated appearance streams. |
| Deploy           | The site is served from static files. PDF processing takes place in the browser.                                                                            |

Each field has an ID, zero-based page index, type, label, and PDF-space bounding box in `[x, y, width, height]` order. Native fields also store the PDF field name and relevant options. A PDF.js viewport maps between PDF points and the displayed page, including crop offsets and rotation. Answers are keyed by the field ID.

## Run the tests

```sh
npm test
```

The test command builds the site and runs the PDF pipeline suite. The tests generate fixtures for printed fields, tables, segmented digits, native AcroForm widgets, and rotated or cropped pages. They reopen exported PDFs to verify that the original text remains searchable and the new answers appear in the intended positions. They also check that export reports text that is too long or uses unsupported characters.

## Assumptions and limitations

- Use a searchable, digitally generated PDF of up to 15 MB and 30 pages. Optical character recognition, encrypted PDFs, signature workflows, XFA, PDF scripts, and multi-select widgets are outside the project's scope.
- Printed field detection uses geometric heuristics. Decorative shapes, dense tables, and unusual layouts may require manual review. Table cells are independent entries. Segmented numbers use one input per box. Native radio widgets support mutually exclusive choices.
- There is one saved draft per document and filename on each browser profile. Site data can be cleared through browser settings. There is no account or cloud sync.
- The export font supports Western Latin and some symbols. Unsupported glyphs and text that cannot fit generate an error rather than silently clipping printed answers.
- PDF.js renders a preview to canvas, while the export uses the original PDF as its base. Exporting signed PDFs can invalidate signatures.
- Tests use synthetic fixtures. Real-world field detection accuracy has yet to be measured.

## Add a new form layout

1. Run the document through the existing detector and record the missing or incorrect fields.
2. For a one-off form, review the fields in the browser and save the corrected schema with the entry.
3. For a recurring layout pattern, add a sanitised or synthetic fixture and assert expected field types and boxes in `test/pipeline.test.mjs`. Implement the smallest general rule in `src/detect.mjs` and verify both the new and existing fixtures.
4. Export a filled fixture and reopen it at normal zoom to check appearance. Add a positional assertion if the layout introduces a new PDF coordinate case.

## Deploy to GitHub Pages

GitHub Pages is available on GitHub Free for public repositories. Formfolio uses a GitHub Actions workflow to test and publish the static site. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

1. Push the source to the `main` branch of a public GitHub repository.
2. In **Settings**, open **Pages** and select **GitHub Actions** as the source.
3. Under **Actions**, run **Deploy Formfolio to GitHub Pages** if the first automatic run started before Pages was enabled. Later pushes to `main` automatically run the workflow.
4. Open the URL shown in the successful deployment. Load the sample form, enter an answer, and export the PDF to verify the site.

The build includes the PDF worker, fonts, character maps, and sample PDF. For another static host, run `npm run build` and publish `dist` over HTTPS.

## Submission materials

- [AI usage disclosure](AI_USAGE.md)
- [LinkedIn post and portfolio copy](LINKEDIN.md)
