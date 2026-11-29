// Unit tests for the scene monitor, with fake detections at 5 frames per second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SceneMonitor, FloorChangeDetector, makePatch, diffFraction, iou, overlapFrac } from "../../public/js/monitor.js";

const FPS = 5, STEP = 1000 / FPS;
const CUP = { label: "cup", score: 0.8, box: [0.1, 0.35, 0.18, 0.45] }; // on the table, left
const PHONE = { label: "cell phone", score: 0.7, box: [0.6, 0.38, 0.68, 0.44] }; // on the table, right
const TV = { label: "tv", score: 0.9, box: [0.4, 0.05, 0.7, 0.3] };

/** Runs `seconds` of frames from time `t`, each frame's detections given by fn(t); returns [events, newT]. */
function run(mon, t, seconds, fn) {
  const events = [];
  const end = t + seconds * 1000;
  for (; t < end; t += STEP) events.push(...mon.update(fn(t), t));
  return [events, t];
}
const types = (evs) => evs.map((e) => e.type);
const alerts = (evs) => evs.filter((e) => e.severity === "alert");

function started(scene = [CUP, PHONE, TV]) {
  const mon = new SceneMonitor();
  const [evs, t] = run(mon, 0, 3, () => scene);
  return { mon, t, evs };
}

test("helpers: iou and zone overlap", () => {
  assert.equal(iou([0, 0, 1, 1], [0, 0, 1, 1]), 1);
  assert.equal(iou([0, 0, 0.1, 0.1], [0.5, 0.5, 0.6, 0.6]), 0);
  assert.equal(overlapFrac([0.4, 0.6, 0.6, 0.9], [0.25, 0.5, 0.75, 1]), 1);
});

test("baseline is taken after the warm-up and names the objects in Greek", () => {
  const { mon, evs } = started();
  const base = evs.find((e) => e.type === "baseline");
  assert.ok(base, "baseline event");
  assert.equal(base.severity, "info");
  assert.equal(mon.baseline.length, 3);
  assert.match(base.message, /κούπα/);
  assert.match(base.message, /κινητό/);
  assert.equal(alerts(evs).length, 0);
});

test("a static scene produces no alerts", () => {
  const { mon, t } = started();
  const [evs] = run(mon, t, 20, () => [CUP, PHONE, TV]);
  assert.deepEqual(evs, []);
});

test("detector flicker (object missed in some frames) does not alert", () => {
  const { mon, t } = started();
  let i = 0;
  const [evs] = run(mon, t, 20, () => (i++ % 3 === 0 ? [CUP, TV] : [CUP, PHONE, TV])); // phone missed every 3rd frame
  assert.equal(alerts(evs).length, 0);
});

test("obstacle appears in the walking path → one alert after ~1.5 s", () => {
  const { mon, t } = started();
  const chair = { label: "chair", score: 0.85, box: [0.38, 0.55, 0.62, 0.98] };
  const [evs, t2] = run(mon, t, 4, () => [CUP, PHONE, TV, chair]);
  const a = alerts(evs);
  assert.equal(a.length, 1);
  assert.equal(a[0].type, "obstacle");
  assert.equal(a[0].label, "chair");
  assert.match(a[0].message, /Εμπόδιο μπροστά σου: μια καρέκλα/);
  // It stays there: no repeated alerts.
  const [more, t3] = run(mon, t2, 10, () => [CUP, PHONE, TV, chair]);
  assert.equal(alerts(more).length, 0);
  // Removed again → "the path is clear" info.
  const [cleared] = run(mon, t3, 4, () => [CUP, PHONE, TV]);
  assert.deepEqual(types(cleared), ["cleared"]);
});

test("obstacle alert time is between 1.5 s and 2.5 s after it appears", () => {
  const { mon, t } = started();
  const bag = { label: "backpack", score: 0.7, box: [0.4, 0.6, 0.6, 0.95] };
  let at = null;
  for (let now = t; now < t + 5000; now += STEP) {
    if (mon.update([CUP, PHONE, TV, bag], now).some((e) => e.type === "obstacle")) { at = now - t; break; }
  }
  assert.ok(at >= 1500 && at <= 2500, `alert after ${at} ms`);
});

test("a person walking through the path is ignored", () => {
  const { mon, t } = started();
  // Walks from left to right across the lower part in 3 s.
  const [evs] = run(mon, t, 3, (now) => {
    const x = 0.05 + ((now - t) / 3000) * 0.8;
    return [CUP, PHONE, TV, { label: "person", score: 0.9, box: [x, 0.3, x + 0.15, 1] }];
  });
  assert.equal(alerts(evs).length, 0);
});

test("a person standing still in the path for 3 s → obstacle alert", () => {
  const { mon, t } = started();
  const person = { label: "person", score: 0.9, box: [0.4, 0.3, 0.6, 1] };
  const [evs] = run(mon, t, 4, () => [CUP, PHONE, TV, person]);
  assert.deepEqual(types(alerts(evs)), ["obstacle"]);
  assert.match(alerts(evs)[0].message, /Κάποιος στέκεται/);
});

test("a hand passing over an object briefly (object hidden 1 s) → no alert", () => {
  const { mon, t } = started();
  const [evs] = run(mon, t, 6, (now) => (now - t > 1000 && now - t < 2000 ? [PHONE, TV] : [CUP, PHONE, TV]));
  assert.equal(alerts(evs).length, 0);
});

test("an object hidden behind a person is not reported missing", () => {
  const { mon, t } = started();
  const person = { label: "person", score: 0.9, box: [0.0, 0.1, 0.3, 0.9] }; // covers the cup, outside the path
  const [evs] = run(mon, t, 8, () => [PHONE, TV, person]);
  assert.equal(alerts(evs).filter((e) => e.label === "cup").length, 0);
});

test("object removed for good → missing alert (may have fallen)", () => {
  const { mon, t } = started();
  const [evs] = run(mon, t, 7, () => [CUP, TV]);
  const a = alerts(evs);
  assert.equal(a.length, 1);
  assert.equal(a[0].type, "missing");
  assert.equal(a[0].label, "cell phone");
  assert.match(a[0].message, /Το κινητό δεν είναι πια στη θέση του/);
  assert.match(a[0].message, /Μπορεί να έπεσε/);
});

test("object moved to another place on the table → moved alert with the new place", () => {
  const { mon, t } = started();
  const moved = { ...CUP, box: [0.45, 0.36, 0.53, 0.46] };
  const [evs] = run(mon, t, 6, (now) => (now - t < 800 ? [PHONE, TV] : [moved, PHONE, TV])); // picked up, put down
  const a = alerts(evs);
  assert.equal(a.length, 1, JSON.stringify(types(evs)));
  assert.equal(a[0].type, "moved");
  assert.match(a[0].message, /Η κούπα μετακινήθηκε. Τώρα είναι στο κέντρο/);
  assert.equal(mon.baseline.find((b) => b.label === "cup").box[0] > 0.4, true, "baseline updated");
});

test("object falls from the table to the floor → fell alert", () => {
  const { mon, t } = started();
  const fallen = { ...PHONE, box: [0.8, 0.85, 0.9, 0.92] };
  const [evs] = run(mon, t, 5, () => [CUP, TV, fallen]);
  const a = alerts(evs);
  assert.equal(a.length, 1, JSON.stringify(types(evs)));
  assert.equal(a[0].type, "fell");
  assert.match(a[0].message, /Το κινητό έπεσε στο πάτωμα/);
});

test("new object on the floor (outside the path) → floor alert", () => {
  const { mon, t } = started();
  const ball = { label: "sports ball", score: 0.8, box: [0.05, 0.8, 0.15, 0.95] };
  const [evs] = run(mon, t, 4, () => [CUP, PHONE, TV, ball]);
  assert.deepEqual(types(alerts(evs)), ["floor"]);
});

test("new object put on the table is remembered quietly", () => {
  const { mon, t } = started();
  const book = { label: "book", score: 0.8, box: [0.3, 0.38, 0.4, 0.45] };
  const [evs] = run(mon, t, 4, () => [CUP, PHONE, TV, book]);
  assert.equal(alerts(evs).length, 0);
  assert.ok(mon.baseline.some((b) => b.label === "book"));
});

test("camera moved (everything shifts) → start over, no flood of alerts", () => {
  const { mon, t } = started();
  const shift = (d) => ({ ...d, box: [d.box[0] + 0.3, d.box[1] + 0.2, d.box[2] + 0.3, d.box[3] + 0.2] });
  const [evs] = run(mon, t, 8, () => [shift(CUP), shift(PHONE), TV].map((d) => ({ ...d, box: d.box.map((v) => Math.min(1, v)) })).slice(0, 2));
  assert.ok(types(evs).includes("rebaseline"), JSON.stringify(types(evs)));
  assert.ok(alerts(evs).length <= 1);
});

test("reset() takes a fresh baseline", () => {
  const { mon, t } = started();
  mon.reset(t);
  const [evs] = run(mon, t, 3, () => [CUP, TV]);
  assert.deepEqual(types(evs), ["baseline"]);
  assert.equal(mon.baseline.length, 2);
});

test("cooldown: the same alert is not repeated within 20 s", () => {
  const { mon, t } = started();
  const chair = { label: "chair", score: 0.85, box: [0.38, 0.55, 0.62, 0.98] };
  let [evs, t2] = run(mon, t, 4, () => [CUP, PHONE, TV, chair]);
  [, t2] = run(mon, t2, 4, () => [CUP, PHONE, TV]); // removed
  const [again] = run(mon, t2, 4, () => [CUP, PHONE, TV, chair]); // back within 20 s
  assert.equal(alerts(evs).length, 1);
  assert.equal(alerts(again).length, 0);
});

// ---------------- pixel patches ----------------
function img(w, h, fn) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = fn(x, y), i = (y * w + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  return d;
}
const tiles = (x, y) => ((x >> 3) + (y >> 3)) % 2 ? 150 : 90; // floor tiles
const brighter = (x, y) => Math.min(255, tiles(x, y) * 1.4 + 20);
const withPuddle = (x, y) => ((x - 20) ** 2 + (y - 20) ** 2 < 100 ? 40 : tiles(x, y));

test("patches ignore a lighting change", () => {
  const a = makePatch(img(32, 32, tiles)), b = makePatch(img(32, 32, brighter));
  assert.ok(diffFraction(a, b) < 0.02);
  const c = makePatch(img(32, 32, withPuddle));
  assert.ok(diffFraction(a, c) > 0.08);
});

test("floor detector: a puddle that stays → one floor-change event", () => {
  const det = new FloorChangeDetector();
  const rest = makePatch(img(32, 16, (x) => x * 4));
  let events = [];
  for (let t = 0; t < 2000; t += 200) events.push(det.update(makePatch(img(32, 32, tiles)), rest, t));
  for (let t = 2000; t < 6000; t += 200) events.push(det.update(makePatch(img(32, 32, withPuddle)), rest, t));
  events = events.filter(Boolean);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "floor-change");
});

test("floor detector: lights switched on → nothing", () => {
  const det = new FloorChangeDetector();
  const rest = (f) => makePatch(img(32, 16, (x, y) => f(x, y + 40)));
  const evs = [];
  for (let t = 0; t < 2000; t += 200) evs.push(det.update(makePatch(img(32, 32, tiles)), rest(tiles), t));
  for (let t = 2000; t < 8000; t += 200) evs.push(det.update(makePatch(img(32, 32, brighter)), rest(brighter), t));
  assert.equal(evs.filter(Boolean).length, 0);
});

test("floor detector: someone walking on the floor (busy) → nothing", () => {
  const det = new FloorChangeDetector();
  const rest = makePatch(img(32, 16, (x) => x * 4));
  const evs = [];
  for (let t = 0; t < 2000; t += 200) evs.push(det.update(makePatch(img(32, 32, tiles)), rest, t));
  for (let t = 2000; t < 6000; t += 200) evs.push(det.update(makePatch(img(32, 32, withPuddle)), rest, t, true));
  assert.equal(evs.filter(Boolean).length, 0);
});
