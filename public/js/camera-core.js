// The camera side, shared by /camera (two-phone mode) and /assistant (one phone does everything):
//   - live camera picture
//   - on-phone object detection (COCO-SSD) → SceneMonitor / FloorChangeDetector → events to the server
//   - boxes with Greek labels drawn over the picture
//   - JPEG frames uploaded for Claude, and the pixel watch of the keys' start position
import { loadDetector, DETECT_W } from "./detector.js";
import { SceneMonitor, FloorChangeDetector, makePatch, diffFraction, DEFAULTS } from "./monitor.js";
import { nameEl } from "./labels-el.js";

const KEY_MS = 333, KEY_W = 640; // key-area check: 3× per second on a small picture (never uploaded)
const PIXEL = 40, CHANGE = 0.04, STABLE = 0.02, PATCH = 64; // see grabPatch()
const DETECT_MS = 150; // aim for ~6 detections per second (the detector's own time included)
const FLOOR_Y = 0.65;

export function createCamera({ video, overlay, send, sendBinary, onState = () => {}, onEvent = () => {} }) {
  const small = document.createElement("canvas"); // for the key-area check
  const det = document.createElement("canvas"); // detector input
  const hi = document.createElement("canvas"); // uploads
  const patchCanvas = Object.assign(document.createElement("canvas"), { width: PATCH, height: PATCH });
  const patchCtx = patchCanvas.getContext("2d", { willReadFrequently: true });
  const floorCanvas = Object.assign(document.createElement("canvas"), { width: 48, height: 24 });
  const floorCtx = floorCanvas.getContext("2d", { willReadFrequently: true });

  const monitor = new SceneMonitor();
  const floor = new FloorChangeDetector();
  let detector = null, stream = null, facing = "environment", running = false;
  let upload = { ms: 1000, w: 1920, q: 0.88 };
  let uploadTimer = null, lastDetEventAt = 0, fps = 0, visible = [];
  const status = { detector: "loading", detectorName: "", fps: 0, watching: false, objects: 0 };
  const emitState = () => onState({ ...status });

  // ---------------- camera ----------------
  async function start() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    if (!running) {
      running = true;
      setInterval(keyTick, KEY_MS);
      setInterval(reportScene, 1000);
      setUpload(upload);
      detectLoop();
    }
    monitor.reset(performance.now());
    floor.reset();
  }
  const flip = () => { facing = facing === "environment" ? "user" : "environment"; return start(); };

  // ---------------- uploads for Claude ----------------
  function uploadFrame() {
    if (!video.videoWidth) return;
    const scale = Math.min(1, upload.w / video.videoWidth);
    hi.width = Math.round(video.videoWidth * scale);
    hi.height = Math.round(video.videoHeight * scale);
    hi.getContext("2d").drawImage(video, 0, 0, hi.width, hi.height);
    hi.toBlob((b) => b && sendBinary(b), "image/jpeg", upload.q);
  }
  /** With Claude: a sharp picture every second. Detector-only: a small one now and then. */
  function setUpload(u) {
    upload = u;
    clearInterval(uploadTimer);
    if (running) { uploadTimer = setInterval(uploadFrame, u.ms); uploadFrame(); }
  }

  // ---------------- detection + monitoring ----------------
  async function detectLoop() {
    try {
      detector = await loadDetector();
      status.detector = "ready"; status.detectorName = detector.name;
    } catch (err) {
      console.error(err);
      status.detector = "failed";
      emitState();
      return;
    }
    emitState();
    let last = performance.now();
    while (true) {
      const t0 = performance.now();
      if (!document.hidden && video.videoWidth) {
        const scale = DETECT_W / video.videoWidth;
        det.width = DETECT_W;
        det.height = Math.round(video.videoHeight * scale);
        const ctx = det.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, det.width, det.height);
        let dets = [];
        try { dets = await detector.detect(det); } catch (err) { console.warn("detect failed", err); }
        const now = performance.now();
        fps = fps * 0.8 + (1000 / Math.max(1, now - last)) * 0.2;
        last = now;
        for (const ev of monitor.update(dets, now)) handleEvent(ev, now);
        floorTick(now);
        visible = monitor.visible(now);
        status.fps = +fps.toFixed(1); status.objects = visible.length;
        draw();
      }
      await new Promise((r) => setTimeout(r, Math.max(10, DETECT_MS - (performance.now() - t0))));
    }
  }

  function floorTick(now) {
    const H = det.height, W = det.width, y = Math.round(H * FLOOR_Y);
    floorCtx.drawImage(det, 0, y, W, H - y, 0, 0, 48, 24);
    const fl = makePatch(floorCtx.getImageData(0, 0, 48, 24).data);
    floorCtx.drawImage(det, 0, 0, W, Math.round(H * 0.55), 0, 0, 48, 24);
    const rest = makePatch(floorCtx.getImageData(0, 0, 48, 24).data);
    // Someone walking, or something the detector already reported, is on the floor: don't guess.
    const busy = monitor.tracks.some((t) => now - t.last < 600 && t.box[3] > FLOOR_Y && (t.label === "person" || !t.reported)) || now - lastDetEventAt < 4000;
    const ev = monitor.baseline ? floor.update(fl, rest, now, busy) : null;
    if (ev) handleEvent(ev, now);
  }

  function handleEvent(ev, now) {
    if (ev.type !== "floor-change" && ev.severity === "alert") { lastDetEventAt = now; floor.reset(); }
    if (ev.type === "rebaseline" || ev.type === "baseline") floor.reset();
    if (ev.severity === "alert") uploadFrame(); // the AI must see this exact moment
    setTimeout(() => send({ type: "event", event: ev }), ev.severity === "alert" ? 250 : 0);
    onEvent(ev);
  }

  function reportScene() {
    if (status.detector === "ready") send({ type: "scene", objects: visible, fps: status.fps });
    emitState();
  }

  function reset() {
    monitor.reset(performance.now());
    floor.reset();
    setWatchBox(null);
  }

  // ---------------- keys: pixel watch of the start position ----------------
  let watchBox = null, refPatch = null, prevPatch = null, changedTicks = 0, stableTicks = 0, waiting = false, waitTimer, keyChange = 0;
  function setWatchBox(box) {
    watchBox = box; refPatch = prevPatch = null; changedTicks = stableTicks = 0; keyChange = 0;
    waiting = false; clearTimeout(waitTimer);
    status.watching = Boolean(box);
    emitState();
    draw();
  }
  function grabPatch() {
    const [x0, y0, x1, y1] = watchBox;
    const padX = (x1 - x0) * 0.15, padY = (y1 - y0) * 0.15;
    const sx = Math.max(0, x0 - padX) * small.width, sy = Math.max(0, y0 - padY) * small.height;
    const sw = Math.min(1, x1 + padX) * small.width - sx, sh = Math.min(1, y1 + padY) * small.height - sy;
    if (sw < 2 || sh < 2) return null;
    patchCtx.drawImage(small, sx, sy, sw, sh, 0, 0, PATCH, PATCH);
    const px = patchCtx.getImageData(0, 0, PATCH, PATCH).data;
    const n = PATCH * PATCH, out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let c = 0; c < 3; c++) {
      let mean = 0;
      for (let i = 0; i < n; i++) { out[c][i] = px[i * 4 + c]; mean += out[c][i]; }
      mean /= n;
      for (let i = 0; i < n; i++) out[c][i] -= mean;
    }
    return out;
  }
  const diff3 = (a, b) => {
    let changed = 0;
    for (let i = 0; i < a[0].length; i++) if (Math.abs(a[0][i] - b[0][i]) > PIXEL || Math.abs(a[1][i] - b[1][i]) > PIXEL || Math.abs(a[2][i] - b[2][i]) > PIXEL) changed++;
    return changed / a[0].length;
  };
  function keyTick() {
    if (!watchBox || waiting || !video.videoWidth) return;
    const scale = Math.min(1, KEY_W / video.videoWidth);
    small.width = Math.round(video.videoWidth * scale);
    small.height = Math.round(video.videoHeight * scale);
    small.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, small.width, small.height);
    const patch = grabPatch();
    if (!patch) return;
    if (!refPatch) { refPatch = prevPatch = patch; return; }
    const dRef = diff3(patch, refPatch), dPrev = diff3(patch, prevPatch);
    prevPatch = patch;
    changedTicks = dRef > CHANGE ? changedTicks + 1 : 0;
    stableTicks = dPrev < STABLE ? stableTicks + 1 : 0;
    keyChange = dRef;
    if (changedTicks >= 2 && stableTicks >= 2) { // changed vs. the start AND still for ~⅔ s → ask the server
      waiting = true;
      uploadFrame();
      setTimeout(() => send({ type: "keys-changed", score: Math.round(dRef * 100) }), 250);
      waitTimer = setTimeout(() => { waiting = false; }, 20000);
    }
  }

  // ---------------- drawing ----------------
  function draw() {
    if (!overlay) return;
    const r = overlay.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (overlay.width !== Math.round(r.width * dpr)) { overlay.width = Math.round(r.width * dpr); overlay.height = Math.round(r.height * dpr); }
    const g = overlay.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    if (!video.videoWidth) return;
    // The video fills the box with object-fit: cover → same mapping here.
    const s = Math.max(r.width / video.videoWidth, r.height / video.videoHeight);
    const ox = (r.width - video.videoWidth * s) / 2, oy = (r.height - video.videoHeight * s) / 2;
    const map = (b) => [ox + b[0] * video.videoWidth * s, oy + b[1] * video.videoHeight * s, (b[2] - b[0]) * video.videoWidth * s, (b[3] - b[1]) * video.videoHeight * s];
    // Walking path zone
    const [px, py, pw, ph] = map(DEFAULTS.pathZone);
    g.setLineDash([6, 6]); g.lineWidth = 1.5; g.strokeStyle = "rgba(100,210,255,.55)";
    g.strokeRect(px, py, pw, ph); g.setLineDash([]);
    g.font = "600 12px -apple-system, Inter, system-ui, sans-serif";
    g.fillStyle = "rgba(100,210,255,.8)"; g.fillText("δρόμος", px + 6, py + 16);
    for (const o of visible) {
      const [x, y, w, h] = map(o.box);
      const danger = monitor.inPath(o.box);
      const color = danger ? "#ff453a" : "#30d158";
      g.lineWidth = 2.5; g.strokeStyle = color;
      roundRect(g, x, y, w, h, 8); g.stroke();
      const text = `${nameEl(o.label)} ${Math.round(o.score * 100)}%`;
      const tw = g.measureText(text).width + 14;
      g.fillStyle = color; roundRect(g, x, Math.max(0, y - 22), tw, 20, 10); g.fill();
      g.fillStyle = danger ? "#fff" : "#000"; g.fillText(text, x + 7, Math.max(14, y - 8));
    }
    if (watchBox) {
      const [x, y, w, h] = map(watchBox);
      const changed = keyChange > CHANGE;
      g.lineWidth = 2; g.strokeStyle = changed ? "#ff453a" : "#ffd60a";
      roundRect(g, x, y, w, h, 4); g.stroke();
      const text = "κλειδιά";
      const tw = g.measureText(text).width + 14;
      g.fillStyle = changed ? "#ff453a" : "#ffd60a"; roundRect(g, x + w / 2 - tw / 2, y - 24, tw, 20, 10); g.fill();
      g.fillStyle = changed ? "#fff" : "#000"; g.fillText(text, x + w / 2 - tw / 2 + 7, y - 10);
    }
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  }
  addEventListener("resize", draw);

  /** Messages from the server for the camera side. */
  function onMessage(msg) {
    if (msg.type === "watch") setWatchBox(msg.box);
    else if (msg.type === "reset") reset();
    else if (msg.type === "status") {
      const u = msg.ai === "off" ? { ms: 3000, w: 960, q: 0.8 } : { ms: 1000, w: 1920, q: 0.88 };
      if (u.ms !== upload.ms) setUpload(u);
    }
  }

  return { start, flip, reset, onMessage, monitor, status, get visible() { return visible; } };
}
