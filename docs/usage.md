# Using HideSecrets

[← Back to the README](../README.md)

- [Getting started](#getting-started)
- [What it looks like](#what-it-looks-like)
- [How to use it](#how-to-use-it)
- [Choosing what to mask](#choosing-what-to-mask)
- [Language of the page](#language-of-the-page)
- [Reviewing many files](#reviewing-many-files)
- [Accepted files](#accepted-files)
- [A folder](#a-folder)

## Getting started

No installation, no dependencies.

- **Online**: open <https://edumoz.github.io/HideSecrets/>. Text, files and screenshots all work there (the OCR is served with the page). It always runs the latest version of the `main` branch. GitHub serves the page; the files you drop and the text you paste stay in your browser. That online copy has no [product settings](custom-rules.md#product-settings), and it is made for a computer with a mouse (see [Known limitations](limitations.md)). To recognize your own product, or to be sure of the exact code that runs, use a local copy.
- **For text and files** (logs, HAR, configuration, archives): open `index.html` in a recent browser (Firefox, Chrome, Edge, Safari).
- **For screenshots**, reading the text in the image (OCR) needs the page to be served from a local web address:

  ```bash
  python3 -m http.server 8765
  ```

  then open <http://localhost:8765/>.

The "a fake .log", "a fake .har" and "a fake screenshot" buttons (".log", ".har" and "screenshot" on a phone) let you try it right away with invented data, and the [`examples/demo/`](../examples/demo/) folder can be dropped on the page to try a whole batch.

## What it looks like

The home page: drop files or an archive, paste text, or paste a screenshot. Under the drop zone, the card **What gets masked** chooses the level; at the level with sensitive data, **Customize** opens the categories and your own rules: **Words to always mask** (a project, customer or site name that nothing else can guess), **Words to never mask** and **Patterns to always mask**.

![The home page: the drop zone, then the card What gets masked](screenshot-home.webp)

A log file: each detected value is replaced in the text by the placeholder it becomes, and listed on the right by kind, where you can uncheck it.

![A log file under review: detected values highlighted in the text and listed on the right](screenshot-text.webp)

A screenshot of an invented support session: secrets, names, contact details, bank and card numbers, devices and paths are blacked out, and the detections are listed on the right. The file list on the left keeps every file of the batch one click away.

![A screenshot under review: masked values on the image, detections listed on the right](screenshot-image.webp)

All the screenshots use invented data.

## How to use it

1. **Give it some content**: **paste text or a screenshot** with ⌘ V on a Mac or Ctrl V elsewhere, anywhere on the page (the page shows only your system's shortcut), drop one or more files or archives (see [Accepted files](#accepted-files)), or choose or drop a folder. Pasted text becomes "Pasted text 1", a pasted screenshot "Pasted image 1" (several at once: one file each, numbered in order), and files copied in Finder or File Explorer keep their names, as when dropped. **How to copy a screenshot** (under the text box) gives the shortcut that copies a screenshot straight to the clipboard, for your system first. After a paste, the new row is highlighted for two seconds and a short message says what was added; the first two times, it also gives the shortcut. Only the number of pastes is kept in the browser, nothing of what was pasted. On a phone or a tablet without a mouse there is no shortcut: touch and hold the text box, then **Paste**; a screenshot comes from your photos, through **Choose files…**
2. **Choose what to mask**: "Secrets only", or "Secrets & sensitive data" (see below). Files already there are analyzed again at once.
3. **Review.** In a text, each detected value shows the placeholder it becomes in the clean copy (`[SECRET_1]`, `[EMAIL_1]`…); on an image it is blacked out. Every value is also listed on the right, in groups (passwords, tokens and keys; people and accounts; network; areas you drew; faces), with its first and last two characters only. Uncheck what should stay readable, in the list or by clicking the value in the text or the area on the image; a decision applies to every occurrence of the same value in that file. On an image, draw a rectangle to mask an area by hand. **Point at a value or a mask** (or at its row in the list, or give it the keyboard focus) to see what it hides: the placeholder or the mask gives way to the value while the pointer is on it, the matching row is highlighted, and nothing is unchecked. This is only on screen: the download always has its masks.
4. **Get the result** with the one button in the bar under the review: it follows the boxes of the file list, never the file open in the middle. One file checked gives its clean copy, with its own extension ("Download clean copy"); two or more give a ZIP of their clean copies ("Download all", with "ZIP · 3 files" under it). Pasted text is a file like the others: its clean copy is a `.txt` file. The originals are never changed. In a batch, the text files share one numbering: `[SECRET_2]` is the same value in every file, so a reader can follow it from one file to the next.

## Choosing what to mask

- **Secrets only** (default): passwords, tokens, keys, session cookies… Secrets are always masked.
- **Secrets & sensitive data**: also email addresses, person names, face photos in images, logins, public IPs, phone numbers, IBAN and card numbers, devices and locations, user names in paths, the customer domain and other domains.

Both are in the card **What gets masked**, under the drop zone. At the second level, **Customize** opens a list that lets you leave a whole category visible, for example the public IPs when you debug a proxy, or the domains for a certificate problem:

- the categories are in three groups (**People**, **Accounts and records**, **Network and devices**), every one is checked by default except the optional **Private IP addresses** (10.x, 192.168.x…), just before the public ones, off because they help a diagnosis (so the card reads "12 of 13 types masked" at first);
- the box in front of a group's name checks or unchecks the whole group, private IPs included, and shows a dash when only part of it is checked (Network and devices, by default); the count beside it says how many of its categories are masked;
- a change applies to every file of the batch, including those already reviewed, and replaces the boxes you clicked earlier for that category. A box you click afterwards stays as an exception;
- while a category is unchecked, a red "Not masked: …" reminder stays on screen, and its values stay listed, unchecked, so you can still mask a single one. The optional box is the exception: while it is off, private addresses are neither detected nor listed, and there is no reminder.

The level and the categories are remembered in your browser, and going to **Secrets only** and back keeps the categories as you left them. The panel opened by **Customize** is closed again at each visit. On a phone, the second level reads **+ Sensitive data** (what it adds to the first); screen readers still hear its full name.

![The card What gets masked with Customize open: the categories in three groups, then your own rules](screenshot-customize.webp)

## Language of the page

The page speaks English, French or German. It follows the first language of your browser's list that it knows (English otherwise). The button at the top right, a globe and the two letters of the current language, opens the list of languages, each written in its own language; your choice applies at once, files already open included, and is remembered in this browser.

What does not change with the language: the detection reads English, French and German whatever the page speaks, the placeholders of the clean copies stay `[SECRET_1]`, `[EMAIL_2]`…, and the names of the downloaded files stay in English (`pasted-text-1-clean.txt`, `hidesecrets.zip`).

**Customize** also holds your own rules: [Words to always mask](custom-rules.md#words-to-always-mask), [Patterns to always mask](custom-rules.md#patterns-to-always-mask) and [Words to never mask](custom-rules.md#words-to-never-mask). Every kind of value, with its placeholder, is in [What gets masked](what-gets-masked.md).

## Reviewing many files

- **File list**: on the left when there are several files, with the number of items found in each file and where it stands (being read, with its progress; not reviewed yet; ✓ Reviewed; Excluded). A file counts as reviewed once it has been shown after its analysis; the bar above the list counts the checked files that are. Until they all are, a note in the bar under the review says how many are left, with **Review it**, which opens the first one. **Remove all files** empties the page, after a confirmation.
- **Choosing what is downloaded**: every file has a checkbox, checked by default. Uncheck a file you do not need (a screenshot of nothing, a log of another service): it is struck through, marked **Excluded**, and it is not downloaded; it needs no review either, so it is not counted as left to review. The bar under the review counts the checked files ("3 of 5 files selected") and its button follows them. **Exclude all** and **Include all**, in that bar, change every file at once; while a search is active they become **Exclude matches** and **Include matches** and only touch the matching files, so "exclude everything, then check the three you want" and "exclude every `.png`" are both quick. A file left out does not hold the download back while its image is still being read, and it does not take a number in the shared numbering (the `[SECRET_n]` of the other files have no gap). To download one file alone without touching the boxes, use the download icon at the end of its row (shown when you point at the row or give it the keyboard focus).
- **Moving between files**: the ← → (or ↑ ↓) keys, or the arrows above the content. The content and its detections stay on screen.
- **Search**: type part of a file name above the list. Matching files are highlighted; Enter opens the next one, Shift+Enter the previous one, Escape clears the search.
- **Zoom**: the − + buttons, the `+` `-` keys, or a trackpad pinch (⌘ + scroll). Each image opens in "Fit" (`0`), which shows the whole image without enlarging a small one. The percentage between − and + is the current zoom: click it (or press `1`) to see the image at the size it had on screen.
- **Moving a zoomed image**: hold space and drag (the cursor becomes a hand), or swipe with two fingers on a trackpad. Without space, a drag draws a rectangle.
- **With a finger** (a phone, a tablet): a short tap turns an area on or off; a finger that moves scrolls the page or the zoomed image; two fingers zoom the image around them and move it. To add an area, tap **Draw** (at the right end of the zoom bar; on a phone, **Fit** is the icon with four corners before it), then drag on the image: the rectangle is added and **Draw** turns itself off (tap it again, or press Escape, to cancel).
- **Progress**: each row shows how far the reading of its image is, and the bar above the list how many checked files are done. The download button waits until the checked files are analyzed ("Available once the analysis is done."). The images you left out are read last. To read images faster or more quietly, see [Reading speed](screenshots.md#reading-speed).
- **An image that could not be read** (the text reader failed, or the page was opened by double-clicking the file) has nothing masked unless you draw a rectangle. Such an image is left out of the ZIP, after a confirmation that lists it, and downloading it alone asks first, so that an unmasked copy is never exported by mistake.

## Accepted files

- **Text**: logs (`.log`, rotated `.log.1`), `.txt`, `.har`, `.json`/`.jsonl`, `.env` and other settings files (`.yaml`, `.toml`, `.ini`, `.conf`, `.properties`), Terraform (`.tf`, `.tfvars`, `.tfstate`), PEM keys and certificates, shell scripts and shell history, `.sql` dumps, `.csv`/`.tsv`, e-mails (`.eml`), `.xml`, notebooks (`.ipynb`), `.md`, and files known by name (`.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `kubeconfig`, `credentials`, `known_hosts`…).
- **Images**: PNG, JPEG, WebP, GIF, BMP.
- **Archives**: `.zip`, `.tar.gz` / `.tgz`, `.tar`, and a compressed single file such as `app.log.gz`. A support bundle is opened in the page; every text file and image inside is reviewed like a file you dropped. Anything else in the archive (a PDF, a database, a binary) is **listed under the drop zone and left out of the cleaned ZIP**: look at that list, such files may hold secrets. Encrypted and ZIP64 archives, archives inside archives, and archives above 5,000 files or 512 MB once unpacked are refused or left out.
- **Anything else** is skipped, with a message. A binary file with a text extension (for example a Keynote `.key`) is shown as "unreadable" and is not exported.

The cleaned ZIP of an archive keeps the layout and file names: `<archive>-clean/…`.

## A folder

Use "Choose a folder…" or drop the folder on the page. Everything the folder and its subfolders hold is read: images, text files (logs, XML, JSON, configuration, scripts… see [Accepted files](#accepted-files)) and archives. Hidden files are left out, except the ones known by name (`.env`, `.npmrc`…). Any other file (a PDF, a database, a binary) is **listed under the drop zone and left out of the cleaned ZIP**: look at that list, such files may hold secrets.

Every file of the folder is checked; uncheck the ones you do not want (see [Reviewing many files](#reviewing-many-files)). "Download all" then gives `<folder>-clean.zip`, holding a `<folder>-clean/` folder with the same layout and the **same file names** as the original, so each cleaned file can replace its original by hand. Images in GIF or BMP format come back as PNG, so their extension changes.

Files dropped one by one go into the ZIP as `masked-screenshots/<name>` for images and `<name>-clean.<ext>` for text files; pasted text as `pasted-text-<n>-clean.txt`, numbered with the other text files, and a pasted screenshot as `masked-screenshots/pasted-image-<n>.png` (`pasted-image-<n>-clean.png` alone).
