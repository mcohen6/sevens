// js/online.js - This phone's seats, and the shared live table every phone watches (Firebase).
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   3. THIS PHONE — which seat(s) this phone plays, remembered between visits.
   A phone can also hold extra "test players" so one person can try the game alone.
   ===================================================================== */
const local = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
let myPids = local.get("sevens.myPids", []);
let activePid = local.get("sevens.active", myPids[0] || null);
function newPid() { return "p" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function savePids() { local.set("sevens.myPids", myPids); local.set("sevens.active", activePid); if (typeof Alerts !== "undefined") Alerts.seatsChanged(); }
// Each seat this phone holds has a random device id; if the table shows a different one, the seat was handed to another phone
let myTokens = local.get("sevens.tokens", {});
function saveToken(pid, token) { myTokens[pid] = token; local.set("sevens.tokens", myTokens); }
function adoptPid(pid, makeActive = true) { if (!myPids.includes(pid)) myPids.push(pid); if (makeActive || !activePid) activePid = pid; savePids(); }

/* =====================================================================
   4. SHARED TABLE — the game lives in one shared record that every
   phone watches live. Each move reads the latest state, applies one
   rule-checked action, and saves it, so two phones can't overwrite
   each other. Two interchangeable backends:
     • Firebase (when FIREBASE_CONFIG is filled in): a plain web app, no Claude account needed
     • claude.ai's shared database (when this page is opened as a Claude artifact)
   ===================================================================== */
let history = History.blank();   // player history (all finished games), kept up to date live
let state = null, loaded = false, slow = false, dbProblem = null, busy = false, bgBusy = false;   // busy = saving a player's tap; bgBusy = saving a bot move / timeout / vote
let backend = null;   // { subscribe(onState, onError), transact(fn), chatSubscribe(onMsgs), chatSend(msg) }
let chat = [], chatLoaded = false;   // table chat messages: { pid, name, text, t }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- Backend A: Google Firebase Realtime Database ---------- */
function loadScript(src) {
  return new Promise((ok, bad) => { const el = document.createElement("script"); el.src = src; el.onload = ok; el.onerror = () => bad(new Error("Couldn't load " + src)); document.head.append(el); });
}
// Firebase drops empty lists and null values, so put them back before the rules engine sees the state
function normalize(s) {
  if (!s) return null;
  const base = Engine.newTable();
  for (const k of Object.keys(base)) if (s[k] === undefined) s[k] = base[k];
  for (const k of ["players", "deck", "discard", "melds", "takeCalls", "log"]) if (!Array.isArray(s[k])) s[k] = s[k] ? Object.values(s[k]) : [];
  s.melds.forEach(m => { m.cards = m.cards || []; });
  s.players.forEach(p => {
    s.hands[p.pid] = s.hands[p.pid] || []; s.scores[p.pid] = s.scores[p.pid] || [];
    if (s.down[p.pid] === undefined) s.down[p.pid] = false; if (s.takes[p.pid] === undefined) s.takes[p.pid] = 0;
  });
  s.ready = s.ready || {}; s.stats = s.stats || {};
  if (s.seatVote) s.seatVote.votes = s.seatVote.votes || {};
  s.missed = s.missed || {};
  if (s.timerVote) { s.timerVote.yes = s.timerVote.yes || {}; s.timerVote.no = s.timerVote.no || {}; }
  if (s.endVote) { s.endVote.yes = s.endVote.yes || {}; s.endVote.no = s.endVote.no || {}; }
  if (s.turn) for (const k of ["picked", "drawn", "discarder"]) if (s.turn[k] === undefined) s.turn[k] = null;
  return s;
}
// The list of tables lives in tables/<TABLE_ID>-index as { ids: [...] }. Table 1 is always TABLE_ID
// ("family"); extra tables are "family-t2", "family-t3" ... Player history is one record for all tables.
function normIndex(v) {
  const ids = v && v.ids ? Object.values(v.ids).filter(x => typeof x === "string") : [];
  if (!ids.includes(TABLE_ID)) ids.unshift(TABLE_ID);
  return { ids };
}
async function firebaseBackend() {
  await loadScript("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-app-compat.js");
  await loadScript("https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/firebase-database-compat.js");
  firebase.initializeApp(FIREBASE_CONFIG);
  const fdb = firebase.database();
  const histRef = fdb.ref("tables/" + TABLE_ID + "-history"); // player history (every table), kept forever
  const indexRef = fdb.ref("tables/" + TABLE_ID + "-index");  // which tables exist
  // Watch a path; returns a function that stops watching
  const watch = (ref, cb, onError) => { ref.on("value", cb, onError); return () => ref.off("value", cb); };
  return {
    // Player history: watch it, and change it safely with a transaction
    historySubscribe(onHist) { return watch(histRef, snap => onHist(History.normalize(snap.val()))); },
    async historyTransact(fn) { await histRef.transaction(cur => fn(History.normalize(cur ? clone(cur) : null)), undefined, false); },
    // Turn alerts: tables/<TABLE_ID>-push = { subs: { deviceId: { sub, pids, t } }, last: { pid: { title, body, table, t } } }
    pushSaveDevice(deviceId, rec) { return fdb.ref("tables/" + TABLE_ID + "-push/subs/" + deviceId).set(rec); },
    async pushDevices() { const v = (await fdb.ref("tables/" + TABLE_ID + "-push/subs").once("value")).val() || {}; return v; },
    pushSetLast(pid, msg) { return fdb.ref("tables/" + TABLE_ID + "-push/last/" + pid).set(msg); },
    // Table list
    indexSubscribe(onIdx) { return watch(indexRef, snap => onIdx(normIndex(snap.val()))); },
    async indexTransact(fn) { const r = await indexRef.transaction(cur => fn(normIndex(cur)), undefined, false); return normIndex(r.snapshot.val()); },
    // One table: its game record and its chat
    table(id) {
      const ref = fdb.ref("tables/" + id);
      const chatRef = fdb.ref("tables/" + id + "-chat");   // chat lives beside the game, so it survives new games
      return {
        // Table chat: keep the latest CHAT_KEEP messages
        chatSubscribe(onMsgs) { return watch(chatRef, snap => { const v = snap.val(); onMsgs(v && v.msgs ? Object.values(v.msgs) : []); }); },
        async chatSend(msg) { await chatRef.transaction(cur => ({ msgs: ((cur && cur.msgs) ? Object.values(cur.msgs) : []).concat(msg).slice(-CHAT_KEEP) }), undefined, false); },
        subscribe(onState, onError) { return watch(ref, snap => onState(normalize(snap.val())), err => onError && onError(err.code || "unavailable")); },
        // A Firebase transaction re-runs our action if another phone saved first, so moves never collide
        async transact(fn) {
          let ruleError = null;
          const res = await ref.transaction(cur => {
            ruleError = null;
            try {
              const before = normalize(cur ? clone(cur) : null) || Engine.newTable();
              const after = fn(clone(before), Date.now());
              after.seq = (before.seq || 0) + 1;
              return after;
            } catch (e) { ruleError = e; return; }   // returning nothing cancels the save
          }, undefined, false);
          if (ruleError) throw ruleError;
          if (!res.committed) throw new Error("The table is busy. Try again in a moment.");
          return normalize(res.snapshot.val());
        },
      };
    },
  };
}

/* ---------- Backend B: claude.ai artifact database (short lock, then read-change-save) ---------- */
async function claudeBackend() {
  for (let i = 0; i < 30 && !(window.claude && window.claude.use); i++) await sleep(100);
  const db = window.claude && window.claude.use ? await window.claude.use("db") : null;
  if (!db) return null;
  const holderId = newPid();
  // Change a record under a short lock so two phones can't overwrite each other
  async function locked(lockRef, busyMsg, work) {
    let got = false;
    for (let i = 0; i < 25 && !got; i++) { got = (await lockRef.acquire({ holder: holderId, ttlMs: 1500 })).acquired; if (!got) await sleep(150 + Math.random() * 150); }
    if (!got) throw new Error(busyMsg);
    return work();
  }
  const watch = (ref, cb, onError) => { const off = ref.onSnapshot(cb, onError || (() => {})); return typeof off === "function" ? off : () => {}; };
  const histRef = db.doc("tables/" + TABLE_ID + "-history"), histLock = db.doc("locks/" + TABLE_ID + "-history");
  const indexRef = db.doc("tables/" + TABLE_ID + "-index"), indexLock = db.doc("locks/" + TABLE_ID + "-index");
  return {
    // Player history (every table): watch it, and change it under a short lock
    historySubscribe(onHist) { return watch(histRef, snap => onHist(History.normalize(snap.exists ? clone(snap.data()) : null))); },
    async historyTransact(fn) {
      await locked(histLock, "History is busy. Try again in a moment.", async () => {
        const snap = await histRef.get();
        await histRef.set(fn(History.normalize(snap.exists ? clone(snap.data()) : null)));
      });
    },
    // Table list
    indexSubscribe(onIdx) { return watch(indexRef, snap => onIdx(normIndex(snap.exists ? clone(snap.data()) : null))); },
    async indexTransact(fn) {
      return locked(indexLock, "The tables are busy. Try again in a moment.", async () => {
        const snap = await indexRef.get();
        const next = fn(normIndex(snap.exists ? clone(snap.data()) : null));
        await indexRef.set(next); return normIndex(next);
      });
    },
    // One table: its game record and its chat
    table(id) {
      const gameRef = db.doc("tables/" + id), lockRef = db.doc("locks/" + id);
      const chatRef = db.doc("tables/" + id + "-chat");
      return {
        // Table chat: keep the latest CHAT_KEEP messages
        chatSubscribe(onMsgs) { return watch(chatRef, snap => onMsgs(snap.exists && snap.data().msgs ? snap.data().msgs.slice() : [])); },
        async chatSend(msg) {
          const snap = await chatRef.get();
          const msgs = (snap.exists && snap.data().msgs ? snap.data().msgs.slice() : []).concat(msg).slice(-CHAT_KEEP);
          await chatRef.set({ msgs });
        },
        subscribe(onState, onError) { return watch(gameRef, snap => onState(snap.exists ? clone(snap.data()) : null), err => onError && onError(err.code || "unavailable")); },
        async transact(fn) {
          return locked(lockRef, "The table is busy. Try again in a moment.", async () => {
            const snap = await gameRef.get();
            const before = snap.exists ? clone(snap.data()) : Engine.newTable();
            const after = fn(clone(before), Date.now());
            after.seq = (before.seq || 0) + 1;
            try { await gameRef.set(after); }
            catch (e) { if (e && e.code === "invalid_argument") throw new Error("This phone can't save moves. Ask Max to share the game with you as an Editor."); throw e; }
            return after;
          });
        },
      };
    },
  };
}

/* ---------- Connect to whichever backend is available, then watch the tables live ---------- */
// Several tables can run at once. This phone shows one of them (`currentTable`, remembered between
// visits) and keeps a light watch on the others (`peeks`) so the lobby can list who's at each one.
let tableApi = null;                         // the current table's game + chat (see backend.table)
// A summon link can name a table (…/sevens/?table=family-t2); otherwise use the one this phone used last
let currentTable = (() => { try { const q = new URLSearchParams(location.search).get("table"); if (q && /^[\w-]{1,40}$/.test(q)) return q; } catch (e) {} return local.get("sevens.table", TABLE_ID); })();
let tableIds = [TABLE_ID];                   // every table, in order (Table 1, Table 2 ...)
const peeks = {};                            // { tableId: latest state } for every table
const peekOff = {};                          // { tableId: stop watching }
let tableWatch = { off: [], token: 0 };      // the current table's subscriptions
let slowTimer = null;

async function connect() {
  try { backend = FIREBASE_CONFIG ? await firebaseBackend() : await claudeBackend(); }
  catch (e) { backend = null; }
  if (!backend) { dbProblem = FIREBASE_CONFIG ? "offline" : "nodb"; render(); return; }
  backend.historySubscribe(h => { history = h; if (ui.history || ui.stats) render(); });
  backend.indexSubscribe(idx => {
    tableIds = idx.ids;
    tableIds.forEach(id => { if (!peekOff[id]) peekOff[id] = backend.table(id).subscribe(s => { peeks[id] = s; if (id !== currentTable) render(); }); });
    if (!tableIds.includes(currentTable)) openTable(TABLE_ID); else render();
  });
  openTable(currentTable);   // if that table is gone, the index watcher above switches to Table 1
  Alerts.init();
  setInterval(tick, 1000);
}

// Show a different table on this phone: stop watching the old one, watch the new one's game and chat
function openTable(id) {
  tableWatch.off.forEach(f => { try { f(); } catch (e) {} });
  const token = ++tableWatch.token;           // callbacks from an older table are ignored
  currentTable = id; local.set("sevens.table", id);
  tableApi = backend.table(id);
  state = null; loaded = false; slow = false; chat = []; chatLoaded = false; soundPrev = null;
  ui.watching = false; ui.takeover = null; ui.savedGame = null; resetSelection();
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => { if (!loaded && token === tableWatch.token) { slow = true; render(); } }, 10000);
  tableWatch.off = [
    tableApi.chatSubscribe(msgs => {
      if (token !== tableWatch.token) return;
      const prevLast = chat.length ? chat[chat.length - 1].t : 0;
      if (chatLoaded && msgs.some(m => m.t > prevLast && !myPids.includes(m.pid))) Sound.play("chat");
      if (chatLoaded) msgs.filter(m => m.react && m.t > prevLast && Date.now() - m.t < 15000).forEach(floatReaction);   // new reactions float up
      chat = msgs; chatLoaded = true; render();
    }),
    tableApi.subscribe(s => {
      if (token !== tableWatch.token) return;
      clearTimeout(slowTimer); slow = false; loaded = true; state = s; peeks[id] = s; onStateChange();
    }, code => { if (token !== tableWatch.token) return; clearTimeout(slowTimer); dbProblem = code; render(); }),
  ];
  render();
}

// "Start new table": only when every table already has a game going (Max's rule)
function allTablesBusy() { return tableIds.every(id => { const s = id === currentTable ? state : peeks[id]; return !!s && s.phase !== "lobby"; }); }
async function startNewTable() {
  if (!allTablesBusy()) { showToast("A table is still open. Sit down there instead."); return; }
  const seen = tableIds.length;
  try {
    const idx = await backend.indexTransact(cur => {
      if (cur.ids.length !== seen) return cur;          // someone else just made one: use theirs
      let n = cur.ids.length + 1; while (cur.ids.includes(TABLE_ID + "-t" + n)) n++;
      return { ids: cur.ids.concat(TABLE_ID + "-t" + n) };
    });
    tableIds = idx.ids;
    openTable(idx.ids[idx.ids.length - 1]);
  } catch (e) { showToast((e && e.message) || "Couldn't start a new table."); }
}
function tableName(id) { return "Table " + (Math.max(0, tableIds.indexOf(id)) + 1); }

// Run one game action against the latest shared state
async function act(fn, opts = {}) {
  if (!tableApi) return false;
  // Two kinds of saves: a player's own tap (`busy`, greys out the buttons) and background saves
  // from the clock (bot moves, timeouts, votes: `quiet`, tracked in `bgBusy`, buttons stay live).
  // A tap never gets dropped because a bot happens to be moving: it waits (up to 6 s) for that save.
  // A background save skips this second if anything else is saving and tries again on the next tick.
  const quiet = !!opts.quiet;
  if (busy || (quiet && bgBusy)) return false;
  if (quiet) bgBusy = true;
  else { busy = true; render(); for (let i = 0; i < 60 && bgBusy; i++) await sleep(100); }
  try {
    const before = state;
    const next = await tableApi.transact(fn);
    if (!state || !next || (next.seq || 0) >= (state.seq || 0)) { state = next; peeks[currentTable] = state; }   // never step back to an older copy
    Alerts.afterMove(before, next);   // turn alerts: the phone that made the move pings whoever is up next
    return true;
  }
  catch (e) { if (!quiet) showToast((e && e.message) || "Something went wrong. Try again."); return false; }
  finally { if (quiet) bgBusy = false; else busy = false; render(); }
}

