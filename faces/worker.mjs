/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
// Worker of the page that looks for face photos in an image, so that the page stays responsive meanwhile.
// It loads the bundled model (yunet.onnx) and the bundled program that runs it (ONNX Runtime Web, in this folder) from the
// page's own address, once, when the first image arrives. Nothing is fetched from anywhere else.
//
//   page -> worker   { id, rgba: ArrayBuffer (w x h x 4, opaque), w, h }
//   worker -> page   { id, boxes: [{ x, y, w, h, score }] }  or  { id, error: message }
import * as ort from './ort.wasm.min.mjs';
import { detectFaces } from './detect.mjs';

let session = null;
const ready = (async () => {
  const here = new URL('./', import.meta.url);
  ort.env.wasm.wasmPaths = here.href;   // ort-wasm-simd-threaded.mjs and .wasm
  ort.env.wasm.numThreads = 1;          // a static page is not cross-origin isolated: no threads (and none needed: about 0.1 s per image)
  const res = await fetch(new URL('yunet.onnx', here));
  if (!res.ok) throw new Error('face model not found');
  session = await ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], logSeverityLevel: 3 });
})();
ready.catch(() => { /* reported to the page with each request */ });

async function infer(data, height, width) {
  const res = await session.run({ input: new ort.Tensor('float32', data, [1, 3, height, width]) });
  const out = {};
  for (const name of Object.keys(res)) out[name] = res[name].data;
  return out;
}

self.onmessage = async (e) => {
  const { id, rgba, w, h } = e.data;
  try {
    await ready;
    postMessage({ id, boxes: await detectFaces(infer, new Uint8ClampedArray(rgba), w, h) });
  } catch (err) {
    postMessage({ id, error: String((err && err.message) || err) });
  }
};
