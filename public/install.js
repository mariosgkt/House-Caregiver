// Makes the page installable as a phone app ("Add to Home screen").
// Clean up the old offline service worker on phones that still have it.
navigator.serviceWorker?.getRegistrations?.().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});

let deferredPrompt = null;
const installBtn = document.getElementById("installBtn");
const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (installBtn && !isInstalled()) installBtn.hidden = false;
});

installBtn?.addEventListener("click", async (e) => {
  e.stopPropagation();
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});

window.addEventListener("appinstalled", () => { if (installBtn) installBtn.hidden = true; });
