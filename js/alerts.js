// js/alerts.js - Turn alerts: the "Your turn" lock-screen notification (Web Push).
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   4b. TURN ALERTS (Max's request) — "🃏 Your turn" on the phone's lock screen, even with Sevens closed.
   Web Push: each phone that turns alerts on (Settings → 🔔) registers with its push service and saves
   that subscription in the database. When a move makes it someone's turn, the phone that made the move
   writes the message to tables/<TABLE_ID>-push/last/<pid> and asks Max's Cloudflare Worker to ping that
   person's phones. The service worker (sw.js) wakes up, reads the message and shows it.
   iPhones need iOS 16.4+ and Sevens opened from the Home Screen icon.
   ===================================================================== */
const Alerts = (() => {
  const deviceId = local.get("sevens.deviceId", null) || (() => { const d = newPid(); local.set("sevens.deviceId", d); return d; })();
  let reg = null;
  const supported = () => !!(PUSH_WORKER_URL && FIREBASE_CONFIG && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  // Register the service worker early (it lives beside index.html on GitHub Pages)
  function init() { if (!supported()) return; navigator.serviceWorker.register("sw.js").then(r => { reg = r; if (on()) refresh(); }).catch(() => {}); }
  function on() { return !!local.get("sevens.alerts", false); }
  // Plain words for the Settings screen
  function status() {
    if (!PUSH_WORKER_URL || !FIREBASE_CONFIG) return { can: false, text: "Turn alerts aren't set up yet." };
    if (isIOS() && !isStandalone()) return { can: false, text: "On iPhone, add Sevens to your Home Screen first (link at the bottom of the lobby), then open it from that icon and turn this on." };
    if (!supported()) return { can: false, text: "This phone's browser can't do alerts. On iPhone you need iOS 16.4 or newer." };
    if (Notification.permission === "denied") return { can: false, text: "Notifications are blocked for Sevens. Turn them on in the iPhone's Settings → Notifications → Sevens." };
    return { can: true, text: on() ? "You'll get an alert when it's your turn, or when someone joins your table in the lobby, even with Sevens closed." : "Get an alert on this phone when it's your turn, or when someone joins your table in the lobby, even with Sevens closed." };
  }
  // Tell the service worker which players this phone holds, and save this phone's subscription
  async function refresh() {
    try { await (await caches.open("sevens-sw")).put("me.json", new Response(JSON.stringify({ pids: myPids }))); } catch (e) {}
    try {
      reg = reg || await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
      await backend.pushSaveDevice(deviceId, { sub: sub.toJSON(), pids: myPids.slice(), t: Date.now() });
      return true;
    } catch (e) { return false; }
  }
  function keyBytes(b64) { const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); }
  // The 🔔 switch. Must run from a tap (iPhones only ask for permission after one).
  async function setOn(want) {
    if (want) {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { showToast("Notifications weren't allowed, so alerts stay off."); return; }
      local.set("sevens.alerts", true);
      if (!(await refresh())) { local.set("sevens.alerts", false); showToast("Couldn't turn on alerts. Try again in a moment."); return; }
      showToast("🔔 Turn alerts are on for this phone.");
    } else {
      local.set("sevens.alerts", false);
      try { const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
      try { await backend.pushSaveDevice(deviceId, null); } catch (e) {}
    }
    render();
  }
  // After this phone saves a move: if that made it a person's turn, ping their phones
  // Send one alert: save the message for each player, then ask the Worker to ping every phone holding one of them
  async function send(msgs) {   // msgs: { pid: { title, body } }
    const pids = Object.keys(msgs);
    if (!pids.length) return;
    const t = Date.now();
    await Promise.all(pids.map(pid => backend.pushSetLast(pid, { ...msgs[pid], table: currentTable, t })));
    const devices = await backend.pushDevices();
    const seen = new Set();
    const subs = Object.values(devices || {}).filter(d => d && d.sub && (d.pids || []).some(x => pids.includes(x)))
      .map(d => d.sub).filter(sub => !seen.has(sub.endpoint) && seen.add(sub.endpoint));
    if (!subs.length) return;
    const res = await fetch(PUSH_WORKER_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subs }) });
    // Phones that turned alerts off or reinstalled come back as 404/410: forget them
    const out = await res.json().catch(() => null);
    (out && out.results || []).filter(r => r.status === 404 || r.status === 410).forEach(r => {
      Object.entries(devices).forEach(([id, d]) => { if (d && d.sub && d.sub.endpoint === r.endpoint) backend.pushSaveDevice(id, null).catch(() => {}); });
    });
  }
  const shortName = n => String(n || "").replace(/\s*\(.*\)$/, "");
  const isPerson = (s, p) => p && !p.ai && !p.bot && !Engine.isBot(s, p.pid);

  // Called after every move this phone makes. Two kinds of alert:
  //  1. "🃏 Your turn": the move made it a real person's turn.
  //  2. "🪑 Mom sat down" (Max's request): someone joined the lobby, so everyone already seated
  //     there hears about it, even with Sevens in the background.
  async function afterMove(prev, next) {
    if (!PUSH_WORKER_URL || !backend || !backend.pushDevices || !next) return;
    try {
      if (next.phase === "lobby" && prev && prev.phase === "lobby") return await lobbyJoin(prev, next);
      if (next.phase !== "playing" || !next.turn) return;
      const pid = Engine.current(next);
      const prevPid = prev && prev.phase === "playing" && prev.turn ? Engine.current(prev) : null;
      if (!pid || (pid === prevPid && prev.round === next.round)) return;       // still the same person's turn
      const p = next.players[Engine.seatOf(next, pid)];
      if (!isPerson(next, p)) return;                                            // computer players don't need alerts
      if (myPids.includes(pid) && document.visibilityState === "visible") return;   // they're looking at this very phone
      const last = next.log[next.log.length - 1];
      const body = (next.turn.stage === "opening" ? "You're dealing round " + next.round + ". Start with a discard." : (last ? last.m + " " : "") + "Round " + next.round + " of 7.");
      await send({ [pid]: { title: "🃏 Your turn, " + shortName(p.name), body } });
    } catch (e) {}
  }
  // Someone new sat down in the lobby: tell the people already seated (not test players, bots, or this phone)
  async function lobbyJoin(prev, next) {
    const before = new Set(prev.players.map(p => p.pid));
    const joined = next.players.filter(p => !before.has(p.pid) && isPerson(next, p));
    if (!joined.length) return;
    const names = joined.map(p => shortName(p.name)).join(" and ");
    const people = next.players.filter(p => isPerson(next, p)).length;
    const msgs = {};
    next.players.forEach(p => {
      if (before.has(p.pid) && isPerson(next, p) && !myPids.includes(p.pid))
        msgs[p.pid] = { title: "🪑 " + names + " sat down", body: people + " of " + MAX_PLAYERS + " seats filled. Open Sevens to deal when everyone's in." };
    });
    await send(msgs);
  }
  // The seats this phone holds changed (sat down, took over a seat): keep the alert record up to date
  let savedPids = null;
  function seatsChanged() {
    const key = JSON.stringify(myPids);
    if (!on() || !supported() || key === savedPids) return;
    savedPids = key; refresh();
  }
  return { init, on, status, setOn, refresh, afterMove, supported, seatsChanged };
})();

