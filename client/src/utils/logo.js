// Turns a chosen image file into a small data URL fit for the exports.
// The picture is shrunk in the browser first, so uploads stay far below the
// server's 500 KB limit and the PDF/DOCX stay light.
export const LOGO_MAX_WIDTH = 400;
export const LOGO_MAX_HEIGHT = 160;
export const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif"];

// Largest size inside the box that keeps the aspect ratio; never enlarges.
export function fitWithin(width, height, maxWidth = LOGO_MAX_WIDTH, maxHeight = LOGO_MAX_HEIGHT) {
  const scale = Math.min(maxWidth / width, maxHeight / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Returns an error message for an unusable file, or null.
export function checkLogoFile(file) {
  if (!file) return "Choose an image file.";
  if (!ACCEPTED.includes(file.type)) return "Use a PNG, JPEG, WebP or GIF image.";
  if (file.size > MAX_INPUT_BYTES) return "That image is too large (max 8 MB).";
  return null;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file couldn't be read as an image."));
    };
    img.src = url;
  });
}

// JPEG stays JPEG (photos); everything else becomes PNG (keeps transparency).
export async function fileToLogoDataUrl(file) {
  const problem = checkLogoFile(file);
  if (problem) throw new Error(problem);

  const img = await loadImage(file);
  const { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const asJpeg = file.type === "image/jpeg";
  if (asJpeg) {
    ctx.fillStyle = "#ffffff"; // JPEG has no transparency
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return asJpeg ? canvas.toDataURL("image/jpeg", 0.88) : canvas.toDataURL("image/png");
}
