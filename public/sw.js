// Retired: an earlier version showed an offline page whenever a load failed.
// This version removes itself so pages always load straight from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    self.registration.unregister().then(() =>
      self.clients.matchAll({ type: "window" }).then((tabs) => tabs.forEach((t) => t.navigate(t.url)))
    )
  );
});
