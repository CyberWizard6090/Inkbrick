/**
 * `@inkbrick/dom`: части интерфейса Inkbrick на чистом DOM — без фреймворка внутри, поэтому они работают в React, Vue,
 * Svelte и без них, а также без самого редактора. Каждая часть доступна и отдельным входом, чтобы в бандл попадало только
 * нужное: `@inkbrick/dom/color-picker`, `@inkbrick/dom/image-tools`, `@inkbrick/dom/code-highlight`,
 * `@inkbrick/dom/keys`.
 */
export {
  createColorPicker,
  DEFAULT_COLOR_PICKER_LABELS,
  formatHex,
  hsvToRgb,
  parseColor,
  rgbToHsv,
} from './color-picker';
export type {
  ColorFormat,
  ColorPickerHandle,
  ColorPickerLabels,
  ColorPickerOptions,
  Hsva,
  Rgba,
} from './color-picker';
export {
  aspectRatio,
  blobToDataUrl,
  clampRect,
  CROP_ASPECTS,
  CROP_HANDLES,
  CROP_RATIOS,
  cropDialog,
  cropImage,
  DEFAULT_CROPPER_LABELS,
  DEFAULT_VIEWER_LABELS,
  downloadBlob,
  downloadImage,
  fileNameFor,
  fitRatio,
  FULL_RECT,
  isCropAspect,
  isFullRect,
  isPortrait,
  landscapeOf,
  loadImage,
  mimeOf,
  moveRect,
  openCropper,
  openViewer,
  oriented,
  outputType,
  pixelSize,
  relativeRatio,
  resizeRect,
  roundRect,
  stepZoom,
  VIEWER_ZOOMS,
} from './image-tools';
export type {
  CropAspect,
  CropHandle,
  CropImageOptions,
  CropperHandle,
  CropperLabels,
  CropperOptions,
  CropRatio,
  CropRect,
  CropResult,
  MinSize,
  ViewerHandle,
  ViewerImage,
  ViewerLabels,
  ViewerOptions,
} from './image-tools';
export { HIGHLIGHT_LIMIT, highlightCode, normalizeLanguage } from './code-highlight';
export type { CodeHighlighter, HighlightToken, HighlightTokenType } from './code-highlight';
export { matchesShortcut } from './keys';
