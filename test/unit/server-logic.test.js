// Unit tests for the server's question parsing, detector-only answers and alert debounce.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIntent, timeText } from "../../lib/intents.js";
import { detectorAnswer, describeScene, describePath, ago } from "../../lib/describe.js";
import { EventGate } from "../../lib/event-gate.js";
import { normalizeGreek, indef, indefAcc, defAcc, describeLocation, COCO_EL } from "../../public/js/labels-el.js";

test("Greek normalisation removes accents and final sigma", () => {
  assert.equal(normalizeGreek("Πού είναι τα ΚΛΕΙΔΙΆ μου;"), "που ειναι τα κλειδια μου");
  assert.equal(normalizeGreek("Είναι ελεύθερος ο δρόμος;"), "ειναι ελευθεροσ ο δρομοσ");
});

test("intents from the example questions", () => {
  assert.equal(parseIntent("Πού είναι τα κλειδιά μου;").kind, "keys");
  assert.equal(parseIntent("Τι υπάρχει μπροστά μου;").kind, "scene");
  assert.equal(parseIntent("Είναι ελεύθερος ο δρόμος;").kind, "path");
  assert.equal(parseIntent("νέα αρχή").kind, "reset");
  assert.equal(parseIntent("Νέα αρχή!").kind, "reset");
  assert.equal(parseIntent("Τι ώρα είναι;").kind, "time");
  assert.equal(parseIntent("βοήθεια").kind, "help");
  assert.deepEqual(parseIntent("Πού είναι το κινητό μου;"), { kind: "object", label: "cell phone", text: "που ειναι το κινητο μου" });
  assert.equal(parseIntent("πού άφησα την κούπα").label, "cup");
  assert.equal(parseIntent("βρες το τηλεκοντρόλ").label, "remote");
  assert.equal(parseIntent("Τι καιρό κάνει;").kind, "other");
});

test("every COCO class has a Greek name and gender", () => {
  assert.equal(Object.keys(COCO_EL).length, 80);
  for (const [k, v] of Object.entries(COCO_EL)) assert.ok(v.el && ["m", "f", "n"].includes(v.g), k);
});

test("Greek articles", () => {
  assert.equal(indef("chair"), "μια καρέκλα");
  assert.equal(indef("cell phone"), "ένα κινητό");
  assert.equal(indefAcc("couch"), "έναν καναπέ");
  assert.equal(defAcc("cup"), "την κούπα");
});

test("locations in words", () => {
  assert.equal(describeLocation([0.45, 0.8, 0.55, 0.95]), "στο κέντρο, χαμηλά, κοντά στο πάτωμα");
  assert.equal(describeLocation([0.0, 0.1, 0.1, 0.2]), "στα αριστερά, ψηλά");
});

const objects = [
  { label: "chair", score: 0.9, box: [0.4, 0.55, 0.6, 0.98] },
  { label: "cup", score: 0.8, box: [0.1, 0.35, 0.18, 0.45] },
];

test("detector-only: scene, path, object, keys", () => {
  assert.match(describeScene(objects), /^Βλέπω μια καρέκλα στο κέντρο.* και μια κούπα στα αριστερά/);
  assert.match(describePath(objects), /δεν είναι ελεύθερος.*μια καρέκλα/);
  assert.match(describePath([objects[1]]), /φαίνεται ελεύθερος/);
  const now = 1_000_000;
  assert.equal(detectorAnswer({ intent: parseIntent("πού είναι η κούπα;"), objects, now }), "Η κούπα είναι στα αριστερά, στη μέση της εικόνας.");
  const seen = new Map([["cell phone", { box: [0.8, 0.4, 0.9, 0.5], at: now - 30000 }]]);
  assert.equal(detectorAnswer({ intent: parseIntent("πού είναι το κινητό μου"), objects, seen, now }),
    "Δεν το βλέπω τώρα. Το είδα τελευταία φορά πριν 30 δευτερόλεπτα, στα δεξιά, στη μέση της εικόνας.");
  assert.match(detectorAnswer({ intent: parseIntent("πού είναι η τσάντα"), objects, now }), /Δεν βλέπω την τσάντα/);
  assert.match(detectorAnswer({ intent: parseIntent("τα κλειδιά μου;"), objects, now }), /Χωρίς το Claude/);
  assert.match(detectorAnswer({ intent: parseIntent("τι υπάρχει μπροστά μου"), objects, cameraLive: false }), /κάμερα δεν είναι συνδεδεμένη/);
  assert.match(detectorAnswer({ intent: parseIntent("τι ώρα είναι"), cameraLive: false }), /^Η ώρα είναι/);
});

test("time and ago", () => {
  assert.equal(timeText(new Date(2026, 0, 1, 17, 20)), "Η ώρα είναι 17 και 20.");
  assert.equal(timeText(new Date(2026, 0, 1, 9, 0)), "Η ώρα είναι 9 ακριβώς.");
  assert.equal(ago(0, 61000), "πριν 1 λεπτό");
  assert.equal(ago(0, 5000), "πριν 5 δευτερόλεπτα");
});

test("event gate: cooldown, in-flight dedupe, short block after a false alarm", () => {
  const g = new EventGate({ cooldownMs: 20000, rejectedMs: 8000 });
  assert.equal(g.begin("obstacle:chair", 0), true);
  assert.equal(g.begin("obstacle:chair", 100), false, "already being checked");
  g.end("obstacle:chair", "spoken", 1000);
  assert.equal(g.begin("obstacle:chair", 15000), false, "cooldown");
  assert.equal(g.begin("obstacle:chair", 21001), true);
  g.end("obstacle:chair", "rejected", 21001);
  assert.equal(g.begin("obstacle:chair", 25000), false);
  assert.equal(g.begin("obstacle:chair", 29002), true);
  g.end("obstacle:chair", "failed", 29002);
  assert.equal(g.begin("obstacle:chair", 29003), true, "a failure does not block");
  assert.equal(g.begin("moved:cup", 29003), true, "other keys are independent");
});
