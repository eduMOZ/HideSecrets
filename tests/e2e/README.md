# Screenshot leak tests (end to end)

These tests check what a user would get: a screenshot dropped on `index.html`, read by the page's own OCR, masked, and downloaded. They run in real browsers (Chromium and Firefox, through Playwright). Every person, value and company in them is invented.

For each screenshot:

1. A template of [`templates/`](templates/) is rendered, with every value to mask marked `data-s="kind"` and every text that must stay visible marked `data-k`. It is rendered three times: as is, with the secrets' letters transparent, and with the kept texts' letters transparent. The differences give the exact ink of each secret and of each kept text.
2. The image is dropped on the page at the "Secrets and sensitive data" level, and the page reads and masks it as usual.
3. The clean image is downloaded with the page's own button.
4. The checks:
   - every letter of every secret is under a mask (a one-pixel sliver of an edge is tolerated);
   - every mask is really painted in the download;
   - reading the download again finds no piece of a secret where it was;
   - no text marked to stay visible is masked.
   - a face photo (an `<img data-face="name">`, with the face's place in that photo in [`../faces/avatars.json`](../faces/avatars.json)) is a secret like the others: the face detector must give an area over it, and an area over no face is a false alarm. Three templates hold face photos, `slack-faces`, `slack-handles` and `whatsapp-faces`; every other screenshot has none. `slack-handles` also writes the senders as Slack handles (`rbernard 10:14 AM`, `tnguyen 1 hour ago`), with a bot and look-alikes (`standup 10:30`, `created 5 minutes ago`) that must stay visible.

The two German demo screenshots of [`examples/demo/screenshots/`](../../examples/demo/screenshots/) are checked the same way. Their truth is the list of values to find in what the OCR read, in [`templates.mjs`](templates.mjs).

Once per browser, the run also checks the face areas in the page itself (`faces-ui`): the committed screenshot [`../faces/slack-faces-1x.png`](../faces/slack-faces-1x.png) gets one "Face photo" row with a checked checkbox for each face; a face that is unchecked stays readable in the download while the others are masked; at "Secrets only" there is no face row and no mask, and the status line says how many faces were found; back at "Secrets and sensitive data" the faces and the choice made for each are back.

Once per browser too, the list of categories (`cats-ui`): three group boxes, People and Accounts and records checked at first, a dash on Network and devices because private IPs (in that group, just before the public ones) are off, no reminder for them, and "12 of 13 masked": they count like any other category; the box of People unchecks its four categories and nothing else, and the red "Not masked" reminder names them; one of them checked again gives the group box a dash; the box of Network and devices turns its five categories on, private IPs included, then off; **All** checks every box and **None** unchecks them all; the boxes are the same after a reload.

Once per browser too, the patterns to always mask (`patterns-ui`): the box is closed with no pattern typed and lists the one of the product settings (`NIM-######` in `config.example.js`); `#####` is refused as too broad and `/(a+)+$/` as too slow; at the level **Secrets only**, a pasted text gets its `TCK-…`, `CUST-…` and `NIM-…` values masked and not its process number, and each pattern counts one value; the patterns are back after a reload, the box closed again and its title saying "3 in use, 2 not used".

Once per browser too, the boxes of your own lists (`lists-ui`): at the level **Secrets only** the two lists of words are hidden (they apply to sensitive data only) and the box of patterns takes the whole width; at the level with sensitive data the three boxes are side by side and closed; words typed in the two lists show as a count in each title ("· 2 words", "· 1 word"), and after a reload the boxes are closed again with the same counts.

## Running them

```bash
cd tests/e2e
npm ci
npx playwright install chromium firefox
npm test                                  # one variant of each screenshot, in Chromium
node run.mjs --full --browsers=chromium,firefox
node run.mjs --only=ticket                # one screenshot
npm run record                            # also rewrite the OCR replays of tests/replay/
```

The report is written to `out/report.html` (each image after masking, and what is wrong with it), with `out/results.json`.

## What the variants change

`--full` adds four renderings per template, drawn with a fixed seed from:

- display scale: 1, 1.5 or 2;
- theme: light or dark;
- text size: 13, 15 or 17 px;
- image format: PNG, JPEG or WebP.

The fonts (Noto Sans, Noto Sans Mono and Noto Serif) come from npm, so the letters are the same on every machine. The way a system draws their edges is not (macOS and Linux differ), and the OCR then reads some words differently: see Accepted misses.

## Replays

`npm run record` saves what the OCR read on each base variant (words, their boxes and the box of each character) with the truth, in [`tests/replay/`](../replay/). `node tests/verify.js` masks those words again in Node, without a browser, on every push. It catches a change to the engine that would uncover a secret the OCR did read.

Record again when the OCR changes: `verify.js` says so when a replay was made with another build of `ocr/`.

## Accepted misses

The OCR misreads a page drawn on macOS and on Linux in different places, so each system has its own list of the misses accepted for now, each with its reason: [`known-misses.json`](known-misses.json) for macOS, where the page is developed, and [`known-misses.linux.json`](known-misses.linux.json) for the GitHub runners (their results repeat run after run). A run fails on a new miss. On macOS it also fails on a listed miss that no longer happens, so that list can only shrink; on Linux a miss that no longer happens is only reported, because a change to the page may fix a miss before a Linux run has seen it. The Linux list covers the smoke variants only: the nightly full run is report-only until every variant is listed, so its job stays green even with new misses. Read its summary page on GitHub (new problems, and listed misses that no longer happen), or download its `out/` artifact for the images. Each image is read on a fresh page, because the OCR keeps some state from one image to the next. That keeps the results independent of the order the images are read in.

## Adding a screenshot

Copy a template, keep `base.css` and `template.js`, and mark the values with `data-s` and the look-alikes with `data-k`. Use invented data only, with `example.org`, `example.net` or `example.com` domains. Add it to `TEMPLATES` in [`templates.mjs`](templates.mjs), run it, and read the report.
