// Realistic Greek female voice: Microsoft neural voice "Athina" (el-GR-AthinaNeural).
// Phones fetch the audio from /api/tts/<id>; if it isn't ready within a few seconds they
// fall back to their own built-in Greek voice, so the user is never left in silence.
//
// Two ways to get the voice:
//  1. AZURE_SPEECH_KEY + AZURE_SPEECH_REGION in .env → official Azure Speech API (reliable;
//     the free tier gives 500,000 characters a month).
//  2. Otherwise → the free Edge "Read Aloud" service. Same voice, but unofficial: it sometimes
//     drops or throttles requests, so requests are queued, retried briefly, and cached.
import crypto from "crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

const VOICE = process.env.VOICE || "el-GR-AthinaNeural";
const RATE = Number(process.env.VOICE_RATE || 0.95); // a touch slower = clearer for listening
const AZURE_KEY = process.env.AZURE_SPEECH_KEY || "";
const AZURE_REGION = process.env.AZURE_SPEECH_REGION || "westeurope";
export const VOICE_SOURCE = AZURE_KEY ? `Azure Speech (${VOICE})` : `free Edge voice (${VOICE})`;

const cache = new Map(); // id -> Promise<{ buf, type }>
const MAX_CACHE = 300;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));

// ---------- 1) official Azure Speech REST API ----------
async function synthAzure(text) {
  const pct = Math.round((RATE - 1) * 100);
  const ssml = `<speak version="1.0" xml:lang="el-GR"><voice name="${VOICE}"><prosody rate="${pct >= 0 ? "+" : ""}${pct}%">${escapeXml(text)}</prosody></voice></speak>`;
  const res = await fetch(`https://${AZURE_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": AZURE_KEY,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "voithos-spitiou",
    },
    body: ssml,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Azure Speech ${res.status}`);
  return { buf: Buffer.from(await res.arrayBuffer()), type: "audio/mpeg" };
}

// ---------- 2) free Edge Read Aloud service ----------
const EDGE_FORMATS = [
  { fmt: OUTPUT_FORMAT.WEBM_24KHZ_16BIT_MONO_OPUS, type: "audio/webm" },
  { fmt: OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, type: "audio/mpeg" },
];

async function synthEdgeOnce(text, { fmt, type }, timeoutMs = 4500) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 3000, synthesisTimeoutMs: timeoutMs });
  try {
    await tts.setMetadata(VOICE, fmt);
    const { audioStream } = tts.toStream(escapeXml(text), { rate: RATE });
    const chunks = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("voice timeout")), timeoutMs);
      audioStream.on("data", (c) => chunks.push(c));
      audioStream.on("close", () => { clearTimeout(timer); resolve(); });
      audioStream.on("error", (e) => { clearTimeout(timer); reject(e); });
    });
    const buf = Buffer.concat(chunks);
    if (buf.length < 1000) throw new Error("voice: empty audio");
    return { buf, type };
  } finally {
    try { tts.close(); } catch {}
  }
}

async function synthEdge(text) {
  let lastErr;
  // [format, pause before]: two quick WebM tries, then one MP3 try. Kept short on purpose:
  // after ~4 s the phone has already switched to its own voice anyway.
  for (const [fmt, pause] of [[0, 0], [0, 500], [1, 900]]) {
    if (pause) await wait(pause);
    try { return await synthEdgeOnce(text, EDGE_FORMATS[fmt]); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Requests go one at a time (the free service drops bursts).
let queue = Promise.resolve();
function synth(text) {
  const run = () => (AZURE_KEY ? synthAzure(text) : synthEdge(text));
  const p = queue.then(run, run);
  queue = p.catch(() => {}).then(() => wait(AZURE_KEY ? 0 : 150));
  return p;
}

/** Startup check: makes one test sentence and reports whether the realistic voice works. */
export async function voiceSelfTest() {
  const t = Date.now();
  try {
    const { buf } = await synth(`Γεια σου, είμαι η Αθηνά. Δοκιμή φωνής ${new Date().toLocaleTimeString("el-GR")}.`);
    return `✅ Voice OK: ${VOICE_SOURCE} (${buf.length} bytes in ${((Date.now() - t) / 1000).toFixed(1)}s)`;
  } catch (err) {
    return AZURE_KEY
      ? `❌ Azure Speech failed: ${err.message}. Check AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in .env.`
      : `⚠  No AZURE_SPEECH_KEY in .env: the free voice failed (${err.message.slice(0, 40)}…). Phones will use their own voice.`;
  }
}

/** Start making audio for `text` (cached); returns its id for /api/tts/<id>. */
export function speak(text) {
  if (process.env.NEURAL_VOICE !== "1") return null; // off: the phones use their own voice
  const clean = String(text || "").trim().slice(0, 800);
  if (!clean) return null;
  const id = crypto.createHash("sha1").update(VOICE + RATE + clean).digest("hex").slice(0, 16);
  if (!cache.has(id)) {
    const p = synth(clean);
    p.catch((err) => { console.error("voice failed (phone voice used instead):", err.message.slice(0, 80)); cache.delete(id); });
    cache.set(id, p);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  }
  return id;
}

/** GET /api/tts/:id → the audio (waits if it is still being made; 503 → phone uses its own voice). */
export async function ttsHandler(req, res) {
  const p = cache.get(req.params.id);
  if (!p) return res.status(404).end();
  try {
    const { buf, type } = await p;
    res.set({ "Content-Type": type, "Cache-Control": "public, max-age=86400" }).send(buf);
  } catch {
    res.status(503).end();
  }
}

/** GET /api/say?text=… → same voice for short fixed phrases. */
export function sayHandler(req, res) {
  const id = speak(String(req.query.text || ""));
  if (!id) return res.status(400).end();
  return ttsHandler({ params: { id } }, res);
}
