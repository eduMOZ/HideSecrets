# Face photos used by the tests

The tests that look for face photos (the chat screenshots `tests/e2e/templates/slack-faces.html` and `whatsapp-faces.html`, and the end of `tests/verify.js`) need real faces. These are seven small crops (192 x 192 px, JPEG) of official NASA portraits, used as avatars.

**License.** Each portrait is a work of a NASA photographer, in the public domain (Wikimedia Commons marks every file "Public domain"). NASA asks that its images are not used to suggest an endorsement: here they only stand in for anonymous avatars. The names and messages shown beside them in the screenshots are invented and have nothing to do with these people.

[`avatars.json`](avatars.json) lists, for each crop, the source page, the credit, and where the face is in the crop (as fractions of its side). That box is what the tests expect the mask to cover: it was found by running the detector on the full 960 px portrait, where a face is 200 px wide and easy to find.

| Crop | Source (Wikimedia Commons) | Credit |
|---|---|---|
| `moghbeli.jpg` | [Jasmin Moghbeli official portrait.jpg](https://commons.wikimedia.org/wiki/File:Jasmin_Moghbeli_official_portrait.jpg) | NASA / Bill Stafford |
| `kim.jpg` | [Jonny Kim official portrait.jpg](https://commons.wikimedia.org/wiki/File:Jonny_Kim_official_portrait.jpg) | NASA / Bill Stafford |
| `lindgren.jpg` | [Kjell Lindgren Official NASA Portrait in 2021.jpg](https://commons.wikimedia.org/wiki/File:Kjell_Lindgren_Official_NASA_Portrait_in_2021.jpg) | NASA / Josh Valcarcel |
| `watkins.jpg` | [Jessica Watkins Official NASA Portrait in 2021.jpg](https://commons.wikimedia.org/wiki/File:Jessica_Watkins_Official_NASA_Portrait_in_2021.jpg) | NASA / Josh Valcarcel |
| `hines.jpg` | [Robert Hines Official NASA Portrait in 2021.jpg](https://commons.wikimedia.org/wiki/File:Robert_Hines_Official_NASA_Portrait_in_2021.jpg) | NASA / Josh Valcarcel |
| `cristoforetti.jpg` | [Samantha Cristoforetti Official NASA Portrait in 2022.jpg](https://commons.wikimedia.org/wiki/File:Samantha_Cristoforetti_Official_NASA_Portrait_in_2022.jpg) | NASA / Josh Valcarcel |
| `dominick.jpg` | [Matthew Dominick official portrait.jpg](https://commons.wikimedia.org/wiki/File:Matthew_Dominick_official_portrait.jpg) | NASA / Bill Stafford |

How a crop was made: a square of 2.2 times the face width, centred on the face and a quarter of the face height lower (head and shoulders, as a profile photo is usually framed), resized to 192 px, JPEG quality 90. In the templates they are shown at 36 px (a team chat) and 40 px (a phone chat), so a face is about 18 px wide at the base scale: the hard case.

## The two screenshots

`slack-faces-1x.png` and `whatsapp-faces-1x.png` are the base variants of the two templates, as `tests/e2e` renders them. They are kept so that `node tests/verify.js` can run the detector on them in Node, without a browser. What the browser found when they were recorded, and where each face is, are in `tests/replay/slack-faces__x1-light-15px-png.json` and `tests/replay/whatsapp-faces__x1-light-15px-png.json`.

When a template changes, record it again and copy the image it was recorded from:

```bash
cd tests/e2e
node run.mjs --only=slack-faces --record
cp out/slack-faces_x1-light-15px-png.chromium.orig.png ../faces/slack-faces-1x.png
node run.mjs --only=whatsapp-faces --record
cp out/whatsapp-faces_x1-light-15px-png.chromium.orig.png ../faces/whatsapp-faces-1x.png
```
