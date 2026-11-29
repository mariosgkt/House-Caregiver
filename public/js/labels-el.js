// Greek names for the COCO-SSD classes, plus small phrase helpers.
// Shared by the browser (camera / assistant pages) and the Node server.
// g = grammatical gender (m / f / n); acc = accusative form when it differs (masculine nouns).

export const COCO_EL = {
  person: { el: "άνθρωπος", g: "m", acc: "άνθρωπο" },
  bicycle: { el: "ποδήλατο", g: "n" },
  car: { el: "αυτοκίνητο", g: "n" },
  motorcycle: { el: "μηχανή", g: "f" },
  airplane: { el: "αεροπλάνο", g: "n" },
  bus: { el: "λεωφορείο", g: "n" },
  train: { el: "τρένο", g: "n" },
  truck: { el: "φορτηγό", g: "n" },
  boat: { el: "βάρκα", g: "f" },
  "traffic light": { el: "φανάρι", g: "n" },
  "fire hydrant": { el: "πυροσβεστικός κρουνός", g: "m", acc: "πυροσβεστικό κρουνό" },
  "stop sign": { el: "πινακίδα στοπ", g: "f" },
  "parking meter": { el: "παρκόμετρο", g: "n" },
  bench: { el: "παγκάκι", g: "n" },
  bird: { el: "πουλί", g: "n" },
  cat: { el: "γάτα", g: "f" },
  dog: { el: "σκύλος", g: "m", acc: "σκύλο" },
  horse: { el: "άλογο", g: "n" },
  sheep: { el: "πρόβατο", g: "n" },
  cow: { el: "αγελάδα", g: "f" },
  elephant: { el: "ελέφαντας", g: "m", acc: "ελέφαντα" },
  bear: { el: "αρκούδα", g: "f" },
  zebra: { el: "ζέβρα", g: "f" },
  giraffe: { el: "καμηλοπάρδαλη", g: "f" },
  backpack: { el: "σακίδιο", g: "n" },
  umbrella: { el: "ομπρέλα", g: "f" },
  handbag: { el: "τσάντα", g: "f" },
  tie: { el: "γραβάτα", g: "f" },
  suitcase: { el: "βαλίτσα", g: "f" },
  frisbee: { el: "φρίσμπι", g: "n" },
  skis: { el: "σκι", g: "n" },
  snowboard: { el: "σνόουμπορντ", g: "n" },
  "sports ball": { el: "μπάλα", g: "f" },
  kite: { el: "χαρταετός", g: "m", acc: "χαρταετό" },
  "baseball bat": { el: "ρόπαλο", g: "n" },
  "baseball glove": { el: "γάντι", g: "n" },
  skateboard: { el: "σκέιτμπορντ", g: "n" },
  surfboard: { el: "σανίδα του σερφ", g: "f" },
  "tennis racket": { el: "ρακέτα", g: "f" },
  bottle: { el: "μπουκάλι", g: "n" },
  "wine glass": { el: "ποτήρι", g: "n" },
  cup: { el: "κούπα", g: "f" },
  fork: { el: "πιρούνι", g: "n" },
  knife: { el: "μαχαίρι", g: "n" },
  spoon: { el: "κουτάλι", g: "n" },
  bowl: { el: "μπολ", g: "n" },
  banana: { el: "μπανάνα", g: "f" },
  apple: { el: "μήλο", g: "n" },
  sandwich: { el: "σάντουιτς", g: "n" },
  orange: { el: "πορτοκάλι", g: "n" },
  broccoli: { el: "μπρόκολο", g: "n" },
  carrot: { el: "καρότο", g: "n" },
  "hot dog": { el: "χοτ ντογκ", g: "n" },
  pizza: { el: "πίτσα", g: "f" },
  donut: { el: "ντόνατ", g: "n" },
  cake: { el: "κέικ", g: "n" },
  chair: { el: "καρέκλα", g: "f" },
  couch: { el: "καναπές", g: "m", acc: "καναπέ" },
  "potted plant": { el: "γλάστρα", g: "f" },
  bed: { el: "κρεβάτι", g: "n" },
  "dining table": { el: "τραπέζι", g: "n" },
  toilet: { el: "τουαλέτα", g: "f" },
  tv: { el: "τηλεόραση", g: "f" },
  laptop: { el: "λάπτοπ", g: "n" },
  mouse: { el: "ποντίκι υπολογιστή", g: "n" },
  remote: { el: "τηλεκοντρόλ", g: "n" },
  keyboard: { el: "πληκτρολόγιο", g: "n" },
  "cell phone": { el: "κινητό", g: "n" },
  microwave: { el: "φούρνος μικροκυμάτων", g: "m", acc: "φούρνο μικροκυμάτων" },
  oven: { el: "φούρνος", g: "m", acc: "φούρνο" },
  toaster: { el: "τοστιέρα", g: "f" },
  sink: { el: "νεροχύτης", g: "m", acc: "νεροχύτη" },
  refrigerator: { el: "ψυγείο", g: "n" },
  book: { el: "βιβλίο", g: "n" },
  clock: { el: "ρολόι", g: "n" },
  vase: { el: "βάζο", g: "n" },
  scissors: { el: "ψαλίδι", g: "n" },
  "teddy bear": { el: "λούτρινο αρκουδάκι", g: "n" },
  "hair drier": { el: "πιστολάκι μαλλιών", g: "n" },
  toothbrush: { el: "οδοντόβουρτσα", g: "f" },
};

const ART = {
  ind: { m: "ένας", f: "μια", n: "ένα" },
  indAcc: { m: "έναν", f: "μια", n: "ένα" },
  def: { m: "ο", f: "η", n: "το" },
  defAcc: { m: "τον", f: "την", n: "το" },
};

const info = (label) => COCO_EL[label] || { el: String(label || "αντικείμενο"), g: "n" };

/** Greek noun alone, e.g. "καρέκλα". */
export const nameEl = (label) => info(label).el;
/** "μια καρέκλα" (subject) */
export const indef = (label) => `${ART.ind[info(label).g]} ${info(label).el}`;
/** "έναν καναπέ" (object of a verb: «βλέπω έναν καναπέ») */
export const indefAcc = (label) => { const i = info(label); return `${ART.indAcc[i.g]} ${i.acc || i.el}`; };
/** "η καρέκλα" */
export const def = (label) => `${ART.def[info(label).g]} ${info(label).el}`;
/** "την καρέκλα" */
export const defAcc = (label) => { const i = info(label); return `${ART.defAcc[i.g]} ${i.acc || i.el}`; };
/** Capitalise the first letter of a sentence. */
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Past participle "μετακινήθηκε" is the same for all genders; "του/της" depends on gender. */
export const poss = (label) => (info(label).g === "f" ? "της" : "του");

// Objects whose detections are often confused with each other count as the same thing.
const GROUPS = [
  ["cup", "wine glass", "bowl", "vase", "bottle"],
  ["chair", "bench", "couch"],
  ["handbag", "backpack", "suitcase"],
  ["cell phone", "remote"],
  ["laptop", "tv", "keyboard"],
  ["dining table", "bed"],
  ["cat", "dog", "teddy bear"],
];
const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.map((l) => [l, g[0]])));
export const groupOf = (label) => GROUP_OF[label] || label;

/** Small things a person puts down and looks for later: "moved" / "missing" alerts are about these. */
export const ITEM_LABELS = new Set([
  "cell phone", "cup", "remote", "bottle", "wine glass", "bowl", "book", "scissors", "laptop", "mouse",
  "keyboard", "handbag", "backpack", "clock", "vase", "teddy bear", "toothbrush", "umbrella", "sports ball",
  "banana", "apple", "orange", "knife", "fork", "spoon", "hair drier",
]);

/**
 * Where a box is in the picture, in words a blind person can use.
 * box = [x0, y0, x1, y1] as fractions 0..1 of the camera picture.
 */
export function describeLocation(box) {
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  const h = cx < 0.22 ? "στα αριστερά" : cx < 0.42 ? "λίγο αριστερά" : cx <= 0.58 ? "στο κέντρο" : cx <= 0.78 ? "λίγο δεξιά" : "στα δεξιά";
  const v = cy >= 0.7 ? "χαμηλά, κοντά στο πάτωμα" : cy < 0.33 ? "ψηλά" : "στη μέση της εικόνας";
  return `${h}, ${v}`;
}

/** Remove accents and lowercase, so «Κλειδιά» and «κλειδια» match. */
export function normalizeGreek(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Spoken words (accent-free stems) → COCO label, for questions like «πού είναι το κινητό μου;».
export const SPOKEN_TO_LABEL = [
  [/κινητ|τηλεφων|σμαρτφον/, "cell phone"],
  [/κουπα|φλιτζαν|φλυτζαν|κουπ/, "cup"],
  [/ποτηρ/, "wine glass"],
  [/τηλεκοντρολ|κοντρολ|τηλεχειριστ|χειριστηρ/, "remote"],
  [/μπουκαλ/, "bottle"],
  [/καρεκλ/, "chair"],
  [/καναπε/, "couch"],
  [/τσαντ/, "handbag"],
  [/σακιδ/, "backpack"],
  [/βαλιτσ/, "suitcase"],
  [/βιβλι/, "book"],
  [/λαπτοπ|υπολογιστ/, "laptop"],
  [/ψαλιδ/, "scissors"],
  [/ομπρελ/, "umbrella"],
  [/μπολ|μπωλ/, "bowl"],
  [/ρολοι/, "clock"],
  [/βαζο/, "vase"],
  [/γατ/, "cat"],
  [/σκυλ/, "dog"],
  [/γλαστρ|φυτο/, "potted plant"],
  [/τηλεορασ/, "tv"],
  [/πληκτρολογ/, "keyboard"],
  [/ποντικ/, "mouse"],
  [/μπαλα/, "sports ball"],
  [/οδοντοβουρτσ/, "toothbrush"],
];
