# Screenshot leak tests (end to end)

These tests check what a user would get: a screenshot dropped on `index.html`, read by the page's own OCR, masked, and downloaded. They run in real browsers (Chromium and Firefox, through Playwright). Every person, value and company in them is invented.

For each screenshot:

1. A template of [`templates/`](templates/) is rendered, with every value to mask marked `data-s="kind"` and every text that must stay visible marked `data-k`. It is rendered three times: as is, with the secrets' letters transparent, and with the kept texts' letters transparent. The differences give the exact ink of each secret and of each kept text.
2. The image is dropped on the page at the "Secrets & sensitive data" level, and the page reads and masks it as usual.
3. The clean image is downloaded with the page's own button.
4. The checks:
   - every letter of every secret is under a mask (a one-pixel sliver of an edge is tolerated);
   - every mask is really painted in the download;
   - reading the download again finds no piece of a secret where it was;
   - no text marked to stay visible is masked.
   - a face photo (an `<img data-face="name">`, with the face's place in that photo in [`../faces/avatars.json`](../faces/avatars.json)) is a secret like the others: the face detector must give an area over it, and an area over no face is a false alarm. Five templates hold face photos, `slack-faces`, `slack-handles`, `whatsapp-faces`, `whatsapp-list` and `slack-dms`; every other screenshot has none. `slack-handles` also writes the senders as Slack handles (`rbernard 10:14 AM`, `tnguyen 1 hour ago`), with a bot and look-alikes (`standup 10:30`, `created 5 minutes ago`) that must stay visible.
   - `whatsapp-list` and `slack-dms` are phone screenshots, drawn 360 px wide at a phone's display scale (3, or 2 to 3 for the variants). `whatsapp-list` is a list of chats in French: on each row a name and a date (a first name, a full name, a name in mixed case, a group named after an address, an unknown number), the sender at the start of a group's message, and the app's own chat, which stays visible. `slack-dms` is the list of direct messages of a team chat: handles alone or in groups (`2 tnguyen, kbrandt`), one's own (`rbernard (you)`), and a bot and a channel that stay visible.
   - `admin-users` is the user list of an identity admin console: a dark side menu, a box before each row, and the columns `Username`, `Email`, `Last name` and `First name` far apart in tall rows of small text. Every login, address and name must be masked; the generic `admin` account stays visible.

The two German demo screenshots of [`examples/demo/screenshots/`](../../examples/demo/screenshots/) are checked the same way. Their truth is the list of values to find in what the OCR read, in [`templates.mjs`](templates.mjs).

Once per browser, the run also checks the face areas in the page itself (`faces-ui`): the committed screenshot [`../faces/slack-faces-1x.png`](../faces/slack-faces-1x.png) gets one masked "Face photo" area for each face, and the one box of the faces in the list is checked; a face clicked in the image stays readable in the download while the others are masked, and the box of the faces then shows a dash; at "Secrets only" there is no face area and no mask, and the status line says how many faces were found; back at "Secrets & sensitive data" the faces and the choice made for each are back.

Once per browser too, the list of categories (`cats-ui`), in the panel that **Customize** opens: three group boxes, People and Accounts and records checked at first, a dash on Network and devices because private IPs (in that group, just before the public ones) are off, no reminder for them, and "12 of 13 types masked": they count like any other category; the box of People unchecks its four categories and nothing else, and the red "Not masked" reminder names them; one of them checked again gives the group box a dash; the box of Network and devices turns its five categories on, private IPs included, then off; the count beside each group says how many of its categories are on; going to **Secrets only** and back keeps the boxes, and so does a reload.

Once per browser too, the patterns to always mask (`patterns-ui`): the panel is closed at first and lists the pattern of the product settings (`NIM-######` in `config.example.js`); `#####` is refused as too broad and `/(a+)+$/` as too slow; a pasted text gets its `TCK-…`, `CUST-…` and `NIM-…` values masked and not its process number, and each pattern counts one value; at **Secrets only** the patterns mask nothing; after a reload the panel is closed again and the patterns are back.

Once per browser too, the bar under the review (`download-ui`): three text files dropped at once give "3 of 3 files selected", "Download all" with "ZIP · 3 files" under it, a ZIP, and "2 files not reviewed yet"; with the two files not shown unchecked, they read **Excluded**, nothing is left to review, and the button says "Download clean copy" and gives the checked file alone, even while another file is open in the middle; the download icon of a row gives that file alone and leaves the boxes as they were; with no box checked the button is off ("Select at least one file").

Once per browser too, pasting (`paste-ui`): the key caps show the shortcut of the browser's system only (⌘ V on macOS, Ctrl V elsewhere), on the first screen, in the text box's placeholder and in the bar "Add more files"; **How to copy a screenshot** shows that system first and closes with Escape, the focus back on its link; a first paste of text says `Added "Pasted text 1".` with the tip beside the title, a pasted screenshot becomes "Pasted image 1" with a thumbnail and a highlighted row (no longer after 2.6 s), with the tip under the list; the third paste has no tip and its message is gone after 4.4 s; only the number of pastes is stored.

Once, in Chromium only (its touch input is driven through the DevTools protocol), the page with a finger on a phone (`touch-ui`): on the home page the drop zone says which files it takes without speaking of dropping, and its two buttons hold on one line on the first screen; a rules field kept with spaces only comes back empty, so its example shows; on an image, the hint speaks of tapping and pinching and **Draw** is shown; a tap on a face leaves it readable; a finger moved over the image scrolls the page and adds no area; two fingers apart zoom the image in, not the whole page; with **Draw** on, a finger adds one area and **Draw** turns itself off.

Once per browser too, the card **What gets masked** (`options-ui`): it comes after the drop zone; at **Secrets only** there is no **Customize** and no panel, and the card says "Secrets only"; at the level with sensitive data **Customize** is shown with its panel closed, opens it (`aria-expanded`) on the three rule boxes side by side, and closes it; the words typed are kept after a reload, the panel closed again.

Once, in Chromium, the languages of the interface (`lang-ui`): a browser asking for French gets the page in French (its title, the button of the language menu, "Fichier texte" for an open log), every text of the page itself has its translation in French and German, and the words the engine reads (`LANGS`) are untouched; the menu at the top right opens on the current language, a choice of German changes the page at once, open file included, closes the menu and gives the focus back to its button; Escape and a click elsewhere close it; the choice is kept after a reload. On a computer, in French and in German, the subtitle and the four steps (on one row) take no more lines than in English (one with the fonts of macOS or Windows, more with the wider font of the Linux runners), and the three fields of Your own rules are aligned although their helps differ in height. On a phone in German, the two buttons of the home page hold on one line, each half of the level on two lines at most, and the page is no wider than the screen. The texts of the code are checked without a browser by [`../i18n.js`](../i18n.js). Every other check runs with an English browser (`locale: 'en-US'`), so its texts do not depend on the machine.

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
