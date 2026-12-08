# Development

[← Back to the README](../README.md)

The whole page is one file, `index.html`, with no build step: edit it and reload. How to run the tests: [Tests and test data](testing.md). How to add a language: [Adding a language](languages.md#adding-a-language).

- [Repository layout](#repository-layout)
- [The page icon](#the-page-icon)

## Repository layout

```text
index.html          the page: interface, detection engine and archive reader (inside <script id="engine">)
config.example.js   example product settings (copy to config.local.js, which is not published)
assets/             the page icons
ocr/                Tesseract.js OCR engine and language data (English, French, German), with their licenses
faces/              face photo detector: the YuNet model and ONNX Runtime Web (both MIT) with their licenses, and HideSecrets' own detect.mjs and worker.mjs
examples/           invented test data: cases/ (one subject per file, checked by the tests) and demo/ (a realistic batch to drop on the page)
tests/verify.js     checks the engine against the test data, the leak corpora and the OCR replays
tests/expected/     expected results, per example and per level
tests/corpus/       leak corpora: invented values in realistic phrasings, per language
tests/lib/          the engine loader, synthetic screenshots with OCR reading errors, replay checks
tests/replay/       what the OCR read on real screenshots, with the truth about them
tests/e2e/          screenshot tests in real browsers (Playwright), with their templates
tests/faces/        face photos (public-domain portraits) and the two chat screenshots used to test the face detector
docs/               this documentation and its screenshots (invented data)
LICENSE             Mozilla Public License 2.0
```

## The page icon

The header has no logo: the name is real text, filled with a gradient from orange to violet (`#FF6600`, `#FB2872`, `#7543E3`). That gradient is used for the name and the tab icon only; buttons, links and selections stay violet. The icon shown in the browser tab (`assets/favicon.svg`, `assets/favicon-48.png`, `assets/apple-touch-icon.png`) is a white padlock on the same gradient. To change it, replace these files and raise the `?v=` number of their links in `index.html`: browsers keep an icon by its address, and would otherwise go on showing the old one.
