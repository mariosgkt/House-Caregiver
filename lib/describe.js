// Spoken answers built from the object detector alone ("detector-only" mode: no Claude needed).
import { COCO_EL, indefAcc, def, defAcc, cap, describeLocation, groupOf } from "../public/js/labels-el.js";
import { listEl, overlapFrac, DEFAULTS } from "../public/js/monitor.js";
import { HELP_TEXT, timeText } from "./intents.js";

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `πριν ${s} δευτερόλεπτα`;
  const m = Math.round(s / 60);
  if (m < 60) return `πριν ${m} λεπτ${m === 1 ? "ό" : "ά"}`;
  const h = Math.round(m / 60);
  return `πριν ${h} ώρ${h === 1 ? "α" : "ες"}`;
}

export const inPathZone = (box, zone = DEFAULTS.pathZone) => overlapFrac(box, zone) >= 0.3 && box[3] >= zone[1] + 0.05;

/** "Βλέπω μια καρέκλα στο κέντρο, χαμηλά… και ένα κινητό…" */
export function describeScene(objects) {
  const list = (objects || []).filter((o) => o.score >= 0.4).sort((a, b) => b.score - a.score).slice(0, 5);
  if (!list.length) return "Δεν αναγνωρίζω γνωστά αντικείμενα μπροστά στην κάμερα αυτή τη στιγμή.";
  return `Βλέπω ${listEl(list.map((o) => `${indefAcc(o.label)} ${describeLocation(o.box)}`))}.`;
}

export function describePath(objects) {
  const blocking = (objects || []).filter((o) => o.score >= 0.4 && inPathZone(o.box));
  if (!blocking.length) return "Ο δρόμος μπροστά στην κάμερα φαίνεται ελεύθερος. Δεν βλέπω εμπόδια.";
  return `Προσοχή, ο δρόμος δεν είναι ελεύθερος. Βλέπω ${listEl(blocking.map((o) => indefAcc(o.label)))} μπροστά, στο κέντρο.`;
}

/**
 * Answer without Claude.
 * ctx = { intent, objects (seen now), seen (Map label → {box, at}), keys ({location, at}|null), cameraLive, now }
 */
export function detectorAnswer({ intent, objects = [], seen = new Map(), keys = null, cameraLive = true, now = Date.now() }) {
  switch (intent.kind) {
    case "time": return timeText(new Date(now));
    case "help": return HELP_TEXT;
  }
  if (!cameraLive) return "Η κάμερα δεν είναι συνδεδεμένη αυτή τη στιγμή, οπότε δεν μπορώ να δω τον χώρο.";
  switch (intent.kind) {
    case "path": return describePath(objects);
    case "keys":
      if (keys) return `Τελευταία φορά είδα τα κλειδιά ${ago(keys.at, now)}: ${keys.location}`;
      return "Χωρίς το Claude δεν μπορώ να αναγνωρίσω κλειδιά. Μπορώ να βρω κινητό, κούπα, τηλεκοντρόλ, τσάντα, βιβλίο και άλλα συνηθισμένα αντικείμενα.";
    case "object": {
      const g = groupOf(intent.label);
      const here = objects.find((o) => groupOf(o.label) === g);
      if (here) return `${cap(def(here.label))} είναι ${describeLocation(here.box)}.`;
      const it = { m: "Τον", f: "Την", n: "Το" }[COCO_EL[intent.label]?.g || "n"];
      const last = [...seen.entries()].filter(([l]) => groupOf(l) === g).sort((a, b) => b[1].at - a[1].at)[0];
      if (last) return `Δεν ${it.toLowerCase()} βλέπω τώρα. ${it} είδα τελευταία φορά ${ago(last[1].at, now)}, ${describeLocation(last[1].box)}.`;
      return `Δεν βλέπω ${defAcc(intent.label)} στην κάμερα.`;
    }
    case "scene":
    case "other":
    default:
      return describeScene(objects);
  }
}
