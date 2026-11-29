# AI usage

OpenAI Codex in ChatGPT assisted with planning, implementing the browser app and PDF tests, and preparing the GitHub Pages deployment and portfolio materials.

A representative request was “Complete the PDF form digitisation workflow as a personal project, with web deployment and GitHub and LinkedIn materials.”

The initial AI-generated detector classified the workshop demo’s decorative horizontal divider as a text field because it found a sentence just above it. The fixture expected 18 fields and reported 19. Inspecting the extra field showed that it spanned most of the page. The underline detector now excludes rules spanning 82% or more of a page. This reduces divider false positives at the cost of requiring manual review for some genuine full-width lines.

The native-widget test also exposed a mismatch between the radio appearance state reported by PDF.js and the export label expected by pdf-lib. The export now maps the PDF appearance state to the corresponding export option, and the test reopens the result to confirm the selected option.
