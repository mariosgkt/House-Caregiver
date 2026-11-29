// Scene monitoring: turns object detections (from COCO-SSD on the phone) into events.
// Pure logic, no DOM: the same file runs in the browser and in `node --test`.
//
//   SceneMonitor          detections per frame → obstacle / moved / missing / fell / floor events
//   FloorChangeDetector   pixel changes on the floor the detector can't name (spills, puddles, unknown objects)
//   makePatch / diffFraction   lighting-tolerant image patch comparison
//
// Boxes are [x0, y0, x1, y1] fractions (0..1) of the camera picture, y grows downwards.
import { groupOf, ITEM_LABELS, indef, def, cap, describeLocation, nameEl, poss } from "./labels-el.js";

export const DEFAULTS = {
  persistMs: 1500, // a change must last this long before it counts (hands passing, flicker)
  personPersistMs: 3000, // a person must stand still in the path this long (people walking through are ignored)
  warmupMs: 2500, // after start / «νέα αρχή»: watch this long, then remember the scene (baseline)
  moveWaitMs: 2500, // after an object vanished: wait this long for it to show up somewhere else
  trackTtlMs: 1000, // a track survives this long without detections (detector flicker)
  cooldownMs: 20000, // same kind of alert about the same kind of object: at most once per this
  minScore: 0.5, // new objects must be detected at least this confidently
  keepScore: 0.25, // a remembered object counts as "still there" down to this confidence
  stillDist: 0.06, // a track that moves less than this (fraction of the picture) is "still"
  pathZone: [0.25, 0.5, 0.75, 1.0], // lower-centre of the picture = the walking path in front of the camera
  floorY: 0.7, // box centre below this line = on the floor
  sceneChangeFrac: 0.6, // this share of remembered objects gone at once = the camera moved
};

export const iou = (a, b) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 0 ? inter / ua : 0;
};
export const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sameSpot = (a, b) => iou(a, b) >= 0.2 || dist(center(a), center(b)) <= 0.08;

/** Share of box `b` that lies inside zone `z`. */
export function overlapFrac(b, z) {
  const ix = Math.max(0, Math.min(b[2], z[2]) - Math.max(b[0], z[0]));
  const iy = Math.max(0, Math.min(b[3], z[3]) - Math.max(b[1], z[1]));
  const area = (b[2] - b[0]) * (b[3] - b[1]);
  return area > 0 ? (ix * iy) / area : 0;
}

export class SceneMonitor {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.tracks = [];
    this.nextId = 1;
    this.lastAlert = new Map(); // cooldown key → time
    this.reset(0);
  }

  /** Forget the remembered scene; a new one is taken after the warm-up. */
  reset(now) {
    this.baseline = null;
    this.resetAt = now;
    for (const t of this.tracks) { t.baselineId = null; t.reported = false; }
  }

  inPath(box) {
    return overlapFrac(box, this.o.pathZone) >= 0.3 && box[3] >= this.o.pathZone[1] + 0.05;
  }
  onFloor(box) {
    return center(box)[1] >= this.o.floorY;
  }

  /**
   * Feed one frame of detections: [{ label, score, box }]. Returns the events found now:
   * { type, severity: "alert" | "info", label, box, from, to, key, message }.
   */
  update(detections, now) {
    this.#track(detections || [], now);
    const events = [];
    if (!this.baseline) {
      if (now - this.resetAt >= this.o.warmupMs) events.push(this.#takeBaseline(now));
      return events;
    }
    this.#checkRemembered(now, events);
    if (this.baseline) this.#checkNew(now, events); // (null when the scene was just reset)
    return events.filter((e) => this.#allow(e, now));
  }

  // ---------- tracking: link detections frame to frame ----------
  #track(dets, now) {
    const used = new Set();
    const sorted = dets.filter((d) => d && d.box && d.score >= this.o.keepScore).sort((a, b) => b.score - a.score);
    for (const d of sorted) {
      const g = groupOf(d.label);
      let best = null, bestScore = -1;
      for (const t of this.tracks) {
        if (used.has(t) || t.group !== g || !sameSpot(t.box, d.box)) continue;
        const s = iou(t.box, d.box) - dist(center(t.box), center(d.box));
        if (s > bestScore) { best = t; bestScore = s; }
      }
      if (best) {
        used.add(best);
        best.box = best.box.map((v, i) => v * 0.5 + d.box[i] * 0.5);
        best.score = best.score * 0.6 + d.score * 0.4;
        best.last = now;
        best.hits++;
        if (d.score > best.score) best.label = d.label; // keep the most confident name
        if (dist(center(best.box), best.anchor) > this.o.stillDist) { best.anchor = center(best.box); best.stillSince = now; }
      } else {
        const t = {
          id: this.nextId++, label: d.label, group: g, box: [...d.box], score: d.score,
          first: now, last: now, hits: 1, anchor: center(d.box), stillSince: now, baselineId: null, reported: false,
        };
        used.add(t);
        this.tracks.push(t);
      }
    }
    this.tracks = this.tracks.filter((t) => now - t.last <= this.o.trackTtlMs);
  }

  #stable(t, now) {
    const need = t.label === "person" ? this.o.personPersistMs : this.o.persistMs;
    return now - t.last <= 400 && t.hits >= 3 && now - t.stillSince >= need;
  }

  #takeBaseline(now) {
    this.baseline = [];
    for (const t of this.tracks) {
      if (t.label === "person" || t.hits < 3 || now - t.last > 500) continue;
      this.baseline.push(this.#remember(t, "item"));
    }
    const names = this.baseline.map((b) => indef(b.label));
    return {
      type: "baseline", severity: "info", key: "baseline", count: names.length,
      labels: this.baseline.map((b) => b.label),
      message: names.length
        ? `Ξεκίνησα την παρακολούθηση. Θυμάμαι ${names.length === 1 ? "ένα αντικείμενο" : names.length + " αντικείμενα"}: ${listEl(names)}.`
        : "Ξεκίνησα την παρακολούθηση. Δεν βλέπω γνωστά αντικείμενα αυτή τη στιγμή.",
    };
  }

  #remember(t, kind) {
    t.baselineId = t.id;
    t.reported = true;
    return { id: t.id, label: t.label, group: t.group, box: [...t.box], kind, missingSince: null };
  }

  // ---------- remembered objects: still there? moved? gone? ----------
  #checkRemembered(now, events) {
    const people = this.tracks.filter((t) => t.label === "person" && now - t.last <= 600);
    for (const item of this.baseline) {
      const present = this.tracks.some((t) => t.group === item.group && now - t.last <= 600 && sameSpot(t.box, item.box));
      const c = center(item.box);
      const occluded = people.some((p) => c[0] >= p.box[0] - 0.03 && c[0] <= p.box[2] + 0.03 && c[1] >= p.box[1] - 0.03 && c[1] <= p.box[3] + 0.03);
      if (present || occluded) item.missingSince = null;
      else item.missingSince ??= now;
    }

    // Many remembered things gone at the same moment → the camera was moved or covered: start over.
    const real = this.baseline.filter((b) => b.kind !== "obstacle");
    const gone = real.filter((b) => b.missingSince !== null && now - b.missingSince >= this.o.persistMs);
    if (real.length >= 3 && gone.length >= Math.ceil(real.length * this.o.sceneChangeFrac)) {
      this.reset(now);
      events.push({ type: "rebaseline", severity: "info", key: "rebaseline", message: "Η εικόνα της κάμερας άλλαξε πολύ. Ξεκινάω από την αρχή." });
      return;
    }

    for (const item of [...this.baseline]) {
      if (item.missingSince === null || now - item.missingSince < this.o.persistMs) continue;
      if (item.kind === "obstacle") {
        this.#forget(item);
        if (!this.baseline.some((b) => b.kind === "obstacle")) {
          events.push({ type: "cleared", severity: "info", label: item.label, key: "cleared", message: "Ο δρόμος μπροστά σου είναι πάλι ελεύθερος." });
        }
        continue;
      }
      // Did it show up somewhere else?
      const candidates = this.tracks.filter((t) => t.group === item.group && !t.baselineId && t.label !== "person" && !this.baseline.some((b) => sameSpot(b.box, t.box)));
      const target = candidates.find((t) => this.#stable(t, now));
      if (target) {
        const from = item.box, to = [...target.box];
        const fell = !this.onFloor(from) && this.onFloor(to);
        item.box = to;
        item.missingSince = null;
        target.baselineId = item.id;
        target.reported = true;
        if (this.inPath(to)) item.kind = "obstacle";
        if (fell) {
          events.push(this.#event("fell", "alert", target.label, to, { from, to }, `Προσοχή! ${cap(def(target.label))} έπεσε στο πάτωμα, ${describeLocation(to)}.`));
        } else if (this.inPath(to)) {
          events.push(this.#event("obstacle", "alert", target.label, to, { from, to }, `Προσοχή! ${cap(indef(target.label))} είναι τώρα μπροστά σου, στον δρόμο σου.`));
        } else if (ITEM_LABELS.has(item.label) || ITEM_LABELS.has(target.label)) {
          events.push(this.#event("moved", "alert", target.label, to, { from, to }, `${cap(def(target.label))} μετακινήθηκε. Τώρα είναι ${describeLocation(to)}.`));
        }
        continue;
      }
      const waiting = candidates.length > 0 ? this.o.moveWaitMs * 1.6 : this.o.moveWaitMs;
      if (now - item.missingSince < this.o.persistMs + waiting) continue;
      this.#forget(item);
      if (ITEM_LABELS.has(item.label)) {
        const where = this.onFloor(item.box) ? "" : " Μπορεί να έπεσε.";
        events.push(this.#event("missing", "alert", item.label, item.box, { from: item.box },
          `Προσοχή! ${cap(def(item.label))} δεν είναι πια στη θέση ${poss(item.label)}, ${describeLocation(item.box)}.${where}`));
      }
    }
  }

  #forget(item) {
    this.baseline = this.baseline.filter((b) => b !== item);
    for (const t of this.tracks) if (t.baselineId === item.id) t.baselineId = null;
  }

  // ---------- new things: obstacle in the path, something on the floor ----------
  #checkNew(now, events) {
    for (const t of this.tracks) {
      if (t.reported || t.baselineId || t.score < this.o.minScore || !this.#stable(t, now)) continue;
      if (this.baseline.some((b) => b.group === t.group && sameSpot(b.box, t.box))) { t.reported = true; continue; }
      // Something of the same kind went missing: let the "moved" check claim it first.
      if (t.label !== "person" && this.baseline.some((b) => b.group === t.group && b.missingSince !== null)) continue;
      t.reported = true;
      if (t.label === "person") {
        if (this.inPath(t.box)) events.push(this.#event("obstacle", "alert", "person", t.box, {}, "Προσοχή! Κάποιος στέκεται μπροστά σου, στον δρόμο σου."));
        continue;
      }
      if (this.inPath(t.box)) {
        this.baseline.push(this.#remember(t, "obstacle"));
        events.push(this.#event("obstacle", "alert", t.label, t.box, {}, `Προσοχή! Εμπόδιο μπροστά σου: ${indef(t.label)}, ${describeLocation(t.box)}.`));
      } else if (this.onFloor(t.box)) {
        this.baseline.push(this.#remember(t, "item"));
        events.push(this.#event("floor", "alert", t.label, t.box, {}, `Προσοχή! Κάτι βρίσκεται στο πάτωμα: ${indef(t.label)}, ${describeLocation(t.box)}.`));
      } else {
        this.baseline.push(this.#remember(t, "item")); // put down on a table etc.: remember it quietly
      }
    }
  }

  #event(type, severity, label, box, extra, message) {
    return { type, severity, label, labelEl: nameEl(label), box: box && [...box], key: `${type}:${groupOf(label)}`, message, ...extra };
  }

  #allow(e, now) {
    if (e.severity !== "alert") return true;
    const last = this.lastAlert.get(e.key);
    if (last !== undefined && now - last < this.o.cooldownMs) return false;
    this.lastAlert.set(e.key, now);
    return true;
  }

  /** What the camera sees now (stable tracks), for answers and the screen. */
  visible(now) {
    return this.tracks.filter((t) => now - t.last <= 600 && t.hits >= 2).map((t) => ({ label: t.label, score: +t.score.toFixed(2), box: t.box.map((v) => +v.toFixed(3)) }));
  }
}

/** "μια καρέκλα, ένα κινητό και μια κούπα" */
export function listEl(items) {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " και " + items[items.length - 1];
}

// ---------------- pixel patches (lighting-tolerant) ----------------

/**
 * Luminance patch from RGBA pixels (ImageData.data), normalised to mean 0 and unit contrast,
 * so a light being switched on or a cloud passing barely changes it.
 */
export function makePatch(rgba, minStd = 12) {
  const n = rgba.length / 4;
  const out = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) { out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]; mean += out[i]; }
  mean /= n;
  let v = 0;
  for (let i = 0; i < n; i++) { out[i] -= mean; v += out[i] * out[i]; }
  const std = Math.max(minStd, Math.sqrt(v / n));
  for (let i = 0; i < n; i++) out[i] /= std;
  return out;
}

/** Share of pixels that differ by more than `threshold` (in contrast units). */
export function diffFraction(a, b, threshold = 0.9) {
  if (!a || !b || a.length !== b.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > threshold) changed++;
  return changed / a.length;
}

/**
 * Watches the floor for changes the detector has no name for (a puddle, a fallen towel, a box).
 * update(floorPatch, restPatch, now, busy) → event or null.
 *   floorPatch: patch of the lower part of the picture; restPatch: patch of the upper part.
 *   busy: true while a person is on the floor area (walking through) → never alert.
 */
export class FloorChangeDetector {
  constructor({ persistMs = 2000, changeFrac = 0.08, stableFrac = 0.04, globalFrac = 0.3, refreshMs = 30000, cooldownMs = 20000 } = {}) {
    Object.assign(this, { persistMs, changeFrac, stableFrac, globalFrac, refreshMs, cooldownMs });
    this.reset();
    this.lastAlert = -Infinity;
  }
  reset() {
    this.ref = null; this.restRef = null; this.prev = null; this.changedSince = null; this.quietSince = null;
  }
  update(floor, rest, now, busy = false) {
    if (!this.ref) { this.ref = floor; this.restRef = rest; this.prev = floor; this.quietSince = now; return null; }
    const dFloor = diffFraction(floor, this.ref);
    const dRest = diffFraction(rest, this.restRef);
    const dPrev = diffFraction(floor, this.prev);
    this.prev = floor;
    this.last = { dFloor, dRest, dPrev };
    // The whole picture changed (lights, camera bumped, auto-exposure): take a new reference.
    if (dRest > this.globalFrac && dFloor > this.changeFrac) { this.ref = floor; this.restRef = rest; this.changedSince = null; return null; }
    if (busy) { this.changedSince = null; return null; }
    if (dFloor > this.changeFrac) {
      this.quietSince = null;
      if (dPrev > this.stableFrac) { this.changedSince = null; return null; } // still moving (a hand, a pet)
      this.changedSince ??= now;
      if (now - this.changedSince < this.persistMs) return null;
      this.ref = floor; this.restRef = rest; this.changedSince = null;
      if (now - this.lastAlert < this.cooldownMs) return null;
      this.lastAlert = now;
      return {
        type: "floor-change", severity: "alert", key: "floor-change", box: [0, 0.65, 1, 1], score: Math.round(dFloor * 100),
        message: "Προσοχή! Κάτι άλλαξε στο πάτωμα μπροστά στην κάμερα. Μπορεί να έπεσε ή να χύθηκε κάτι.",
      };
    }
    this.changedSince = null;
    this.quietSince ??= now;
    if (now - this.quietSince > this.refreshMs) { this.ref = floor; this.restRef = rest; this.quietSince = now; } // slow light drift
    return null;
  }
}
