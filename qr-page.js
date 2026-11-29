// Builds a self-contained HTML page with the two phone links as QR codes
// (no server needed to view it, so it can be opened from the chat or any browser).
import QRCode from "qrcode";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function buildQrPage(publicUrl) {
  const assistant = `${publicUrl}/assistant`;
  const camera = `${publicUrl}/camera`;
  const panel = `${publicUrl}/panel`;
  const qr = (url) => QRCode.toString(url, { type: "svg", margin: 1 });
  const [assistantQr, cameraQr, panelQr] = await Promise.all([qr(assistant), qr(camera), qr(panel)]);
  const time = new Date().toLocaleTimeString("el-GR", { hour: "2-digit", minute: "2-digit" });
  return `<!doctype html>
<html lang="el">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Βοηθός Σπιτιού · QR</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  :root { --bg:#000; --fg:#fff; --muted:rgba(235,235,245,.6); --accent:#0a84ff; --card:#1c1c1e; --font:-apple-system,"SF Pro Display","SF Pro Text",Inter,system-ui,sans-serif; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; background:var(--bg); color:var(--fg); font-family:var(--font); -webkit-font-smoothing:antialiased; padding:28px 16px; }
  main { max-width:1040px; margin:0 auto; }
  h1 { font-size:34px; font-weight:800; letter-spacing:-.02em; margin:0 0 6px; }
  h1 .logo { width:56px; height:56px; border-radius:14px; vertical-align:middle; margin-right:12px; }
  .sub { color:var(--muted); font-size:16px; margin:0 0 24px; line-height:1.4; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:16px; }
  .card { background:var(--card); border-radius:22px; padding:22px 20px; text-align:center; border:.5px solid rgba(255,255,255,.08); }
  .card.panel { box-shadow:0 0 0 2px var(--accent); }
  .card h2 { margin:0 0 4px; font-size:22px; font-weight:700; letter-spacing:-.01em; }
  .card p { margin:0 0 16px; color:var(--muted); font-size:15px; }
  .qr { background:#fff; border-radius:18px; padding:12px; width:100%; max-width:250px; aspect-ratio:1; margin:0 auto 14px; display:flex; align-items:center; justify-content:center; color:#000; }
  .qr svg { width:100%; height:100%; display:block; }
  .link, a { word-break:break-all; font-size:14px; color:var(--accent); text-decoration:none; }
  .wait { color:var(--muted); font-size:15px; }
  button { margin-top:12px; font:600 15px var(--font); padding:9px 16px; border-radius:999px; border:0; background:rgba(118,118,128,.24); color:var(--accent); cursor:pointer; }
  .foot { color:var(--muted); font-size:13px; margin-top:18px; }
</style>
</head>
<body>
<main>
  <h1><img class="logo" src="/icons/logo-192.png" alt="">Βοηθός Σπιτιού</h1>
  <p class="sub">Σκάναρε τον κωδικό με κάθε κινητό και άνοιξε τον σύνδεσμο στο Chrome. Λειτουργεί με οποιοδήποτε Wi-Fi ή δεδομένα κινητού.</p>
  <div class="grid">
    <section class="card panel">
      <h2>⭐ Ένα κινητό</h2>
      <p>Κάμερα και φωνητικός βοηθός μαζί (προτείνεται)</p>
      <div class="qr">${assistantQr}</div>
      <a href="${esc(assistant)}" target="_blank" rel="noopener">${esc(assistant)}</a>
    </section>
    <section class="card">
      <h2>📷 Κάμερα</h2>
      <p>Δύο κινητά: αυτό βλέπει το δωμάτιο</p>
      <div class="qr">${cameraQr}</div>
      <a href="${esc(camera)}" target="_blank" rel="noopener">${esc(camera)}</a>
    </section>
    <section class="card">
      <h2>🔊 Βοηθός</h2>
      <p>Δύο κινητά: αυτό ακούει και μιλάει</p>
      <div class="qr">${panelQr}</div>
      <a href="${esc(panel)}" target="_blank" rel="noopener">${esc(panel)}</a>
    </section>
  </div>
  <p class="foot">Σύνδεσμος από ${esc(time)}. Αλλάζει κάθε φορά που ξεκινά ξανά ο server.</p>
</main>
</body>
</html>
`;
}
