#!/usr/bin/env node
/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
// End-to-end leak tests for screenshots, in real browsers, with the page's real OCR.
//
// For each template of templates/ and each variant (scale, theme, text size, image format):
//   1. render it twice, the second time with the secrets' letters transparent: the difference is the exact ink of each secret;
//   2. drop the image on index.html (level "Secrets & sensitive data") and let it read and mask the image;
//   3. download the clean image, as a user would;
//   4. check that every secret's ink is under a mask, that each mask is really painted in the download, that reading the
//      download again finds no piece of a secret, and that the text marked to stay visible is not masked.
// The demo screenshots of examples/demo are checked the same way, their truth being the text to find in what the OCR read.
//
//   node run.mjs                      smoke: the base variant of each template and the demos, in Chromium
//   node run.mjs --full               four more variants per template
//   node run.mjs --browsers=chromium,firefox
//   node run.mjs --only=ticket        one template (or demo)
//   node run.mjs --record             also write the OCR replays of tests/replay/ (base variants, Chromium)
//   node run.mjs --dump               write every image's OCR replay to out/replay/, to study a miss
//
// Results: out/report.html, out/results.json. Accepted misses: known-misses.json on macOS, known-misses.linux.json on Linux (the run
// fails on a new miss, and on macOS also on a listed miss that no longer happens).
import { chromium, firefox } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, DEMOS, variants } from './templates.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..', '..');
const { loadEngine } = require('../lib/engine.js');
const { ocrHash, facesHash, judge } = require('../lib/replay.js');
const engine = loadEngine();

const argv = process.argv.slice(2), has = (f) => argv.includes(f);
const opt = (n, d) => { const a = argv.find((x) => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : d; };
const FULL = has('--full'), RECORD = has('--record'), DUMP = has('--dump'), ONLY = opt('only', ''), BROWSERS = opt('browsers', 'chromium').split(',');
const OUT = path.join(here, 'out'), REPLAY = path.join(root, 'tests', 'replay');
const AVATARS = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'faces', 'avatars.json'), 'utf8'));   // the face photos of the chat templates, and where each face is
// The OCR reads a page drawn by Chromium on macOS and on Linux with other misreadings, so the accepted misses are kept per system:
// known-misses.json (macOS, where the page is developed) and known-misses.linux.json (the GitHub runners, whose results repeat run after run).
const LINUX = process.platform === 'linux', KNOWN_FILE = LINUX ? 'known-misses.linux.json' : 'known-misses.json';
const KNOWN = JSON.parse(fs.readFileSync(path.join(here, KNOWN_FILE), 'utf8'));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// ---------- A static server for the repository ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.gz': 'application/octet-stream' };
function serve() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    if (p === '/config.local.js') p = '/config.example.js';   // the invented product of the tests, never the local settings
    const f = path.join(root, p);
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

// ---------- In the template page ----------
// The truth: for each secret, boxes around its ink (about one per letter); the same for each text to keep.
// a: the screenshot; b: the same with the secrets' letters transparent; c: with the kept texts' letters transparent.
async function pageTruth({ a, b, c, dpr, avatars }) {
  const load = (b64) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = 'data:image/png;base64,' + b64; });
  const imgs = await Promise.all([load(a), load(b), load(c)]);
  const W = imgs[0].naturalWidth, H = imgs[0].naturalHeight;
  const px = (img) => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, W, H).data; };
  const [da, db, dc] = imgs.map(px), shot = document.getElementById('shot').getBoundingClientRect();
  const rects = (el) => [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => ({
    x0: Math.max(0, Math.floor((r.left - shot.left) * dpr)), y0: Math.max(0, Math.floor((r.top - shot.top) * dpr)),
    x1: Math.min(W, Math.ceil((r.right - shot.left) * dpr)), y1: Math.min(H, Math.ceil((r.bottom - shot.top) * dpr)) }));
  // Each pixel of ink belongs to the element whose line box holds it and whose line is closest: line boxes overlap,
  // and the descenders of one line reach into the next one's box. Consecutive columns of ink make one box (about a letter).
  const inkBoxes = (els, other) => {
    const all = [];
    els.forEach((el, si) => rects(el).forEach((r) => all.push({ si, r, cy: (r.y0 + r.y1) / 2 })));
    const m = Math.ceil(2 * dpr), cols = all.map(() => new Map());
    all.forEach((A, k) => {
      const near = all.filter((B) => B !== A && B.r.x0 - m < A.r.x1 + m && B.r.x1 + m > A.r.x0 - m && B.r.y0 - m < A.r.y1 + m && B.r.y1 + m > A.r.y0 - m);
      for (let y = Math.max(0, A.r.y0 - m); y < Math.min(H, A.r.y1 + m); y++) for (let x = Math.max(0, A.r.x0 - m); x < Math.min(W, A.r.x1 + m); x++) {
        const i = (y * W + x) * 4, d = Math.max(Math.abs(da[i] - other[i]), Math.abs(da[i + 1] - other[i + 1]), Math.abs(da[i + 2] - other[i + 2]));
        if (d <= 48) continue;
        const dist = Math.abs(y - A.cy) + (x < A.r.x0 || x >= A.r.x1 ? 1000 : 0);
        if (near.some((B) => x >= B.r.x0 - m && x < B.r.x1 + m && y >= B.r.y0 - m && y < B.r.y1 + m && Math.abs(y - B.cy) + (x < B.r.x0 || x >= B.r.x1 ? 1000 : 0) < dist)) continue;
        const cc = cols[k].get(x); if (cc) { cc[0] = Math.min(cc[0], y); cc[1] = Math.max(cc[1], y + 1); } else cols[k].set(x, [y, y + 1]);
      }
    });
    const boxes = cols.map((cm) => {
      const xs = [...cm.keys()].sort((p, q) => p - q), out = [];
      xs.forEach((x) => { const cc = cm.get(x), o = out[out.length - 1]; if (o && x === o.x1) { o.x1 = x + 1; o.y0 = Math.min(o.y0, cc[0]); o.y1 = Math.max(o.y1, cc[1]); } else out.push({ x0: x, x1: x + 1, y0: cc[0], y1: cc[1] }); });
      return out;
    });
    return els.map((el, si) => [].concat(...all.map((A, k) => A.si === si ? boxes[k] : [])));
  };
  const seen = {}, id = (k, t) => { const key = k + ':' + t; seen[key] = (seen[key] || 0) + 1; return seen[key] > 1 ? key + '#' + seen[key] : key; };
  const sEls = [...document.querySelectorAll('[data-s]')], kEls = [...document.querySelectorAll('[data-k]')];
  const sBoxes = inkBoxes(sEls, db), kBoxes = inkBoxes(kEls, dc);
  const secrets = sEls.map((el, i) => { const text = el.textContent.trim(); return { id: id(el.dataset.s, text), kind: el.dataset.s, text, boxes: sBoxes[i] }; });
  const keeps = kEls.map((el, i) => { const text = el.textContent.trim(); return { id: id('keep', text), text, boxes: kBoxes[i] }; });
  // Face photos (img elements marked data-face): the truth is the face's box, in the avatar's own proportions (tests/faces/avatars.json)
  const faces = [...document.querySelectorAll('[data-face]')].map((el) => {
    const f = avatars[el.dataset.face].face, r = el.getBoundingClientRect();
    return { id: 'face:' + el.dataset.face, kind: 'face', text: '', boxes: [{
      x0: Math.round((r.left - shot.left + f.x * r.width) * dpr), y0: Math.round((r.top - shot.top + f.y * r.height) * dpr),
      x1: Math.round((r.left - shot.left + (f.x + f.w) * r.width) * dpr), y1: Math.round((r.top - shot.top + (f.y + f.h) * r.height) * dpr) }] };
  });
  return { width: W, height: H, secrets: secrets.concat(faces), keeps };
}
async function pageEncode({ a, type, q }) {
  const i = await new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = 'data:image/png;base64,' + a; });
  const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/' + type, q));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
  return btoa(s);
}

async function render(browser, base, t, v) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1200 }, deviceScaleFactor: v.scale, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto(`${base}/tests/e2e/templates/${t.name}.html?theme=${v.theme}&size=${v.size}`);
  await page.evaluate(() => document.fonts.ready);
  const shot = page.locator('#shot');
  const a = await shot.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => document.body.classList.add('hide-secrets'));
  const b = await shot.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => { document.body.classList.remove('hide-secrets'); document.body.classList.add('hide-keeps'); });
  const c = await shot.screenshot({ type: 'png', animations: 'disabled' });
  await page.evaluate(() => document.body.classList.remove('hide-keeps'));
  const truth = await page.evaluate(pageTruth, { a: a.toString('base64'), b: b.toString('base64'), c: c.toString('base64'), dpr: v.scale, avatars: AVATARS });
  const image = v.format === 'png' ? a : Buffer.from(await page.evaluate(pageEncode, { a: a.toString('base64'), type: v.format, q: v.format === 'jpeg' && t.name === 'scan' ? 0.6 : 0.8 }), 'base64');
  await ctx.close();
  return { image, truth };
}

// ---------- In HideSecrets ----------
async function openTool(browser, base) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hidesecrets.level', 'sensitive'); localStorage.setItem('hidesecrets.speed', 'quiet'); } catch (e) { /* none */ } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(base + '/index.html');
  // Keep what the OCR read and the rectangles computed from it (the page calls the global regionsFromOcr)
  await page.evaluate(() => {
    const orig = window.regionsFromOcr;
    window.__caps = [];
    window.regionsFromOcr = function (lines, o) { const r = orig(lines, o); window.__caps.push({ lines: JSON.parse(JSON.stringify(lines)), regions: JSON.parse(JSON.stringify(r)), sensitive: !!(o && o.sensitive) }); return r; };
    // The same for the face photos: the boxes the detector found and the areas computed from them
    const origFaces = window.regionsFromFaces;
    window.__faceCaps = [];
    window.regionsFromFaces = function (boxes, w, h) { const r = origFaces(boxes, w, h); window.__faceCaps.push({ boxes: JSON.parse(JSON.stringify(boxes)), regions: JSON.parse(JSON.stringify(r)) }); return r; };
  });
  return { ctx, page };
}
const MIME = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', webp: 'image/webp' };
async function maskImage(tool, name, buf) {
  const { page } = tool, ext = path.extname(name).slice(1).toLowerCase();
  // Remove all files asks first: confirm in the dialog
  await page.evaluate(() => { window.__caps = []; window.__faceCaps = []; document.getElementById('clear').click(); if (document.getElementById('dlg').open) document.getElementById('dlgyes').click(); });
  await page.setInputFiles('#file', { name, mimeType: MIME[ext], buffer: buf });
  await page.waitForFunction(() => window.__caps.length > 0 && !document.querySelector('.frow[data-state=busy]'), null, { timeout: 240000 });
  await page.waitForTimeout(400);   // a customer domain found late re-runs the masks once
  const cap = await page.evaluate(() => window.__caps[window.__caps.length - 1]);
  // The face areas of the page's last computation (none when no face was found, or when the search failed)
  const faceCap = await page.evaluate(() => window.__faceCaps[window.__faceCaps.length - 1] || { boxes: [], regions: [] });
  const status = await page.evaluate(() => document.getElementById('imgstatus').textContent);
  await page.evaluate(() => { const r = document.querySelector('.frow'); if (r && !r.classList.contains('cur')) r.click(); });   // the only file is shown already
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#dl')]);
  return { cap, faceCap, status, exported: fs.readFileSync(await dl.path()) };
}
// In the download: is each mask painted, and what does the OCR read there now?
async function inspectExport(page, exported, mime, regions) {
  return page.evaluate(async ({ b64, mime, regions }) => {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: mime }), url = URL.createObjectURL(blob);
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, W, H).data;
    const unpainted = regions.filter((r) => r.checked).map((r) => {
      const q = window.pixelRect(r, W, H); let dark = 0;
      for (let y = q.y; y < q.y + q.h; y++) for (let xx = q.x; xx < q.x + q.w; xx++) { const i = (y * W + xx) * 4; if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 40) dark++; }
      return { r: q, share: q.w * q.h ? dark / (q.w * q.h) : 1 };
    }).filter((p) => p.share < 0.97);
    if (!window.__reocr) {
      const base = new URL('ocr/', location.href).href;
      window.__reocr = await window.Tesseract.createWorker('eng+fra+deu', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true });
    }
    const res = await window.__reocr.recognize(blob, {}, { blocks: true });
    const words = [];
    (res.data.blocks || []).forEach((b) => b.paragraphs.forEach((p) => p.lines.forEach((l) => l.words.forEach((w) => words.push({ text: w.text, bbox: w.bbox })))));
    URL.revokeObjectURL(url);
    return { width: W, height: H, unpainted, words };
  }, { b64: exported.toString('base64'), mime, regions });
}

// ---------- Judging ----------
// Letters and digits only, accents and look-alikes folded: what a reader could still make out
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss')
  .replace(/[0o]/g, 'o').replace(/[1il|]/g, 'l').replace(/5/g, 's').replace(/[^a-z0-9]/g, '');
function readAgain(secret, words) {   // a piece of the secret (5 characters, or all of a shorter one) read again where the secret was
  const v = norm(secret.text), n = Math.min(5, v.length);
  if (!v) return null;
  // a word read where the secret was: on its line, and at least half of the word over the secret (not a label beside it)
  const inside = (w, b) => { const cy = (w.bbox.y0 + w.bbox.y1) / 2, ov = Math.min(w.bbox.x1, b.x1) - Math.max(w.bbox.x0, b.x0); return cy >= b.y0 - 2 && cy <= b.y1 + 2 && ov >= 0.5 * (w.bbox.x1 - w.bbox.x0); };
  const near = words.filter((w) => secret.boxes.some((b) => inside(w, b)));
  const got = norm(near.map((w) => w.text).join(''));
  for (let i = 0; i + n <= v.length; i++) if (got.includes(v.slice(i, i + n))) return near.map((w) => w.text).join(' ');
  return null;
}
async function check(tool, item) {
  const { cap, faceCap, status, exported } = await maskImage(tool, item.file, item.image);
  const rec = { name: item.id, width: item.truth.width, height: item.truth.height, level: 'sensitive', lines: cap.lines, faces: faceCap.boxes, truth: item.truth.truth || item.truth };
  const regions = cap.regions.concat(faceCap.regions);   // what the page masks: the text the OCR found and the faces
  const ex = await inspectExport(tool.page, exported, MIME[path.extname(item.file).slice(1)], regions);
  rec.width = rec.width || ex.width; rec.height = rec.height || ex.height;
  const { problems, truth } = judge(engine, rec, regions);
  // A face area that covers no face of the truth is a false alarm (every other screenshot has no face photo at all)
  const truthFaces = (truth.secrets || []).filter((s) => s.kind === 'face');
  faceCap.regions.forEach((r) => {
    if (!truthFaces.some((s) => s.boxes.some((b) => (b.x0 + b.x1) / 2 >= r.x && (b.x0 + b.x1) / 2 <= r.x + r.w && (b.y0 + b.y1) / 2 >= r.y && (b.y0 + b.y1) / 2 <= r.y + r.h)))
      problems.push({ id: 'face-area@' + Math.round(r.x) + ',' + Math.round(r.y), what: 'face area over no face (false alarm)' });
  });
  if (/face photos failed/.test(status)) problems.push({ id: 'face-search', what: status });
  // a secret read again in the download is a leak even when the geometry looked right
  truth.secrets.forEach((s) => {
    if (!s.boxes) return;
    const again = readAgain(s, ex.words);
    if (again) { const p = problems.find((q) => q.id === s.id); if (p) p.read = again; else problems.push({ id: s.id, what: 'read again in the download', read: again }); }
  });
  ex.unpainted.forEach((u) => problems.push({ id: 'mask@' + u.r.x + ',' + u.r.y, what: 'mask not painted in the download', share: Math.round(u.share * 100) }));
  return { problems, exported, cap, rec, sensitive: cap.sensitive, regions: regions.filter((r) => r.checked).length };
}

// ---------- The face areas in the page itself ----------
// The pixels of the download inside each rectangle: the share of black ones (97% and more is a mask, as in inspectExport; a dark photo stays below)
async function darkShares(page, exported, rects) {
  return page.evaluate(async ({ b64, rects }) => {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: 'image/png' }));
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, W, H).data;
    URL.revokeObjectURL(url);
    return rects.map((r) => {
      const q = window.pixelRect(r, W, H); let dark = 0;
      for (let y = q.y; y < q.y + q.h; y++) for (let xx = q.x; xx < q.x + q.w; xx++) { const i = (y * W + xx) * 4; if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 40) dark++; }
      return q.w * q.h ? dark / (q.w * q.h) : 1;
    });
  }, { b64: exported.toString('base64'), rects });
}
// Once per browser, on the committed screenshot of the Slack template: each face is an area of the image that can be clicked,
// one box in the list masks or unmasks them all (a dash when only some are masked), an unchecked face stays readable in the
// download, and the faces are masked at the sensitive level only (below it the page says so)
async function checkFaceUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const truth = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'replay', 'slack-faces__x1-light-15px-png.json'), 'utf8'));
  const expected = truth.truth.secrets.filter((s) => s.kind === 'face').length;
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#cvbtns button[data-key^="face-"]')].map((b) => ({ key: b.dataset.key, checked: b.getAttribute('aria-pressed') === 'true', type: b.getAttribute('aria-label') })));
    const group = () => page.evaluate(() => { const g = document.getElementById('g-faces'); return g ? (g.indeterminate ? 'dash' : g.checked ? 'on' : 'off') : 'none'; });
    const settled = (n) => page.waitForFunction((n) => !document.querySelector('.frow[data-state=busy]') && document.querySelectorAll('#cvbtns button[data-key^="face-"]').length === n, n, { timeout: 240000 });
    const download = async () => { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#dl')]); return fs.readFileSync(await dl.path()); };
    const level = (v) => page.evaluate((v) => { const r = document.querySelector('input[name=lv][value=' + v + ']'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); r.click(); }, v);
    await page.setInputFiles('#file', { name: 'slack-faces.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(root, 'tests', 'faces', 'slack-faces-1x.png')) });
    await settled(expected).catch(() => bad('face-rows', 'no area for each of the ' + expected + ' faces'));
    const first = await rows();
    if (first.length !== expected) bad('face-rows', first.length + ' face areas, ' + expected + ' faces');
    if (first.some((r) => !r.checked)) bad('face-rows', 'a face is not masked by default');
    if (first.some((r) => !/^Face photo/.test(r.type))) bad('face-rows', 'a face area is not labelled “Face photo”');
    if (await group() !== 'on') bad('face-group', 'the box of the faces is not checked at first: ' + await group());
    const rects = await page.evaluate(() => window.__faceCaps[window.__faceCaps.length - 1].regions);
    // all faces masked in the download
    const all = await darkShares(page, await download(), rects);
    all.forEach((s, i) => { if (s < 0.97) bad('face-' + (i + 1), 'face not masked in the download (' + Math.round(s * 100) + '% dark)'); });
    // the first face clicked in the image: readable, the others masked, a dash in the box of the faces
    await page.evaluate(() => document.querySelector('#cvbtns button[data-key="face-1"]').click());
    if (await group() !== 'dash') bad('face-group', 'no dash in the box of the faces once one face is readable: ' + await group());
    const some = await darkShares(page, await download(), rects);
    if (some[0] >= 0.97) bad('face-1', 'an unchecked face is still masked in the download');
    some.slice(1).forEach((s, i) => { if (s < 0.97) bad('face-' + (i + 2), 'face not masked after another one was unchecked'); });
    // below the sensitive level: no face row, no mask, and a line that says how many faces were found
    await level('secret');
    await settled(0).catch(() => bad('face-level', 'face rows still listed at “Secrets only”'));
    const note = await page.evaluate(() => document.getElementById('imgstatus').textContent);
    if (!new RegExp(expected + ' face photos found, not masked at this level').test(note)) bad('face-level', 'no note about the faces found at “Secrets only”: ' + JSON.stringify(note));
    const none = await darkShares(page, await download(), rects);
    none.forEach((s, i) => { if (s >= 0.97) bad('face-' + (i + 1), 'a face is masked at “Secrets only”'); });
    // back to the sensitive level: the faces are listed again, the choice for the first one kept
    await level('sensitive');
    await settled(expected).catch(() => bad('face-level', 'face rows not back at “Secrets & sensitive data”'));
    const back = await rows();
    if (back.length === expected && (back[0].checked || back.slice(1).some((r) => !r.checked))) bad('face-level', 'the choices for the faces were not kept when the level changed');
  } catch (e) { bad('face-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems, faces: expected };
}

// Once, in Chromium (its touch input is driven through the DevTools protocol), the image with a finger on a phone: the hint speaks of
// tapping and pinching, "Draw" is shown; a tap on a face leaves it readable; a finger that moves over the image scrolls the page
// and adds no area; two fingers apart zoom in; "Draw" on, a finger adds an area, and "Draw" turns itself off
async function checkTouchUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hidesecrets.level', 'sensitive'); localStorage.setItem('hidesecrets.terms', ' \n'); } catch (e) { /* none */ } });
  const page = await ctx.newPage();
  try {
    await page.goto(base + '/index.html');
    // the home page of a phone: the zone says which files it takes (nothing can be dropped), without the arrow and the line about
    // pasting, and its two buttons hold on one line on the first screen; a rules field kept with spaces only comes back empty
    const home = await page.evaluate(() => {
      const shown = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
      const b = [...document.querySelectorAll('#drop .dbtns button')].map((x) => x.getBoundingClientRect());
      return { pick: shown('.dropmsg .dm-pick'), drop: shown('.dropmsg .dm-drop'), arrow: shown('#drop .dropico'), orkey: shown('#drop .orkey'),
        rows: new Set(b.map((r) => Math.round(r.top))).size, bottom: Math.round(Math.max(...b.map((r) => r.bottom))), terms: document.getElementById('terms').value };
    });
    if (!home.pick || home.drop || home.arrow || home.orkey) bad('touch-home', 'the drop zone of a phone speaks of dropping, or shows the arrow or the line about pasting: ' + JSON.stringify(home));
    if (home.rows !== 1 || home.bottom > 680) bad('touch-home', 'the two buttons are not on one line on the first screen: ' + JSON.stringify(home));
    if (home.terms !== '') bad('touch-home', 'a rules field kept with spaces only did not come back empty: ' + JSON.stringify(home.terms));
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const swipe = async (from, to, steps = 8) => {   // one or two fingers, from [[x, y]…] to [[x, y]…]
      await touch('touchStart', from);
      for (let k = 1; k <= steps; k++) { await touch('touchMove', from.map(([x, y], i) => [x + (to[i][0] - x) * k / steps, y + (to[i][1] - y) * k / steps])); await page.waitForTimeout(16); }
      await touch('touchEnd', []);
      await page.waitForTimeout(300);
    };
    const state = () => page.evaluate(() => ({
      hint: document.getElementById('hint').textContent, draw: document.getElementById('zdraw').getAttribute('aria-pressed'),
      drawShown: !document.getElementById('zdraw').hidden && getComputedStyle(document.getElementById('zdraw')).display !== 'none',
      zoom: document.getElementById('zlabel').textContent, scroll: Math.round(scrollY), pageScale: window.visualViewport ? visualViewport.scale : 1,
      faces: [...document.querySelectorAll('#cvbtns button[data-key^="face-"]')].map((b) => b.getAttribute('aria-pressed')),
      manual: [...document.querySelectorAll('#cvbtns button[data-key^="manual-"]')].length }));
    // a point of the image, in px of the image, on the screen (the canvas brought into view first)
    const onScreen = (x, y) => page.evaluate(({ x, y }) => { const c = document.getElementById('cv'), b = c.getBoundingClientRect(); return [b.left + x * b.width / c.width, b.top + y * b.height / c.height]; }, { x, y });
    await page.setInputFiles('#file', { name: 'slack-faces.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(root, 'tests', 'faces', 'slack-faces-1x.png')) });
    await page.waitForFunction(() => !document.querySelector('.frow[data-state=busy]') && document.querySelectorAll('#cvbtns button[data-key^="face-"]').length > 0, null, { timeout: 240000 });
    await page.evaluate(() => { const c = document.getElementById('center'); scrollTo(0, c.getBoundingClientRect().top + scrollY - 60); });
    await page.waitForTimeout(300);
    let st = await state();
    if (!/^Tap an area/.test(st.hint) || !/Pinch to zoom/.test(st.hint)) bad('touch-hint', 'the hint does not speak of tapping and pinching: ' + JSON.stringify(st.hint));
    if (!st.drawShown || st.draw !== 'false') bad('touch-draw', '"Draw" is not shown, or is on at first');
    // a tap on the first face: readable
    const face = await page.evaluate(() => { const q = document.querySelector('#cvbtns button[data-key="face-1"]').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
    await touch('touchStart', [face]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(300);
    st = await state();
    if (st.faces[0] !== 'false') bad('touch-tap', 'a tap on a face did not leave it readable: ' + JSON.stringify(st.faces));
    // one finger up the image: the page scrolls, no area is added
    const mid = await onScreen(400, 260), before = st.scroll;
    await swipe([mid], [[mid[0], mid[1] - 220]]);
    st = await state();
    if (st.manual) bad('touch-scroll', 'a finger moved over the image added an area');
    if (st.scroll <= before) bad('touch-scroll', 'a finger moved over the image did not scroll the page (' + before + ' -> ' + st.scroll + ')');
    // two fingers apart: zoom in (the image back in view first)
    const toImage = () => page.evaluate(() => { const c = document.getElementById('center'); scrollTo(0, c.getBoundingClientRect().top + scrollY - 60); });
    await toImage(); await page.waitForTimeout(300);
    const z0 = parseInt(st.zoom, 10), c2 = await onScreen(400, 200);
    await swipe([[c2[0] - 30, c2[1]], [c2[0] + 30, c2[1]]], [[c2[0] - 110, c2[1]], [c2[0] + 110, c2[1]]]);
    st = await state();
    if (!(parseInt(st.zoom, 10) > z0 * 1.5)) bad('touch-pinch', 'two fingers apart did not zoom in: ' + z0 + '% -> ' + st.zoom);
    if (st.manual) bad('touch-pinch', 'two fingers added an area');
    if (st.pageScale !== 1) bad('touch-pinch', 'two fingers zoomed the whole page (scale ' + st.pageScale + ')');
    // Draw on: a finger adds an area, then Draw turns itself off
    await page.evaluate(() => document.getElementById('zfit').click());
    await toImage(); await page.waitForTimeout(300);
    await page.tap('#zdraw');
    st = await state();
    if (st.draw !== 'true' || !/^Drag on the image/.test(st.hint)) bad('touch-draw', '"Draw" did not turn on: ' + JSON.stringify([st.draw, st.hint]));
    const a = await onScreen(300, 150), b2 = await onScreen(500, 260);
    await swipe([a], [b2]);
    st = await state();
    if (st.manual !== 1) bad('touch-draw', 'a finger with "Draw" on added ' + st.manual + ' areas, expected 1');
    if (st.draw !== 'false') bad('touch-draw', '"Draw" stayed on after the area was added');
  } catch (e) { bad('touch-ui', String((e && e.message) || e)); } finally { await ctx.close(); }
  return { problems };
}

// Once, in Chromium, the languages of the interface: a browser asking for French gets the page in French, every text of the page
// itself having its translation in each language (the code's texts are checked by tests/i18n.js); the engine is untouched; the
// menu of the header opens, changes the language at once (an open file included), closes on Escape, and the choice is kept
// after a reload; on a phone in German the two buttons of the home page hold on one line and each half of the level on two
function checkLangUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const missing = (page) => page.evaluate(() => {
    const out = [];
    Object.keys(I18N).forEach((l) => {
      const d = I18N[l], has = (k) => Object.prototype.hasOwnProperty.call(d, k);
      document.querySelectorAll('[data-en]').forEach((e) => { if (e.dataset.en && !has(e.dataset.en)) out.push(l + ': ' + e.dataset.en); });
      document.querySelectorAll('[data-ta]').forEach((e) => e.dataset.ta.split(' ').forEach((a) => { const k = e.getAttribute('data-en-' + a); if (k && !has(k)) out.push(l + ': ' + k); }));
    });
    return out;
  });
  const look = (page) => page.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector('h1').textContent.trim(),
    code: document.getElementById('langcode').textContent, label: document.getElementById('langbtn').getAttribute('aria-label'),
    open: !document.getElementById('langmenu').hidden, expanded: document.getElementById('langbtn').getAttribute('aria-expanded'),
    current: (document.querySelector('#langmenu [aria-current=true]') || {}).textContent, kept: localStorage.getItem('hidesecrets.lang'),
    kind: document.getElementById('kind').textContent, focus: document.activeElement && document.activeElement.id }));
  // at home on a computer: the subtitle and the four steps (on one row) on no more lines than in English (one with the fonts
  // of macOS or Windows, more with the wider font of the Linux runners, where English breaks too), and the three fields of
  // Your own rules aligned although their helps take different heights
  const desk = (page) => page.evaluate(async () => {
    const english = (e) => {   // a hidden copy of an element in English, in the same place and width
      const c = e.cloneNode(true);
      c.querySelectorAll('[data-t]').forEach((s) => { s.innerHTML = s.dataset.en; });
      Object.assign(c.style, { position: 'absolute', visibility: 'hidden', width: e.getBoundingClientRect().width + 'px' });
      e.after(c);
      return c;
    };
    const l = document.querySelector('.lede'), lh = parseFloat(getComputedStyle(l).lineHeight), n = (e) => Math.round(e.getBoundingClientRect().height / lh);
    const st = document.querySelector('.steps'), tallest = (e) => Math.max(...[...e.children].map((li) => Math.round(li.getBoundingClientRect().height)));
    const enL = english(l), enS = english(st);
    const lines = n(l), enLines = n(enL), steps = tallest(st), enSteps = tallest(enS);
    const stepRows = new Set([...st.children].map((li) => Math.round(li.getBoundingClientRect().top))).size;
    enL.remove(); enS.remove();
    document.querySelector('#level input[value=sensitive]').click();
    if (document.getElementById('custom').getAttribute('aria-expanded') !== 'true') document.getElementById('custom').click();
    await new Promise((ok) => setTimeout(ok, 100));
    const tops = ['terms', 'keep', 'patterns'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top));
    const helps = [...document.querySelectorAll('.rule .rhelp')].map((h) => { const r = document.createRange(); r.selectNodeContents(h); return Math.round(r.getBoundingClientRect().height); });   // the text, not its stretched row
    return { lines, enLines, steps, enSteps, stepRows, aligned: new Set(tops).size === 1 && tops[0] > 0, tops, helps };
  });
  return (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fr-FR' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    try {
      await page.goto(base + '/index.html');
      let st = await look(page);
      if (st.lang !== 'fr' || st.h1 !== 'Gardez privé ce qui doit le rester' || st.code !== 'FR' || st.label !== 'Langue\u00a0: Français' || st.current !== 'Français')
        bad('lang-detect', 'a browser asking for French does not get the page in French: ' + JSON.stringify(st));
      let d = await desk(page);
      if (!(d.lines <= d.enLines)) bad('lang-lede', 'in French the subtitle takes ' + d.lines + ' lines on a computer, in English ' + d.enLines);
      if (d.stepRows !== 1 || !(d.steps <= d.enSteps)) bad('lang-steps', 'in French the four steps are not on one row, or take more lines than in English: ' + JSON.stringify(d));
      if (!d.aligned) bad('lang-rules', 'in French the fields of Your own rules are not aligned: ' + JSON.stringify(d));
      await page.reload();
      const holes = await missing(page);
      if (holes.length) bad('lang-keys', holes.length + ' text(s) of the page without a translation: ' + JSON.stringify(holes.slice(0, 5)));
      if (!(await page.evaluate(() => Array.isArray(LANGS.en.secret) && Array.isArray(LANGS.de.secret)))) bad('lang-engine', 'the words of the engine (LANGS) were replaced');
      await page.click('#s-log');
      await page.waitForFunction(() => document.getElementById('kind').textContent && !document.querySelector('.frow[data-state=busy]'), null, { timeout: 60000 });
      if ((await look(page)).kind !== 'Fichier texte') bad('lang-file', 'the open file is not described in French');
      // the menu: opens on the current language, a choice changes the page at once and closes it
      await page.click('#langbtn');
      st = await look(page);
      const focused = await page.evaluate(() => document.activeElement.textContent);
      if (!st.open || st.expanded !== 'true' || focused !== 'Français') bad('lang-menu', 'the menu does not open on the current language: ' + JSON.stringify([st, focused]));
      await page.click('#langmenu [data-lang="de"]');
      st = await look(page);
      if (st.lang !== 'de' || st.h1 !== 'Was privat ist, bleibt privat' || st.code !== 'DE' || st.open || st.kept !== 'de' || st.kind !== 'Textdatei' || st.focus !== 'langbtn')
        bad('lang-switch', 'the choice of German did not change the page at once, or was not kept: ' + JSON.stringify(st));
      // Escape closes the menu and gives the focus back to its button; a click elsewhere closes it too
      await page.click('#langbtn'); await page.keyboard.press('Escape');
      st = await look(page);
      if (st.open || st.expanded !== 'false' || st.focus !== 'langbtn') bad('lang-escape', 'Escape did not close the menu: ' + JSON.stringify(st));
      await page.click('#langbtn'); await page.mouse.click(5, 600);
      if ((await look(page)).open) bad('lang-outside', 'a click elsewhere did not close the menu');
      await page.reload();
      st = await look(page);
      if (st.lang !== 'de' || st.h1 !== 'Was privat ist, bleibt privat') bad('lang-kept', 'the choice of German was not kept after a reload: ' + JSON.stringify(st));
      d = await desk(page);
      if (!(d.lines <= d.enLines)) bad('lang-lede', 'in German the subtitle takes ' + d.lines + ' lines on a computer, in English ' + d.enLines);
      if (d.stepRows !== 1 || !(d.steps <= d.enSteps)) bad('lang-steps', 'in German the four steps are not on one row, or take more lines than in English: ' + JSON.stringify(d));
      if (!d.aligned || new Set(d.helps).size < 2) bad('lang-rules', 'in German the fields of Your own rules are not aligned (or the helps no longer differ, and the check proves nothing): ' + JSON.stringify(d));
      if (errors.length) bad('lang-errors', 'errors in the page: ' + JSON.stringify(errors.slice(0, 3)));
    } catch (e) { bad('lang-ui', String((e && e.message) || e)); } finally { await ctx.close(); }
    // a phone in German: the longest words
    const phone = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE' });
    const p2 = await phone.newPage();
    try {
      await p2.goto(base + '/index.html');
      const st = await p2.evaluate(() => {
        const b = [...document.querySelectorAll('#drop .dbtns button')].map((x) => x.getBoundingClientRect());
        const lh = parseFloat(getComputedStyle(document.querySelector('.seg label')).lineHeight);
        const head = [document.querySelector('.brand'), document.getElementById('langbtn')].map((x) => x.getBoundingClientRect());
        return { lang: document.documentElement.lang, rows: new Set(b.map((r) => Math.round(r.top))).size,
          lines: [...document.querySelectorAll('.seg label > span')].filter((s) => getComputedStyle(s).display !== 'none').map((s) => Math.round(s.getBoundingClientRect().height / lh)),
          head: Math.abs((head[0].top + head[0].bottom) - (head[1].top + head[1].bottom)) < 8, wide: document.documentElement.scrollWidth > innerWidth };
      });
      if (st.lang !== 'de' || st.rows !== 1) bad('lang-phone', 'in German on a phone, the two buttons of the home page are not on one line: ' + JSON.stringify(st));
      if (st.lines.some((n) => n > 2)) bad('lang-phone', 'in German on a phone, a half of the level takes more than two lines: ' + JSON.stringify(st.lines));
      if (!st.head || st.wide) bad('lang-phone', 'in German on a phone, the header is broken or the page is wider than the screen: ' + JSON.stringify(st));
    } catch (e) { bad('lang-ui', String((e && e.message) || e)); } finally { await phone.close(); }
    return { problems };
  })();
}

// Once per browser, the categories of sensitive data, in the panel that Customize opens: the box of a group turns all its
// categories on or off, the optional private IPs included, shows a dash when only part of the group is on (so Network and
// devices by default), and the count beside it says how many are on; the boxes are kept from one level to the other and after
// a reload
async function checkCatsUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const state = () => page.evaluate(() => ({
      groups: Object.fromEntries([...document.querySelectorAll('#cats input[data-group]')].map((g) => [g.dataset.group, g.indeterminate ? 'dash' : g.checked ? 'on' : 'off'])),
      gcounts: Object.fromEntries([...document.querySelectorAll('#cats .gcount')].map((g) => [g.dataset.group, g.textContent])),
      cats: Object.fromEntries([...document.querySelectorAll('#cats input[data-type]')].map((c) => [c.dataset.type, c.checked])),
      inNetwork: !!document.querySelector('#cats input[data-type="Private IP"]').closest('.cgroup').querySelector('input[data-group="Network and devices"]'),
      count: document.getElementById('catcount').textContent,
      warn: document.getElementById('catwarn').textContent
    }));
    const NET = '#cats input[data-group="Network and devices"]';
    await page.click('#custom');
    let st = await state();
    if (JSON.stringify(st.groups) !== JSON.stringify({ People: 'on', 'Accounts and records': 'on', 'Network and devices': 'dash' })) bad('cats-groups', 'at first: ' + JSON.stringify(st.groups) + ', expected People and Accounts checked, a dash on Network (private IPs off)');
    if (st.cats['Private IP'] !== false) bad('cats-option', 'private IPs are on by default');
    if (!st.inNetwork) bad('cats-option', 'private IPs are not in the group Network and devices');
    if (st.warn) bad('cats-option', 'a reminder at first, private IPs off are no oversight: ' + JSON.stringify(st.warn));
    if (st.count !== '12 of 13 types masked') bad('cats-option', 'the count at first: ' + JSON.stringify(st.count) + ', expected 12 of 13 (private IPs off)');
    if (st.gcounts['Network and devices'] !== '· 4 of 5') bad('cats-counts', 'the count of Network and devices at first: ' + JSON.stringify(st.gcounts));
    const order = await page.evaluate(() => [...document.querySelectorAll('#cats input[data-type]')].map((c) => c.dataset.type));
    if (order.indexOf('Private IP') + 1 !== order.indexOf('Public IP')) bad('cats-option', 'private IPs are not just before public IPs');
    await page.click('#cats input[data-group="People"]');
    st = await state();
    if (['Person name', 'Face photo', 'Email address', 'Phone number'].some((t) => st.cats[t])) bad('cats-group-off', 'the box of People left a category of the group on');
    if (!st.cats['User login'] || !st.cats['Public IP']) bad('cats-group-off', 'the box of People turned off a category of another group');
    if (!/Not masked: .*Person names/.test(st.warn)) bad('cats-group-off', 'no reminder of the categories left visible: ' + JSON.stringify(st.warn));
    await page.click('#cats input[data-type="Face photo"]');
    st = await state();
    if (st.groups.People !== 'dash') bad('cats-dash', 'the box of a group partly on shows no dash');
    await page.click(NET);   // a dash: the whole group, private IPs included
    st = await state();
    if (st.groups['Network and devices'] !== 'on' || !st.cats['Private IP']) bad('cats-option', 'the box of Network and devices did not turn private IPs on: ' + JSON.stringify(st.groups));
    if (st.count !== '10 of 13 types masked') bad('cats-option', 'private IPs are not counted like the others (three People categories are off): ' + JSON.stringify(st.count));
    await page.click(NET);
    st = await state();
    if (['Public IP', 'Customer domain', 'Other domain', 'Device or location', 'Private IP'].some((t) => st.cats[t])) bad('cats-group-off', 'the box of Network and devices left a category on');
    const want = { People: '· 1 of 4', 'Accounts and records': '· 4 of 4', 'Network and devices': '· 0 of 5' };
    if (JSON.stringify(st.gcounts) !== JSON.stringify(want)) bad('cats-counts', 'the counts beside the groups are ' + JSON.stringify(st.gcounts) + ', expected ' + JSON.stringify(want));
    // the boxes are kept from one level to the other, and after a reload
    await page.check('input[name=lv][value=secret]');
    await page.check('input[name=lv][value=sensitive]');
    st = await state();
    if (st.count !== '5 of 13 types masked') bad('cats-kept', 'the boxes changed when going to Secrets only and back: ' + JSON.stringify(st.count));
    await page.click(NET);
    await page.reload();
    st = await state();
    if (st.groups.People !== 'dash' || st.groups['Network and devices'] !== 'on' || !st.cats['Private IP']) bad('cats-saved', 'the boxes are not remembered: ' + JSON.stringify(st.groups));
  } catch (e) { bad('cats-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems };
}

// Once per browser, the patterns to always mask: typed in their box (in the panel that Customize opens), used at the level with
// sensitive data only, refused when too broad or too slow, counted, joined by the one of the product settings
// (config.example.js: NIM-######), remembered after a reload (the panel closed again)
async function checkPatternsUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const state = () => page.evaluate(() => ({
      open: !document.getElementById('cats').hidden,
      value: document.getElementById('patterns').value,
      lines: [...document.querySelectorAll('#patlist li')].map((l) => l.textContent),
      // each item of the list: its name, then its value (shown in full when the row is pointed at)
      rows: [...document.querySelectorAll('#list .it')].map((r) => r.querySelector('.itl').firstChild.textContent + ' ' + ((r.querySelector('.vr') || {}).textContent || ''))
    }));
    const custom = (rows) => rows.filter((r) => /^Custom pattern/.test(r)).map((r) => r.replace(/^Custom pattern\s*/, '')).sort();
    let st = await state();
    if (st.open) bad('patterns-box', 'the panel is open at first');
    if (!st.lines.some((l) => /^✓ NIM-######: ready \(product settings\)$/.test(l))) bad('patterns-settings', 'the pattern of the product settings is not listed: ' + JSON.stringify(st.lines));
    await page.click('#custom');
    await page.fill('#patterns', 'CUST-######\nTCK-*\n#####\n/(a+)+$/');
    // five lines (the four typed and the one of the settings), none still being checked for speed
    await page.waitForFunction(() => { const l = document.getElementById('patlist'); return l.children.length === 5 && !/checking/.test(l.textContent); }, null, { timeout: 15000 }).catch(() => {});
    st = await state();
    if (!st.lines.includes('✗ #####: not used, too broad: it also matches "48213" in an ordinary log')) bad('patterns-broad', 'a pattern that matches an ordinary log is not refused: ' + JSON.stringify(st.lines));
    if (!st.lines.some((l) => /^✗ \/\(a\+\)\+\$\/: not used, too slow/.test(l))) bad('patterns-slow', 'a regular expression that can freeze the page is not refused: ' + JSON.stringify(st.lines));
    await page.fill('#paste', 'Ticket TCK-2041-A for CUST-482913 (pid 48213), machine NIM-004211, plate aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
    await page.click('#gopaste');
    await page.waitForFunction(() => [...document.querySelectorAll('#list .it .itl')].filter((r) => /Custom pattern/.test(r.textContent)).length >= 3, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(300);
    st = await state();
    if (JSON.stringify(custom(st.rows)) !== JSON.stringify(['CUST-482913', 'NIM-004211', 'TCK-2041-A'])) bad('patterns-found', 'found ' + JSON.stringify(custom(st.rows)) + ' in place of CUST-482913, NIM-004211 and TCK-2041-A');
    for (const want of ['✓ CUST-######: 1 found', '✓ TCK-*: 1 found', '✓ NIM-######: 1 found (product settings)'])
      if (!st.lines.includes(want)) bad('patterns-count', 'no "' + want + '" in ' + JSON.stringify(st.lines));
    // at Secrets only the patterns are not used: they apply with the sensitive data
    await page.check('input[name=lv][value=secret]');
    await page.waitForTimeout(300);
    st = await state();
    if (custom(st.rows).length) bad('patterns-secret', 'at the level Secrets only, the patterns still mask ' + JSON.stringify(custom(st.rows)));
    await page.check('input[name=lv][value=sensitive]');
    await page.reload();
    await page.waitForFunction(() => !/checking/.test(document.getElementById('patlist').textContent), null, { timeout: 15000 }).catch(() => {});
    st = await state();
    if (st.open) bad('patterns-closed', 'the panel is open after a reload');
    if (!/CUST-######/.test(st.value) || !st.lines.some((l) => /^✓ CUST-######/.test(l))) bad('patterns-saved', 'the patterns are not remembered after a reload: ' + JSON.stringify(st));
  } catch (e) { bad('patterns-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems };
}

// Once per browser, the bar under the review: its one button follows the boxes of the file list only, never the file open in
// the middle (a ZIP of the checked files from two on, the clean copy alone for one, nothing for none); an unchecked file is
// marked Excluded and is not left to review; the icon of a row downloads that file alone, the boxes unchanged
async function checkDownloadUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const st = () => page.evaluate(() => ({
      sel: document.getElementById('selcount').textContent, label: document.getElementById('dl').innerText.replace(/\s*\n\s*/g, ' / '), off: document.getElementById('dl').disabled,
      help: document.getElementById('dlhelp').textContent, unrev: document.getElementById('unrev').hidden ? '' : document.getElementById('unrevt').textContent,
      rows: [...document.querySelectorAll('.frow')].map((r) => r.querySelector('.fn').textContent + ': ' + r.querySelector('.st').textContent)
    }));
    const save = async (click) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), click()]); return d.suggestedFilename(); };
    const demo = path.join(root, 'examples', 'demo');
    await page.setInputFiles('#file', ['lab-session.log', 'app-startup.env', 'backup-job.conf'].map((n) => path.join(demo, n)));
    await page.waitForFunction(() => document.querySelectorAll('.frow').length === 3 && !document.querySelector('.frow[data-state=busy]'), null, { timeout: 30000 });
    let s = await st();
    const first = s.rows[0].replace(/:.*/, '');   // the file shown first; the two others are not reviewed yet
    if (s.sel !== '3 of 3 files selected' || s.label !== 'Download all / ZIP · 3 files' || s.off) bad('download-zip', 'three files checked: ' + JSON.stringify(s));
    if (s.unrev !== '2 files not reviewed yet') bad('download-review', 'two files not shown yet, the note says ' + JSON.stringify(s.unrev));
    let name = await save(() => page.click('#dl'));
    if (!/\.zip$/.test(name)) bad('download-zip', 'three files checked, the button gave ' + name);
    // the two files not shown unchecked: one file checked, downloaded alone; nothing left to review
    await page.click('.frow >> nth=1 >> .fx');
    await page.click('.frow >> nth=2 >> .fx');
    s = await st();
    if (s.sel !== '1 of 3 files selected' || s.label !== 'Download clean copy' || s.off) bad('download-one', 'one file checked: ' + JSON.stringify(s));
    if (s.unrev || !/: Excluded$/.test(s.rows[1]) || !/: Excluded$/.test(s.rows[2])) bad('download-review', 'unchecked files are still left to review: ' + JSON.stringify(s));
    // another file open in the middle changes nothing: the button still gives the checked file
    await page.click('.frow >> nth=2 >> .fsel');
    name = await save(() => page.click('#dl'));
    if (/\.zip$/.test(name) || name.indexOf(first.replace(/\.[^.]*$/, '') + '-clean') !== 0) bad('download-one', 'one file checked (' + first + '), the button gave ' + name);
    // the icon of a row: that file alone, the boxes as they were
    const other = s.rows[1].replace(/:.*/, '');
    await page.hover('.frow >> nth=1');
    name = await save(() => page.click('.frow >> nth=1 >> .fdl'));
    if (name.indexOf(other.replace(/\.[^.]*$/, '') + '-clean') !== 0) bad('download-icon', 'the icon of ' + other + ' gave ' + name);
    if ((await st()).sel !== '1 of 3 files selected') bad('download-icon', 'the icon of a row changed the boxes');
    // none checked: no download; all checked again: the ZIP of three
    await page.click('#zexc');
    s = await st();
    if (!s.off || s.help !== 'Select at least one file') bad('download-none', 'no file checked: ' + JSON.stringify(s));
    await page.click('#zinc');
    s = await st();
    if (s.label !== 'Download all / ZIP · 3 files' || s.off) bad('download-zip', 'all files checked again: ' + JSON.stringify(s));
  } catch (e) { bad('download-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems };
}

// Once per browser, pasting: the shortcut of the visitor's system only, as a key cap (first screen, placeholder, bar); the help
// on copying a screenshot puts that system first and closes with Escape; a paste is confirmed beside the title (one file) then
// under the list, with the tip for the first two pastes only, and only their number is kept; the new rows are highlighted for
// about two seconds; a screenshot becomes "Pasted image 1" with a thumbnail; without the tip, the message goes after 4 seconds
async function checkPasteUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const paste = (what) => page.evaluate(async (what) => {
      const dt = new DataTransfer();
      if (what === 'image') {
        const c = document.createElement('canvas'); c.width = 400; c.height = 80;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 80); x.fillStyle = '#000'; x.font = '20px sans-serif'; x.fillText('password=Tr0ub4dor&3', 10, 45);
        dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'image.png', { type: 'image/png' }));
      } else dt.setData('text/plain', what);
      const ev = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: dt });
      document.body.dispatchEvent(ev);
    }, what);
    const st = () => page.evaluate(() => ({
      msg: ['pmsg1', 'pmsg'].map((id) => { const b = document.getElementById(id); if (!b.classList.contains('on')) return ''; const t = b.querySelector('.pmt').cloneNode(true); t.querySelectorAll('.sr').forEach((x) => x.remove()); return id + ': ' + t.textContent.replace(/\s+/g, ' ') + (b.querySelector('.pmx').hidden ? '' : ' [x]'); }).filter(Boolean).join(' | '),
      rows: [...document.querySelectorAll('.frow')].map((r) => r.querySelector('.fn').textContent + (r.querySelector('.fthumb') ? ' [thumb]' : '') + (r.classList.contains('fresh') ? ' [fresh]' : '')),
      count: localStorage.getItem('hidesecrets.pastes')
    }));
    const home = await page.evaluate(() => ({
      mac: /mac|iphone|ipad|ipod/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent),
      keys: [...document.querySelectorAll('kbd.pk')].map((k) => k.textContent), ph: document.getElementById('paste').placeholder
    }));
    const key = home.mac ? '⌘ V' : 'Ctrl V';
    if (home.keys.length !== 2 || home.keys.some((k) => k.indexOf(key) !== 0) || home.keys.join().indexOf(home.mac ? 'Ctrl' : '⌘') >= 0) bad('paste-key', 'key caps ' + JSON.stringify(home.keys) + ', expected ' + key + ' only');
    if (home.ph.indexOf('press ' + key + ' anywhere') < 0) bad('paste-key', 'placeholder: ' + home.ph);
    // the help on copying a screenshot: this system first; Escape closes it and gives the focus back to its link
    await page.click('#shotbtn');
    let h = await page.evaluate(() => ({ open: document.getElementById('shothelp').open, exp: document.getElementById('shotbtn').getAttribute('aria-expanded'), first: document.querySelector('.shotos b').textContent }));
    if (!h.open || h.exp !== 'true' || h.first !== (home.mac ? 'macOS' : 'Windows')) bad('paste-help', 'opened: ' + JSON.stringify(h));
    await page.keyboard.press('Escape');
    h = await page.evaluate(() => ({ open: document.getElementById('shothelp').open, exp: document.getElementById('shotbtn').getAttribute('aria-expanded'), focus: document.activeElement.id }));
    if (h.open || h.exp !== 'false' || h.focus !== 'shotbtn') bad('paste-help', 'after Escape: ' + JSON.stringify(h));
    // first paste: one file, the message beside the title with the tip
    await paste('User jane.doe@example.com password=Tr0ub4dor&3');
    let s = await st();
    if (s.msg !== 'pmsg1: Added "Pasted text 1". Tip: ' + key + ' works anywhere on this page. [x]' || s.count !== '1') bad('paste-first', JSON.stringify(s));
    if ((await page.evaluate(() => document.querySelector('.dropmini kbd.pk').textContent)).indexOf(key) !== 0) bad('paste-key', 'the bar "Add more files" does not show ' + key);
    // second paste, a screenshot: under the list, with the tip again; the new row highlighted, with a thumbnail
    await paste('image');
    await page.waitForFunction(() => document.querySelectorAll('.frow').length === 2);
    s = await st();
    if (s.msg !== 'pmsg: Added "Pasted image 1". Tip: ' + key + ' works anywhere on this page. [x]' || s.count !== '2') bad('paste-second', JSON.stringify(s));
    if (s.rows[1] !== 'Pasted image 1 [thumb] [fresh]' || s.rows[0].indexOf('[thumb]') >= 0) bad('paste-row', 'rows ' + JSON.stringify(s.rows));
    await page.waitForTimeout(2600);
    if ((await st()).rows.some((r) => r.indexOf('[fresh]') >= 0)) bad('paste-row', 'still highlighted after 2.6 s');
    // third paste: no tip, no close button, gone after 4 seconds; only the number of pastes is kept
    await paste('token=ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    s = await st();
    if (s.msg !== 'pmsg: Added "Pasted text 2".' || s.count !== '3') bad('paste-third', JSON.stringify(s));
    await page.waitForTimeout(4400);
    s = await st();
    if (s.msg) bad('paste-third', 'still shown after 4.4 s: ' + s.msg);
    await page.waitForFunction(() => !document.querySelector('.frow[data-state=busy]'), null, { timeout: 60000 });
  } catch (e) { bad('paste-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems };
}

// Once per browser, the card "What gets masked": under the drop zone (the action comes before the settings); at Secrets only no
// Customize and no panel, the summary saying "Secrets only"; at the level with sensitive data Customize opens and closes its
// panel (aria-expanded), whose three rule boxes sit side by side; the words typed are kept after a reload, the panel closed again
async function checkOptionsUi(browser, base) {
  const problems = [], bad = (id, what) => problems.push({ id, what });
  const tool = await openTool(browser, base), { page } = tool;
  try {
    const state = () => page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect(), c = document.getElementById('custom');
      return {
        dropFirst: r('drop').bottom <= r('opts').top,
        custom: !c.hidden && r('custom').height > 0, expanded: c.getAttribute('aria-expanded'),
        panel: !document.getElementById('cats').hidden && r('cats').height > 0,
        count: document.getElementById('catcount').textContent,
        rules: ['termsbox', 'keepbox', 'pats'].map((id) => ({ top: Math.round(r(id).top), width: Math.round(r(id).width) })),
        row: Math.round(r('lists').width),
        terms: document.getElementById('terms').value, keep: document.getElementById('keep').value
      };
    });
    await page.check('input[name=lv][value=secret]');
    let st = await state();
    if (!st.dropFirst) bad('options-order', 'the card of options is not under the drop zone');
    if (st.custom || st.panel) bad('options-secret', 'Customize or its panel shows at the level Secrets only, where there is nothing to set');
    if (st.count !== 'Secrets only') bad('options-secret', 'the summary says ' + JSON.stringify(st.count) + ' at the level Secrets only');
    await page.check('input[name=lv][value=sensitive]');
    st = await state();
    if (!st.custom || st.expanded !== 'false' || st.panel) bad('options-closed', 'at the level with sensitive data, Customize is not shown with its panel closed: ' + JSON.stringify(st));
    await page.click('#custom');
    st = await state();
    if (st.expanded !== 'true' || !st.panel) bad('options-open', 'Customize did not open its panel: ' + JSON.stringify(st));
    if (new Set(st.rules.map((x) => x.top)).size !== 1 || st.rules.some((x) => x.width > st.row / 2)) bad('options-rules', 'the three rule boxes are not side by side: ' + JSON.stringify(st));
    await page.fill('#terms', 'Orion, project-aurora');
    await page.fill('#keep', 'docs.example.org');
    await page.waitForTimeout(600);
    await page.click('#custom');
    st = await state();
    if (st.expanded !== 'false' || st.panel) bad('options-close', 'Customize did not close its panel');
    await page.reload();
    await page.waitForTimeout(500);
    st = await state();
    if (st.panel || st.expanded !== 'false') bad('options-saved', 'the panel is open after a reload');
    if (st.terms !== 'Orion, project-aurora' || st.keep !== 'docs.example.org') bad('options-saved', 'the rules are not remembered: ' + JSON.stringify([st.terms, st.keep]));
  } catch (e) { bad('options-ui', String((e && e.message) || e)); } finally { await tool.ctx.close(); }
  return { problems };
}

// ---------- Run ----------
const results = [];
const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
let failed = 0;
const knownHit = new Set();
try {
  for (const bname of BROWSERS) {
    const browser = await ({ chromium, firefox })[bname].launch();
    const items = [];
    for (const t of TEMPLATES.filter((x) => !ONLY || x.name === ONLY)) for (const v of variants(t, FULL)) items.push({ kind: 'template', t, v, id: t.name + '/' + v.name });
    for (const d of DEMOS.filter((x) => !ONLY || x.name === ONLY)) items.push({ kind: 'demo', d, id: d.name + '/original' });
    for (const it of items) {
      const t0 = Date.now();
      // a fresh page for each image: the OCR keeps some state from one image to the next, and a result must not depend on the order
      const tool = await openTool(browser, base);
      try {
        if (it.kind === 'template') {
          const r = await render(browser, base, it.t, it.v);
          it.image = r.image; it.truth = r.truth; it.file = it.t.name + '.' + (it.v.format === 'jpeg' ? 'jpg' : it.v.format);
        } else {
          it.image = fs.readFileSync(path.join(root, it.d.file)); it.file = path.basename(it.d.file);
          it.truth = { truth: { secretStrings: it.d.secretStrings, keepStrings: it.d.keepStrings } };
        }
        const res = await check(tool, it);
        if (!res.sensitive) res.problems.push({ id: 'level', what: 'the page did not mask at the sensitive level' });
        const fresh = res.problems.filter((p) => { const key = it.id + '|' + p.id; if (KNOWN[key]) { knownHit.add(key); return false; } return true; });
        failed += fresh.length;
        const safe = it.id.replace(/[^A-Za-z0-9._-]+/g, '_') + '.' + bname;
        fs.writeFileSync(path.join(OUT, safe + '.orig.' + path.extname(it.file).slice(1)), it.image);
        fs.writeFileSync(path.join(OUT, safe + '.clean.' + path.extname(it.file).slice(1)), res.exported);
        results.push({ browser: bname, id: it.id, file: safe, secrets: (res.rec.truth.secrets || res.rec.truth.secretStrings).length, regions: res.regions, problems: res.problems, fresh: fresh.length, ms: Date.now() - t0 });
        console.log((fresh.length ? 'LEAK      ' : 'ok        ') + (bname + ' ' + it.id).padEnd(56) + ' ' + res.problems.length + ' problem(s), ' + fresh.length + ' new, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
        fresh.forEach((p) => console.log('   ' + p.id + ': ' + p.what + (p.px ? ' (' + p.px + ' px of ' + p.area + ')' : '') + (p.share !== undefined ? ' (' + p.share + '%)' : '') + (p.read ? ' — read: ' + JSON.stringify(p.read) : '')));
        if (DUMP) {   // every image's OCR words and truth, to study a miss with tests/lib/replay.js (not checked in)
          fs.mkdirSync(path.join(OUT, 'replay'), { recursive: true });
          fs.writeFileSync(path.join(OUT, 'replay', safe + '.json'), JSON.stringify({ name: it.id, browser: bname, ocr: ocrHash(root), width: res.rec.width, height: res.rec.height, level: 'sensitive', lines: res.cap.lines, truth: res.rec.truth }) + '\n');
        }
        if (RECORD && bname === 'chromium' && (it.kind === 'demo' || it.v.name === variants(it.t, false)[0].name)) {
          fs.mkdirSync(REPLAY, { recursive: true });
          const out = { name: it.id, browser: bname, ocr: ocrHash(root), width: res.rec.width, height: res.rec.height, level: 'sensitive', lines: res.cap.lines, truth: res.rec.truth };
          if (res.rec.truth.secrets && res.rec.truth.secrets.some((x) => x.kind === 'face')) { out.faces = res.rec.faces; out.faceModel = facesHash(root); }   // the face boxes too, when the screenshot holds face photos
          fs.writeFileSync(path.join(REPLAY, it.id.replace(/\//g, '__') + '.json'), JSON.stringify(out) + '\n');
        }
      } catch (e) {
        failed++;
        results.push({ browser: bname, id: it.id, error: String(e && e.stack || e) });
        console.log('ERROR     ' + (bname + ' ' + it.id).padEnd(56) + ' ' + (e && e.message || e));
      } finally { await tool.ctx.close(); }
    }
    if (!ONLY || ONLY === 'patterns-ui') {
      const t0 = Date.now(), r = await checkPatternsUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'patterns-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' patterns-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (!ONLY || ONLY === 'options-ui') {
      const t0 = Date.now(), r = await checkOptionsUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'options-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' options-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (!ONLY || ONLY === 'cats-ui') {
      const t0 = Date.now(), r = await checkCatsUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'cats-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' cats-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (!ONLY || ONLY === 'download-ui') {
      const t0 = Date.now(), r = await checkDownloadUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'download-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' download-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (!ONLY || ONLY === 'paste-ui') {
      const t0 = Date.now(), r = await checkPasteUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'paste-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' paste-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (bname === 'chromium' && (!ONLY || ONLY === 'touch-ui')) {
      const t0 = Date.now(), r = await checkTouchUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'touch-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' touch-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (bname === 'chromium' && (!ONLY || ONLY === 'lang-ui')) {
      const t0 = Date.now(), r = await checkLangUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'lang-ui', secrets: 0, regions: 0, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'FAILED    ' : 'ok        ') + (bname + ' lang-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    if (!ONLY || ONLY === 'faces-ui') {
      const t0 = Date.now(), r = await checkFaceUi(browser, base);
      failed += r.problems.length;
      results.push({ browser: bname, id: 'faces-ui', secrets: r.faces, regions: r.faces, problems: r.problems, fresh: r.problems.length, ms: Date.now() - t0 });
      console.log((r.problems.length ? 'LEAK      ' : 'ok        ') + (bname + ' faces-ui').padEnd(56) + ' ' + r.problems.length + ' problem(s), ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
      r.problems.forEach((p) => console.log('   ' + p.id + ': ' + p.what));
    }
    await browser.close();
  }
} finally { srv.close(); }

// A listed miss that no longer happens must leave the list (only when its template ran in every browser of the list)
const ran = new Set(results.map((r) => r.id));
const stale = [];
Object.keys(KNOWN).filter((k) => !k.startsWith('_')).forEach((k) => {
  const [id] = k.split('|');
  if (ran.has(id) && !knownHit.has(k)) {
    stale.push(k);
    // On Linux a change to the page may fix a miss that no run on a Linux machine has seen yet: the list is only a note to shrink then
    if (LINUX) console.log('fixed     ' + k + ' no longer happens: remove it from ' + KNOWN_FILE);
    else { failed++; console.log('FIXED     ' + k + ' no longer happens: remove it from ' + KNOWN_FILE); }
  }
});

// ---------- Report ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rows = results.map((r) => {
  const ext = r.file ? fs.readdirSync(OUT).find((n) => n.startsWith(r.file + '.clean.')) : null;
  const probs = r.error ? '<pre>' + esc(r.error) + '</pre>' : (r.problems.length ? '<ul>' + r.problems.map((p) => '<li' + (KNOWN[r.id + '|' + p.id] ? ' class="known"' : '') + '><b>' + esc(p.id) + '</b>: ' + esc(p.what) +
    (p.px ? ' (' + p.px + ' px)' : '') + (p.read ? ' — read again: <code>' + esc(p.read) + '</code>' : '') + (KNOWN[r.id + '|' + p.id] ? ' <i>(known: ' + esc(KNOWN[r.id + '|' + p.id]) + ')</i>' : '') + '</li>').join('') + '</ul>' : 'no problem');
  return '<section class="' + (r.error || r.fresh ? 'bad' : 'good') + '"><h2>' + esc(r.browser + ' · ' + r.id) + '</h2><p>' + (r.secrets || 0) + ' secrets, ' + (r.regions || 0) + ' masks' + (r.ms ? ', ' + (r.ms / 1000).toFixed(1) + ' s' : '') + '</p>' + probs +
    (ext ? '<img src="' + esc(ext) + '" alt="">' : '') + '</section>';
}).join('\n');
fs.writeFileSync(path.join(OUT, 'report.html'), '<!doctype html><meta charset="utf-8"><title>Screenshot leak report</title><style>body{font:14px system-ui,sans-serif;margin:16px;background:#fff;color:#111}' +
  'section{border:1px solid #ccc;border-radius:8px;padding:8px 12px;margin:12px 0}.bad{border-color:#c00}.good h2{color:#060}.bad h2{color:#c00}h2{font-size:16px;margin:4px 0}' +
  'img{max-width:100%;border:1px solid #ddd}.known{color:#777}code{background:#f3f3f3;padding:0 4px}</style><h1>Screenshot leak report</h1><p>' +
  results.length + ' images, ' + failed + ' new problem(s).</p>' + rows);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
console.log('\n' + results.length + ' image(s), ' + failed + ' new problem(s). Report: ' + path.relative(process.cwd(), path.join(OUT, 'report.html')));

// On GitHub, put the outcome on the run's summary page. The nightly full run is report-only (its job stays green even with new
// misses), so without this the misses are only in the log and in the uploaded report.
if (process.env.GITHUB_STEP_SUMMARY) {
  const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  const withNew = results.filter((r) => r.error || r.fresh);
  const newRows = [];
  results.forEach((r) => {
    if (r.error) newRows.push('| ' + [r.browser, r.id, 'error', r.error.split('\n')[0]].map(cell).join(' | ') + ' |');
    else r.problems.filter((p) => !KNOWN[r.id + '|' + p.id]).forEach((p) => newRows.push('| ' + [r.browser, r.id, '`' + p.id + '`', p.what + (p.read ? ' (read: ' + JSON.stringify(p.read) + ')' : '')].map(cell).join(' | ') + ' |'));
  });
  const md = ['## Screenshot leak tests: ' + (FULL ? 'every variant' : 'smoke') + ' (' + BROWSERS.join(', ') + ')', '',
    results.length + ' image(s) read, ' + withNew.length + ' with new problems (' + failed + ' in all), ' + stale.length + ' listed miss(es) that no longer happen.', ''];
  if (newRows.length) md.push('### New problems', '', '| Browser | Image / variant | Secret | What |', '|---|---|---|---|', ...newRows, '');
  if (stale.length) md.push('### Listed misses that no longer happen (remove them from ' + KNOWN_FILE + ')', '', ...stale.map((k) => '- `' + k + '`'), '');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
  if (failed) console.log('::warning title=Screenshot leak tests::' + failed + ' new problem(s) in ' + withNew.length + ' image(s): see the run summary');
}
process.exit(failed ? 1 : 0);
