# Batch Image Compressor

A lightweight, browser-based tool for compressing and resizing images in bulk. Optimize your images for websites, apps, social media, SEO, and email marketing with ease. Features include adjustable JPEG quality (0-100%), multiple resize options, a real-time processing progress bar, and ZIP file output.

![Demo Screenshot](https://via.placeholder.com/800x400?text=Batch+Image+Compressor+Demo) <!-- Thay bằng ảnh chụp màn hình thực tế -->

## Key Features
- 📸 **Bulk Image Compression**: Adjust JPEG quality from 0-100% for optimal file size.
- 📏 **Flexible Resize Options**:
  - Keep Aspect Ratio
  - Scale by Width
  - Scale by Height
  - Custom Size (with optional "Scale Down to Fit")
- 🛠️ **Recommended Settings**:
  - Website & App: Width 2048px, Quality 60%
  - Social Media: Width 1200px, Quality 70%
  - SEO: File size < 100KB, Quality 50-70%
  - Mobile: Width 1080px, Quality 60%
  - Email Marketing: Width 600px, Quality 80%
- 📊 **Real-Time Progress Bar**: Track processing status with percentage display.
- 📥 **ZIP Download**: Export all compressed images as a single ZIP file.
- 🌐 **Client-Side Processing**: No server required, runs entirely in the browser.

## Demo
[Live Demo](https://your-username.github.io/your-repo-name/) <!-- Thay bằng link GitHub Pages thực tế -->

## Tech Stack
- **Frontend**: HTML5, Tailwind CSS, JavaScript
- **Libraries**:
  - [Pica](https://github.com/nodeca/pica) for high-quality image resizing
  - [JSZip](https://github.com/Stuk/jszip) for ZIP file generation
  - [FileSaver.js](https://github.com/eligrey/FileSaver.js) for file downloads
- **Font**: Inter (Google Fonts)

## Installation
1. Clone the repository:
   ```bash
   git clone https://github.com/your-username/your-repo-name.git
   ```
2. Navigate to the project folder:
   ```bash
   cd your-repo-name
   ```
3. Serve the project using a local server (required due to browser security restrictions):
   ```bash
   python -m http.server 8000
   ```
4. Open your browser and visit `http://localhost:8000`.

Alternatively, open `index.html` directly in a browser, but some features (e.g., file loading) may be restricted due to CORS policies.

## Usage
1. **Select Images**: Click "Select Images" to upload multiple image files (JPEG, PNG, etc.).
2. **Adjust Quality**: Use the slider to set JPEG quality (0-100%).
3. **Resize Options**:
   - **Keep Aspect Ratio**: Enter width or height to maintain proportions.
   - **Scale by Width/Height**: Specify width or height, with optional "Scale Down to Fit".
   - **Custom Size**: Set both width and height, with optional scaling.
4. **Compress**: Click "Compress Images" to start processing. A progress bar shows real-time status.
5. **Results**: Preview compressed images, view file sizes, and download as a ZIP file.
6. **Recommendations**: Refer to the "Recommended Settings" section for optimal configurations.

## Project Structure
```
your-repo-name/
├── index.html        # Main HTML file
├── styles.css        # Custom CSS styles
├── script.js         # JavaScript logic
├── assets/           # (Optional) Store local copies of CDN files
└── README.md         # Project documentation
```

## Deployment to GitHub Pages
1. Push your code to a GitHub repository:
   ```bash
   git add .
   git commit -m "Initial commit"
   git push origin main
   ```
2. Enable GitHub Pages:
   - Go to repository **Settings** > **Pages**.
   - Select the `main` branch and `/ (root)` folder.
   - Save and wait for deployment.
3. Access the live site at `https://your-username.github.io/your-repo-name/`.

For a more robust deployment, use Vite:
1. Install Vite:
   ```bash
   npm install vite --save-dev
   ```
2. Create `vite.config.js`:
   ```javascript
   import { defineConfig } from 'vite';

   export default defineConfig({
     base: '/your-repo-name/',
     build: {
       outDir: 'dist',
       assetsDir: 'assets',
     },
   });
   ```
3. Update `package.json`:
   ```json
   {
     "scripts": {
       "dev": "vite",
       "build": "vite build",
       "preview": "vite preview"
     }
   }
   ```
4. Build and deploy:
   ```bash
   npm run build
   git add dist
   git commit -m "Add build files"
   git subtree push --prefix dist origin gh-pages
   ```

## Requirements
- Modern web browser (Chrome, Firefox, Edge)
- Internet connection for CDN libraries (Pica, JSZip, FileSaver.js)
- Optional: Node.js and npm for Vite-based deployment

## Troubleshooting
- **CDN Errors**: If libraries fail to load, download them locally and place in `/assets/`:
  ```html
  <script src="/assets/pica.min.js"></script>
  <script src="/assets/jszip.min.js"></script>
  <script src="/assets/FileSaver.min.js"></script>
  ```
- **CORS Issues**: Use a local server (`python -m http.server`) instead of opening `index.html` directly.
- **Progress Bar Not Showing**: Check Console (F12) for JavaScript errors in `script.js`.
- **Images Not Loading**: Ensure files are valid images (JPEG, PNG) and under 10MB.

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
For issues or suggestions, open an [Issue](https://github.com/your-username/your-repo-name/issues) on GitHub.
