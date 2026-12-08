# Face photo detector: third-party components in this folder

HideSecrets looks for face photos in images (avatars next to chat messages, a profile photo at the top of a chat) with a small neural network that runs in the browser. Nothing is downloaded when the page runs: the model and the program that runs it are the files below, served with the page.

The files below are not part of HideSecrets itself. They are redistributed unchanged, under their own license. `detect.mjs` (finding faces in an image with the model: scales, tiles, decoding, one box per face) and `worker.mjs` (the worker the page starts) are HideSecrets' own code.

| Files | Component | Version | Size | License |
|---|---|---|---|---|
| `yunet.onnx` | [YuNet](https://github.com/ShiqiYu/libfacedetection.train) face detector, as published in the [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) as `face_detection_yunet_2026may.onnx` (dynamic input size) | 2026may | 230 KB | MIT, Copyright (c) 2020 Shiqi Yu: [`LICENSE-yunet`](LICENSE-yunet) |
| `ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (the WebAssembly backend, from the `onnxruntime-web` npm package) | 1.31.1 | 15 MB (14.8 MB of it is the `.wasm`) | MIT, Copyright (c) Microsoft Corporation: [`LICENSE-onnxruntime`](LICENSE-onnxruntime); third-party notices as published with that version: [`ThirdPartyNotices-onnxruntime.txt`](ThirdPartyNotices-onnxruntime.txt) |

SHA-256, to check that a file is the published one:

```
ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0  yunet.onnx
c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234  ort.wasm.min.mjs
30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3  ort-wasm-simd-threaded.mjs
4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d  ort-wasm-simd-threaded.wasm
```

The YuNet weights are released under the MIT license by their authors. The network was trained on the WIDER FACE dataset, whose own terms are not part of that license.

## Why this detector

Three candidates were measured on 11 public-domain portraits framed as avatars of 16 to 96 px, placed in chat-like images next to message text, with initials avatars, a page of log text and drawn faces as negatives (Chromium, one thread):

| | Model + runtime to bundle | Whole screenshot in one pass | False positives on the negatives |
|---|---|---|---|
| **YuNet + ONNX Runtime Web** (MIT + MIT) | 230 KB + 15 MB | any size; 11/11 avatars found from 36 px (face of 18 px) in one pass at x1, 10-11/11 at 20-24 px with x2 enlargement, 10/11 at 16 px with x3; 28-60 ms per image (x1), 100-300 ms (x2, x3) | none |
| BlazeFace short range, MediaPipe Tasks (Apache-2.0 + Apache-2.0) | 230 KB + 15.6 MB | no: it looks at 128 x 128 px, found 0/11; tiled it is 10 times slower and invents faces on drawings and text | up to 26 per image |
| TinyFaceDetector, face-api.js (MIT) | 193 KB + 1.3 MB | found 0/11 with the default settings | none |

YuNet is the one that finds small faces at a usable speed with no false alarm on the negatives. The price is the size of the WebAssembly runtime, loaded once and only when an image is opened.
