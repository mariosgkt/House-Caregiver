// Open-source, on-phone object detection: TensorFlow.js + COCO-SSD (both Apache-2.0).
// Loaded from jsDelivr with exact versions and Subresource Integrity hashes.
// The model weights (lite_mobilenet_v2, ~5 MB) come from Google's tfjs-models storage and
// are cached by the browser after the first load.
//
// Test mode (automated browser tests): window.__VOITHOS_TEST__ = { detector: "color" } swaps in a
// tiny detector that finds solid-coloured shapes in the fake camera picture.

const LIBS = [
  ["https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js", "sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre"],
  ["https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js", "sha384-7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl"],
];
export const DETECT_W = 320; // input width: COCO-SSD works at 300×300 inside, more pixels only cost time

function loadScript(src, integrity) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.integrity = integrity;
    s.crossOrigin = "anonymous";
    s.onload = resolve;
    s.onerror = () => reject(new Error("δεν φορτώθηκε: " + src));
    document.head.appendChild(s);
  });
}

/**
 * @returns {Promise<{ name: string, detect(canvas): Promise<Array<{label, score, box}>> }>}
 *   box = [x0, y0, x1, y1] as fractions of the canvas.
 */
export async function loadDetector() {
  const test = window.__VOITHOS_TEST__;
  if (test?.detector === "color") return colorDetector(test.colors);
  for (const [src, sri] of LIBS) await loadScript(src, sri);
  const tf = window.tf;
  try { await tf.setBackend("webgl"); } catch { /* falls back to the CPU backend */ }
  await tf.ready();
  const model = await window.cocoSsd.load({ base: "lite_mobilenet_v2" });
  return {
    name: `COCO-SSD lite_mobilenet_v2 (${tf.getBackend()})`,
    async detect(canvas) {
      const preds = await model.detect(canvas, 20, 0.3);
      const W = canvas.width, H = canvas.height;
      return preds.map((p) => ({
        label: p.class,
        score: p.score,
        box: [p.bbox[0] / W, p.bbox[1] / H, (p.bbox[0] + p.bbox[2]) / W, (p.bbox[1] + p.bbox[3]) / H].map((v) => Math.min(1, Math.max(0, v))),
      }));
    },
  };
}

// Test detector: each pure colour in the picture is one object class.
const TEST_COLORS = { chair: [255, 0, 0], cup: [0, 0, 255], "cell phone": [0, 200, 0], person: [255, 0, 255] };
function colorDetector(colors = TEST_COLORS) {
  return {
    name: "test colour detector",
    async detect(canvas) {
      const { width: W, height: H } = canvas;
      const px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
      const out = [];
      for (const [label, [r, g, b]] of Object.entries(colors)) {
        let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
        for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
          const i = (y * W + x) * 4;
          if (Math.abs(px[i] - r) < 50 && Math.abs(px[i + 1] - g) < 50 && Math.abs(px[i + 2] - b) < 50) {
            n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
        if (n > 6) out.push({ label, score: 0.9, box: [x0 / W, y0 / H, (x1 + 2) / W, (y1 + 2) / H] });
      }
      return out;
    },
  };
}
