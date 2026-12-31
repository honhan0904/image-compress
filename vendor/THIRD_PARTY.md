# Third-party files in this folder

| Files | Package | License |
|---|---|---|
| `jpeg.js`, `mozjpeg_enc.wasm` | @jsquash/jpeg (MozJPEG) | Apache-2.0; MozJPEG: BSD-style/IJG |
| `webp.js`, `webp_enc_simd.wasm` | @jsquash/webp (libwebp) | Apache-2.0; libwebp: BSD-3-Clause |
| `avif*` | @jsquash/avif (libavif, libaom) | Apache-2.0; libavif/libaom: BSD-2-Clause |
| `jxl*` | @jsquash/jxl (libjxl) | Apache-2.0; libjxl: BSD-3-Clause |
| `svgo.js` | svgo | MIT |
| `oxipng.js`, `squoosh_oxipng_bg.wasm` | @jsquash/oxipng (OxiPNG) | Apache-2.0; OxiPNG: MIT |
| `upng.js` | upng-js (one fix, see tools/build-vendor.mjs), pako | MIT |
| `pica.js` | pica | MIT |
| `fflate.js` | fflate | MIT |
| `heic-to.js` | [heic-to](https://github.com/hoppergee/heic-to) (libheif), unmodified | LGPL-3.0 |
| `fonts/` | Roboto | OFL-1.1 |
| `icons.svg` | Material Symbols | Apache-2.0 |

Versions are pinned in `package.json`; rebuild with `npm install && npm run vendor`.
