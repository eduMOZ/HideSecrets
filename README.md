# HideSecrets

**Keep private what should be private.** Sanitize logs: mask the secrets and sensitive data in a log, a HAR file, text copied from a console, or a batch of screenshots **before** you share them with colleagues, a support team or a partner, or hand them to an AI assistant. Everything happens in your browser: nothing you drop or paste is sent anywhere.

**Try it now, nothing to install: <https://edumoz.github.io/HideSecrets/>**

![An invented service desk ticket under review: photos, names, contact details, a password and a token masked, the detections listed on the right](docs/screenshot-ticket.webp)

An invented service desk ticket: the profile photos, the names, the phone number and the e-mail address, the password and the token are masked, and so is the customer's name, listed in **Words to always mask**; the private IP address, the error and the version stay readable. The photos are public-domain NASA portraits, shown as anonymous avatars ([details](tests/faces/README.md)).

## What it looks like

The home page: drop files, an archive or a folder, or paste text or a screenshot. Under the drop zone, the card **What gets masked** chooses the level.

![The home page: the drop zone, then the card What gets masked](docs/screenshot-home.webp)

At the level with sensitive data, **Customize** opens the categories, in three groups that can each be turned off, and your own rules: words to always mask, words to never mask, patterns to always mask.

![The card What gets masked with Customize open: the categories in three groups, then your own rules](docs/screenshot-customize.webp)

Before and after, on the same invented screenshot: the original on the left, the version to share on the right.

![The same invented screenshot before and after masking](docs/screenshot-before-after.webp)

A log file: each detected value is replaced in the text by the placeholder it becomes, and listed on the right by kind, where you can uncheck it.

![A log file under review: detected values highlighted in the text and listed on the right](docs/screenshot-text.webp)

All the screenshots use invented data.

## Why

When an installation goes wrong, people send logs, console output, HAR files and screenshots so that someone can see what is blocking. These often contain passwords, tokens, keys, email addresses or names, and nobody notices.

HideSecrets finds these values, replaces them with readable placeholders (`[SECRET_1]`, `[EMAIL_2]`…) or blacks them out on images, and keeps visible what helps diagnosis: private IP addresses, ports, host names, error messages, versions.

## How to use it

1. **Give it some content**: paste text or a screenshot (⌘ V on a Mac, Ctrl V elsewhere), or drop files, an archive or a folder.
2. **Choose what to mask** in the card **What gets masked**: **Secrets only**, or **Secrets & sensitive data**. Files already there are analyzed again at once.
3. **Review**: every value found is masked and listed on the right. Uncheck what should stay readable; on an image, draw a rectangle over anything that was missed.
4. **Download** the clean copy, or a ZIP for several files. The originals are never changed.

The "a fake .log", "a fake .har" and "a fake screenshot" buttons let you try it with invented data. The page speaks English, French or German, following your browser; the menu at the top right changes it. All the details: [Using HideSecrets](docs/usage.md).

## What gets masked

- **Secrets, always**: passwords, tokens, API keys, session cookies, private keys, one-time codes…
- **Sensitive data**, at the second level, each category can be turned off: person names, face photos, email addresses, phone numbers, logins, user names in paths, labeled details (birth date, address, ID…), IBAN and card numbers, public IP addresses, the customer domain and other domains, devices and locations. Private IP addresses are off by default.
- **Your own words and patterns**: a customer or project name, a ticket number of your own form (`CUST-######`).

It reads English, French and German. Every kind of value: [What gets masked](docs/what-gets-masked.md).

## Privacy

- The page contains no code that sends your files or text anywhere. As a safety net, a browser security rule (Content-Security-Policy) blocks requests, images and forms to other sites. It is not a complete guarantee: the page may still contact its own address (used to load the OCR engine from the `ocr/` folder and the face detector from the `faces/` folder), and the rule does not stop a navigation to another address. That is why the check below matters, and why a local copy is the way to be sure of the exact code that runs.
- No file is sent and no data is stored. Only your settings are remembered, in your browser: the masking level, the categories, the two lists of words (to always mask, to never mask), the patterns to always mask, the reading speed, the language of the page if you chose one, and the number of pastes (for the tips).
- Exported images are re-encoded, which strips their metadata (EXIF).
- The links at the bottom of the page (the source code and the third-party components, on GitHub) open in a new tab, and only when you click them.

You can check this yourself: open the browser's developer tools, go to the Network tab, and see that no request leaves for the outside.

## Run it locally

No installation, no dependencies. The online copy always runs the latest `main` and has no product settings; a local copy runs the exact code you have.

- **Text and files**: open `index.html` in a recent browser (Firefox, Chrome, Edge, Safari).
- **Screenshots**: reading the text in an image (OCR) needs the page to be served from a local web address:

  ```bash
  python3 -m http.server 8765
  ```

  then open <http://localhost:8765/>.

To recognize your own product (its host names, its public domains, the words of your customers), add a `config.local.js`: see [Product settings](docs/custom-rules.md#product-settings).

## Main limits

The tool helps you review; it does not guarantee that nothing is left. **Always check the result before sharing it.**

- **Screenshots** depend on how well the OCR reads them: text smaller than about 14 pixels is read badly. Draw a rectangle over anything that was missed.
- **No clue, no mask**: a value with nothing around it to recognize it (an unusual name with no label, an address without a label) stays visible.
- **Face photos**: only photos are found, not initials, drawn avatars or logos.
- **Documents** (PDF, Word, Excel, PowerPoint), Outlook `.msg` files and video are not read. Do not share them through this tool.

All of them: [Known limitations](docs/limitations.md).

## Not in version 1.0

These will come in a later version:

- PDF files
- A REST API

## Documentation

| Page | What it covers |
|---|---|
| [Using HideSecrets](docs/usage.md) | Getting started, each step in detail, the levels and categories, reviewing many files, accepted files, folders |
| [Your own words and patterns](docs/custom-rules.md) | Words to always mask, patterns to always mask, words to never mask, product settings (`config.local.js`) |
| [What gets masked](docs/what-gets-masked.md) | Every kind of value with its placeholder, and what stays visible |
| [Screenshots](docs/screenshots.md) | How images are read: tables, face photos, reading speed |
| [Languages](docs/languages.md) | English, French and German, and how to add a language |
| [Known limitations](docs/limitations.md) | What the tool misses or gets wrong, and what to do about it |
| [Tests and test data](docs/testing.md) | The invented examples, `tests/verify.js`, the end-to-end screenshot tests |
| [Development](docs/development.md) | Repository layout, the page icon |

## Third-party components

The `ocr/` folder contains [Tesseract.js](https://github.com/naptha/tesseract.js) and [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0, plus the English, French and German language data from [tessdata_fast](https://github.com/tesseract-ocr/tessdata). They are redistributed unchanged under the [Apache License 2.0](ocr/LICENSE). See [`ocr/NOTICE.md`](ocr/NOTICE.md) for the details and the notices of the small libraries they bundle.

The `faces/` folder contains the [YuNet](https://github.com/ShiqiYu/libfacedetection.train) face detector as published in the [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (MIT) and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 (MIT), redistributed unchanged. See [`faces/NOTICE.md`](faces/NOTICE.md) for the details, the hashes and the comparison with two other detectors.

## License

HideSecrets is distributed under the [Mozilla Public License 2.0](LICENSE). The third-party components in `ocr/` and `faces/` keep their own license (see above).
