// js/screen-state.js - Screen state only this phone cares about (selected cards, builder, menus).
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   5. SCREEN STATE — things only this phone cares about
   (selected cards, the go-down builder, which meld you tapped).
   ===================================================================== */
const ui = {
  selected: [],                         // card ids selected in your hand
  sort: local.get("sevens.sort2", "number"),  // "number" = by rank (all 7s together); "suit" = by suit, then by number; "custom" = the order you dragged
  order: local.get("sevens.order", {}),       // your dragged card order, per player { pid: [card ids] } (this phone only)
  drag: null,                                 // the card being dragged right now (screen redraws wait until it's dropped)
  botAi: local.get("sevens.botAi", { speed: "medium", smarts: "medium" }),   // bot level picked on this phone
  addingBot: false,                     // lobby: the "Add a bot" chooser is open
  handMenu: local.get("sevens.handMenu", false),
  goDownHint: local.get("sevens.goDownHint", true), // "You can go down!" hint (per phone, Settings)  // true = the sort / aces / spread toggles are showing above your hand
  condensed: local.get("sevens.condensed", false), // true = hand cards overlap (only the corner shows) to save space
  acesHigh: local.get("sevens.acesHigh", false), // true = aces sort after kings, false = before 2s (works with either sort)
  builder: null,                        // { groups: [{type, cards}] } while building melds to go down
  target: null,                         // meld id you tapped
  swap: null,                           // { meldId, cardId } after choosing "Swap for joker"
  textSize: local.get("sevens.textSize", "medium"), // "small" | "medium" | "large" (this phone only)
  menu: false, confirmEnd: false, toast: null, toastTimer: null, lastTurnKey: null, timeoutBusy: false,
};
// Text size: scales every bit of text on the page (cards keep their size so hands still fit)
const TEXT_SCALE = { small: 0.88, medium: 1, large: 1.18 };
function applyTextSize() { document.documentElement.style.setProperty("--ts", String(TEXT_SCALE[ui.textSize] || 1)); }
applyTextSize();
function showToast(msg) { ui.toast = msg; clearTimeout(ui.toastTimer); ui.toastTimer = setTimeout(() => { ui.toast = null; render(); }, 3500); render(); }
function resetSelection() { ui.selected = []; ui.builder = null; ui.target = null; ui.swap = null; ui.swapEnd = null; }
const me = () => activePid;
const mySeats = () => (state ? state.players.filter(p => myPids.includes(p.pid)) : []);

// When the turn moves, clear selections; on a phone holding several test players, follow the turn
function onStateChange() {
  // If one of this phone's seats was handed to another phone, stop controlling it
  if (state) for (const pid of myPids.slice()) {
    const p = state.players.find(x => x.pid === pid);
    if (p && p.device && myTokens[pid] && p.device !== myTokens[pid]) {
      myPids = myPids.filter(x => x !== pid);
      if (activePid === pid) activePid = myPids[0] || null;
      savePids(); resetSelection();
      showToast(p.name + " is now playing that hand on another phone.");
    }
  }
  if (state && state.phase === "gameOver" && state.gameId && ui.savedGame !== state.gameId && backend) {
    ui.savedGame = state.gameId;
    const rec = Engine.gameRecord(state, Date.now());
    if (currentTable !== TABLE_ID) rec.id = currentTable + "-" + rec.id;   // game ids stay unique across tables
    backend.historyTransact(h => History.addGame(h, rec)).catch(() => { ui.savedGame = null; });
  }
  playSoundsFor(soundPrev, state);
  soundPrev = state ? clone(state) : null;
  if (state && state.phase === "playing" && state.turn) {
    const key = state.round + ":" + state.turn.seat + ":" + state.turn.stage;
    if (key !== ui.lastTurnKey) {
      const turnPid = Engine.current(state);
      if (ui.lastTurnKey && ui.lastTurnKey.split(":")[1] !== String(state.turn.seat)) resetSelection();
      if (myPids.includes(turnPid) && !Engine.isBot(state, turnPid) && mySeats().length > 1 && activePid !== turnPid) { activePid = turnPid; savePids(); resetSelection(); }
      ui.lastTurnKey = key;
    }
  } else { ui.lastTurnKey = null; }
  if (state && activePid && Engine.seatOf(state, activePid) < 0) {
    const mine = mySeats(); if (mine.length) { activePid = mine[0].pid; savePids(); }
  }
  // drop selected cards that left the hand
  const hand = state && state.hands && state.hands[me()] || [];
  ui.selected = ui.selected.filter(id => hand.includes(id));
  render();
}

// Every second: update the clock, and if the player whose turn it is has run out of time, act for them
function tick() {
  const el = document.getElementById("timer");
  // End-of-game summary: count down, and send everyone to the lobby when it's time
  if (state && state.phase === "gameOver" && state.gameOverAt) {
    const el2 = document.getElementById("summary-left"), el3 = document.getElementById("summary-auto");
    const sinceEnd = Date.now() - state.gameOverAt;
    if (el2) el2.textContent = fmtTime(Math.max(0, Math.ceil((SUMMARY_MIN_SECONDS * 1000 - sinceEnd) / 1000)));
    if (el3) el3.textContent = fmtTime(Math.max(0, Math.ceil((SUMMARY_AUTO_SECONDS * 1000 - sinceEnd) / 1000)));
    if (ui.summaryOpen !== (sinceEnd >= SUMMARY_MIN_SECONDS * 1000)) { ui.summaryOpen = sinceEnd >= SUMMARY_MIN_SECONDS * 1000; render(); }
    const due = sinceEnd >= SUMMARY_AUTO_SECONDS * 1000 || (ui.summaryOpen && Engine.readyCount(state) >= Engine.readyNeeded(state));
    if (due && !ui.summaryBusy) { ui.summaryBusy = true; act((s, now) => Engine.settleSummary(s, now), { quiet: true }).finally(() => { ui.summaryBusy = false; }); }
  }
  // Timer vote: count down on screen, and close it for everyone once time is up
  // Missed-turns vote: countdown, and close it when time is up
  const sv = state && state.seatVote;
  if (sv) {
    const el2 = document.getElementById("seatvote-left");
    if (el2) el2.textContent = fmtTime(Math.max(0, Math.ceil((sv.ends - Date.now()) / 1000)));
    if (Date.now() > sv.ends + 1000 && !ui.seatVoteBusy) {
      ui.seatVoteBusy = true;
      act((s, now) => Engine.settleSeatVote(s, now), { quiet: true }).finally(() => { ui.seatVoteBusy = false; });
    }
  }
  // Computer players: any phone at the table moves them when it's time (the first phone to get there wins).
  // Two kinds of bot work, checked separately: TAKE calls (on anyone's turn, bots' turns included, while
  // the discard is still up) and the bot's own turn. Each is dry-run on a copy first, so we only touch
  // the shared table when a bot really has something to do.
  if (state && state.phase === "playing" && state.turn && !ui.aiBusy) {
    const now = Date.now(), seq = state.seq;
    const lag = myPids.includes(Engine.current(state)) ? 0 : 700 + (myPids.length ? 0 : 800);
    const tryJob = (kind, due, fn) => {
      if (!due || now < due + lag || ui.aiSkipSeq === seq + ":" + kind) return false;
      try { fn(clone(state), now); return true; }
      catch (e) { if (!/not yet/.test(e.message)) ui.aiSkipSeq = seq + ":" + kind; return false; }   // nothing to do until the table changes
    };
    const isTurn = !!Engine.aiOf(state, Engine.current(state));
    const kind = tryJob("take", Engine.aiTakeDue(state), Engine.aiTakes) ? "take"
      : isTurn && tryJob("step", Engine.aiDue(state), Engine.aiStep) ? "step" : null;
    if (kind) {
      ui.aiBusy = true;
      act((s, t) => { if (s.seq !== seq) throw new Error("stale"); return kind === "take" ? Engine.aiTakes(s, t) : Engine.aiStep(s, t); }, { quiet: true })
        .finally(() => { ui.aiBusy = false; });
    }
  }
  const v = state && state.timerVote;
  if (v) {
    const vl = document.getElementById("vote-left");
    if (vl) vl.textContent = fmtTime(Math.max(0, Math.ceil((v.ends - Date.now()) / 1000)));
    if (Date.now() > v.ends + 1000 && !ui.voteBusy) {
      ui.voteBusy = true;
      act((s, now) => Engine.settleVote(s, now), { quiet: true }).finally(() => { ui.voteBusy = false; });
    }
  }
  if (state && state.phase === "playing" && state.turn) {
    const left = Math.max(0, Math.ceil((state.turn.deadline - Date.now()) / 1000));
    if (el) { el.textContent = fmtTime(left); el.classList.toggle("low", left <= 15); }
    const isMine = myPids.includes(Engine.current(state));
    // Test bot's turn: after BOT_TURN_SECONDS, play it (whichever phone gets there first wins; the rest are ignored)
    if (Engine.isBot(state, Engine.current(state)) && Date.now() >= (state.turn.started || 0) + BOT_TURN_SECONDS * 1000 + (isMine ? 0 : 1500) && !ui.botBusy) {
      ui.botBusy = true;
      const seq = state.seq;
      act((s, now) => { if (s.seq !== seq) throw new Error("stale"); return Engine.botMove(s, now); }, { quiet: true }).finally(() => { ui.botBusy = false; });
    }
    // Max's warning clip once when your own turn reaches WARNING_SECONDS left (keyed to this turn's deadline so it plays only once)
    if (Engine.current(state) === me() && left > 10 && left <= WARNING_SECONDS && Engine.turnLength(state) > WARNING_SECONDS && ui.warnedFor !== state.turn.started) {   // keyed to the turn, so extra time from going down doesn't replay it
      ui.warnedFor = state.turn.started;
      if (left >= WARNING_SECONDS - 2) Sound.play("warning");   // skip it if the phone was asleep and missed the moment
    }
    // tick sound for each of the last 10 seconds of your own turn (once per second, however often this runs)
    if (Engine.current(state) === me() && left > 0 && left <= 10 && ui.lastTickSec !== left) { ui.lastTickSec = left; Sound.play("tick"); }
    // Max's "time's up" clip on every phone at the table when anyone's turn runs out (once per turn; skipped if the phone slept through it)
    if (left === 0 && ui.timesUpFor !== state.turn.deadline) {
      ui.timesUpFor = state.turn.deadline;
      if (Date.now() - state.turn.deadline < 3000) Sound.play("timesUp");
    }
    const grace = isMine ? 0 : OTHER_PLAYERS_TIMEOUT_GRACE_MS + Math.random() * 2000;
    if (!ui.timeoutBusy && Date.now() > state.turn.deadline + grace) {
      ui.timeoutBusy = true;
      const seq = state.seq;
      act((s, now) => { if (s.seq !== seq) throw new Error("stale"); return Engine.timeout(s, now); }, { quiet: true }).finally(() => { ui.timeoutBusy = false; });
    }
  }
}
function fmtTime(sec) { return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); }

