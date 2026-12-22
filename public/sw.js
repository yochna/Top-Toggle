// Shows phone alerts and opens the right page when one is tapped. It stores
// nothing, so it can never serve an old copy of the site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* show the default text */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Tap & Toggle", {
      body: d.body || "You have a new update.", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: d.tag, data: { link: d.link || "/go" }, vibrate: [120, 60, 120],
    }),
    self.clients.matchAll({ type: "window" }).then((l) => l.forEach((c) => c.postMessage("alert"))),
  ]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.link || "/go", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async (l) => {
    const open = l.find((c) => new URL(c.url).pathname === url.pathname) || l[0];
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    if (new URL(open.url).pathname !== url.pathname) await open.navigate(url.href).catch(() => self.clients.openWindow(url.href));
  }));
});
