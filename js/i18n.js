// UI strings. Add a language by adding a column.
const strings = {
  title: ['Batch Image Compressor', 'Nén ảnh hàng loạt'],
  dropTitle: ['Drop images here or click to choose', 'Thả ảnh vào đây hoặc bấm để chọn'],
  dropHint: ['JPG, PNG, WebP, AVIF, HEIC, GIF, BMP, SVG. You can also drop a folder or paste with Ctrl+V.', 'JPG, PNG, WebP, AVIF, HEIC, GIF, BMP, SVG. Có thể thả cả thư mục hoặc dán bằng Ctrl+V.'],
  privacy: ['Images are processed in your browser and never uploaded.', 'Ảnh được xử lý ngay trong trình duyệt, không tải lên máy chủ.'],
  clear: ['Clear all', 'Xóa hết'],
  settings: ['Settings', 'Tùy chọn'],
  presets: ['Presets', 'Mẫu có sẵn'],
  presetWeb: ['Website', 'Website'],
  presetSocial: ['Social', 'Mạng xã hội'],
  presetSeo: ['SEO', 'SEO'],
  presetMobile: ['Mobile', 'Di động'],
  presetEmail: ['Email', 'Email'],
  format: ['Format', 'Định dạng'],
  original: ['Original', 'Gốc'],
  hint_original: ['Keeps each file’s format. HEIC becomes JPG; GIF, BMP and SVG become PNG.', 'Giữ định dạng từng file. HEIC thành JPG; GIF, BMP, SVG thành PNG.'],
  hint_jpeg: ['Opens everywhere. No transparency.', 'Mở được ở mọi nơi. Không có nền trong suốt.'],
  hint_webp: ['Usually smaller than JPG, works in all current browsers.', 'Thường nhẹ hơn JPG, mọi trình duyệt hiện nay đều đọc được.'],
  hint_avif: ['Usually the smallest, but slow to encode.', 'Thường nhẹ nhất, nhưng nén chậm.'],
  hint_png: ['Best for logos, icons and screenshots.', 'Hợp với logo, icon và ảnh chụp màn hình.'],
  compression: ['Compression', 'Mức nén'],
  byQuality: ['Quality', 'Chất lượng'],
  byTarget: ['Target size', 'Dung lượng đích'],
  quality: ['Quality', 'Chất lượng'],
  targetLabel: ['Maximum size per image', 'Dung lượng tối đa mỗi ảnh'],
  targetHint: ['Finds the best quality that fits. Shrinks the image only if it has to.', 'Tự tìm chất lượng cao nhất vừa mức này. Chỉ thu nhỏ ảnh khi bắt buộc.'],
  pngColors: ['PNG colors', 'Số màu PNG'],
  pngLossless: ['Lossless', 'Không mất dữ liệu'],
  png256: ['256 colors', '256 màu'],
  png128: ['128 colors', '128 màu'],
  png64: ['64 colors', '64 màu'],
  size: ['Dimensions', 'Kích thước'],
  resizeLabel: ['Resize', 'Đổi kích thước'],
  resizeNone: ['Keep original', 'Giữ nguyên'],
  resizeWidth: ['By width', 'Theo chiều rộng'],
  resizeHeight: ['By height', 'Theo chiều cao'],
  resizeFit: ['Fit within a box', 'Vừa trong khung'],
  resizePercent: ['By percentage', 'Theo phần trăm'],
  resizeExact: ['Exact size', 'Đúng kích thước'],
  width: ['Width', 'Rộng'],
  height: ['Height', 'Cao'],
  percent: ['Scale', 'Tỉ lệ'],
  fill: ['If the shape differs', 'Khi khác tỉ lệ'],
  fillCrop: ['Crop from the center', 'Cắt từ giữa'],
  fillStretch: ['Stretch', 'Kéo giãn'],
  noEnlarge: ['Never enlarge small images', 'Không phóng to ảnh nhỏ'],
  output: ['Output', 'File kết quả'],
  rename: ['File name', 'Tên file'],
  renameHint: ['Use {name}, {w}, {h}, {n} (number)', 'Dùng {name}, {w}, {h}, {n} (số thứ tự)'],
  keepExif: ['Keep EXIF data', 'Giữ dữ liệu EXIF'],
  keepExifHint: ['JPG to JPG only. Includes camera and location.', 'Chỉ khi JPG sang JPG. Gồm máy ảnh và vị trí.'],
  background: ['Background for transparent areas in JPG', 'Màu nền cho vùng trong suốt khi ra JPG'],
  compress: ['Compress {n} images', 'Nén {n} ảnh'],
  compress1: ['Compress 1 image', 'Nén 1 ảnh'],
  upToDate: ['All compressed', 'Đã nén xong'],
  stop: ['Stop', 'Dừng'],
  downloadZip: ['Download ZIP', 'Tải ZIP'],
  progress: ['{done} of {n}', '{done}/{n}'],
  images: ['{n} images, {size}', '{n} ảnh, {size}'],
  images1: ['1 image, {size}', '1 ảnh, {size}'],
  saved: ['{before} → {after}, saved {p}%', '{before} → {after}, giảm {p}%'],
  grew: ['{before} → {after}, {p}% larger', '{before} → {after}, tăng {p}%'],
  working: ['Compressing…', 'Đang nén…'],
  outdated: ['Settings changed', 'Tùy chọn đã đổi'],
  kept: ['Already optimized, pixels unchanged', 'Đã tối ưu sẵn, giữ nguyên điểm ảnh'],
  missed: ['Could not reach the target size', 'Không đạt được dung lượng đích'],
  animated: ['Animated image, left unchanged', 'Ảnh động, giữ nguyên'],
  failed: ['This browser cannot read the file', 'Trình duyệt không đọc được file này'],
  failedOther: ['Could not process: {message}', 'Không xử lý được: {message}'],
  gps: ['Contains location', 'Có vị trí GPS'],
  gpsRemoved: ['Location removed', 'Đã xóa vị trí'],
  compare: ['Compare', 'So sánh'],
  download: ['Download', 'Tải về'],
  remove: ['Remove', 'Bỏ ảnh'],
  close: ['Close', 'Đóng'],
  zoomActual: ['Actual size', 'Cỡ thật'],
  zoomFit: ['Fit', 'Vừa khung'],
  comparePos: ['Before and after position', 'Vị trí trước và sau'],
  before: ['Before', 'Trước'],
  after: ['After', 'Sau'],
  ownQuality: ['Quality for this image', 'Chất lượng riêng ảnh này'],
  apply: ['Apply', 'Áp dụng'],
  notImages: ['{n} files are not images and were skipped', 'Bỏ qua {n} file không phải ảnh'],
  notImages1: ['1 file is not an image and was skipped', 'Bỏ qua 1 file không phải ảnh'],
  themeDark: ['Switch to dark theme', 'Chuyển sang giao diện tối'],
  themeLight: ['Switch to light theme', 'Chuyển sang giao diện sáng'],
};

const langs = ['en', 'vi'];
export let lang = 'en';

export function setLang(next) {
  lang = langs.includes(next) ? next : 'en';
  document.documentElement.lang = lang;
  document.title = t('title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) {
    el.ariaLabel = t(el.dataset.i18nLabel);
  }
}

/** t('compress', {n: 1}) uses the "compress1" string when there is one. */
export function t(key, vars = {}) {
  const entry = (vars.n === 1 && strings[`${key}1`]) || strings[key];
  return entry[langs.indexOf(lang)].replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all);
}
