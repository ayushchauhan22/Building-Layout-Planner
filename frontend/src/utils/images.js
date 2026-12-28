export const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Returns an error message for an unusable file, or null when it is fine. */
export function validateImageFile(file) {
  if (!file) return "Choose an image first.";
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return "Only PNG, JPEG or WebP images are supported.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_IMAGE_BYTES) return `The image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`;
  return null;
}

/** Loads an image URL into an HTMLImageElement (rejects when the file is not a decodable image). */
export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be read. Try another file."));
    image.src = url;
  });
}

/**
 * Normalised working copy used for processing: the original file is never modified, the copy is scaled so
 * its longest side is at most `maxSide` pixels. Returns { imageData, width, height, scale } (scale = work px per original px).
 */
export function normalizeImage(image, maxSide = 1400) {
  const naturalW = image.naturalWidth || image.width;
  const naturalH = image.naturalHeight || image.height;
  const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#fff"; // transparent PNGs become white paper
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return { imageData: context.getImageData(0, 0, width, height), width, height, scale, naturalWidth: naturalW, naturalHeight: naturalH };
}
