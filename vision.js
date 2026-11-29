// Image helpers for the AI: the whole picture plus zoomed-in close-ups cut from the
// full-resolution camera frame (small objects like keys need the detail).
import sharp from "sharp";

const jpegBlock = (buf) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: buf.toString("base64") } });

// Whole picture, at the size Claude reads best (long side ≤ 1568 px).
export async function fullImage(frame) {
  const buf = await sharp(frame.buf)
    .resize({ width: 1568, height: 1568, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  return jpegBlock(buf);
}

// Area around a box, `zoom` times its size (at least 22% of the picture), kept inside the image.
export function zoomRegion(box, zoom = 3) {
  const [x0, y0, x1, y1] = box;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const w = Math.min(1, Math.max((x1 - x0) * zoom, 0.22));
  const h = Math.min(1, Math.max((y1 - y0) * zoom, 0.22));
  const rx = Math.min(Math.max(cx - w / 2, 0), 1 - w);
  const ry = Math.min(Math.max(cy - h / 2, 0), 1 - h);
  return [rx, ry, rx + w, ry + h];
}

// Cut a region (fractions 0..1) out of the full-resolution frame, enlarged to ~1000 px.
export async function cropImage(frame, region) {
  const img = sharp(frame.buf);
  const { width, height } = await img.metadata();
  const left = Math.max(0, Math.floor(region[0] * width));
  const top = Math.max(0, Math.floor(region[1] * height));
  const w = Math.max(8, Math.min(width - left, Math.round((region[2] - region[0]) * width)));
  const h = Math.max(8, Math.min(height - top, Math.round((region[3] - region[1]) * height)));
  const buf = await img
    .extract({ left, top, width: w, height: h })
    .resize({ width: 1000, height: 1000, fit: "inside", kernel: "lanczos3" })
    .sharpen()
    .jpeg({ quality: 90 })
    .toBuffer();
  return jpegBlock(buf);
}

// A box found inside a crop → the same box in whole-picture fractions.
export const cropToFull = (b, r) => [
  r[0] + b[0] * (r[2] - r[0]),
  r[1] + b[1] * (r[3] - r[1]),
  r[0] + b[2] * (r[2] - r[0]),
  r[1] + b[3] * (r[3] - r[1]),
];
