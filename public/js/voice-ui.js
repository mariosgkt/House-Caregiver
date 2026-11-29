// The voice assistant screen, shared by /panel (two-phone mode) and /assistant (one phone):
// the whole screen is one button, Greek speech recognition with live words, a voice-reactive orb,
// spoken answers and alerts (sound + vibration + speech). Optional wake word «Βοηθέ» (long press).
const $ = (id) => document.getElementById(id);

const ICONS = {
  ready: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  listening: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>',
  thinking: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>',
  speaking: '<path d="M4 9h3l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
};
const LABELS = { ready: "Πάτησε και ρώτα", listening: "Σε ακούω…", thinking: "Κοιτάζω…", speaking: "Πάτησε για διακοπή", alert: "Προσοχή" };

const SPEECH_ERRORS = {
  "not-allowed": "Δεν επιτρέπεται το μικρόφωνο. Πάτησε το εικονίδιο δίπλα στη διεύθυνση, άνοιξε τα δικαιώματα και επίτρεψε το μικρόφωνο.",
  "service-not-allowed": "Δεν επιτρέπεται η αναγνώριση φωνής. Άνοιξε τη σελίδα στο Chrome και επίτρεψε το μικρόφωνο.",
  "audio-capture": "Δεν βρέθηκε μικρόφωνο ή το χρησιμοποιεί άλλη εφαρμογή.",
  network: "Η αναγνώριση φωνής χρειάζεται σύνδεση στο internet.",
  "language-not-supported": "Η ελληνική αναγνώριση φωνής δεν είναι διαθέσιμη σε αυτό το κινητό.",
  "no-speech": "Δεν άκουσα κάτι. Πάτησε ξανά και μίλα πιο κοντά στο κινητό.",
};

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IS_ANDROID = /Android/i.test(navigator.userAgent);
const IS_MOBILE = IS_ANDROID || /iPhone|iPad|iPod/i.test(navigator.userAgent);
const SILENCE_MS = 1500;
const USE_METER = !IS_MOBILE && !window.__VOITHOS_TEST__; // phones: the mic belongs to speech recognition
const WAKE_RE = /βοηθ[εέ]|voithe/i;

/**
 * @param {{ role: "panel"|"assistant", onMessage?(msg), onFirstTap?(): Promise|void, defaultText?: string }} opts
 */
export function startVoiceUI({ role, onMessage = () => {}, onFirstTap = null, defaultText }) {
  const btn = $("btn");
  let ws, mode = "ready", recognition = null, greekVoice = null, listenSession = null;
  let unlocked = false, started = false, connectedOnce = false, connLost = false, lastStatus = {}, pendingInfo = null;
  let wakeOn = localStorage.getItem("voithos-wake") === "1", wakeRec = null;

  // ---------- audio ----------
  const player = new Audio();
  player.preload = "auto";
  let audioCtx = null, playToken = 0;
  const ctx = () => (audioCtx ||= new (window.AudioContext || window.webkitAudioContext)());
  function unlockAudio() {
    if (unlocked) return;
    unlocked = true;
    try { ctx().resume(); } catch {}
  }
  function pickVoice() {
    const vs = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("el"));
    greekVoice = vs.find((v) => /female|γυναίκ|athina|melina|google/i.test(v.name)) || vs[0] || null;
  }
  speechSynthesis.onvoiceschanged = pickVoice; pickVoice();

  function speakBuiltIn(text) {
    return new Promise((resolve) => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "el-GR"; if (greekVoice) u.voice = greekVoice; u.rate = 0.95; u.pitch = 1.05;
      let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
      u.onend = u.onerror = finish;
      setTimeout(finish, 2500 + text.length * 90); // some phones never fire onend
      speechSynthesis.speak(u);
    });
  }
  function stopVoice() {
    playToken++;
    try { player.pause(); } catch {}
    speechSynthesis.cancel();
  }
  // Neural voice from the server (NEURAL_VOICE=1); if it can't start within 4 s, the phone's voice.
  function playUrl(url, text) {
    stopVoice();
    const token = playToken;
    return new Promise((resolve) => {
      let ok = false, finished = false;
      const finish = () => { if (!finished) { finished = true; player.onended = player.onerror = null; resolve(); } };
      const fallback = () => {
        if (ok || finished || token !== playToken) return finish();
        finished = true; player.onended = player.onerror = null;
        speakBuiltIn(text).then(resolve);
      };
      player.onended = () => { if (token === playToken) finish(); };
      player.onerror = () => { if (token === playToken) fallback(); };
      player.onplaying = () => { if (token === playToken) ok = true; };
      player.src = url;
      player.play().catch(fallback);
      setTimeout(() => { if (token !== playToken) return finish(); if (!ok) { try { player.pause(); } catch {} fallback(); } }, 4000);
      setTimeout(finish, 60000);
    });
  }
  const sayAudio = (id, text) => (id ? playUrl(`/api/tts/${id}`, text) : (stopVoice(), speakBuiltIn(text)));
  const say = (text) => { stopVoice(); return speakBuiltIn(text); };

  let customAlert = null;
  fetch("/alert.mp3", { method: "HEAD" }).then((r) => { if (r.ok && /audio/.test(r.headers.get("content-type") || "")) { customAlert = new Audio("/alert.mp3"); customAlert.preload = "auto"; } }).catch(() => {});
  function chime(volume = 0.5, pitch = 1) {
    try {
      const c = ctx(), t = c.currentTime;
      const out = c.createGain(); out.gain.value = volume;
      const delay = c.createDelay(); delay.delayTime.value = 0.085;
      const fb = c.createGain(); fb.gain.value = 0.38;
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5200;
      out.connect(c.destination); out.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(c.destination);
      [[1318.5, 0], [1975.5, 0.012], [2637, 0.03], [3951, 0.045]].forEach(([f, d], i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = i === 3 ? "triangle" : "sine";
        o.frequency.setValueAtTime(f * pitch * 0.985, t + d);
        o.frequency.exponentialRampToValueAtTime(f * pitch, t + d + 0.05);
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.linearRampToValueAtTime(i === 3 ? 0.06 : 0.22, t + d + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 1.1);
        o.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + 1.2);
      });
    } catch {}
  }
  function alertSound() {
    if (customAlert) { customAlert.currentTime = 0; customAlert.play().catch(() => chime()); return; }
    chime(); setTimeout(() => chime(0.5, 1.12), 420);
  }
  const vibrate = (p) => { try { navigator.vibrate?.(p); } catch {} };

  // ---------- UI state ----------
  function setMode(m, text, cap) {
    mode = m; btn.className = m === "ready" ? "" : m;
    $("icon").innerHTML = ICONS[m];
    $("label").textContent = LABELS[m];
    $("cap").textContent = cap || (m === "alert" ? "Ειδοποίηση" : "Βοηθός");
    if (text !== undefined) $("text").textContent = text;
    if (m !== "listening") { const w = $("words"); w.textContent = ""; w.className = ""; btn.style.setProperty("--lvl", 0); }
    if (m === "ready") setTimeout(() => { if (mode === "ready") { flushInfo(); wakeListen(); } }, 300);
  }
  setMode("ready", defaultText);
  const setLevel = (l) => btn.style.setProperty("--lvl", l.toFixed(3));

  // ---------- listening ----------
  function renderWords(text) {
    const el = $("words");
    const words = text.trim().split(/\s+/).filter(Boolean);
    words.forEach((w, i) => {
      const span = el.children[i];
      if (span) { if (span.textContent !== w) span.textContent = w; return; }
      const s = document.createElement("span");
      s.className = "w"; s.textContent = w;
      el.appendChild(s);
      if (listenSession) listenSession.bump = 1;
    });
    while (el.children.length > words.length) el.lastChild.remove();
  }
  function animateOrb(session) {
    let smooth = 0, t = 0;
    const tick = () => {
      if (session !== listenSession) { setLevel(0); return; }
      t += 0.016;
      let target;
      if (session.meterLevel !== undefined) target = session.meterLevel;
      else {
        const voice = session.talking ? 0.22 + 0.18 * (0.5 + 0.5 * Math.sin(t * 9)) * (0.6 + 0.4 * Math.sin(t * 3.7)) : 0.04 + 0.03 * Math.sin(t * 2);
        target = voice + (session.bump || 0) * 0.45;
        session.bump = Math.max(0, (session.bump || 0) - 0.08);
      }
      smooth = target > smooth ? smooth * 0.5 + target * 0.5 : smooth * 0.85 + target * 0.15;
      setLevel(Math.min(1, smooth));
      requestAnimationFrame(tick);
    };
    tick();
  }
  async function startMeter(session) {
    if (!USE_METER || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (session !== listenSession) { stream.getTracks().forEach((t) => t.stop()); return; }
      const c = ctx(); c.resume?.();
      const src = c.createMediaStreamSource(stream), an = c.createAnalyser();
      an.fftSize = 512; src.connect(an);
      const data = new Uint8Array(an.fftSize);
      session.meter = { stream, src };
      const read = () => {
        if (session !== listenSession || !session.meter) return;
        an.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
        session.meterLevel = Math.min(1, Math.max(0, (Math.sqrt(sum / data.length) - 0.012) * 5));
        requestAnimationFrame(read);
      };
      read();
    } catch {}
  }
  function stopMeter(session) {
    if (!session?.meter) return;
    session.meter.stream.getTracks().forEach((t) => t.stop());
    try { session.meter.src.disconnect(); } catch {}
    session.meter = null; session.meterLevel = undefined;
  }

  function listen() {
    if (!SR) {
      const msg = "Αυτός ο browser δεν έχει αναγνώριση φωνής. Άνοιξε τη σελίδα στο Chrome.";
      setMode("ready", msg); say(msg);
      return;
    }
    stopWake();
    stopVoice();
    const words = $("words"); words.textContent = ""; words.className = "";
    const session = (listenSession = { text: "", done: false, silence: null, error: null, talking: false, bump: 0 });
    const rec = (recognition = new SR());
    rec.lang = "el-GR";
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = !IS_ANDROID; // Android repeats words in continuous mode
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript + " ";
      session.text = text.replace(/\s+/g, " ").trim();
      session.talking = true;
      renderWords(session.text);
      clearTimeout(session.silence);
      if (session.text) session.silence = setTimeout(() => finishListening(session), SILENCE_MS);
    };
    rec.onspeechstart = rec.onsoundstart = () => { session.talking = true; };
    rec.onspeechend = rec.onsoundend = () => { session.talking = false; };
    rec.onerror = (e) => { session.error = e.error; console.warn("speech recognition error:", e.error); };
    rec.onend = () => finishListening(session);
    vibrate(30);
    if (!IS_ANDROID) chime(0.2, 1.5);
    setMode("listening", "Μίλα τώρα…");
    try { rec.start(); } catch { session.error = "start-failed"; finishListening(session); return; }
    animateOrb(session);
    startMeter(session);
  }
  function finishListening(session) {
    if (!session || session.done) return;
    session.done = true;
    clearTimeout(session.silence);
    if (recognition) { const r = recognition; recognition = null; r.onend = null; try { r.stop(); } catch {} }
    stopMeter(session);
    if (listenSession === session) listenSession = null;
    const text = session.text.replace(WAKE_RE, "").trim();
    if (text) {
      $("words").classList.add("sent");
      chime(0.18, 2);
      setTimeout(() => ask(text), 380);
      return;
    }
    const msg = SPEECH_ERRORS[session.error] || "Δεν άκουσα κάτι. Πάτησε ξανά και ρώτα.";
    setMode("ready", msg);
    $("heard").textContent = session.error && session.error !== "no-speech" ? `(σφάλμα: ${session.error})` : "";
    say(msg);
  }
  function abortListening() {
    if (listenSession) { listenSession.done = true; stopMeter(listenSession); listenSession = null; }
    if (recognition) { const r = recognition; recognition = null; r.onend = null; try { r.abort(); } catch {} }
  }

  // ---------- optional wake word «Βοηθέ» (long press to turn on/off) ----------
  function wakeListen() {
    if (!wakeOn || !SR || !unlocked || mode !== "ready" || wakeRec || document.hidden) return;
    const rec = (wakeRec = new SR());
    rec.lang = "el-GR"; rec.interimResults = false; rec.continuous = false;
    let heard = "";
    rec.onresult = (e) => { for (let i = 0; i < e.results.length; i++) heard += e.results[i][0].transcript + " "; };
    rec.onerror = (e) => { if (e.error === "not-allowed") { wakeOn = false; localStorage.setItem("voithos-wake", "0"); } };
    rec.onend = () => {
      if (wakeRec !== rec) return;
      wakeRec = null;
      if (WAKE_RE.test(heard) && mode === "ready") {
        const rest = heard.split(WAKE_RE).slice(1).join(" ").trim();
        if (rest.split(/\s+/).length >= 2) { vibrate(30); ask(rest); } else listen();
        return;
      }
      setTimeout(wakeListen, 250);
    };
    try { rec.start(); } catch { wakeRec = null; }
  }
  function stopWake() {
    if (!wakeRec) return;
    const r = wakeRec; wakeRec = null; r.onend = null;
    try { r.abort(); } catch {}
  }
  function toggleWake() {
    wakeOn = !wakeOn;
    localStorage.setItem("voithos-wake", wakeOn ? "1" : "0");
    vibrate(wakeOn ? [40, 60, 40] : 80);
    stopWake();
    const msg = wakeOn ? "Η λέξη αφύπνισης είναι ενεργή. Πες «Βοηθέ» και την ερώτησή σου." : "Η λέξη αφύπνισης είναι κλειστή. Πάτησε την οθόνη για να ρωτήσεις.";
    setMode("speaking", msg);
    say(msg).then(() => { if (mode === "speaking") setMode("ready"); });
  }

  // ---------- questions, answers, alerts, info ----------
  function ask(question) {
    stopWake();
    if (!ws || ws.readyState !== 1) { setMode("ready", "Δεν υπάρχει σύνδεση."); say("Δεν υπάρχει σύνδεση με τον βοηθό."); return; }
    $("heard").textContent = "«" + question + "»";
    setMode("thinking", "");
    ws.send(JSON.stringify({ type: "ask", question }));
    say("Ένα λεπτό, κοιτάζω.");
  }
  async function onAnswer(msg) {
    setMode("speaking", msg.answer);
    vibrate([60, 50, 60]);
    await sayAudio(msg.audio, msg.answer);
    if (mode === "speaking") setMode("ready");
  }
  async function onAlert(msg) {
    abortListening(); stopWake(); stopVoice();
    setMode("alert", msg.message);
    $("heard").textContent = "Πάτησε για να κλείσει";
    vibrate([500, 200, 500, 200, 500]);
    alertSound();
    await new Promise((r) => setTimeout(r, 750)); // let the chime ring first
    if (mode !== "alert") return;
    await sayAudio(msg.audio, msg.message);
    if (mode === "alert") {
      await new Promise((r) => setTimeout(r, 1500));
      if (mode === "alert") await sayAudio(msg.audio, msg.message);
    }
    // Back to normal after the second time, so the next question works without an extra tap.
    setTimeout(() => { if (mode === "alert") { setMode("ready", msg.message); $("heard").textContent = ""; } }, 2500);
  }
  // Calm messages (monitoring started, path clear): spoken only when idle, never interrupt.
  function onInfo(msg) {
    pendingInfo = msg;
    if (mode === "ready") flushInfo();
  }
  async function flushInfo() {
    const msg = pendingInfo;
    if (!msg || !started) return;
    pendingInfo = null;
    stopWake();
    vibrate(40);
    setMode("speaking", msg.message, "Ενημέρωση");
    await sayAudio(msg.audio, msg.message);
    if (mode === "speaking") setMode("ready");
  }
  /** A local message spoken by the page itself (e.g. camera problems). */
  function announce(text, kind = "info") {
    if (kind === "alert") onAlert({ message: text });
    else onInfo({ message: text });
  }

  // ---------- one big button ----------
  let pressTimer = null, longPressed = false;
  btn.addEventListener("pointerdown", () => {
    longPressed = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { if (started && mode === "ready") { longPressed = true; toggleWake(); } }, 900);
  });
  const cancelPress = () => clearTimeout(pressTimer);
  btn.addEventListener("pointerup", cancelPress);
  btn.addEventListener("pointerleave", cancelPress);
  btn.addEventListener("pointercancel", cancelPress);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());

  btn.onclick = async () => {
    unlockAudio();
    if (longPressed) { longPressed = false; return; }
    if (!started) {
      started = true;
      if (!onFirstTap) { listen(); return; } // panel: the first tap already listens
      try { await onFirstTap(); } catch (err) { console.error(err); }
      return;
    }
    if (mode === "alert") { stopVoice(); setMode("ready"); $("heard").textContent = ""; return; }
    if (mode === "listening") { finishListening(listenSession); return; }
    if (mode === "speaking") { stopVoice(); setMode("ready"); return; }
    if (mode === "thinking") return;
    listen();
  };

  // ---------- connection ----------
  function setCam(text, cls) { $("camText").textContent = text; $("cam").className = "capsule " + cls; }
  function onStatus(msg) {
    const prev = lastStatus;
    lastStatus = msg;
    if (msg.ai === "off" && msg.cameraLive) setCam("Χωρίς AI · ανιχνευτής", "warn");
    else if (msg.cameraLive) setCam(msg.ai === "checking" ? "Κάμερα · έλεγχος AI" : "Κάμερα ενεργή", "ok");
    else setCam("Κάμερα εκτός", "");
    if (!started) return;
    if (prev.cameraLive && !msg.cameraLive && role === "panel") onInfo({ message: "Η κάμερα αποσυνδέθηκε." });
    if (prev.ai === "on" && msg.ai === "off") onInfo({ message: "Το AI δεν είναι διαθέσιμο. Συνεχίζω με απλές απαντήσεις από τον ανιχνευτή." });
  }
  function connect() {
    ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "hello", role }));
      if (connLost && started) onInfo({ message: "Συνδέθηκα ξανά με τον βοηθό." });
      connectedOnce = true; connLost = false;
    };
    ws.onclose = () => {
      setCam("Χωρίς σύνδεση", "");
      if (connectedOnce && started && !connLost) announce("Χάθηκε η σύνδεση με τον βοηθό. Προσπαθώ ξανά.");
      if (connectedOnce) connLost = true;
      setTimeout(connect, 1500);
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === "status") onStatus(msg);
      else if (msg.type === "answer") onAnswer(msg);
      else if (msg.type === "alert") onAlert(msg);
      else if (msg.type === "info") onInfo(msg);
      onMessage(msg);
    };
  }
  connect();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && mode === "ready") wakeListen(); else stopWake(); });

  return {
    send: (obj) => ws?.readyState === 1 && ws.send(JSON.stringify(obj)),
    sendBinary: (blob) => ws?.readyState === 1 && ws.bufferedAmount < 4e6 && ws.send(blob),
    say, announce, setMode, vibrate,
    get mode() { return mode; },
    get wakeOn() { return wakeOn; },
  };
}
