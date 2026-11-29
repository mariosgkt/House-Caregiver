<p align="center"><img src="docs/logo.png" alt="House Caregiver logo" width="180"></p>

# Βοηθός Σπιτιού: a Greek voice home assistant for blind people

**One phone on a stand is the camera *and* the voice assistant.** A blind person taps anywhere on the screen (or says «Βοηθέ») and asks in Greek: «Πού είναι τα κλειδιά μου;», «Τι υπάρχει μπροστά μου;», «Είναι ελεύθερος ο δρόμος;». The phone answers aloud in Greek, using what the camera sees now plus what it remembers.

It also **watches the room by itself** and warns with **sound + vibration + Greek speech** when:

- 🚧 an **obstacle** appears in the walking path (chair, bag, box, a person standing there),
- 📦 a known object **moved** from its place (phone, cup, remote, bottle, book…, and the **keys**),
- ⬇️ something **fell or spilled**: an object vanished from a surface, a new object is on the floor, or the floor changed (puddle, spilled liquid).

<p align="center"><img src="docs/screenshot-alert.png" width="300" alt="The one-phone screen: live camera with Greek labels, a red obstacle alert «Εμπόδιο μπροστά σου: μια καρέκλα»"></p>

### Στα Ελληνικά, με λίγα λόγια
Ένα κινητό σε βάση γίνεται κάμερα και φωνητικός βοηθός για τυφλά άτομα. Πατάς οπουδήποτε στην οθόνη (ή λες «Βοηθέ») και ρωτάς: «Πού είναι τα κλειδιά μου;», «Τι υπάρχει μπροστά μου;», «Είναι ελεύθερος ο δρόμος;». Η απάντηση ακούγεται στα Ελληνικά. Ο βοηθός παρακολουθεί μόνος του τον χώρο και ειδοποιεί με ήχο, δόνηση και φωνή όταν εμφανιστεί εμπόδιο, όταν μετακινηθεί ή πέσει κάτι, ή όταν χυθεί κάτι στο πάτωμα. Η αναγνώριση αντικειμένων τρέχει στο ίδιο το κινητό (ανοιχτός κώδικας, TensorFlow.js COCO-SSD) και το Claude επιβεβαιώνει και περιγράφει. Χωρίς Claude λειτουργεί σε «λειτουργία μόνο ανιχνευτή» με απλούστερες απαντήσεις.

---

## Contents
- [30-second demo script](#30-second-demo-script)
- [Requirements](#requirements)
- [Install and run](#install-and-run)
- [Phone setup](#phone-setup)
- [How it works](#how-it-works)
- [Voice commands and gestures](#voice-commands-and-gestures)
- [Settings](#settings-env)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)
- [Limitations](#limitations)
- [Third-party notices](#third_party_notices)

## 30-second demo script

1. **Before:** `npm start` on the laptop, scan the **⭐ One phone** QR code with an Android phone, open it in Chrome. Put the phone on a stand facing a table with the floor in front of it. Put a **cup**, a **phone** and your **keys** on the table.
2. **Tap anywhere.** It says «Ο βοηθός ξεκίνησε…». A few seconds later: «Ξεκίνησα την παρακολούθηση. Θυμάμαι 2 αντικείμενα: μια κούπα και ένα κινητό.»
3. **Ask:** tap, say «Τι υπάρχει μπροστά μου;» → it describes the table. Tap, say «Πού είναι τα κλειδιά μου;» → it tells you where (Claude finds keys, which the detector can't).
4. **Obstacle:** put a chair or a bag in front of the phone, on the floor. ~2 s later it chimes, vibrates and says «Προσοχή! Εμπόδιο μπροστά σου: μια καρέκλα…». Ask «Είναι ελεύθερος ο δρόμος;» → «Όχι…». Take the chair away → «Ο δρόμος μπροστά σου είναι πάλι ελεύθερος.»
5. **Moved / fell:** move the cup to the other side → «Η κούπα μετακινήθηκε. Τώρα είναι…». Take the phone away → «Το κινητό δεν είναι πια στη θέση του… Μπορεί να έπεσε.»
6. **Not fooled:** wave a hand over the table: nothing happens (changes must last ~1.5 s, people walking through are ignored).
7. Say «νέα αρχή» to make it re-learn the room.

## Requirements

| What | Why | Notes |
|---|---|---|
| A laptop with **Node.js 20+** (Windows, macOS or Linux) | runs the small server | <https://nodejs.org> (LTS) |
| **Internet** on the laptop | free Cloudflare HTTPS link for the phones, detector model download | phones can be on any Wi-Fi or mobile data |
| An **Android phone with Chrome** (recommended) | camera, Greek speech recognition, Greek voice, vibration | iPhone Safari works partly (no vibration, weaker speech recognition) |
| *(optional)* **Claude Code CLI**, logged in | the "brain": answers, finds keys, confirms alerts | <https://claude.com/claude-code>. **No API key needed**: it uses your `claude` login. Without it: detector-only mode |

## Install and run

```bash
git clone <this repo> voithos-spitiou
cd voithos-spitiou
npm install
npm start
```

That's it. On start it checks the prerequisites and tells you what's missing:

- Node version too old → how to update.
- `claude` not installed or not logged in → *"AI off → DETECTOR-ONLY mode"*, plus how to fix it (run `claude` once and log in; it re-checks every 2 minutes).
- No internet → it keeps retrying the public link and tells you to test on `http://localhost:3000/assistant` meanwhile.

Then it prints a **QR code** for the one-phone assistant. Open **http://localhost:3000** on the laptop for all QR codes (one-phone, camera, panel). The link changes on every restart.

Optional one-time setup scripts (check Node, `npm install`, create `.env`, check Claude):

```bash
bash scripts/setup.sh                                          # macOS / Linux
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1     # Windows
```

**Quick test without a phone:** open `http://localhost:3000/assistant` in Chrome on the laptop (uses the webcam and microphone; `localhost` counts as secure).

### Two-phone mode (caregiver / remote)
The original setup still works: one phone on `/camera` (on a stand, watches the room) and another on `/panel` (in the person's hand, listens and speaks). Alerts go to every panel and to the one-phone page. Useful when a caregiver wants a second phone that hears the alerts too.

## Phone setup

1. Open the link in **Chrome** (Android). If it opens in another app's browser, choose "Open in Chrome".
2. **Tap once anywhere.** Allow the **camera** and, at the first question, the **microphone**. (Android only lets a page speak, vibrate and listen after a tap.)
3. **Sound:** turn the media volume up. Disable silent / Do Not Disturb.
4. **Greek voice:** Settings → *Text-to-speech* → Google → install **Greek (Ελληνικά)** voice data. Speech recognition uses Google's Greek recognition (needs internet).
5. Put the phone on a stand, **landscape or portrait**, so it sees the table **and** the floor in front of it. Good light helps.
6. Optional: Chrome menu → *Add to Home screen* (it becomes a full-screen app).

The screen stays on while the page is open (Wake Lock).

## How it works

```
                        ┌────────────────────────── PHONE (Chrome, /assistant) ───────────────────────────┐
  camera ──► video ──┬─►│ COCO-SSD (TensorFlow.js, on the phone, ~5–15 fps)                                │
                     │  │   → SceneMonitor: tracks objects, baseline, path zone, floor zone                │
                     │  │   → FloorChangeDetector: lighting-tolerant pixel diff of the floor (spills)      │
                     │  │   → events: obstacle / moved / missing / fell / floor / floor-change             │
                     │  │ Key-area pixel watch (3×/s)  → "keys-changed"                                    │
                     │  │ Speech recognition (el-GR), live words, orb, phone's Greek TTS, vibration        │
                     │  └──────────────┬──────────────────────────────────────────────▲───────────────────┘
                     └── JPEG 1/s ─────┤  WebSocket (wss via Cloudflare quick tunnel)  │ answers / alerts
                                       ▼                                              │
                        ┌──────────── LAPTOP (Node, server.js) ───────────────────────┴──┐
                        │ memory: last frames, objects seen (where / when), keys, events │
                        │ EventGate: debounce, one alert per object kind per 20 s        │
                        │ Claude Code CLI sessions (kept open, claude-cli.js):           │
                        │   answer (opus) · event1/2 (haiku) · keys scan/verify/move     │
                        │ no Claude → detector-only answers (lib/describe.js)            │
                        └────────────────────────────────────────────────────────────────┘
```

**Fast path (on the phone, no AI):** the open-source detector finds 80 kinds of everyday objects (COCO classes, translated to Greek in `public/js/labels-el.js`) with boxes. `public/js/monitor.js` links them frame to frame, remembers a **baseline** of the scene 2.5 s after start (or after «νέα αρχή»), and raises an event only when a change **lasts ~1.5 s** and the object is **still** (hands and flicker are ignored). People count as obstacles only if they **stand still in the path for 3 s** (people walking through are ignored). An object hidden behind a person is not reported missing. If most of the scene changes at once (camera bumped), it quietly starts over.

**Brain (Claude, on the laptop):** every alert is first shown to Claude with before/after close-ups ("is this real? describe it in one sentence"). A false alarm is dropped; if Claude takes longer than 5 s, the detector's own message is spoken (safety first). Claude also answers questions, using the picture **plus** the detector's memory (what was where, recent alerts), and finds the **keys** (not a COCO class) with a zoomed-in second look; the phone then watches the keys' spot pixel by pixel and Claude confirms moves (the original feature, unchanged).

**Detector-only mode** (no Claude): alerts are spoken straight from the detector, and questions get simpler answers from it: «Βλέπω μια καρέκλα στο κέντρο…», «Ο δρόμος φαίνεται ελεύθερος», «Η κούπα είναι στα αριστερά…», «Δεν το βλέπω τώρα. Το είδα τελευταία φορά πριν 2 λεπτά…».

**Files**

| File | What it does |
|---|---|
| `start.js` | entry point: checks Node, starts `server.js` |
| `server.js` | web + WebSocket server, tunnel, memory, alerts, questions |
| `claude-cli.js`, `lib/claude-bin.js` | always-open `claude -p` sessions; finds the CLI on Windows/macOS/Linux |
| `lib/intents.js`, `lib/describe.js`, `lib/event-gate.js` | question parsing, detector-only answers, alert debounce |
| `vision.js`, `voice.js`, `qr-page.js` | image crops for Claude, optional neural voice, QR page |
| `public/assistant.html` | ⭐ one-phone assistant |
| `public/camera.html`, `public/panel.html` | two-phone mode |
| `public/js/monitor.js` | scene monitoring logic (pure, unit-tested) |
| `public/js/detector.js`, `camera-core.js`, `voice-ui.js`, `labels-el.js` | detector loader, camera side, voice side, Greek labels |

## Voice commands and gestures

| Do | Result |
|---|---|
| **Tap anywhere** | start listening (tap again = "I'm done"); while speaking = stop; on an alert = close it |
| **Long press (1 s)** | turn the wake word «Βοηθέ» on/off (spoken confirmation) |
| «Πού είναι τα κλειδιά μου;» | keys (Claude), or last place seen |
| «Πού είναι το κινητό / η κούπα / το τηλεκοντρόλ…;» | any detected object, or when/where it was last seen |
| «Τι υπάρχει μπροστά μου;» | short description |
| «Είναι ελεύθερος ο δρόμος;» | obstacles in the path |
| «Νέα αρχή» (or the ↺ button) | forget and re-learn the scene and the keys' spot |
| «Τι ώρα είναι;», «Βοήθεια» | time, list of commands (work offline) |

Vibration patterns: short tick = listening, double = answer, long ×3 = alert, single soft = info.

## Settings (`.env`)

Copy `.env.example` to `.env`. Every option is documented there; the most useful:

| Variable | Default | Meaning |
|---|---|---|
| `AI` | `on` | `off` = detector-only mode, never calls Claude |
| `MODEL` / `EVENT_MODEL` | `opus` / `haiku` | Claude models for answers+keys / alert confirmation |
| `KEYS_SCAN` | `1` | `0` = don't search for keys every 3 s (saves Claude usage) |
| `TUNNEL` | `1` | `0` = no public link, localhost only |
| `PORT` | `3000` | server port |
| `CONFIRM_TIMEOUT_MS` | `5000` | max wait for Claude before speaking the detector's alert |
| `ALERT_COOLDOWN_MS` | `20000` | same alert at most once per this |
| `NEURAL_VOICE` | `0` | `1` = Microsoft "Athina" neural voice from the laptop (see `.env.example`) |
| `CLAUDE_BIN` | `claude` | path to the CLI if it isn't on PATH |

Custom alert sound: put a file at `public/alert.mp3`.

## Tests

```bash
npm run check      # syntax of every JS file and inline page script, local imports, JSON
npm test           # unit tests (node --test): scene monitor with fake detections, intents, Greek answers, debounce
npm run test:e2e   # browser tests (needs: npx playwright install chromium)
```

The browser tests start the real server (detector-only) and headless Chromium with a **fake camera** (`canvas.captureStream()` with coloured shapes that a test detector maps to chair / cup / phone), a **fake SpeechRecognition** and spied speech/vibration. They cover: obstacle appears → alert; object removed → alert; a hand passes briefly → no alert; question → spoken answer; «νέα αρχή»; two-phone mode (moved alert on the panel); and that the **real COCO-SSD** model loads from the pinned CDN and runs.

## Troubleshooting

| Problem | Fix |
|---|---|
| `σφάλμα: not-allowed` / "Δεν επιτρέπεται το μικρόφωνο" | Tap the icon left of the address → Permissions → Microphone → Allow. Reload. |
| `service-not-allowed` | Open the page in **Chrome** (not an in-app browser or Samsung Internet). |
| `audio-capture` | Another app uses the mic (call, recorder). Close it. |
| `network` | Speech recognition needs internet on the phone. |
| `language-not-supported` | Install Greek in Google app → Settings → Voice → Languages. |
| `no-speech` | Speak closer, after the tick. Noisy room: tap again when done talking. |
| No sound / no voice | Volume up, silent mode off, **tap once** after opening. Install the Greek TTS voice (see Phone setup). |
| "Δεν ήταν δυνατή η πρόσβαση στην κάμερα" | Allow the camera in site permissions; the page must be **https://** (use the tunnel link) or `localhost`. Close other camera apps. |
| No public link / tunnel keeps restarting | The laptop's network may block Cloudflare tunnels (school/office Wi-Fi). Use a phone hotspot for the laptop. |
| "Ανιχνευτής: δεν φορτώθηκε" | The phone can't reach cdn.jsdelivr.net / storage.googleapis.com. Questions and keys still work. |
| "Χωρίς AI · ανιχνευτής" | Claude CLI missing / not logged in: run `claude` in a terminal, log in; the server re-checks every 2 min. |
| `Port 3000 is already in use` | Stop the other program or set `PORT=3001` in `.env`. |
| Windows: `claude` not found although installed | Set `CLAUDE_BIN` in `.env` to the full path (e.g. `C:\Users\you\.local\bin\claude.exe`). |
| Too many / too few alerts | Better light, steadier stand, camera seeing the floor. Say «νέα αρχή» after rearranging. |

## Privacy

- Camera pictures go **from the phone to your laptop** (through the encrypted Cloudflare tunnel) and, when Claude is on, **from the laptop to Anthropic** through the Claude Code CLI, to answer questions and check alerts. Speech recognition on Android uses **Google's** service.
- **Nothing is stored:** frames are kept in memory only (the last ~15 s), Claude sessions run with `--no-session-persistence`, and there are no logs of pictures or recordings.
- Object detection runs **on the phone**: in detector-only mode (`AI=off`) no picture leaves your laptop.
- The tunnel URL is random and public while the server runs: don't share it. Stop the server (Ctrl+C) when done.

## Limitations

- **Prototype, not a medical or safety device.** Do not rely on it for safety. A blind person should keep using their cane / guide dog.
- The detector knows 80 COCO object classes. **Keys, glasses, wallets and spills are not among them**: keys and spills need Claude (or show up as a generic "floor changed" alert).
- "Left/right" are from the **camera's point of view**; the path zone is the lower-centre of the picture, so the phone should face the way the person walks.
- Small objects far away are missed by the on-phone model; good light helps a lot. The first load downloads ~6 MB (cached afterwards).
- Speed: the detector runs at ~5–15 fps on mid-range Android phones with WebGL (measured only ~1–7 fps in headless desktop tests without a real GPU). Claude answers took 1–2 s in tests (opus); alert confirmation 2–4 s (haiku). Not yet measured on a real phone.
- Android Chrome plays a beep each time speech recognition starts; with the wake word on this repeats, so the wake word is off by default.
- The public link changes on every restart.

<a id="third_party_notices"></a>
## THIRD_PARTY_NOTICES

All runtime code is permissively licensed. Nothing AGPL is used.

| Component | Used for | License |
|---|---|---|
| [TensorFlow.js](https://github.com/tensorflow/tfjs) 4.22.0 (CDN, pinned + SRI) | in-browser ML runtime | Apache-2.0 |
| [COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd) 2.2.3 + lite_mobilenet_v2 weights (CDN, pinned + SRI) | on-phone object detection | Apache-2.0 (model trained on the COCO dataset, annotations CC BY 4.0) |
| [express](https://expressjs.com) 5.3.0 | web server | MIT |
| [ws](https://github.com/websockets/ws) 8.23.1 | WebSockets | MIT |
| [sharp](https://sharp.pixelplumbing.com) 0.35.6 | image crops/resizing | Apache-2.0; its prebuilt **libvips** binaries (`@img/sharp-libvips-*`) are **LGPL-3.0-or-later**, dynamically linked and unmodified (allowed in MIT projects; replaceable by the user) |
| [cloudflared (npm)](https://github.com/JacobLinCool/node-cloudflared) 0.7.3 | downloads and runs Cloudflare's `cloudflared` (Apache-2.0) for the quick tunnel | MIT |
| [qrcode](https://github.com/soldair/node-qrcode) 1.5.4 | QR codes (SVG) | MIT |
| [qrcode-terminal](https://github.com/gtanner/qrcode-terminal) 0.12.0 | QR code in the terminal | Apache-2.0 |
| [dotenv](https://github.com/motdotla/dotenv) 18.0.10 | `.env` settings | BSD-2-Clause |
| [msedge-tts](https://github.com/Migushthe2nd/MsEdgeTTS) 2.1.1 | optional neural voice (unofficial Microsoft Edge Read Aloud service; Azure Speech recommended) | MIT |
| [Playwright](https://playwright.dev) 1.65.1 (dev only) | browser tests | Apache-2.0 |
| [Inter](https://rsms.me/inter/) font (Google Fonts) | UI font fallback | SIL OFL-1.1 |
| Claude Code CLI (not bundled) | AI answers and checks | Anthropic's terms; each user uses their own login |

**Why not YOLO?** Ultralytics YOLO (v5/v8/v11) is **AGPL-3.0**: serving it to phones over a network would require publishing the whole app's source under AGPL (or buying a commercial license). COCO-SSD and MediaPipe EfficientDet-Lite (both Apache-2.0) avoid that; COCO-SSD was chosen because it runs from a single pinned script with no extra WASM setup.

## License

[MIT](LICENSE)
