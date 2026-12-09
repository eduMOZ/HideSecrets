# Screenshots

[← Back to the README](../README.md)

The text of a screenshot is read in the page by an OCR engine (Tesseract.js, in [`ocr/`](../ocr/NOTICE.md)), then masked with the same rules as a text; the masks are painted on the image you download. The page must be served from a web address for that (see [Getting started](usage.md#getting-started)). What the OCR misreads is in [Known limitations](limitations.md).

- [Before and after](#before-and-after)
- [Tables](#tables)
- [Face photos](#face-photos)
- [Reading speed](#reading-speed)

## Before and after

The same invented screenshot: the original on the left, the version to share on the right.

![The same invented screenshot before and after masking](screenshot-before-after.webp)

## Tables

In screenshots, a table is read with its header: under a column titled with a label (`Benutzername`, `Geburtsdatum`, `IBAN`, `Passwort`…), every cell is masked with the kind the header gives, even a value that nothing else would reveal (a login without a dot, a date). This holds for the user list of an admin console too (`Username`, `Email`, `Last name`, `First name`), whose columns stand far apart in tall rows of small text: the OCR reads such a table one column after the other, and its rows are put back together by their height on the page; a side menu read on the same lines is left out. A generic account (`admin`, `root`) stays readable. A page with two columns that the OCR ran together (a ticket and its side panel) is cut at its gutter, so that a label stays above its value and no mask runs across both columns.

## Face photos

At the level **Secrets and sensitive data**, category **Face photos** in the group People: the avatar beside each message of a chat, the profile photo at the top of a conversation. A small neural network (YuNet) runs in the browser, in a worker, and looks for faces of any size, down to about 10 px. Each face gets its own area, a **Face photo**: click it in the image to leave a false alarm readable. In the list, the faces of an image share one box, **Faces and photos**, which masks or unmasks them all (a dash when only some are masked). The mask covers the face with a margin for the hair, the ears and the chin. At the level **Secrets only**, a face is not masked, but the image says how many were found. The detector and its model are in [`faces/`](../faces/NOTICE.md) (15 MB, loaded once, when the first image is opened). Only photos of faces are found: initials on a colored square, drawn avatars, logos and emojis are not, and are masked by hand like any other area. Measured on public-domain portraits framed as avatars and put in chat-like images: all 11 faces found in avatars from 28 px (a face of 14 px) up, and 8 to 11 of 11 at 16 to 24 px, thanks to the enlargement the page applies to small images; no false alarm on initials, text or drawings. A face turned away, hidden or very blurred can still be missed. The words the text reader invents in a photo (a stray `@` or `B` before a name) are dropped when they lie on a face, so that the name beside it is still recognized.

## Reading speed

Reading the text in a screenshot is the slow part: one to several seconds per image. HideSecrets reads several images at the same time, one OCR worker per processor core. While images are waiting, a **Reading speed** setting appears under the file list:

- **Automatic** (default): as many workers as there are cores minus one, at most 8, so that the computer stays usable.
- **Quiet**: 2 images at a time. Slower, but the fans stay calmer and other applications stay responsive.
- **Maximum**: cores minus one, at most 12. Fastest, and the computer will get warm.

The **Pause** button stops starting new images (the ones being read finish first); **Resume** continues. The time spent paused is not counted. The choice of speed is remembered in your browser.

On a phone or a tablet without a mouse, the setting is not shown: the speed stays **Automatic**.

When the last image is read, the line under the file list shows how long the batch took, for example `Reading the images took 3 min 37 s for 307 images.` The browser's console gives the details (time per image, number of workers).

Measured on a 16-inch MacBook Pro (Apple M5 Pro, 48 GB) with a folder of 307 screenshots:

| Workers | Time for 307 screenshots | Per image |
|---|---|---|
| 4 | 6 min 36 s | 1.29 s |
| 8 | 3 min 37 s | 0.71 s |

Doubling the workers made the batch 1.8 times faster. Reading the same folder with a single worker would take roughly 25 minutes (an estimate, not a measurement). On a computer with fewer cores the gain stops at the number of cores, and each worker holds its own copy of the OCR engine in memory; if the computer struggles, choose Quiet.
