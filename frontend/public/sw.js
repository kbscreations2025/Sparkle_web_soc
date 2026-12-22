// System notifications only: no fetch handler, so it never touches how pages load.

self.addEventListener("push", (event) => {
  const { title = "Sparkle", body, url = "/", image } = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification(title, { body, image, icon: "/logo/sparklelogo2.png", data: { url } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data.url, self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      // Only a tab already on that page is reused: sending another one there could lose unsaved work.
      const open = tabs.find((tab) => new URL(tab.url).pathname === target.pathname);
      return open ? open.focus() : self.clients.openWindow(target.href);
    })
  );
});
