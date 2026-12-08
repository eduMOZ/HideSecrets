/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
// Face photos in an image: runs the YuNet model over the image at several scales and returns the boxes of the faces.
//
// The model is reached through infer(data, height, width), so that the same code runs in the page's worker (worker.mjs)
// and in the Node tests (tests/verify.js):
//   data    Float32Array [3 x height x width], blue then green then red, 0..255 (what YuNet expects)
//   returns a Promise of { cls_8, cls_16, cls_32, obj_8, obj_16, obj_32, bbox_8, bbox_16, bbox_32 } (typed arrays; the
//           landmarks the model also gives are not used)
// Nothing here touches the page: only typed arrays.

export const TILE = 1024;      // the model sees at most 1024 x 1024 px at a time (its memory grows with the area)
export const OVERLAP = 128;    // neighbouring tiles share this many px, so that a face cut by one tile is whole in the next
export const SCORE = 0.5;      // below this, a detection is dropped
export const BIG = 48, BIG_SCORE = 0.7;   // ...and below this one when the box is at least 48 px wide at the scale it was found
const STRIDES = [8, 16, 32];

// How much to enlarge the image before looking for faces. YuNet finds faces from about 10 px, but an avatar of 36 px in a
// screenshot holds a face of 18 px, so a small image is enlarged (measured: 28 px avatars 6 to 11 out of 11 found at x1,
// 20 px avatars 10 out of 11 at x2, 16 px avatars 10 out of 11 at x3). A retina capture (up to about 6 MP) is enlarged
// twice too: its avatars are big, but the photos of a thread's repliers are 40 px, with a face of 10 px, and a dark one is
// only found at x2 (measured on seven Slack captures of 4.3 to 5.1 MP: 7 more faces, no false alarm, 1.3 s more per image).
// A larger image (a 5K screen) is searched as it is: enlarging it would cost too much time.
export function workingScale(w, h) {
  const px = w * h;
  return px <= 0.9e6 ? 3 : px <= 6.5e6 ? 2 : 1;
}

// The scales the image is searched at: the enlargement first (small faces), then x1, then halves until the whole image
// fits one tile, so that a face too big for the model at full size (it finds up to about 300 px) is found shrunk.
export function scalesFor(w, h, tile) {
  tile = tile || TILE;
  const scales = [workingScale(w, h)];
  if (scales[0] > 1) scales.push(1);
  let s = scales[scales.length - 1];
  while (Math.max(w, h) * s > tile) { s /= 2; scales.push(s); }
  return scales;
}

// Tiles [x0, y0, width, height] of a W x H area, at most `tile` px each, overlapping by `overlap`
export function tilesOf(W, H, tile, overlap) {
  const axis = (n) => {
    if (n <= tile) return [[0, n]];
    const out = [], step = tile - overlap;
    for (let p = 0; p + tile < n; p += step) out.push([p, tile]);
    out.push([n - tile, tile]);   // the last one ends on the edge: no thin sliver
    return out;
  };
  const xs = axis(W), ys = axis(H), out = [];
  ys.forEach(([y0, th]) => xs.forEach(([x0, tw]) => out.push([x0, y0, tw, th])));
  return out;
}

// Half-size copy (mean of 2 x 2 pixels)
function halve(src) {
  const nw = Math.max(1, src.w >> 1), nh = Math.max(1, src.h >> 1), out = new Uint8ClampedArray(nw * nh * 4), d = src.data;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.min(src.h - 1, 2 * y), y1 = Math.min(src.h - 1, 2 * y + 1);
    for (let x = 0; x < nw; x++) {
      const x0 = Math.min(src.w - 1, 2 * x), x1 = Math.min(src.w - 1, 2 * x + 1);
      for (let c = 0; c < 4; c++) {
        out[(y * nw + x) * 4 + c] = (d[(y0 * src.w + x0) * 4 + c] + d[(y0 * src.w + x1) * 4 + c] + d[(y1 * src.w + x0) * 4 + c] + d[(y1 * src.w + x1) * 4 + c] + 2) >> 2;
      }
    }
  }
  return { data: out, w: nw, h: nh };
}

// The model input for one tile: the tile of `src` enlarged `up` times (bilinear), as blue, green and red planes, on a
// padded area whose sides are multiples of 32 (the model halves the image five times). The padding is mid-grey.
function tileInput(src, up, x0, y0, tw, th, PW, PH) {
  const n = PW * PH, f = new Float32Array(3 * n).fill(128), d = src.data;
  const xa = new Int32Array(tw), xb = new Int32Array(tw), xf = new Float32Array(tw);
  for (let x = 0; x < tw; x++) {
    const sx = Math.min(src.w - 1, Math.max(0, (x0 + x + 0.5) / up - 0.5)), a = Math.floor(sx);
    xa[x] = a; xb[x] = Math.min(src.w - 1, a + 1); xf[x] = sx - a;
  }
  for (let y = 0; y < th; y++) {
    const sy = Math.min(src.h - 1, Math.max(0, (y0 + y + 0.5) / up - 0.5)), ya = Math.floor(sy), yb = Math.min(src.h - 1, ya + 1), yf = sy - ya;
    for (let x = 0; x < tw; x++) {
      const p00 = (ya * src.w + xa[x]) * 4, p01 = (ya * src.w + xb[x]) * 4, p10 = (yb * src.w + xa[x]) * 4, p11 = (yb * src.w + xb[x]) * 4;
      const fx = xf[x], i = y * PW + x;
      for (let c = 0; c < 3; c++) {
        const top = d[p00 + c] + (d[p01 + c] - d[p00 + c]) * fx, bot = d[p10 + c] + (d[p11 + c] - d[p10 + c]) * fx;
        f[(2 - c) * n + i] = top + (bot - top) * yf;   // RGBA to BGR
      }
    }
  }
  return f;
}

// The boxes the model found: one candidate per cell of its three grids (strides 8, 16 and 32).
// A face of 10 to 40 px is seen blurred and gets a middling score, so it is kept from `threshold` up. A box of 48 px or more with
// a middling score is not a face but a pattern in a background (a flag, a curtain: measured 0.57 to 0.67 on studio portraits):
// the faces of that size score 0.9 and more, so such a box needs 0.7.
export function yunetBoxes(out, PW, PH, threshold) {
  const boxes = [];
  STRIDES.forEach((s) => {
    const cls = out['cls_' + s], obj = out['obj_' + s], bb = out['bbox_' + s], cols = PW / s, rows = PH / s;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (score < threshold) continue;
      const cx = (c + bb[i * 4]) * s, cy = (r + bb[i * 4 + 1]) * s, w = Math.exp(bb[i * 4 + 2]) * s, h = Math.exp(bb[i * 4 + 3]) * s;
      if (w >= BIG && score < Math.max(threshold, BIG_SCORE)) continue;
      boxes.push({ x: cx - w / 2, y: cy - h / 2, w, h, score });
    }
  });
  return boxes;
}

function overlapOf(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// One box per face: the best of each cluster of overlapping boxes (IoU above 0.3), then no box that lies mostly
// (80% of its area) inside a bigger one (the piece of a face that a tile edge cut off, seen again whole by the next tile)
export function mergeBoxes(boxes) {
  const sorted = boxes.slice().sort((a, b) => b.score - a.score), kept = [];
  sorted.forEach((b) => {
    const clash = kept.some((k) => { const i = overlapOf(k, b); return i / (k.w * k.h + b.w * b.h - i) > 0.3; });
    if (!clash) kept.push(b);
  });
  return kept.filter((b) => !kept.some((k) => k !== b && k.w * k.h > b.w * b.h && overlapOf(k, b) >= 0.8 * b.w * b.h))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

// rgba: Uint8Array or Uint8ClampedArray, w x h x 4, opaque. Returns [{ x, y, w, h, score }] in px of the image.
export async function detectFaces(infer, rgba, w, h, opts) {
  opts = opts || {};
  const tile = opts.tile || TILE, overlap = opts.overlap === undefined ? OVERLAP : opts.overlap, threshold = opts.score || SCORE;
  const scales = opts.scales || scalesFor(w, h, tile);
  let pyr = { data: rgba, w, h }, pyrScale = 1;   // copies of the image halved once, twice…: for the scales below 1
  const found = [];
  for (const s of scales) {
    let src, up;
    if (s >= 1) { src = { data: rgba, w, h }; up = s; }
    else {
      while (pyrScale > s) { pyr = halve(pyr); pyrScale /= 2; }
      src = pyr; up = 1;
    }
    const W = Math.ceil(src.w * up), H = Math.ceil(src.h * up);
    for (const [x0, y0, tw, th] of tilesOf(W, H, tile, overlap)) {
      const PW = Math.ceil(tw / 32) * 32, PH = Math.ceil(th / 32) * 32;
      const out = await infer(tileInput(src, up, x0, y0, tw, th, PW, PH), PH, PW);
      yunetBoxes(out, PW, PH, threshold).forEach((b) => {
        // a box centred in the padding is no face; the rest goes from the tile to the image (s px of the scale per px of the image)
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        if (cx >= tw || cy >= th) return;
        found.push({ x: (x0 + b.x) / s, y: (y0 + b.y) / s, w: b.w / s, h: b.h / s, score: b.score });
      });
    }
  }
  return mergeBoxes(found).map((b) => ({ x: round1(b.x), y: round1(b.y), w: round1(b.w), h: round1(b.h), score: Math.round(b.score * 1000) / 1000 }));
}
const round1 = (v) => Math.round(v * 10) / 10;
