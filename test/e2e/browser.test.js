// End-to-end browser test (Playwright + headless Chromium):
//  - fake camera: canvas.captureStream() showing coloured shapes (a test detector maps colours to objects)
//  - fake SpeechRecognition (returns a scripted Greek sentence), spied speechSynthesis and vibration
//  - the real server, in detector-only mode (no Claude needed)
// Covers: obstacle appears → alert; object removed → alert; a hand passes briefly → no alert;
// question → spoken answer; «νέα αρχή»; two-phone mode; the real COCO-SSD model loads and runs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 3700 + Math.floor(Math.random() * 200);
const BASE = `http://localhost:${PORT}`;
let server, browser;

// Runs in the page before anything else.
function fakeDevices({ detector }) {
  if (detector) window.__VOITHOS_TEST__ = { detector };
  window.__spoken = [];
  window.__vibrations = [];
  window.__say = "";
  // Scene: [{ color: [r,g,b], box: [x0,y0,x1,y1] }], drawn 30× per second on a tiled "floor".
  window.__scene = [];
  const canvas = document.createElement("canvas");
  canvas.width = 640; canvas.height = 480;
  const g = canvas.getContext("2d");
  setInterval(() => {
    for (let y = 0; y < 480; y += 32) for (let x = 0; x < 640; x += 32) { g.fillStyle = ((x + y) / 32) % 2 ? "#8a8070" : "#6f6658"; g.fillRect(x, y, 32, 32); }
    for (const o of window.__scene) { g.fillStyle = `rgb(${o.color.join(",")})`; g.fillRect(o.box[0] * 640, o.box[1] * 480, (o.box[2] - o.box[0]) * 640, (o.box[3] - o.box[1]) * 480); }
  }, 33);
  const stream = canvas.captureStream(30);
  navigator.mediaDevices.getUserMedia = async (c) => {
    if (c && c.video) return stream;
    throw new DOMException("no mic in tests", "NotFoundError");
  };
  navigator.vibrate = (p) => { window.__vibrations.push(p); return true; };
  SpeechSynthesis.prototype.speak = function (u) { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 30); };
  SpeechSynthesis.prototype.cancel = function () {};
  class FakeRecognition {
    start() {
      const text = window.__say;
      setTimeout(() => {
        if (text) {
          const results = [[{ transcript: text, confidence: 0.9 }]];
          results[0].isFinal = true;
          this.onresult && this.onresult({ results, resultIndex: 0 });
        } else this.onerror && this.onerror({ error: "no-speech" });
        setTimeout(() => this.onend && this.onend(), 100);
      }, 200);
    }
    stop() {} abort() {}
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = FakeRecognition;
}

const COLORS = { chair: [255, 0, 0], cup: [0, 0, 255], phone: [0, 200, 0], hand: [210, 170, 140] };
const CUP = { color: COLORS.cup, box: [0.08, 0.35, 0.18, 0.47] };
const PHONE = { color: COLORS.phone, box: [0.72, 0.38, 0.82, 0.45] };
const CHAIR = { color: COLORS.chair, box: [0.38, 0.58, 0.62, 0.97] };

async function newPage(url, opts = { detector: "color" }) {
  const ctx = await browser.newContext({ permissions: ["camera", "microphone"] });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.addInitScript(fakeDevices, opts);
  await page.goto(BASE + url);
  return page;
}
const spoken = (page) => page.evaluate(() => window.__spoken.slice());
const setScene = (page, scene) => page.evaluate((s) => { window.__scene = s; }, scene);
async function waitSpoken(page, re, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await spoken(page);
    const hit = s.find((x) => re.test(x));
    if (hit) return { text: hit, ms: Date.now() - t0 };
    await page.waitForTimeout(100);
  }
  throw new Error(`not spoken within ${timeout} ms: ${re}\nspoken: ${JSON.stringify(await spoken(page))}`);
}
const waitReady = (page) => page.waitForFunction(() => document.getElementById("btn").className === "", null, { timeout: 15000 });
async function ask(page, sentence) {
  await waitReady(page);
  await page.evaluate((s) => { window.__say = s; window.__spoken = []; }, sentence);
  await page.click("#btn");
}

before(async () => {
  server = spawn(process.execPath, ["start.js"], { cwd: root, env: { ...process.env, AI: "off", TUNNEL: "0", QUIET: "1", PORT: String(PORT) }, stdio: ["ignore", "inherit", "inherit"] });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  server?.kill();
});

test("pages load", async () => {
  for (const p of ["/", "/assistant", "/camera", "/panel", "/js/monitor.js", "/css/voice.css", "/assistant.webmanifest"]) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
  }
  const h = await (await fetch(BASE + "/api/health")).json();
  assert.equal(h.ai, "off");
});

test("one phone: start, baseline, hand passes (no alert), obstacle → alert, object removed → alert, questions", { timeout: 120000 }, async () => {
  const page = await newPage("/assistant");
  await setScene(page, [CUP, PHONE]);
  await page.click("#btn"); // first tap: camera + greeting
  await waitSpoken(page, /Ο βοηθός ξεκίνησε/);
  const base = await waitSpoken(page, /Ξεκίνησα την παρακολούθηση/, 10000);
  assert.match(base.text, /κούπα/);
  assert.match(base.text, /κινητό/);

  // A hand passes over the cup for 0.7 s → nothing.
  await page.evaluate(() => { window.__spoken = []; window.__vibrations = []; });
  await setScene(page, [CUP, PHONE, { color: COLORS.hand, box: [0.02, 0.25, 0.3, 0.6] }]);
  await page.waitForTimeout(700);
  await setScene(page, [CUP, PHONE]);
  await page.waitForTimeout(5000);
  assert.deepEqual((await spoken(page)).filter((s) => /Προσοχή/.test(s)), [], "no alert for a passing hand");

  // A chair appears in the walking path → alert with sound, vibration and speech.
  await setScene(page, [CUP, PHONE, CHAIR]);
  const obstacle = await waitSpoken(page, /Προσοχή! Εμπόδιο μπροστά σου: μια καρέκλα/, 6000);
  console.log(`   obstacle alert spoken ${obstacle.ms} ms after it appeared`);
  assert.ok(obstacle.ms < 4500, "alert within ~2 s of the 1.5 s persistence (+ 1.1 s alert sound)");
  assert.ok((await page.evaluate(() => window.__vibrations)).some((v) => Array.isArray(v) && v[0] === 500), "alert vibration");
  assert.equal(await page.evaluate(() => document.getElementById("btn").className), "alert");

  // Question while the chair is there → spoken answer from the detector.
  await ask(page, "Είναι ελεύθερος ο δρόμος;");
  const path1 = await waitSpoken(page, /δρόμος/, 6000);
  assert.match(path1.text, /δεν είναι ελεύθερος.*καρέκλα/);
  await ask(page, "Τι υπάρχει μπροστά μου;");
  const scene = await waitSpoken(page, /^Βλέπω/, 6000);
  assert.match(scene.text, /καρέκλα/);

  // The phone is taken away for good → missing alert.
  await waitReady(page);
  await page.evaluate(() => { window.__spoken = []; });
  await setScene(page, [CUP, CHAIR]);
  const missing = await waitSpoken(page, /Το κινητό δεν είναι πια στη θέση του/, 10000);
  console.log(`   missing alert spoken ${missing.ms} ms after removal`);

  // «νέα αρχή» → confirmation, then a new baseline.
  await ask(page, "νέα αρχή");
  await waitSpoken(page, /Εντάξει, νέα αρχή/, 6000);
  await waitSpoken(page, /Ξεκίνησα την παρακολούθηση/, 12000);

  // Boxes are drawn on the preview.
  const drawn = await page.evaluate(() => {
    const c = document.getElementById("overlay");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) n++;
    return n;
  });
  assert.ok(drawn > 500, "overlay has boxes");
  await page.context().close();
});

test("two phones: /camera + /panel, alert and spoken answer on the panel", { timeout: 90000 }, async () => {
  const camera = await newPage("/camera");
  await setScene(camera, [CUP, PHONE]);
  await camera.click("#startBtn");
  const panel = await newPage("/panel", {});
  await panel.waitForFunction(() => /Κάμερα|ανιχνευτής/.test(document.getElementById("camText").textContent) && document.getElementById("cam").className.includes("ok") || document.getElementById("cam").className.includes("warn"), null, { timeout: 15000 });
  await ask(panel, "Πού είναι η κούπα;");
  const a = await waitSpoken(panel, /κούπα είναι/, 6000);
  assert.match(a.text, /Η κούπα είναι στα αριστερά/);
  await waitReady(panel);
  await panel.evaluate(() => { window.__spoken = []; });
  await camera.waitForTimeout(1500); // baseline is ready (warm-up 2.5 s after start)
  await setScene(camera, [{ ...CUP, box: [0.44, 0.36, 0.54, 0.48] }, PHONE]); // the cup moved to the middle
  const moved = await waitSpoken(panel, /Η κούπα μετακινήθηκε/, 10000);
  assert.match(moved.text, /στο κέντρο/);
  await camera.context().close();
  await panel.context().close();
});

test("real COCO-SSD model loads from the pinned CDN and runs", { timeout: 120000 }, async () => {
  const page = await newPage("/assistant", {});
  await page.click("#btn");
  await page.waitForFunction(() => /fps/.test(document.getElementById("detChip").textContent) || /δεν φορτώθηκε/.test(document.getElementById("detChip").textContent), null, { timeout: 90000 });
  await page.waitForTimeout(4000);
  const chip = await page.textContent("#detChip");
  const name = await page.evaluate(() => window.voithos.cam.status.detectorName);
  console.log(`   ${name}: ${chip} (headless desktop, software GPU)`);
  assert.match(chip, /fps/, "detector loaded");
  await page.context().close();
});
