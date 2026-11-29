// What did the user ask? Simple keyword rules over accent-free Greek.
import { normalizeGreek, SPOKEN_TO_LABEL } from "../public/js/labels-el.js";

/**
 * @returns {{ kind: "reset"|"time"|"help"|"path"|"scene"|"keys"|"object"|"other", label?: string, text: string }}
 */
export function parseIntent(question) {
  const text = normalizeGreek(question);
  if (/(νεα|καινουργια|καινουρια) αρχη|απο την αρχη|ξαναξεκινα|μηδενισ|επαναφορα/.test(text)) return { kind: "reset", text };
  if (/τι ωρα|ποια ωρα/.test(text)) return { kind: "time", text };
  if (/βοηθεια|τι μπορεισ|πωσ (σε|να σε) χρησιμοποι|τι ξερεισ να κανεισ/.test(text)) return { kind: "help", text };
  if (/ελευθερ|εμποδι|μπορω να (περασω|περπατησω|προχωρησω)|ειναι καθαροσ ο δρομοσ|κατι μπροστα στα ποδια/.test(text)) return { kind: "path", text };
  if (/κλειδ/.test(text)) return { kind: "keys", text };
  for (const [re, label] of SPOKEN_TO_LABEL) if (re.test(text)) return { kind: "object", label, text };
  if (/τι (υπαρχει|βλεπεισ|εχει|ειναι)|περιεγραψ|μπροστα μου|γυρω μου|στο δωματιο/.test(text)) return { kind: "scene", text };
  return { kind: "other", text };
}

export const HELP_TEXT =
  "Μπορείς να με ρωτήσεις: πού είναι τα κλειδιά μου, τι υπάρχει μπροστά μου, είναι ελεύθερος ο δρόμος, ή πού είναι ένα αντικείμενο, όπως το κινητό ή η κούπα. Σε ειδοποιώ μόνος μου αν εμφανιστεί εμπόδιο, αν μετακινηθεί ή πέσει κάτι. Πες «νέα αρχή» για να ξαναθυμηθώ τον χώρο.";

export function timeText(date = new Date()) {
  const h = date.getHours(), m = date.getMinutes();
  return `Η ώρα είναι ${h}${m ? " και " + m : " ακριβώς"}.`;
}
