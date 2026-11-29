// Βοηθός Σπιτιού: a Greek voice assistant for blind people that sees the home through a phone camera.
//
// Phones (browser pages in /public) do the fast work: camera, open-source object detection
// (TensorFlow.js COCO-SSD), scene monitoring, speech recognition and speech.
// This server relays between them and adds the "brain": Claude Code CLI sessions
// (claude-cli.js) that answer questions and confirm alerts. Without Claude it runs in
// "detector-only" mode with simpler answers built from the detections.
import "dotenv/config";
import express from "express";
import http from "http";
import fs from "fs";
import os from "os";
import dns from "dns/promises";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import qrcodeTerminal from "qrcode-terminal";
import QRCode from "qrcode";
import { ClaudeSession } from "./claude-cli.js";
import { checkClaude } from "./lib/claude-bin.js";
import { buildQrPage } from "./qr-page.js";
import { fullImage, cropImage, zoomRegion, cropToFull } from "./vision.js";
import { speak, ttsHandler, sayHandler, VOICE_SOURCE, voiceSelfTest } from "./voice.js";
import { parseIntent, HELP_TEXT, timeText } from "./lib/intents.js";
import { detectorAnswer, describePath, ago } from "./lib/describe.js";
import { EventGate } from "./lib/event-gate.js";
import { indef, describeLocation, COCO_EL } from "./public/js/labels-el.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const PORT = Number(env.PORT || 3000);
const MODEL = env.MODEL || "opus"; // answers + keys (best at small objects)
const EVENT_MODEL = env.EVENT_MODEL || "haiku"; // confirming alerts (fast)
const SCAN_INTERVAL_MS = Number(env.SCAN_INTERVAL_MS || 3000);
const RECHECK_MS = Number(env.RECHECK_MS || 10000);
const CONFIRM_TIMEOUT_MS = Number(env.CONFIRM_TIMEOUT_MS || 5000);
const ANSWER_TIMEOUT_MS = Number(env.ANSWER_TIMEOUT_MS || 15000);
const KEYS_SCAN = env.KEYS_SCAN !== "0";
const USE_TUNNEL = env.TUNNEL !== "0";
const QUIET = env.QUIET === "1"; // tests: less console output

const log = (...a) => { if (!QUIET) console.log(...a); };

// ---------------- AI availability ----------------
// "checking" → "on" (Claude answers) or "off" (detector-only mode).
const ai = { mode: "checking", reason: "", failures: 0 };
const aiOn = () => ai.mode === "on";
let sessions = null;

const SYSTEM_PROMPT = `Είσαι ο "Βοηθός Σπιτιού" και βοηθάς ένα τυφλό άτομο μέσα στο σπίτι του: να βρίσκει τα πράγματά του (κυρίως τα κλειδιά), να ξέρει τι υπάρχει μπροστά του και αν ο δρόμος είναι ελεύθερος.
Βλέπεις το σπίτι μέσα από την κάμερα ενός κινητού σε βάση. Απαντάς ΠΑΝΤΑ στα Ελληνικά.

Τι μετράει ως "κλειδιά": μεταλλικά κλειδιά πόρτας ή αυτοκινήτου, συνήθως σε κρίκο, συχνά με μπρελόκ. ΔΕΝ είναι κλειδιά: καλώδια, κορδόνια, στυλό, χαρτιά, κάρτες, κινητά, μπρελόκ χωρίς κλειδιά.
Κοίτα προσεκτικά τις μεγεθυσμένες εικόνες όταν υπάρχουν: εκεί φαίνονται οι λεπτομέρειες.
ΜΗΝ μαντεύεις. Αν δεν είσαι σίγουρος, πες ότι δεν είσαι σίγουρος.

Οι απαντήσεις σου διαβάζονται φωναχτά σε άτομο που ΔΕΝ βλέπει:
- 1-2 σύντομες, φυσικές προτάσεις, χωρίς λίστες, emoji ή μορφοποίηση.
- Περιέγραψε τη θέση με σταθερά σημεία του χώρου που μπορεί να αγγίξει (π.χ. "πάνω στο τραπέζι, στην άκρη κοντά στην καρέκλα, δίπλα στην κούπα").
- Μην βασίζεσαι σε χρώματα.`;

const BOX = { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 };
const CONFIDENCE = { type: "string", enum: ["high", "medium", "low"] };
const BOX_HELP = "[x_min, y_min, x_max, y_max] ως κλάσματα του πλάτους/ύψους ΑΥΤΗΣ της εικόνας, από 0 έως 1 (0,0 = πάνω αριστερά), σφιχτά γύρω από τα κλειδιά";
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const KEYS_SCHEMA = obj({ keys_visible: { type: "boolean" }, confidence: CONFIDENCE, location: { type: "string" }, box: BOX });
const VERIFY_SCHEMA = obj({ is_keys: { type: "boolean" }, confidence: CONFIDENCE, what_it_is: { type: "string" }, box: BOX });
const MOVE_SCHEMA = obj({ moved: { type: "boolean" }, confidence: CONFIDENCE, keys_visible: { type: "boolean" }, location: { type: "string" }, box: BOX });
const EVENT_SCHEMA = obj({ real: { type: "boolean" }, confidence: CONFIDENCE, message: { type: "string" } });

const validBox = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === "number" && v >= 0 && v <= 1) && b[2] > b[0] && b[3] > b[1];
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms))]);

async function startAi() {
  if (env.AI === "off") return setAi("off", "AI=off in .env");
  const c = await checkClaude();
  const retry = (why) => {
    if (ai.mode !== "off" || ai.reason !== why) setAi("off", why);
    setTimeout(() => startAi().catch((err) => setAi("off", err.message)), 120000); // e.g. after `claude` login
  };
  if (!c.installed) return retry("Claude CLI not found");
  if (c.loggedIn === false) return retry("Claude CLI is not logged in");
  ai.version = c.version;
  sessions = {
    scan: new ClaudeSession({ name: "scan", system: SYSTEM_PROMPT, schema: KEYS_SCHEMA, model: MODEL }),
    verify: new ClaudeSession({ name: "verify", system: SYSTEM_PROMPT, schema: VERIFY_SCHEMA, model: MODEL }),
    move: new ClaudeSession({ name: "move", system: SYSTEM_PROMPT, schema: MOVE_SCHEMA, model: MODEL }),
    // Two alert sessions, so two events at the same moment are checked in parallel.
    event1: new ClaudeSession({ name: "event1", system: SYSTEM_PROMPT, schema: EVENT_SCHEMA, model: EVENT_MODEL, timeoutMs: 30000 }),
    event2: new ClaudeSession({ name: "event2", system: SYSTEM_PROMPT, schema: EVENT_SCHEMA, model: EVENT_MODEL, timeoutMs: 30000 }),
    answer: new ClaudeSession({ name: "answer", system: SYSTEM_PROMPT, model: MODEL }),
  };
  await probeAi();
}

// One tiny text question: proves the CLI really works (login, network, model name).
async function probeAi() {
  const t0 = Date.now();
  try {
    const r = await withTimeout(sessions.answer.ask([{ type: "text", text: "Δοκιμή σύνδεσης. Απάντησε μόνο με τη λέξη ΟΚ." }]), 60000, "Claude check");
    setAi("on", `answered "${String(r).slice(0, 20)}" in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (err) {
    setAi("off", err.message.slice(0, 160));
    setTimeout(() => sessions && probeAi(), 120000); // try again later (e.g. after `claude` login)
  }
}

function setAi(mode, reason) {
  const changed = ai.mode !== mode;
  ai.mode = mode; ai.reason = reason; ai.failures = 0;
  if (mode === "on") log(`✅ AI ready: Claude CLI ${ai.version || ""}, models ${MODEL} (answers) / ${EVENT_MODEL} (alerts). ${reason}`);
  else {
    log(`⚠  AI off → DETECTOR-ONLY mode (${reason}).`);
    if (/not found/.test(reason)) log("   Install Claude Code (https://claude.com/claude-code), run `claude` once and log in, then restart.");
    else if (/logged in/.test(reason)) log("   Run `claude` in a terminal, log in, then restart (or wait: it re-checks every 2 minutes).");
    log("   The demo keeps working: on-phone detection, alerts and simple spoken answers.");
  }
  if (changed) broadcastStatus();
}

// A Claude call that failed: after 3 in a row, switch to detector-only and re-check later.
function aiFailed(err) {
  ai.failures++;
  console.error("Claude call failed:", err.message.slice(0, 200));
  if (ai.failures >= 3 && aiOn()) {
    setAi("off", "3 Claude calls failed in a row");
    setTimeout(() => sessions && probeAi(), 60000);
  }
}
const aiWorked = () => { ai.failures = 0; };

// ---------------- state ----------------
const state = {
  latestFrame: null, // { buf: JPEG Buffer, at: ms }
  frames: [], // recent frames, one per ~second, for "before / after" comparisons
  scene: { objects: [], at: 0, fps: 0 }, // what the phone's detector sees now
  seen: new Map(), // label → { box, at }: where each kind of object was last seen
  events: [], // recent alerts { type, message, at }
  keys: null, // { location, box, at }
  watch: null, // keys start position { box, location, refFrame, since }
  scanning: false,
  lastScanFrameAt: 0,
  checking: false,
  lastCheckAt: 0,
};
const gate = new EventGate({ cooldownMs: Number(env.ALERT_COOLDOWN_MS || 20000) });

function storeFrame(buf) {
  const at = Date.now();
  state.latestFrame = { buf, at };
  const last = state.frames[state.frames.length - 1];
  if (!last || at - last.at >= 900) state.frames.push(state.latestFrame);
  if (state.frames.length > 15) state.frames.shift();
}
/** The newest frame that is at least `ms` older than now (for "before" pictures). */
const frameBefore = (ms) => [...state.frames].reverse().find((f) => Date.now() - f.at >= ms) || state.frames[0] || null;
const cameraLive = () => Boolean((state.latestFrame && Date.now() - state.latestFrame.at < 10000) || Date.now() - state.scene.at < 5000);

// ---------------- keys: find (Claude) → watch (phone) → confirm moves (Claude) ----------------
async function verifyKeys(frame, box) {
  const region = zoomRegion(box, 3);
  const v = await sessions.verify.ask([
    { type: "text", text: "Μεγεθυσμένη περιοχή της κάμερας:" },
    await cropImage(frame, region),
    { type: "text", text: `Υπάρχουν κλειδιά σε αυτή τη μεγεθυσμένη εικόνα; "is_keys": true μόνο αν βλέπεις καθαρά κλειδιά. "what_it_is": τι είναι το αντικείμενο. "box": ${BOX_HELP} ([0,0,0,0] αν δεν υπάρχουν).` },
  ]);
  if (!v.is_keys || v.confidence === "low" || !validBox(v.box)) {
    log(`   ✗ zoomed check: not keys (${v.what_it_is}, ${v.confidence})`);
    return null;
  }
  return cropToFull(v.box, region);
}

async function scanForKeys() {
  const frame = state.latestFrame;
  if (!aiOn() || !KEYS_SCAN || !frame || Date.now() - frame.at > 5000 || state.watch || state.scanning || frame.at === state.lastScanFrameAt) return;
  state.scanning = true;
  state.lastScanFrameAt = frame.at;
  const t0 = Date.now();
  try {
    const r = await sessions.scan.ask([
      await fullImage(frame),
      { type: "text", text: `Ψάξε προσεκτικά σε όλη την εικόνα για κλειδιά (μπορεί να είναι μικρά). Αν τα βρεις: "keys_visible": true, "location": πού ακριβώς είναι με σταθερά σημεία του χώρου, "box": ${BOX_HELP}. Αν όχι: "keys_visible": false, κενό "location", box [0,0,0,0].` },
    ]);
    aiWorked();
    if (!r.keys_visible || r.confidence === "low" || !validBox(r.box) || state.watch) return;
    const refined = await verifyKeys(frame, r.box);
    if (!refined || state.watch) return;
    state.keys = { location: r.location, box: refined, at: frame.at };
    setWatch(refined, r.location, frame);
    log(`🔑 keys found (${((Date.now() - t0) / 1000).toFixed(1)}s, ${r.confidence}):`, r.location);
    broadcastStatus();
  } catch (err) {
    aiFailed(err);
  } finally {
    state.scanning = false;
  }
}

function setWatch(box, location, frame) {
  state.watch = box ? { box, location, refFrame: frame, since: Date.now() } : null;
  broadcast(isCamera, { type: "watch", box: box || null });
}

async function checkKeysMoved(reason = "camera") {
  const watch = state.watch;
  const frame = state.latestFrame;
  if (!aiOn() || !watch || !frame || state.checking) return;
  state.checking = true;
  state.lastCheckAt = Date.now();
  const t0 = Date.now();
  const secs = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
  if (reason === "camera") log("👀 key area changed, asking Claude to confirm…");
  try {
    const region = zoomRegion(watch.box, 3);
    const [refCrop, nowCrop, nowFull] = await Promise.all([cropImage(watch.refFrame, region), cropImage(frame, region), fullImage(frame)]);
    const r = await sessions.move.ask([
      { type: "text", text: "ΕΙΚΟΝΑ 1 (μεγέθυνση): η αρχική θέση των κλειδιών." }, refCrop,
      { type: "text", text: "ΕΙΚΟΝΑ 2 (μεγέθυνση, ίδια περιοχή): τώρα." }, nowCrop,
      { type: "text", text: "ΕΙΚΟΝΑ 3: όλο το δωμάτιο τώρα." }, nowFull,
      {
        type: "text",
        text: `Στην εικόνα 1 τα κλειδιά ήταν: ${watch.location}.
Σύγκρινε τις εικόνες 1 και 2. Είναι τα κλειδιά ακόμα στο ίδιο σημείο;
- "moved": true μόνο αν τα κλειδιά ΔΕΝ είναι πια εκεί ή είναι σε άλλο σημείο. Φωτισμός, σκιά, θόλωμα ή άλλο αντικείμενο που κουνήθηκε ΔΕΝ μετράει.
- "keys_visible": αν φαίνονται κλειδιά κάπου στην εικόνα 3.
- "location": μία πλήρης πρόταση για το πού είναι τώρα τα κλειδιά στην εικόνα 3, με σταθερά σημεία του χώρου (π.χ. "Τώρα είναι στο πάτωμα, κάτω από το τραπέζι."), ή κενό.
- "box": για την ΕΙΚΟΝΑ 3, ${BOX_HELP}· [0,0,0,0] αν δεν φαίνονται.`,
      },
    ]);
    aiWorked();
    if (state.watch !== watch) return;
    if (!r.moved) {
      if (reason === "camera") log(`   → not moved (${secs()}). Still watching.`);
      setWatch(watch.box, watch.location, frame);
    } else if (r.confidence === "low") {
      log(`   → maybe moved, not sure (${secs()}). Checking again soon.`);
      state.lastCheckAt = Date.now() - RECHECK_MS + 2000;
    } else if (r.keys_visible && r.location && validBox(r.box)) {
      const message = `Προσοχή! Τα κλειδιά μετακινήθηκαν. ${r.location}`;
      log(`🚨 (${secs()}, ${reason})`, message);
      sendAlert(message, "keys-moved");
      const refined = (await verifyKeys(frame, r.box).catch(() => null)) || r.box;
      state.keys = { location: r.location, box: refined, at: frame.at };
      if (state.watch === watch) setWatch(refined, r.location, frame);
    } else {
      const message = "Προσοχή! Τα κλειδιά δεν είναι πια στη θέση τους και δεν φαίνονται στην κάμερα.";
      log(`🚨 (${secs()}, ${reason})`, message);
      sendAlert(message, "keys-gone");
      setWatch(null);
    }
    broadcastStatus();
  } catch (err) {
    aiFailed(err);
  } finally {
    state.checking = false;
  }
}

// ---------------- detector events → (Claude confirms) → spoken alert ----------------
const EVENT_TYPES = new Set(["obstacle", "moved", "missing", "fell", "floor", "floor-change"]);
const INFO_TYPES = new Set(["baseline", "cleared", "rebaseline"]);
const clean = (s, n = 300) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

const EVENT_QUESTION = {
  obstacle: "Υπάρχει πράγματι εμπόδιο (αντικείμενο ή άνθρωπος που στέκεται) στο κάτω κεντρικό μέρος της εικόνας, εκεί που θα περπατούσε κάποιος;",
  moved: "Μετακινήθηκε πράγματι αυτό το αντικείμενο από την αρχική του θέση σε άλλη;",
  missing: "Λείπει πράγματι αυτό το αντικείμενο από τη θέση όπου ήταν; Αν φαίνεται ότι έπεσε, πες το.",
  fell: "Έπεσε πράγματι αυτό το αντικείμενο στο πάτωμα;",
  floor: "Υπάρχει πράγματι νέο αντικείμενο στο πάτωμα;",
  "floor-change": "Άλλαξε κάτι πραγματικά στο πάτωμα; Για παράδειγμα χυμένο υγρό, νερόλακκος, ή αντικείμενο που έπεσε. Πες τι είναι.",
};

async function confirmEvent(ev) {
  const now = state.latestFrame;
  const before = frameBefore(5000);
  const content = [{ type: "text", text: "ΤΩΡΑ, όλη η εικόνα:" }, await fullImage(now)];
  const regionBox = validBox(ev.box) ? ev.box : [0, 0.6, 1, 1];
  if (validBox(ev.box) || ev.type === "floor-change") {
    content.push({ type: "text", text: "ΤΩΡΑ, μεγέθυνση της περιοχής:" }, await cropImage(now, zoomRegion(regionBox, 2.5)));
  }
  const fromBox = validBox(ev.from) ? ev.from : ["missing", "floor-change"].includes(ev.type) ? regionBox : null;
  if (before && before !== now && fromBox) {
    content.push({ type: "text", text: `ΠΡΙΝ από ${Math.round((Date.now() - before.at) / 1000)} δευτερόλεπτα, μεγέθυνση της ${ev.type === "moved" || ev.type === "fell" ? "αρχικής θέσης" : "ίδιας περιοχής"}:` }, await cropImage(before, zoomRegion(fromBox, 2.5)));
    if (ev.type === "moved" || ev.type === "fell") content.push({ type: "text", text: "ΤΩΡΑ, μεγέθυνση της αρχικής θέσης:" }, await cropImage(now, zoomRegion(fromBox, 2.5)));
  }
  content.push({
    type: "text",
    text: `Ο αυτόματος ανιχνευτής του κινητού ανέφερε: «${ev.message}»
${EVENT_QUESTION[ev.type] || ""}
- "real": true μόνο αν το βλέπεις στις εικόνες. Αλλαγή φωτισμού, σκιά, θόλωμα, χέρι ή άνθρωπος που απλώς περνάει ΔΕΝ μετράει.
- "confidence": πόσο σίγουρος είσαι.
- "message": αν real, ΜΙΑ σύντομη πρόταση ειδοποίησης για τυφλό άτομο, που ξεκινά με «Προσοχή!» και λέει τι συνέβη και πού, με σταθερά σημεία του χώρου (χωρίς χρώματα). Αλλιώς κενό.`,
  });
  const free = [sessions.event1, sessions.event2].sort((a, b) => (a.pending || 0) - (b.pending || 0))[0];
  return free.ask(content);
}

async function handleEvent(raw) {
  const ev = {
    type: clean(raw.type, 20), severity: raw.severity === "info" ? "info" : "alert", label: clean(raw.label, 40),
    key: clean(raw.key || raw.type, 60), message: clean(raw.message), box: validBox(raw.box) ? raw.box : null, from: validBox(raw.from) ? raw.from : null,
  };
  if (INFO_TYPES.has(ev.type)) {
    log(`ℹ  ${ev.type}: ${ev.message}`);
    broadcast(isPanel, { type: "info", kind: ev.type, message: ev.message, audio: speak(ev.message) });
    return;
  }
  if (!EVENT_TYPES.has(ev.type) || !ev.message) return;
  if (!gate.begin(ev.key)) return;
  const t0 = Date.now();
  let outcome = "failed";
  try {
    let message = ev.message;
    if (aiOn() && state.latestFrame) {
      try {
        const r = await withTimeout(confirmEvent(ev), CONFIRM_TIMEOUT_MS, "alert check");
        aiWorked();
        if (!r.real && r.confidence !== "low") {
          log(`   ✗ ${ev.type} (${ev.label}) not confirmed by Claude (${Date.now() - t0} ms): false alarm`);
          outcome = "rejected";
          return;
        }
        if (r.real && clean(r.message)) message = clean(r.message);
      } catch (err) {
        // Too slow or failed: safety first, say the detector's message.
        log(`   … ${err.message}; using the detector's message`);
        if (!/timed out/.test(err.message)) aiFailed(err);
      }
    }
    log(`🚨 ${ev.type} (${Date.now() - t0} ms):`, message);
    sendAlert(message, ev.type);
    outcome = "spoken";
  } finally {
    gate.end(ev.key, outcome);
  }
}

function sendAlert(message, kind = "alert") {
  state.events.push({ type: kind, message, at: Date.now() });
  if (state.events.length > 20) state.events.shift();
  broadcast(isPanel, { type: "alert", kind, message, audio: speak(message), at: Date.now() });
}

// ---------------- questions ----------------
function resetAll(why) {
  log(`📍 new start (${why}): forgetting the scene and the keys' position`);
  state.keys = null;
  state.watch = null;
  state.lastScanFrameAt = 0;
  state.events = [];
  gate.clear();
  broadcast(isCamera, { type: "watch", box: null });
  broadcast(isCamera, { type: "reset" });
  broadcastStatus();
  scanForKeys();
}

function sceneContext() {
  const now = Date.now();
  const objs = Date.now() - state.scene.at < 5000 ? state.scene.objects : [];
  const lines = [];
  lines.push(objs.length
    ? `Ο ανιχνευτής αντικειμένων του κινητού βλέπει τώρα: ${objs.map((o) => `${indef(o.label)} (${describeLocation(o.box)})`).join("· ")}.`
    : "Ο ανιχνευτής αντικειμένων δεν βλέπει γνωστά αντικείμενα τώρα.");
  lines.push(`Κατάσταση διαδρόμου κατά τον ανιχνευτή: ${describePath(objs)}`);
  const earlier = [...state.seen.entries()].filter(([l]) => !objs.some((o) => o.label === l)).slice(-6);
  if (earlier.length) lines.push(`Παλαιότερα ο ανιχνευτής είδε: ${earlier.map(([l, s]) => `${indef(l)} ${ago(s.at, now)} (${describeLocation(s.box)})`).join("· ")}.`);
  if (state.events.length) lines.push(`Πρόσφατες ειδοποιήσεις: ${state.events.slice(-3).map((e) => `${ago(e.at, now)}: «${e.message}»`).join(" ")}`);
  lines.push(state.keys ? `Τελευταία φορά είδες τα κλειδιά ${ago(state.keys.at, now)}: ${state.keys.location}.` : "Δεν έχεις δει ακόμα κλειδιά νωρίτερα.");
  return lines.join("\n");
}

async function claudeAnswer(question, intent) {
  const frame = state.latestFrame;
  const content = [{ type: "text", text: "Όλο το δωμάτιο τώρα:" }, await fullImage(frame)];
  if (intent.kind === "keys" && state.keys?.box) {
    content.push({ type: "text", text: "Μεγέθυνση της περιοχής όπου ήταν τελευταία φορά τα κλειδιά (τώρα):" }, await cropImage(frame, zoomRegion(state.keys.box, 3)));
  }
  if (intent.kind === "path") content.push({ type: "text", text: "Μεγέθυνση του κάτω κεντρικού μέρους (ο δρόμος μπροστά):" }, await cropImage(frame, [0.15, 0.45, 0.85, 1]));
  content.push({
    type: "text",
    text: `${sceneContext()}

Ο χρήστης ρώτησε: "${question}"

Αν ρωτάει για τα κλειδιά ή άλλο αντικείμενο: πες πού είναι τώρα. Αν δεν φαίνεται τώρα αλλά το είχες δει νωρίτερα, πες πού το είδες τελευταία φορά και πόσο παλιά. Αν ρωτάει αν ο δρόμος είναι ελεύθερος: κοίτα το κάτω μέρος της εικόνας και πες αν υπάρχει εμπόδιο και πού. Αν ρωτάει τι υπάρχει μπροστά του: περιέγραψε τα 2-3 πιο σημαντικά πράγματα. Σύντομα, για να ακουστεί φωναχτά.`,
  });
  return sessions.answer.ask(content);
}

async function answerQuestion(question) {
  const intent = parseIntent(question);
  if (intent.kind === "reset") {
    resetAll("voice command");
    return "Εντάξει, νέα αρχή. Σε λίγα δευτερόλεπτα θα θυμάμαι ό,τι βλέπει τώρα η κάμερα.";
  }
  if (intent.kind === "time") return timeText();
  if (intent.kind === "help") return HELP_TEXT;
  const ctx = {
    intent, objects: Date.now() - state.scene.at < 5000 ? state.scene.objects : [], seen: state.seen, keys: state.keys, cameraLive: cameraLive(),
  };
  if (!ctx.cameraLive) return detectorAnswer(ctx);
  if (aiOn() && state.latestFrame && Date.now() - state.latestFrame.at < 15000) {
    try {
      const a = await withTimeout(claudeAnswer(question, intent), ANSWER_TIMEOUT_MS, "answer");
      aiWorked();
      if (a) return a;
    } catch (err) {
      aiFailed(err);
    }
  }
  return detectorAnswer(ctx);
}

// ---------------- web + websockets ----------------
const app = express();
app.disable("x-powered-by");
let publicUrl = null;
const ROUTES = { assistant: "/assistant", camera: "/camera", panel: "/panel" };

app.get("/api/links", async (req, res) => {
  if (!publicUrl) return res.json({ ready: false, tunnel: USE_TUNNEL });
  const links = Object.fromEntries(Object.entries(ROUTES).map(([k, r]) => [k, publicUrl + r]));
  const qrs = {};
  for (const [k, url] of Object.entries(links)) qrs[k + "Qr"] = await QRCode.toString(url, { type: "svg", margin: 1 });
  res.json({ ready: true, ...links, ...qrs });
});
app.get("/api/health", (req, res) => {
  res.json({ ok: true, ai: ai.mode, aiReason: ai.reason, cameraLive: cameraLive(), publicUrl, objects: state.scene.objects.length, fps: state.scene.fps, clients: [...wss.clients].map((c) => c.role || "?") });
});
app.get("/api/tts/:id", ttsHandler);
app.get("/api/say", sayHandler);
app.use(express.static(path.join(here, "public"), { extensions: ["html"] }));

const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
const isCamera = (ws) => ws.role === "camera" || ws.role === "assistant";
const isPanel = (ws) => ws.role === "panel" || ws.role === "assistant";

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}
function broadcast(filter, msg) {
  for (const ws of wss.clients) if (filter(ws)) send(ws, msg);
}
function broadcastStatus() {
  const clients = [...wss.clients];
  const status = {
    type: "status", ai: ai.mode, mock: !aiOn(), cameraLive: cameraLive(),
    keys: state.keys?.location || "", watching: Boolean(state.watch), panels: clients.filter(isPanel).length, cameras: clients.filter(isCamera).length,
  };
  for (const ws of clients) send(ws, status);
}

wss.on("connection", (ws) => {
  ws.on("error", () => {});
  ws.on("message", async (raw, isBinary) => {
    if (isBinary) { // a JPEG camera frame
      if (isCamera(ws) && raw.length > 100) storeFrame(Buffer.from(raw));
      return;
    }
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "hello") {
      ws.role = ["camera", "panel", "assistant"].includes(msg.role) ? msg.role : "panel";
      if (isCamera(ws) && state.watch) send(ws, { type: "watch", box: state.watch.box });
      broadcastStatus();
    } else if (msg.type === "frame") { // older clients: base64 JSON frame
      if (typeof msg.data === "string" && msg.data.length > 100) storeFrame(Buffer.from(msg.data, "base64"));
    } else if (msg.type === "scene") {
      const objects = (Array.isArray(msg.objects) ? msg.objects : [])
        .filter((o) => o && COCO_EL[o.label] && validBox(o.box) && typeof o.score === "number")
        .slice(0, 30)
        .map((o) => ({ label: o.label, score: o.score, box: o.box }));
      state.scene = { objects, at: Date.now(), fps: Number(msg.fps) || 0 };
      for (const o of objects) if (o.label !== "person") state.seen.set(o.label, { box: o.box, at: Date.now() });
    } else if (msg.type === "event" && msg.event) {
      handleEvent(msg.event).catch((err) => console.error("event failed:", err.message));
    } else if (msg.type === "keys-changed") {
      checkKeysMoved();
    } else if (msg.type === "reset-start" || msg.type === "reset") {
      resetAll("button");
    } else if (msg.type === "ask") {
      const question = clean(msg.question, 500) || "Τι υπάρχει μπροστά μου;";
      const t0 = Date.now();
      log("Q:", question);
      let answer, error = false;
      try {
        answer = await answerQuestion(question);
      } catch (err) {
        console.error("ask failed:", err.message);
        answer = "Συγγνώμη, κάτι πήγε στραβά. Πάτησε ξανά και ρώτα.";
        error = true;
      }
      log(`A (${((Date.now() - t0) / 1000).toFixed(1)}s, ${aiOn() ? "Claude" : "detector"}):`, answer);
      send(ws, { type: "answer", question, answer, audio: speak(answer), ai: aiOn(), error });
    }
  });
  ws.on("close", broadcastStatus);
});

setInterval(scanForKeys, SCAN_INTERVAL_MS);
setInterval(() => {
  if (state.watch && !state.checking && Date.now() - state.lastCheckAt > RECHECK_MS && Date.now() - state.watch.since > RECHECK_MS) checkKeysMoved("safety check");
}, 1000);
setInterval(broadcastStatus, 3000);

// ---------------- start ----------------
function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
}

const httpServer = http.createServer(app);
httpServer.on("upgrade", (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req)));
httpServer.on("error", (err) => {
  if (err.code === "EADDRINUSE") console.error(`\n❌ Port ${PORT} is already in use. Stop the other program or set PORT=3001 in .env.`);
  else console.error("server error:", err.message);
  process.exit(1);
});
await new Promise((r) => httpServer.listen(PORT, r));

log("\n🏠 Βοηθός Σπιτιού is running");
log(`   On this laptop: http://localhost:${PORT}  (shows the phone links + QR codes)`);
log(`   Quick test with this laptop's webcam: http://localhost:${PORT}/assistant`);
log(env.NEURAL_VOICE === "1" ? `   Voice: ${VOICE_SOURCE}` : "   Voice: the phone's own Greek voice");
if (env.NEURAL_VOICE === "1") voiceSelfTest().then((m) => log(`   ${m}`));
log("   Checking the Claude CLI…");
startAi().catch((err) => setAi("off", err.message));

let tunnel = null;
let tunnelFailures = 0;
async function startTunnel() {
  try {
    await withTimeout(dns.lookup("api.trycloudflare.com"), 5000, "DNS");
  } catch {
    log("\n⚠  No internet (can't reach Cloudflare), so there is no public HTTPS link for the phones.");
    log("   Phones need HTTPS for the camera and microphone. Connect this laptop to the internet; retrying in 15 s.");
    log(`   Meanwhile, test on this laptop: http://localhost:${PORT}/assistant` + (lanAddresses().length ? `  (LAN: ${lanAddresses().map((a) => `http://${a}:${PORT}`).join(", ")}; plain http, so phones block camera/mic)` : ""));
    setTimeout(() => startTunnel(), 15000);
    return;
  }
  const { Tunnel, bin, install } = await import("cloudflared");
  if (!fs.existsSync(bin)) {
    log("   Downloading cloudflared (first run only)…");
    await install(bin);
  }
  log("   Creating the public link for the phones…");
  tunnel = Tunnel.quick(`http://localhost:${PORT}`);
  tunnel.once("url", (url) => {
    publicUrl = url;
    tunnelFailures = 0;
    buildQrPage(url).then((html) => fs.writeFileSync(path.join(here, "qr-links.html"), html)).catch((err) => console.error("could not write qr-links.html:", err.message));
    log("\n✅ Phone links ready. Open in Chrome on Android:\n");
    log(`⭐ ONE-PHONE ASSISTANT (recommended): ${url}${ROUTES.assistant}`);
    qrcodeTerminal.generate(url + ROUTES.assistant, { small: true }, (q) => log(q));
    log(`   Two-phone mode:  📷 camera ${url}${ROUTES.camera}   🔊 voice panel ${url}${ROUTES.panel}`);
    log(`   All QR codes: http://localhost:${PORT}  (or open qr-links.html)`);
    log("   The link changes every time the server restarts.\n");
  });
  tunnel.on("error", (err) => console.error("⚠  Public link problem:", err.message));
  tunnel.on("exit", (code) => {
    publicUrl = null;
    tunnelFailures++;
    const wait = Math.min(60, 3 * tunnelFailures);
    log(`⚠  Public link stopped (code ${code}). Restarting it in ${wait}s…`);
    if (tunnelFailures === 3) log("   If this keeps happening, the network may block Cloudflare tunnels (some school/office Wi-Fi). Try a phone hotspot for the laptop.");
    setTimeout(() => startTunnel().catch((e) => console.error("⚠  Public link problem:", e.message)), wait * 1000);
  });
}

function shutdown() {
  if (sessions) Object.values(sessions).forEach((s) => s.close());
  tunnel?.removeAllListeners("exit");
  try { tunnel?.stop(); } catch {}
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

if (USE_TUNNEL) startTunnel().catch((err) => console.error("⚠  Public link problem:", err.message));
else log("   TUNNEL=0: no public link. Use http://localhost:" + PORT + " on this laptop.");
