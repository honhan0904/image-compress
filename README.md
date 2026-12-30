# Batch Image Compressor

Compress, resize and convert images in bulk. Everything runs in the browser: no server, no upload, no build step. Material 3 interface in English and Vietnamese, light and dark.

## Features

- **Formats**: read JPG, PNG, WebP, AVIF, HEIC, JPEG XL, GIF, BMP and SVG; write JPG (MozJPEG), WebP, AVIF, PNG (color reduction + OxiPNG) and JPEG XL. "Smallest" tries several and keeps the best.
- **Animations**: GIF, APNG and animated WebP become a smaller animated WebP, in browsers with `ImageDecoder`; elsewhere they are left unchanged.
- **SVG**: optimized with SVGO and kept as a vector.
- **Two ways to compress**: by quality, or by target size ("at most 100 KB"), which finds the best quality that fits.
- **Resize**: by width, height, box, percentage or exact size (crop or stretch), with an option never to enlarge.
- **Responsive images**: several widths at once, with ready-to-paste `srcset` HTML.
- **Edit**: crop, rotate and flip each image.
- **Watermark**: text or logo, eight placements including tiled, on the whole batch.
- **Compare**: before/after slider, actual-size view, and a separate quality for a single image.
- **Batch**: drag and drop files or folders, paste with Ctrl+V, parallel processing, stop and resume, one ZIP, or save straight to a folder (Chrome and Edge; never overwrites).
- **Privacy**: EXIF and GPS data are removed by default and photos that carry a location are flagged. EXIF can be kept for JPG to JPG.
- **Safe defaults**: a file that would not get smaller keeps its original pixels.
- **Presets**: Website, Social, SEO, Mobile, Email, and your own. Settings are remembered.
- **File name patterns**: `{name}`, `{w}`, `{h}`, `{n}`.
- **Offline**: installable, and works without a connection after the first visit. AVIF, HEIC and JPEG XL support (1 to 3.5 MB each) is downloaded on first use.

**[Open the app](https://honhan0904.github.io/image-compress/)**

## Run locally

```bash
git clone https://github.com/honhan0904/image-compress.git
cd image-compress
python3 -m http.server 8000
```

Open `http://localhost:8000`. Opening `index.html` straight from disk does not work, because browsers block modules and workers on `file://`.

## Deploy to GitHub Pages

**Settings > Pages**, choose the `main` branch and the `/ (root)` folder. All paths are relative, so any subfolder works.

## Project structure

```
index.html, styles.css   Page and Material 3 components
script.js                UI: file list, settings, worker pool, downloads
js/worker.js             Decode, resize, encode (off the main thread)
js/editor.js             Crop and rotate dialog
js/geometry.js           Rotation, crop and output size
js/webp-animation.js     Builds animated WebP files
js/metadata.js           File type and animation detection, EXIF
js/i18n.js               English and Vietnamese strings
sw.js                    Offline cache, and the headers threaded AVIF needs
vendor/                  Codecs, font, icons, color tokens (see vendor/THIRD_PARTY.md)
tests/                   npm test; also runs on GitHub Actions
tools/build-vendor.mjs   Rebuilds vendor/; only needed to update a library
```

To update a library, change its version in `package.json`, run `npm install && npm run vendor`, and bump `VENDOR_CACHE` in `sw.js`.

## Browser support

Current Chrome, Edge, Firefox and Safari 17.5 or later.

## Contributing
1. Fork the repository.
2. Create a new branch (`git checkout -b feature/your-feature`).
3. Make changes and commit (`git commit -m "Add your feature"`).
4. Push to your fork (`git push origin feature/your-feature`).
5. Open a Pull Request.

## License
[MIT License](LICENSE)  
© 2025 Hồ Nhân. All rights reserved.

## Contact
For issues or suggestions, open an [Issue](https://github.com/honhan0904/image-compress/issues) on GitHub.
