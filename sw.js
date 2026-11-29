// Sevens service worker: shows "your turn" alerts sent through the Sevens push helper.
// A push carries no data. When one arrives, read which players this phone holds (saved by the app
// in the "sevens-sw" cache) and their latest turn message from the game database, then show it.
const DB = "https://sevens-e3cdf-default-rtdb.firebaseio.com/tables/family-push/last";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// Which players this phone plays (written by the app when alerts are turned on)
async function myPids() {
  try { const r = await (await caches.open("sevens-sw")).match("me.json"); return r ? (await r.json()).pids || [] : []; } catch (e) { return []; }
}
// The newest turn message for one of those players
async function latestMessage() {
  const pids = await myPids();
  let best = null;
  await Promise.all(pids.map(async pid => {
    try { const m = await (await fetch(DB + "/" + encodeURIComponent(pid) + ".json", { cache: "no-store" })).json(); if (m && (!best || m.t > best.t)) best = m; } catch (e) {}
  }));
  return best;
}
self.addEventListener("push", e => e.waitUntil((async () => {
  const m = await latestMessage();
  const fresh = m && Date.now() - m.t < 10 * 60 * 1000;
  await self.registration.showNotification(fresh ? m.title : "🃏 Sevens", {
    body: fresh ? m.body : "It's your turn.", tag: "sevens-turn", renotify: true,
    icon: "icon-192.png", badge: "icon-192.png", data: { table: fresh && m.table ? m.table : null },
  });
})()));
// Tapping the alert opens Sevens (on the right table), or brings it to the front if it's already open
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const table = e.notification.data && e.notification.data.table;
  const url = new URL(table ? "./?table=" + encodeURIComponent(table) : "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) if ("focus" in w) { try { await w.focus(); return; } catch (x) {} }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});
