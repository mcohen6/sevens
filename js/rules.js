// js/rules.js - The rules of Sevens: pure functions that take the game state and return the next one.
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* ENGINE-START */
/* =====================================================================
   2. GAME ENGINE — the rules of Sevens as pure functions.
   Every action takes the shared game state, checks the rules, and
   changes the state. Breaking a rule throws an Error with a friendly
   message that the screen shows to the player.
   ===================================================================== */
const Engine = (() => {
  // Melds each round needs to go down (from the rulebook's Overview table)
  const ROUNDS = [
    { sets: 1, runs: 1 }, { sets: 2, runs: 0 }, { sets: 0, runs: 2 },
    { sets: 2, runs: 1 }, { sets: 1, runs: 2 }, { sets: 3, runs: 0 }, { sets: 0, runs: 3 },
  ];
  const SUITS = ["S", "H", "D", "C"];
  const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
  const RANK_LABEL = { 1: "A", 11: "J", 12: "Q", 13: "K", 14: "A" };

  /* ---------- Cards ----------
     108 cards are numbered 0–107: 0–103 are two 52-card decks, 104–107 are the 4 jokers. */
  function card(id) {
    if (id >= 104) return { id, joker: true, rank: 0, suit: null };
    const r = id % 52;
    return { id, joker: false, rank: (r % 13) + 1, suit: SUITS[Math.floor(r / 13)] };
  }
  function isJoker(id) { return id >= 104; }
  function rankLabel(v) { return RANK_LABEL[v] || String(v); }
  function label(id) { const c = card(id); return c.joker ? "Joker" : rankLabel(c.rank) + SUIT_SYMBOL[c.suit]; }
  // Points left in hand: 2–7 = 5, 8–K = 10, Ace = 20, Joker = 50
  function points(id) { const c = card(id); if (c.joker) return 50; if (c.rank === 1) return 20; return c.rank >= 8 ? 10 : 5; }
  function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // An ace can sit low (1) or high (14) in a run
  function runValues(id) { const c = card(id); return c.rank === 1 ? [1, 14] : [c.rank]; }

  /* ---------- Sets: 3+ cards of one rank, duplicates allowed, jokers wild ----------
     Confirmed by Max (2026-11-29): every meld needs at least one real card, so a joker always has a clear meaning. */
  function validSet(ids) {
    if (ids.length < 3) return false;
    const nat = ids.filter(id => !isJoker(id));
    if (nat.length === 0) return false;
    const r = card(nat[0]).rank;
    return nat.every(id => card(id).rank === r);
  }
  function setRank(meld) { const n = meld.cards.find(id => !isJoker(id)); return card(n).rank; }

  /* ---------- Runs: 4+ in a row in one suit, ace high or low, no wrap ----------
     A run is stored in order with `low` = the value of its first spot, so every joker has a fixed spot. */
  function runSuit(meld) { return card(meld.cards.find(id => !isJoker(id))).suit; }

  function arrangeRun(ids) {
    const nat = ids.filter(id => !isJoker(id)), jok = ids.filter(isJoker);
    if (ids.length < 4 || nat.length === 0) return null;
    const suit = card(nat[0]).suit;
    if (!nat.every(id => card(id).suit === suit)) return null;
    const aces = nat.filter(id => card(id).rank === 1), others = nat.filter(id => card(id).rank !== 1);
    const aceOptions = aces.length === 0 ? [[]] : aces.length === 1 ? [[1], [14]] : aces.length === 2 ? [[1, 14]] : [];
    // Prefer ace-high when the other cards are high, ace-low otherwise
    const highish = others.length && Math.min(...others.map(id => card(id).rank)) >= 8;
    if (highish) aceOptions.reverse();
    for (const opt of aceOptions) {
      const placed = others.map(id => ({ id, v: card(id).rank })).concat(aces.map((id, i) => ({ id, v: opt[i] })));
      const vals = placed.map(p => p.v);
      if (new Set(vals).size !== vals.length) continue;          // two cards can't share a spot
      let low = Math.min(...vals), high = Math.max(...vals);
      const gaps = high - low + 1 - placed.length;
      if (gaps > jok.length) continue;
      let extra = jok.length - gaps;
      while (extra > 0 && high < 14) { high++; extra--; }        // spare jokers extend the top first
      while (extra > 0 && low > 1) { low--; extra--; }
      if (extra > 0) continue;
      const order = new Array(high - low + 1).fill(null);
      placed.forEach(p => { order[p.v - low] = p.id; });
      const jq = jok.slice();
      for (let i = 0; i < order.length; i++) if (order[i] === null) order[i] = jq.shift();
      return { cards: order, low };
    }
    return null;
  }

  // Add cards to either end of an existing run. Returns the new run or null if they don't fit.
  // `end` ("high" or "low") says where a spare joker goes when either end would work
  function extendRun(meld, ids, end) {
    const suit = runSuit(meld);
    let order = meld.cards.slice(), low = meld.low, high = low + order.length - 1;
    const nat = ids.filter(id => !isJoker(id)), jok = ids.filter(isJoker);
    if (!nat.every(id => card(id).suit === suit)) return null;
    for (;;) {
      let progress = false;
      for (let i = 0; i < nat.length; i++) {
        const vs = runValues(nat[i]);
        if (high < 14 && vs.includes(high + 1)) { order.push(nat[i]); high++; nat.splice(i, 1); progress = true; break; }
        if (low > 1 && vs.includes(low - 1)) { order.unshift(nat[i]); low--; nat.splice(i, 1); progress = true; break; }
      }
      if (progress) continue;
      if (jok.length) {
        const needHigh = nat.some(id => runValues(id).some(v => v > high));
        const needLow = nat.some(id => runValues(id).some(v => v < low));
        const wantHigh = needHigh || (!needLow && end !== "low");
        if (wantHigh && high < 14) { order.push(jok.shift()); high++; continue; }
        if (low > 1) { order.unshift(jok.shift()); low--; continue; }
        if (high < 14) { order.push(jok.shift()); high++; continue; }
        return null;
      }
      break;
    }
    if (nat.length) return null;
    return Object.assign({}, meld, { cards: order, low });
  }

  function tryAddToMeld(meld, ids, end) {
    if (meld.type === "set") { const all = meld.cards.concat(ids); return validSet(all) ? Object.assign({}, meld, { cards: all }) : null; }
    return extendRun(meld, ids, end);
  }
  // Which joker in a meld this real card could replace (-1 if none)
  function jokerSlotFor(meld, cardId) {
    if (isJoker(cardId)) return -1;
    const c = card(cardId);
    if (meld.type === "set") return -1;   // Max's rule (2026-11-29): a joker in a set stays there; only jokers in runs can be swapped
    if (c.suit !== runSuit(meld)) return -1;
    const vs = runValues(cardId);
    return meld.cards.findIndex((id, i) => isJoker(id) && vs.includes(meld.low + i));
  }
  // What a card in a meld stands for (used to label jokers on screen)
  function meldSpotLabel(meld, i) {
    if (meld.type === "set") return rankLabel(setRank(meld));
    return rankLabel(meld.low + i);
  }

  /* ---------- State helpers ---------- */
  function seatOf(s, pid) { return s.players.findIndex(p => p.pid === pid); }
  function nameOf(s, pid) { const p = s.players.find(p => p.pid === pid); return p ? p.name : "Someone"; }
  function current(s) { return s.turn ? s.players[s.turn.seat].pid : null; }
  function log(s, now, m) { s.log.push({ t: now, m }); if (s.log.length > 40) s.log.splice(0, s.log.length - 40); }
  function fail(msg) { throw new Error(msg); }
  function requireTurn(s, pid, stages) {
    if (s.phase !== "playing") fail("The round isn't being played right now.");
    if (current(s) !== pid) fail("It isn't your turn.");
    if (!stages.includes(s.turn.stage)) {
      if (s.turn.stage === "draw") fail("Draw a card first.");
      if (s.turn.stage === "opening") fail("Start the round by discarding a card.");
      fail("You can't do that right now.");
    }
  }
  function removeFromHand(s, pid, ids) {
    const hand = s.hands[pid];
    if (new Set(ids).size !== ids.length) fail("You picked the same card twice.");
    for (const id of ids) { const i = hand.indexOf(id); if (i < 0) fail("That card isn't in your hand."); hand.splice(i, 1); }
  }
  // Top card of the face-down pile; reshuffles the discards (except the top one) when it runs out
  function takeTop(s, now) {
    if (!s.deck.length) {
      if (s.discard.length <= 1) fail("There are no cards left to draw.");
      const top = s.discard.pop();
      s.deck = shuffle(s.discard); s.discard = [top];
      log(s, now, "The draw pile ran out, so the discards were shuffled into a new pile.");
    }
    return s.deck.pop();
  }

  /* ---------- Lobby actions ---------- */
  function newTable() {
    return { v: 1, seq: 0, phase: "lobby", players: [], round: 0, dealer: 0, hands: {}, deck: [], discard: [], melds: [],
      down: {}, takes: {}, turn: null, takeCalls: [], scores: {}, lastRound: null, log: [], nextMeldId: 1,
      handoffs: {},     // handoffs: seats whose player has invited someone to take over { pid: time }
      turnSeconds: TURN_SECONDS,  // current turn timer for this table (changed in Settings)
      timerVote: null,            // open vote to change the timer mid-game (see below)
      endVote: null,              // open vote to end a stuck round { by, yes, no, ends } (see "Ending a stuck round")
      seatVote: null,             // open vote about a player who keeps missing turns { target, ends, votes, ai }
      missed: {},                 // timed-out turns in a row, per player
      stats: {} };                // per-player game stats for the end-of-game awards (see "Game stats")          // open vote to change the timer mid-game { secs, by, yes: {pid:true}, no: {pid:true}, ends }
  }
  // `device` is a random id for the phone that holds this seat (used when a seat is handed off)
  // `bot` = a test player added with "Add a test player on this phone" (never saved to player history)
  function join(s, pid, name, now, device, bot) {
    name = String(name || "").trim().slice(0, 20);
    if (!name) fail("Type your name first.");
    const i = seatOf(s, pid);
    if (i >= 0) { s.players[i].name = name; return s; }
    if (s.phase !== "lobby") fail("A game is already going. Wait for it to finish.");
    if (s.players.length >= MAX_PLAYERS) fail("The table is full (" + MAX_PLAYERS + " players).");
    s.players.push(bot ? { pid, name, device: device || null, bot: true } : { pid, name, device: device || null });
    log(s, now, name + " sat down.");
    return s;
  }
  function leave(s, pid, now) {
    if (s.phase !== "lobby") fail("You can only leave the table between games.");
    const i = seatOf(s, pid); if (i < 0) return s;
    log(s, now, s.players[i].name + " left the table.");
    s.players.splice(i, 1);
    return s;
  }
  function startGame(s, now) {
    if (s.phase !== "lobby") fail("A game is already going.");
    if (s.players.length < MIN_PLAYERS) fail("You need at least " + MIN_PLAYERS + " players.");
    s.scores = {}; s.players.forEach(p => { s.scores[p.pid] = []; });
    s.round = 1; s.dealer = 0; s.log = [];
    s.stats = {}; s.players.forEach(p => { s.stats[p.pid] = newStats(); });
    s.devUsed = false; s.missed = {}; s.seatVote = null;
    s.gameStarted = now;
    log(s, now, "New game started.");
    return deal(s, now);
  }

  /* ---------- Dealing: 11 each, dealer takes a 12th and opens with a discard ---------- */
  function deal(s, now) {
    const deck = shuffle(Array.from({ length: 108 }, (_, i) => i));
    s.hands = {}; s.down = {}; s.takes = {};
    s.players.forEach(p => { s.hands[p.pid] = deck.splice(0, 11); s.down[p.pid] = false; s.takes[p.pid] = 0; gotCards(s, p.pid, s.hands[p.pid]); });
    const dealerPid = s.players[s.dealer].pid;
    s.hands[dealerPid].push(deck.pop()); gotCards(s, dealerPid, s.hands[dealerPid].slice(-1));
    s.deck = deck; s.discard = []; s.melds = []; s.takeCalls = []; s.lastRound = null; s.fresh = {}; s.idle = 0; s.endVote = null;
    s.deals = (s.deals || 0) + 1;      // every phone plays the shuffle sound when this goes up
    s.phase = "playing";
    s.turn = { seat: s.dealer, stage: "opening", picked: null, drawn: null, discarder: null, started: now, deadline: now + turnLength(s) * 1000 };
    const req = ROUNDS[s.round - 1];
    log(s, now, "Round " + s.round + " dealt by " + nameOf(s, dealerPid) + ". Goal: " + goalText(req) + ".");
    return s;
  }
  function goalText(req) {
    const parts = [];
    if (req.sets) parts.push(req.sets + (req.sets > 1 ? " sets" : " set"));
    if (req.runs) parts.push(req.runs + (req.runs > 1 ? " runs" : " run"));
    return parts.join(" + ");
  }

  /* ---------- Drawing (and settling any TAKE calls) ---------- */
  // Drawing from the face-down pile while someone has called TAKE means "Yes, you can take it":
  // the first caller gets the discard plus a card from the pile, then you draw from the pile.
  function drawDeck(s, pid, now) {
    requireTurn(s, pid, ["draw"]);
    if (s.takeCalls.length && s.discard.length) {
      const taker = s.takeCalls[0];
      const taken = s.discard.pop();
      s.hands[taker].push(taken, takeTop(s, now));
      gotCards(s, taker, s.hands[taker].slice(-2)); markFresh(s, taker, s.hands[taker].slice(-2)); discardTaken(s);
      s.takes[taker] = (s.takes[taker] || 0) + 1;
      log(s, now, nameOf(s, taker) + " took the " + label(taken) + " plus a card from the pile.");
    }
    s.takeCalls = [];
    const c = takeTop(s, now);
    s.hands[pid].push(c); gotCards(s, pid, [c]); markFresh(s, pid, [c]);
    s.turn.stage = "play"; s.turn.drawn = c;
    log(s, now, nameOf(s, pid) + " drew from the pile.");
    return s;
  }
  // Taking the discard as your normal draw ("No, I want it")
  function drawDiscard(s, pid, now) {
    requireTurn(s, pid, ["draw"]);
    if (!s.discard.length) fail("The discard pile is empty.");
    const c = s.discard.pop();
    s.hands[pid].push(c); gotCards(s, pid, [c]); markFresh(s, pid, [c]); discardTaken(s);
    if (s.takeCalls.length) log(s, now, nameOf(s, pid) + " kept the " + label(c) + " instead of letting " + nameOf(s, s.takeCalls[0]) + " take it.");
    else log(s, now, nameOf(s, pid) + " picked up the " + label(c) + ".");
    s.takeCalls = [];
    s.turn.stage = "play"; s.turn.picked = c;
    return s;
  }
  // Calling TAKE on the top discard, out of turn
  function canTake(s, pid) {
    if (s.phase !== "playing" || !s.turn || s.turn.stage !== "draw" || !s.discard.length) return false;
    if (seatOf(s, pid) < 0 || pid === current(s) || pid === s.turn.discarder) return false;
    if (s.down[pid]) return false;
    if ((s.takes[pid] || 0) >= MAX_TAKES_PER_ROUND) return false;
    return !s.takeCalls.includes(pid);
  }
  function callTake(s, pid, now) {
    if (!canTake(s, pid)) {
      if (s.down[pid]) fail("You can't TAKE after you've gone down.");
      if ((s.takes[pid] || 0) >= MAX_TAKES_PER_ROUND) fail("You've used all " + MAX_TAKES_PER_ROUND + " TAKEs this round.");
      fail("Too late to TAKE that card.");
    }
    s.takeCalls.push(pid);
    log(s, now, nameOf(s, pid) + " called TAKE on the " + label(s.discard[s.discard.length - 1]) + ".");
    return s;
  }

  /* ---------- Extra time (Max's rule, 2026-11-29) ----------
     Going down:        +30 s on your clock, or back up to 60 s if you had under 10 s left.
     Playing onto a meld (or swapping a joker) with under 10 s left: back up to 15 s. */
  const DOWN_BONUS_SECONDS = 30, DOWN_RESET_SECONDS = 60, MELD_RESET_SECONDS = 15, LOW_TIME_SECONDS = 10;
  function bonusTime(s, now, kind) {
    if (!s.turn || !s.turn.deadline) return;
    const left = s.turn.deadline - now;
    if (kind === "down") s.turn.deadline = left < LOW_TIME_SECONDS * 1000 ? now + DOWN_RESET_SECONDS * 1000 : s.turn.deadline + DOWN_BONUS_SECONDS * 1000;
    else if (left < LOW_TIME_SECONDS * 1000) s.turn.deadline = now + MELD_RESET_SECONDS * 1000;
  }

  /* ---------- Undo (Max's request, 2026-11-29) ----------
     Before your discard you can take back what you just laid down: going down, a card played onto a
     meld, or a joker swap, one step at a time. Each play saves a snapshot in s.turn.undo; the discard
     starts a new turn object, so the snapshots go away. Extra time a play earned is taken back too
     (you always keep at least UNDO_MIN_SECONDS). */
  const UNDO_KEEP = 20, UNDO_MIN_SECONDS = 5;
  function saveUndo(s, pid) {
    s.turn.undo = (s.turn.undo || []).concat([{ melds: JSON.parse(JSON.stringify(s.melds)), hand: s.hands[pid].slice(), down: !!s.down[pid], nextMeldId: s.nextMeldId, deadline: s.turn.deadline }]).slice(-UNDO_KEEP);
  }
  function canUndo(s, pid) { return s.phase === "playing" && current(s) === pid && s.turn.stage === "play" && !!(s.turn.undo && s.turn.undo.length); }
  function undoPlay(s, pid, now) {
    requireTurn(s, pid, ["play"]);
    if (!canUndo(s, pid)) fail("There's nothing to undo.");
    const u = s.turn.undo.pop();
    s.melds = (u.melds || []).map(m => Object.assign(m, { cards: m.cards || [] }));   // Firebase drops empty lists
    s.hands[pid] = u.hand || []; s.down[pid] = !!u.down; s.nextMeldId = u.nextMeldId || s.nextMeldId;
    s.turn.deadline = Math.max(u.deadline || s.turn.deadline, now + UNDO_MIN_SECONDS * 1000);
    log(s, now, nameOf(s, pid) + " took back their last play.");
    return s;
  }

  /* ---------- Going down, playing onto melds, swapping jokers ---------- */
  function goDown(s, pid, groups, now) {
    requireTurn(s, pid, ["play"]);
    if (s.down[pid]) fail("You've already gone down this round.");
    saveUndo(s, pid);
    const req = ROUNDS[s.round - 1];
    const sets = groups.filter(g => g.type === "set").length, runs = groups.filter(g => g.type === "run").length;
    if (sets !== req.sets || runs !== req.runs) fail("This round you need exactly " + goalText(req) + ".");
    const all = groups.flatMap(g => g.cards);
    const newMelds = groups.map(g => {
      if (g.type === "set") { if (!validSet(g.cards)) fail("One of your sets isn't valid. A set is 3+ cards of the same rank."); return { type: "set", cards: g.cards.slice() }; }
      const r = arrangeRun(g.cards);
      if (!r) fail("One of your runs isn't valid. A run is 4+ cards in a row of one suit.");
      return { type: "run", cards: r.cards, low: r.low };
    });
    removeFromHand(s, pid, all);
    newMelds.forEach(m => { m.id = s.nextMeldId++; m.owner = pid; s.melds.push(m); });
    s.down[pid] = true;
    bonusTime(s, now, "down");
    log(s, now, nameOf(s, pid) + " went down.");
    return checkOut(s, pid, now);
  }
  function addToMeld(s, pid, meldId, ids, now, end) {
    requireTurn(s, pid, ["play"]);
    if (!s.down[pid]) fail("Go down before you play onto melds.");
    const mi = s.melds.findIndex(m => m.id === meldId);
    if (mi < 0) fail("That meld isn't on the table.");
    const next = tryAddToMeld(s.melds[mi], ids, end);
    if (!next) fail("Those cards don't fit that meld.");
    saveUndo(s, pid);
    removeFromHand(s, pid, ids);
    s.melds[mi] = next;
    bonusTime(s, now, "meld");
    log(s, now, nameOf(s, pid) + " played " + ids.map(label).join(" ") + " onto " + nameOf(s, next.owner) + "'s meld.");
    return checkOut(s, pid, now);
  }
  // Swap a real card for a joker, then the joker must go straight onto another meld
  // Max's rule (2026-11-29): the joker may go back onto the SAME meld too (e.g. swap your 3♥ for the
  // joker in A♥ 2♥ 🃏 4♥, then put the joker on the end as the 5♥). It still can never stay in your hand.
  // `end` ("high"/"low") picks which end of a run the joker goes on when both would work.
  function swapJoker(s, pid, meldId, cardId, targetId, now, end) {
    requireTurn(s, pid, ["play"]);
    if (!s.down[pid]) fail("Go down before you swap a joker.");
    const mi = s.melds.findIndex(m => m.id === meldId), ti = s.melds.findIndex(m => m.id === targetId);
    if (mi < 0 || ti < 0) fail("That meld isn't on the table.");
    const slot = jokerSlotFor(s.melds[mi], cardId);
    if (slot < 0) fail(s.melds[mi].type === "set" ? "Jokers in a set can't be swapped out. Only jokers in runs can." : "That card can't replace a joker in that meld.");
    if (!s.hands[pid].includes(cardId)) fail("That card isn't in your hand.");
    const jokerId = s.melds[mi].cards[slot];
    const from = Object.assign({}, s.melds[mi], { cards: s.melds[mi].cards.slice() });
    from.cards[slot] = cardId;
    const same = mi === ti;
    const target = tryAddToMeld(same ? from : s.melds[ti], [jokerId], end);
    if (!target) fail(same ? "The joker doesn't fit back on that meld." : "The joker doesn't fit on that meld.");
    saveUndo(s, pid);
    removeFromHand(s, pid, [cardId]);
    if (same) s.melds[mi] = target; else { s.melds[mi] = from; s.melds[ti] = target; }
    bonusTime(s, now, "meld");
    log(s, now, nameOf(s, pid) + " swapped the " + label(cardId) + " for a joker and " + (same ? "put it back on the same meld." : "moved it to another meld."));
    return checkOut(s, pid, now);
  }

  /* ---------- Discarding and passing the turn left ---------- */
  function discard(s, pid, cardId, now) {
    requireTurn(s, pid, ["opening", "play"]);
    const hand = s.hands[pid];
    if (!hand.includes(cardId)) fail("That card isn't in your hand.");
    // Max (2026-11-29): you may discard the card you just picked up from the discard pile, any time
    removeFromHand(s, pid, [cardId]);
    s.discard.push(cardId);
    s.idle = 0;                          // a real move; timeout() puts its own count back afterwards
    if (s.missed) delete s.missed[pid];
    if (s.seatVote && s.seatVote.target === pid) { s.seatVote = null; log(s, now, nameOf(s, pid) + " is back, so the vote is off."); }
    if (s.fresh) delete s.fresh[pid];   // your turn is over, so your new cards are no longer new
    turnDone(s, pid, now);
    log(s, now, nameOf(s, pid) + " discarded the " + label(cardId) + ".");
    if (!hand.length) return endRound(s, pid, now);
    const seat = (s.turn.seat + 1) % s.players.length;
    s.turn = { seat, stage: "draw", picked: null, drawn: null, discarder: pid, started: now, deadline: now + turnLength(s) * 1000 };
    s.takeCalls = [];
    return s;
  }
  function checkOut(s, pid, now) { if (s.hands[pid].length) return s; turnDone(s, pid, now); return endRound(s, pid, now); }

  /* ---------- Game stats (for the end-of-game awards and player history) ----------
     turns / turnMs: how many turns you finished and how long they took in total (fastest/slowest = average)
     timeouts: turns where the clock ran out   discardsTaken: your discards someone else picked up (draw or TAKE)
     jokers: jokers that landed in your hand, dealt or drawn, across the whole game */
  function newStats() { return { turns: 0, turnMs: 0, timeouts: 0, discardsTaken: 0, jokers: 0 }; }
  function statsFor(s, pid) { s.stats = s.stats || {}; return (s.stats[pid] = Object.assign(newStats(), s.stats[pid] || {})); }
  function gotCards(s, pid, ids) { if (s.stats) statsFor(s, pid).jokers += ids.filter(isJoker).length; }
  // New-card highlight: remember the cards a player just drew, picked up or TAKE'd.
  // They stay marked "NEW" in that player's hand until the player's own next discard.
  function markFresh(s, pid, ids) { s.fresh = s.fresh || {}; s.fresh[pid] = (s.fresh[pid] || []).concat(ids); }
  function freshFor(s, pid) { return ((s.fresh || {})[pid] || []).filter(id => (s.hands[pid] || []).includes(id)); }
  function discardTaken(s) { if (s.stats && s.turn && s.turn.discarder) statsFor(s, s.turn.discarder).discardsTaken++; }
  function turnDone(s, pid, now) {
    if (!s.stats || !s.turn || s.turn.statsDone || !s.turn.started) return;
    const st = statsFor(s, pid);
    st.turns++; st.turnMs += Math.max(0, Math.min(now, s.turn.deadline) - s.turn.started);
    if (now >= s.turn.deadline) st.timeouts++;
    s.turn.statsDone = true;
  }

  /* ---------- Hidden test tools (Max's request) ----------
     Only a player whose name starts with "test" sees these in Settings: jump to any round, and change
     anyone's points for any finished round. A game where they're used is marked `devUsed` and is never
     saved to player history. */
  function isTestName(name) { return /^\W*test(\b|\d|$)/i.test(String(name || "")); }
  function isTestPlayer(s, pid) { const p = s.players[seatOf(s, pid)]; return !!p && isTestName(p.origName || p.name); }
  function devSkipToRound(s, pid, round, now) {
    if (!isTestPlayer(s, pid)) fail("Only test players can do that.");
    if (s.phase !== "playing" && s.phase !== "roundOver" && s.phase !== "paused") fail("Start a game first.");
    round = Math.max(1, Math.min(ROUNDS.length, Math.floor(round)));
    // keep scores for the rounds before it (missing ones count as 0), drop the rest
    s.players.forEach(p => { const sc = (s.scores[p.pid] || []).slice(0, round - 1); while (sc.length < round - 1) sc.push(0); s.scores[p.pid] = sc; });
    s.round = round; s.devUsed = true; s.timerVote = null;
    log(s, now, nameOf(s, pid) + " (test tools) skipped to round " + round + ".");
    return deal(s, now);
  }
  function devSetPoints(s, pid, target, roundIdx, pts, now) {
    if (!isTestPlayer(s, pid)) fail("Only test players can do that.");
    if (seatOf(s, target) < 0) fail("That player isn't at the table.");
    pts = Math.max(0, Math.min(9999, Math.round(Number(pts) || 0)));
    const sc = (s.scores[target] || []).slice();
    while (sc.length <= roundIdx) sc.push(0);
    sc[roundIdx] = pts; s.scores[target] = sc; s.devUsed = true;
    log(s, now, nameOf(s, pid) + " (test tools) set " + nameOf(s, target) + "'s round " + (roundIdx + 1) + " points to " + pts + ".");
    return s;
  }

  /* ---------- Test bots (Max's testing helper) ----------
     A player named "test bot" ("Test Bot", "testbot 2" ...) plays by itself: BOT_TURN_SECONDS into
     its turn it draws from the pile or the discard (at random) and discards a random card. It never
     goes down or calls TAKE, and like every "test" name it's left out of player history. */
  function isBot(s, pid) { const p = s.players[seatOf(s, pid)]; return !!p && /^\W*test\s*bot/i.test(p.origName || p.name); }
  function botMove(s, now) {
    if (s.phase !== "playing" || !s.turn) fail("not a bot turn");
    const pid = current(s);
    if (!isBot(s, pid) || now < (s.turn.started || 0) + BOT_TURN_SECONDS * 1000) fail("not yet");
    if (s.turn.stage === "draw") { if (s.discard.length && Math.random() < 0.5) drawDiscard(s, pid, now); else drawDeck(s, pid, now); }
    const hand = s.hands[pid];
    const options = hand.filter(id => id !== s.turn.picked);
    const pick = (options.length ? options : hand)[Math.floor(Math.random() * (options.length || hand.length))];
    const idle = s.idle || 0;
    discard(s, pid, pick, now);
    if (s.phase === "playing") s.idle = idle;          // bots don't count as someone playing
    return s;
  }


  /* ---------- Computer players (bots that play like a person) ----------
     A seat with `ai: { speed, smarts }` is played by the computer.
       speed  "slow" | "medium" | "fast": how long it "thinks" each turn (AI_SPEED_SECONDS, ± a bit)
       smarts "dumb" | "medium" | "smart": how good its choices are
     It draws partway into its think time and finishes the turn at the end, so everyone can follow
     along, and it waits AI_TAKE_DELAY seconds before calling TAKE so people get the first chance. */
  const AI_SPEED_SECONDS = { slow: 60, medium: 30, fast: 15 };   // Max: 60 / 30 / 15 second turns
  const AI_TAKE_DELAY = [3, 6];          // seconds into a turn before a bot may call TAKE (random in this range)
  function aiOf(s, pid) { const p = s.players[seatOf(s, pid)]; return p && p.ai ? p.ai : null; }
  // A steady "random" number per turn, so every phone agrees on the bot's timing
  function turnRand(s, salt) { const x = Math.sin(((s.turn ? s.turn.started : 0) % 1e7) * 0.0137 + (s.turn ? s.turn.seat : 0) * 77.1 + salt * 49.297) * 23328.1; return x - Math.floor(x); }
  function aiThinkMs(s, ai) {
    const base = AI_SPEED_SECONDS[ai.speed] || 30;
    const ms = Math.round(base * (0.75 + 0.5 * turnRand(s, 1)) * 1000);
    return s.turn ? Math.min(ms, Math.max(2000, s.turn.deadline - s.turn.started - 4000)) : ms;   // always finish before the clock runs out
  }

  // Try an action; if it breaks a rule, put the state back exactly as it was
  function attempt(s, f) {
    const backup = JSON.stringify(s);
    try { f(); return true; }
    catch (e) { Object.keys(s).forEach(k => delete s[k]); Object.assign(s, JSON.parse(backup)); return false; }
  }

  // How much a card is worth keeping: jokers most, then cards that pair up or sit near same-suit cards
  // `req` (this round's goal) weights pairs for set rounds and same-suit neighbours for run rounds
  function keepScore(hand, id, req) {
    if (isJoker(id)) return 100;
    const c = card(id); let sc = 0;
    const setW = !req || req.sets ? 1 : 0.15, runW = !req || req.runs ? 1 : 0.15;
    hand.forEach(o => {
      if (o === id || isJoker(o)) return;
      const d = card(o);
      if (d.rank === c.rank) sc += 3 * setW;
      if (d.suit === c.suit) {
        const gap = Math.min(...runValues(id).flatMap(a => runValues(o).map(b => Math.abs(a - b))));
        if (gap === 1) sc += 3 * runW; else if (gap === 2) sc += 2 * runW; else if (gap === 3) sc += 0.5 * runW;
      }
    });
    return sc;
  }

  // Find the round's required melds in a hand. Returns [{type, cards}] or null.
  // Prefers using fewer jokers and more cards.
  function findMelds(hand, req) {
    const nat = hand.filter(id => !isJoker(id)), jokers = hand.filter(isJoker);
    const cands = [];   // { type, nat: [ids], j: jokers needed }
    // Sets: by rank. All of a rank, and (when there are 3+) the first three / the rest, so two sets can share a rank
    const byRank = {};
    nat.forEach(id => { (byRank[card(id).rank] = byRank[card(id).rank] || []).push(id); });
    Object.values(byRank).forEach(ids => {
      const add = g => { if (g.length) cands.push({ type: "set", nat: g, j: Math.max(0, 3 - g.length) }); };
      add(ids);
      if (ids.length > 3) { add(ids.slice(0, 3)); add(ids.slice(3)); }
    });
    // Runs: by suit, every window of 4–8 spots (ace low or high), jokers fill the gaps
    ["S", "H", "D", "C"].forEach(suit => {
      const at = {};   // value -> card ids (two decks, so up to two of each)
      nat.forEach(id => { const c = card(id); if (c.suit !== suit) return; runValues(id).forEach(v => { (at[v] = at[v] || []).push(id); }); });
      // copy 0 uses the first card of each value, copy 1 the second where there is one (so two runs can share a suit)
      for (let copy = 0; copy < 2; copy++) for (let low = 1; low <= 11; low++) for (let len = 4; len <= 8 && low + len - 1 <= 14; len++) {
        const ids = []; let miss = 0, used = new Set();
        for (let v = low; v < low + len; v++) {
          const list = (at[v] || []).filter(id => !used.has(id)), id = list[Math.min(copy, list.length - 1)];
          if (id != null) { ids.push(id); used.add(id); } else miss++;
        }
        if (ids.length && miss <= jokers.length) cands.push({ type: "run", nat: ids, j: miss });
      }
    });
    let best = null;
    const need = { set: req.sets, run: req.runs };
    (function pick(start, chosen, usedIds, jUsed, left) {
      if (!left.set && !left.run) {
        const score = chosen.reduce((a, c) => a + c.nat.length, 0) - jUsed * 2;
        if (!best || score > best.score) best = { score, chosen: chosen.slice(), jUsed };
        return;
      }
      for (let i = start; i < cands.length; i++) {
        const c = cands[i];
        if (!left[c.type] || jUsed + c.j > jokers.length || c.nat.some(id => usedIds.has(id))) continue;
        c.nat.forEach(id => usedIds.add(id)); chosen.push(c); left[c.type]--;
        pick(i + 1, chosen, usedIds, jUsed + c.j, left);
        left[c.type]++; chosen.pop(); c.nat.forEach(id => usedIds.delete(id));
      }
    })(0, [], new Set(), 0, Object.assign({}, need));
    if (!best) return null;
    const jq = jokers.slice();
    const groups = best.chosen.map(c => ({ type: c.type, cards: c.nat.concat(jq.splice(0, c.j)) }));
    return groups.every(g => g.type === "set" ? validSet(g.cards) : !!arrangeRun(g.cards)) ? groups : null;
  }

  // Should this bot take the top discard on its turn?
  function aiWantsDiscard(s, pid, ai) {
    const top = s.discard[s.discard.length - 1]; if (top == null) return false;
    const hand = s.hands[pid];
    if (s.down[pid]) return !isJoker(top) && s.melds.some(m => !!tryAddToMeld(m, [top]));   // after going down, only if it plays straight away
    if (ai.smarts === "dumb") return turnRand(s, 2) < 0.3;
    if (isJoker(top)) return true;
    const req = ROUNDS[s.round - 1], sc = keepScore(hand.concat(top), top, req);
    // smart: grab it when it finishes the round's melds, otherwise only when it clearly helps
    if (ai.smarts === "smart") return (!findMelds(hand, req) && !!findMelds(hand.concat(top), req)) || sc >= 5;
    return sc >= 5;
  }
  // Should this bot call TAKE on the top discard (out of turn)?
  function aiWantsTake(s, pid, ai) {
    if (!canTake(s, pid)) return false;
    const top = s.discard[s.discard.length - 1];
    if (ai.smarts === "dumb") return turnRand(s, 3 + seatOf(s, pid)) < 0.08;
    // (tested: holding back on TAKEs made the Smarter bot lose to Medium, so both use the same bar)
    if (s.hands[pid].length > 14) return false;   // don't load up on extra cards
    return isJoker(top) || keepScore(s.hands[pid].concat(top), top, ROUNDS[s.round - 1]) >= 6;
  }
  // Which card to throw away
  function aiDiscardPick(s, pid, ai) {
    const hand = s.hands[pid];
    let options = hand.filter(id => id !== s.turn.picked);
    if (!options.length) options = hand.slice();
    const noJ = options.filter(id => !isJoker(id)); if (noJ.length) options = noJ;
    if (ai.smarts === "dumb") return options[Math.floor(turnRand(s, 4) * options.length)];
    const value = id => keepScore(hand, id, ai.smarts === "medium" && turnRand(s, 6) < 0.5 ? null : ROUNDS[s.round - 1]) - points(id) / 10
      + (s.down[pid] && s.melds.some(m => !!tryAddToMeld(m, [id])) ? 50 : 0);   // keep cards that can still be played
    const ranked = options.slice().sort((a, b) => value(a) - value(b));
    // medium sometimes throws its 2nd or 3rd worst card instead of the worst (it's not perfect)
    if (ai.smarts === "medium" && turnRand(s, 7) < 0.35) return ranked[Math.min(ranked.length - 1, 1 + Math.floor(turnRand(s, 8) * 2))];
    return ranked[0];
  }
  // After going down: play cards onto melds (and, if smart, swap out jokers and use them)
  // (A Dumber bot plays just one card a turn, but it must play: otherwise, once down, drawing one and
  // discarding one each turn means it could never go out.)
  function aiPlayOff(s, pid, ai, now) {
    const most = ai.smarts === "dumb" ? 1 : 30;
    for (let guard = 0; guard < most && s.phase === "playing" && s.hands[pid].length; guard++) {
      const hand = s.hands[pid];
      let done = false;
      // real cards first, then jokers (once you're down a joker is just 50 points waiting to be counted against you)
      const order = hand.filter(id => !isJoker(id)).concat(hand.filter(isJoker));
      for (const id of order) {
        for (const m of s.melds) if (tryAddToMeld(m, [id]) && attempt(s, () => addToMeld(s, pid, m.id, [id], now))) { done = true; break; }
        if (done) break;
      }
      if (!done && ai.smarts === "smart") {
        outer: for (const m of s.melds) for (const id of hand) {
          if (jokerSlotFor(m, id) < 0) continue;
          for (const t of s.melds) if (attempt(s, () => swapJoker(s, pid, m.id, id, t.id, now))) { done = true; break outer; }
        }
      }
      if (!done) break;
    }
  }
  // One step of a computer player's own turn (called often; does nothing until it's time)
  function aiStep(s, now) {
    if (s.phase !== "playing" || !s.turn) fail("not a bot turn");
    const pid = current(s), ai = aiOf(s, pid);
    if (!ai) fail("not a bot turn");
    const think = aiThinkMs(s, ai), elapsed = now - (s.turn.started || now);
    if (s.turn.stage === "draw") {
      if (elapsed < aiDrawDelay(s, think)) fail("not yet");
      if (aiWantsDiscard(s, pid, ai) && attempt(s, () => drawDiscard(s, pid, now))) return s;
      drawDeck(s, pid, now); return s;
    }
    if (elapsed < think) fail("not yet");
    if (s.turn.stage === "play") {
      if (!s.down[pid]) {
        const groups = findMelds(s.hands[pid], ROUNDS[s.round - 1]);
        if (groups) attempt(s, () => goDown(s, pid, groups, now));
        if (s.phase !== "playing") return s;
      }
      if (s.down[pid]) aiPlayOff(s, pid, ai, now);
      if (s.phase !== "playing") return s;
    }
    // a bot's move isn't a person playing, so it doesn't reset the auto-pause count (same as test bots)
    const idle = s.idle || 0;
    discard(s, pid, aiDiscardPick(s, pid, ai), now);
    if (s.phase === "playing") s.idle = idle;
    return s;
  }
  // When a bot draws on its own turn: partway into its think time, but never before the TAKE window
  // (AI_TAKE_DELAY) is over, so other players and bots get to call TAKE on the discard first
  function aiDrawDelay(s, think) { return Math.max(think * 0.4, (AI_TAKE_DELAY[1] + 1.5) * 1000); }
  // When bots may call TAKE this turn (null if no bot can)
  function aiTakeDue(s) {
    if (s.phase !== "playing" || !s.turn || s.turn.stage !== "draw") return null;
    if (!s.players.some(p => p.ai && canTake(s, p.pid))) return null;
    return s.turn.started + (AI_TAKE_DELAY[0] + (AI_TAKE_DELAY[1] - AI_TAKE_DELAY[0]) * turnRand(s, 5)) * 1000;
  }
  // Any computer player that wants the top discard calls TAKE, a few seconds into someone else's turn
  function aiTakes(s, now) {
    if (s.phase !== "playing" || !s.turn || s.turn.stage !== "draw") fail("nothing to do");
    const wait = (AI_TAKE_DELAY[0] + (AI_TAKE_DELAY[1] - AI_TAKE_DELAY[0]) * turnRand(s, 5)) * 1000;
    if (now - (s.turn.started || now) < wait) fail("not yet");
    const callers = s.players.filter(p => p.ai && aiWantsTake(s, p.pid, p.ai));
    if (!callers.length) fail("nothing to do");
    callers.forEach(p => callTake(s, p.pid, now));
    return s;
  }
  // When a bot's turn or TAKE is due (for the screen's clock), or null if nothing to do
  function aiDue(s) {
    if (s.phase !== "playing" || !s.turn) return null;
    const ai = aiOf(s, current(s));
    if (ai) { const t = aiThinkMs(s, ai); return s.turn.started + (s.turn.stage === "draw" ? aiDrawDelay(s, t) : t); }
    if (s.turn.stage === "draw" && s.players.some(p => p.ai && canTake(s, p.pid))) return s.turn.started + (AI_TAKE_DELAY[0] + (AI_TAKE_DELAY[1] - AI_TAKE_DELAY[0]) * turnRand(s, 5)) * 1000;
    return null;
  }


  /* ---------- Bots in the lobby (Max's request) ----------
     Anyone can fill an empty seat with a computer player before the game starts. */
  const AI_SMARTS_LABEL = { dumb: "Dumber", medium: "Medium", smart: "Smarter" };
  const BOT_NAMES = ["Dexter", "Appa", "Momo", "Cassius", "Cleo", "Lady", "Boris", "Rodger"];   // bot names (Max's list)
  const AI_SPEED_LABEL = { slow: "Slow", medium: "Medium", fast: "Fast" };
  function addBot(s, ai, now) {
    if (s.phase !== "lobby") fail("Bots can only sit down before the game starts.");
    if (s.players.length >= MAX_PLAYERS) fail("The table is full (" + MAX_PLAYERS + " players).");
    ai = { speed: AI_SPEED_SECONDS[ai && ai.speed] ? ai.speed : "medium", smarts: AI_SMARTS_LABEL[ai && ai.smarts] ? ai.smarts : "medium" };
    // Max's list: each bot gets a random name nobody at the table is using
    const free = BOT_NAMES.filter(n => !s.players.some(p => p.name === "🤖 " + n));
    const name = "🤖 " + (free.length ? free[Math.floor(Math.random() * free.length)] : "Bot " + (s.players.length + 1));
    const pid = "bot" + now.toString(36) + s.players.length;
    s.players.push({ pid, name, device: null, bot: true, ai });
    log(s, now, name + " (" + AI_SPEED_LABEL[ai.speed] + ", " + AI_SMARTS_LABEL[ai.smarts] + ") sat down.");
    return s;
  }

  /* ---------- A player who keeps missing turns (Max's request) ----------
     After SEAT_VOTE_MISSES timed-out turns in a row, everyone else gets a SEAT_VOTE_SECONDS vote:
       boot    — their cards are shuffled into the draw pile and the game goes on without them
       replace — post an invite so someone else can take over their hand (the usual hand-off)
       bot     — a computer player takes over the seat (they can tap "That's me" to take it back)
     The first choice with a majority of the other players wins. No decision = carry on as normal,
     and the vote comes back after another SEAT_VOTE_MISSES misses. */
  const SEAT_VOTE_MISSES = 3, SEAT_VOTE_SECONDS = 60;
  function seatVoters(s, target) { return s.players.filter(p => p.pid !== target && !p.ai); }
  function seatVotesNeeded(s, target) { return Math.floor(seatVoters(s, target).length / 2) + 1; }
  function noteMiss(s, pid, now) {
    s.missed = s.missed || {};
    s.missed[pid] = (s.missed[pid] || 0) + 1;
    const p = s.players[seatOf(s, pid)];
    if (s.phase === "playing" && p && !p.ai && !s.seatVote && s.missed[pid] % SEAT_VOTE_MISSES === 0 && seatVoters(s, pid).length) {
      s.seatVote = { target: pid, ends: now + SEAT_VOTE_SECONDS * 1000, votes: {} };
      log(s, now, nameOf(s, pid) + " has missed " + s.missed[pid] + " turns in a row. Vote on what to do.");
    }
  }
  // choice: "boot" | "replace" | "bot"; ai: { speed, smarts } (used if bot wins)
  function voteSeat(s, pid, choice, ai, now) {
    const v = s.seatVote;
    if (!v) fail("There's no vote right now.");
    if (pid === v.target) fail("Everyone else decides this one.");
    if (!seatVoters(s, v.target).some(p => p.pid === pid)) fail("Only players at the table can vote.");
    if (!["boot", "replace", "bot"].includes(choice)) fail("Pick boot, replace or bot.");
    v.votes = v.votes || {};
    v.votes[pid] = choice;
    if (choice === "bot" && !v.ai) v.ai = { speed: (ai && ai.speed) || "medium", smarts: (ai && ai.smarts) || "medium" };
    return settleSeatVote(s, now);
  }
  function seatVoteCount(s, choice) { const v = s.seatVote; return v ? Object.keys(v.votes || {}).filter(pid => v.votes[pid] === choice && seatOf(s, pid) >= 0).length : 0; }
  function settleSeatVote(s, now) {
    const v = s.seatVote; if (!v) return s;
    if (seatOf(s, v.target) < 0) { s.seatVote = null; return s; }
    const need = seatVotesNeeded(s, v.target);
    const win = ["boot", "replace", "bot"].find(c => seatVoteCount(s, c) >= need);
    if (win) { s.seatVote = null; return applySeatChoice(s, v.target, win, v.ai, now); }
    if (now >= v.ends) { s.seatVote = null; log(s, now, "No decision about " + nameOf(s, v.target) + ", so the game carries on."); }
    return s;
  }
  function applySeatChoice(s, pid, choice, ai, now) {
    const name = nameOf(s, pid);
    if (choice === "replace") { log(s, now, "The table voted to find a replacement for " + name + "."); return inviteHandoff(s, pid, now); }
    if (choice === "bot") {
      const p = s.players[seatOf(s, pid)];
      p.ai = { speed: (ai && ai.speed) || "medium", smarts: (ai && ai.smarts) || "medium" };
      p.botted = true;                       // this game won't go into their player history
      if (!p.origName) p.origName = p.name;
      p.name = "🤖 " + p.origName;
      if (s.missed) delete s.missed[pid];
      log(s, now, "A bot (" + AI_SPEED_LABEL[p.ai.speed] + ", " + AI_SMARTS_LABEL[p.ai.smarts] + ") took over for " + p.origName + ". They can tap \"That's me\" to come back.");
      return s;
    }
    return bootPlayer(s, pid, now);
  }
  // Take a player out of the game: their cards go back into the draw pile, seats after them shift down
  function bootPlayer(s, pid, now) {
    const i = seatOf(s, pid); if (i < 0) return s;
    const name = nameOf(s, pid);
    s.deck = shuffle(s.deck.concat(s.hands[pid] || []));
    delete s.hands[pid]; delete s.scores[pid]; delete s.down[pid]; delete s.takes[pid];
    if (s.missed) delete s.missed[pid]; if (s.handoffs) delete s.handoffs[pid]; if (s.stats) delete s.stats[pid];
    s.takeCalls = (s.takeCalls || []).filter(x => x !== pid);
    const wasTurn = s.turn && s.turn.seat === i;
    s.players.splice(i, 1);
    // if it was their turn, the next player starts a fresh turn
    if (wasTurn) Object.assign(s.turn, { stage: "draw", picked: null, drawn: null, started: now, deadline: now + turnLength(s) * 1000, statsDone: false });
    if (s.turn) { if (s.turn.seat > i) s.turn.seat--; if (s.turn.seat >= s.players.length) s.turn.seat = 0; if (s.turn.discarder === pid) s.turn.discarder = null; }
    if (s.dealer > i) s.dealer--; if (s.dealer >= s.players.length) s.dealer = 0;
    log(s, now, "The table voted " + name + " out. Their cards went back into the draw pile.");
    if (s.players.length < MIN_PLAYERS) { const t = backToLobby(s, now); log(t, now, "Not enough players left, so the game ended."); return t; }
    return s;
  }

  /* ---------- Turn timer runs out ----------
     Decision: if you haven't drawn, you draw from the face-down pile (so any TAKE call goes through),
     then you discard the card you just drew (or, on the dealer's opening, your highest-scoring
     non-joker). Nothing else you had planned is played. */
  function timeout(s, now) {
    if (s.phase !== "playing" || !s.turn || now < s.turn.deadline) fail("not yet");
    const pid = current(s);
    log(s, now, "Time ran out for " + nameOf(s, pid) + ".");
    if (s.turn.stage === "draw") drawDeck(s, pid, now);
    const hand = s.hands[pid];
    let pick = s.turn.drawn != null && hand.includes(s.turn.drawn) && s.turn.drawn !== s.turn.picked ? s.turn.drawn : null;
    if (pick == null) {
      const options = hand.filter(id => id !== s.turn.picked && !isJoker(id));
      const pool = options.length ? options : hand.filter(id => id !== s.turn.picked);
      pick = (pool.length ? pool : hand).slice().sort((a, b) => points(b) - points(a))[0];
    }
    const skipped = (s.idle || 0) + 1, missed = (s.missed || {})[pid] || 0, vote = s.seatVote;
    discard(s, pid, pick, now);
    if (s.phase !== "playing") return s;             // that discard ended the round
    s.idle = skipped;
    if (vote && !s.seatVote) s.seatVote = vote;      // timing out again isn't "being back": keep the vote about them open
    s.missed = s.missed || {}; s.missed[pid] = missed; noteMiss(s, pid, now);
    if (skipped >= idleLimit(s)) pauseGame(s, now);
    return s;
  }

  /* ---------- Auto-pause (Max's request) ----------
     If every (non-bot) player's turn times out in a row, one full trip around the table, nobody is
     playing, so the game pauses. Any player can then: keep playing, restart the round, restart the
     whole game, or go back to the lobby (main menu). `s.idle` counts timed-out turns in a row; any
     real move resets it, test bots' moves don't count either way. */
  function idleLimit(s) { const people = s.players.filter(p => !isBot(s, p.pid) && !p.ai).length; return people ? people : Infinity; }
  function pauseGame(s, now) {
    s.phase = "paused"; s.pausedAt = now; s.takeCalls = []; s.timerVote = null; s.endVote = null;
    log(s, now, "Everyone's turn timed out, so the game is paused.");
    return s;
  }
  function requirePaused(s, pid) {
    if (s.phase !== "paused") fail("The game isn't paused.");
    if (seatOf(s, pid) < 0) fail("Only players at the table can choose.");
  }
  function resumeGame(s, pid, now) {
    requirePaused(s, pid);
    s.phase = "playing"; s.idle = 0;
    s.turn.started = now; s.turn.deadline = now + turnLength(s) * 1000; s.turn.statsDone = false;
    log(s, now, nameOf(s, pid) + " un-paused the game.");
    return s;
  }
  function restartRound(s, pid, now) {
    requirePaused(s, pid);
    log(s, now, nameOf(s, pid) + " restarted round " + s.round + ".");
    return deal(s, now);                               // same round, same dealer, fresh cards; earlier rounds' scores stay
  }
  function restartGame(s, pid, now) {
    requirePaused(s, pid);
    const by = nameOf(s, pid);
    s.phase = "lobby"; startGame(s, now);
    log(s, now, by + " restarted the whole game.");
    return s;
  }
  function pausedToLobby(s, pid, now) {
    requirePaused(s, pid);
    const t = backToLobby(s, now); t.players = []; return t;   // like the end of a game: everyone sits down again
  }

  /* ---------- Ending a stuck round (Max's rule, 2026-11-29) ----------
     Once everyone is down nobody can lay new melds, so a round can get stuck: leftover cards fit
     nowhere and the pile just cycles. Then anyone can ask to end the round where it stands. It
     takes EVERY player saying yes (bots count as yes); one "No" or END_VOTE_SECONDS with no
     decision and play carries on. If it passes, everyone counts the cards left in hand (nobody scores 0). */
  const END_VOTE_SECONDS = 60;
  function allDown(s) { return s.players.length > 0 && s.players.every(p => s.down[p.pid]); }
  function canAskEndRound(s, pid) { return s.phase === "playing" && seatOf(s, pid) >= 0 && allDown(s) && !s.endVote; }
  function proposeEndRound(s, pid, now) {
    if (s.phase !== "playing") fail("The round isn't being played right now.");
    if (seatOf(s, pid) < 0) fail("Only players at the table can ask.");
    if (!allDown(s)) fail("You can only end a round early once everyone is down.");
    if (s.endVote) fail("There's already a vote to end the round.");
    s.endVote = { by: pid, yes: { [pid]: true }, no: {}, ends: now + END_VOTE_SECONDS * 1000 };
    log(s, now, nameOf(s, pid) + " asked to end the round here. Everyone has to agree.");
    return settleEndVote(s, now);
  }
  function voteEndRound(s, pid, yes, now) {
    const v = s.endVote;
    if (!v || now >= v.ends) fail("That vote is over.");
    if (seatOf(s, pid) < 0) fail("Only players at the table can vote.");
    v.yes = v.yes || {}; v.no = v.no || {};
    delete v.yes[pid]; delete v.no[pid];
    (yes ? v.yes : v.no)[pid] = true;
    return settleEndVote(s, now);
  }
  // People who still have to say yes (computer players always agree)
  function endVoteWaiting(s) { const v = s.endVote; return v ? s.players.filter(p => !p.ai && !(v.yes || {})[p.pid]) : []; }
  function settleEndVote(s, now) {
    const v = s.endVote; if (!v) return s;
    const no = Object.keys(v.no || {}).filter(pid => seatOf(s, pid) >= 0);
    if (no.length) { s.endVote = null; log(s, now, nameOf(s, no[0]) + " said no, so the round goes on."); return s; }
    if (!endVoteWaiting(s).length) { s.endVote = null; log(s, now, "Everyone agreed to end the round here. Everyone counts their cards."); return endRound(s, null, now); }
    if (now >= v.ends) { s.endVote = null; log(s, now, "Not everyone agreed in time, so the round goes on."); }
    return s;
  }

  /* ---------- Scoring: everyone else counts the cards left in hand ---------- */
  function endRound(s, winner, now) {
    const pts = {};
    s.players.forEach(p => {
      pts[p.pid] = p.pid === winner ? 0 : s.hands[p.pid].reduce((a, id) => a + points(id), 0);
      s.scores[p.pid] = (s.scores[p.pid] || []).concat(pts[p.pid]);
    });
    s.lastRound = { round: s.round, winner, points: pts };
    s.phase = "roundOver"; s.turn = null; s.takeCalls = []; s.endVote = null;
    if (winner) log(s, now, nameOf(s, winner) + " went out and won round " + s.round + ".");   // winner null = nobody could go out
    return s;
  }
  function total(s, pid) { return (s.scores[pid] || []).reduce((a, b) => a + b, 0); }
  function nextRound(s, now) {
    if (s.phase !== "roundOver") fail("The round isn't over yet.");
    if (s.round >= ROUNDS.length) {
      s.phase = "gameOver"; s.gameOverAt = now; s.ready = {};
      s.gameId = "g" + (s.gameStarted || now);     // one id per game, so saving its history twice does nothing
      log(s, now, "Game over."); return s;
    }
    s.round++; s.dealer = (s.dealer + 1) % s.players.length;   // deal moves one seat left
    return deal(s, now);
  }
  /* ---------- End-of-game summary: stays up SUMMARY_MIN_SECONDS, then SUMMARY_READY_NEEDED
     "Ready" taps (or SUMMARY_AUTO_SECONDS) empty the table back to the lobby so people sit down again ---------- */
  function readyUp(s, pid, now) {
    if (s.phase !== "gameOver") fail("The game isn't over yet.");
    if (seatOf(s, pid) < 0) fail("Only players from this game can tap Ready.");
    s.ready = s.ready || {};
    if (s.ready[pid]) delete s.ready[pid]; else s.ready[pid] = true;
    return settleSummary(s, now);
  }
  function readyCount(s) { return Object.keys(s.ready || {}).filter(pid => seatOf(s, pid) >= 0).length; }
  function readyNeeded(s) { return Math.min(SUMMARY_READY_NEEDED, s.players.length); }
  function settleSummary(s, now) {
    if (s.phase !== "gameOver") return s;
    const elapsed = now - (s.gameOverAt || now);
    if ((elapsed >= SUMMARY_MIN_SECONDS * 1000 && readyCount(s) >= readyNeeded(s)) || elapsed >= SUMMARY_AUTO_SECONDS * 1000) {
      const t = backToLobby(s, now); t.players = []; return t;   // everyone sits down again for the next game
    }
    return s;
  }
  // Places: lowest total is 1st; tied totals share a place (1st, 1st, 3rd ...)
  function places(s) {
    const rows = s.players.map(p => ({ pid: p.pid, name: p.name, total: total(s, p.pid) })).sort((a, b) => a.total - b.total);
    rows.forEach((r, i) => { r.place = i && r.total === rows[i - 1].total ? rows[i - 1].place : i + 1; });
    return rows;
  }
  // Everything saved to player history for one finished game
  function gameRecord(s, now) {
    return { id: s.gameId, dev: !!s.devUsed, at: s.gameOverAt || now, rounds: (s.scores[s.players[0].pid] || []).length,
      players: places(s).map(r => {
        const p = s.players[seatOf(s, r.pid)], st = statsFor(s, r.pid);
        return { name: p.origName || p.name, shownAs: p.name, bot: !!(p.bot || p.ai || p.botted), place: r.place, total: r.total, scores: (s.scores[r.pid] || []).slice(),
          turns: st.turns, avgTurnSec: st.turns ? Math.round(st.turnMs / st.turns / 100) / 10 : null,
          timeouts: st.timeouts, discardsTaken: st.discardsTaken, jokers: st.jokers };
      }) };
  }
  // Awards: { key: { pids: [...tied winners], value } }. Turn-speed awards need at least one finished turn.
  function awards(s) {
    const pick = (valueOf, highest, filter = () => true) => {
      const vals = s.players.filter(p => filter(p.pid)).map(p => ({ pid: p.pid, v: valueOf(p.pid) }));
      if (!vals.length) return null;
      const best = highest ? Math.max(...vals.map(x => x.v)) : Math.min(...vals.map(x => x.v));
      return { pids: vals.filter(x => x.v === best).map(x => x.pid), value: best };
    };
    const avg = pid => { const st = statsFor(s, pid); return st.turnMs / st.turns / 1000; };
    const played = pid => statsFor(s, pid).turns > 0;
    const out = {
      mostPoints: pick(pid => total(s, pid), true),
      fastest: pick(avg, false, played),
      slowest: pick(avg, true, played),
      mostTaken: pick(pid => statsFor(s, pid).discardsTaken, true),
      mostJokers: pick(pid => statsFor(s, pid).jokers, true),
    };
    for (const k of ["mostTaken", "mostJokers"]) if (out[k] && out[k].value === 0) out[k] = null;   // nobody gets an award for zero
    return out;
  }

  /* ---------- Turn timer: set it in the lobby, or vote on a change mid-game ----------
     In the lobby anyone can pick a new timer. Once a game is going, picking one opens a
     TIMER_VOTE_SECONDS vote; it passes with TIMER_VOTES_NEEDED yes votes (the person asking
     counts as yes) and starts with the next turn. */
  function turnLength(s) { return s.turnSeconds || TURN_SECONDS; }
  function votesNeeded(s) { return Math.min(TIMER_VOTES_NEEDED, s.players.length); }
  function setTimer(s, pid, secs, now) {
    if (!TIMER_CHOICES.includes(secs)) fail("That timer isn't one of the choices.");
    if (s.phase !== "lobby") fail("A game is going, so the table has to vote on a new timer.");
    s.turnSeconds = secs; log(s, now, nameOf(s, pid) + " set the turn timer to " + secs + " seconds.");
    return s;
  }
  function proposeTimer(s, pid, secs, now) {
    if (!TIMER_CHOICES.includes(secs)) fail("That timer isn't one of the choices.");
    if (seatOf(s, pid) < 0) fail("Only players at the table can ask for a new timer.");
    if (s.phase === "lobby") return setTimer(s, pid, secs, now);
    if (secs === turnLength(s)) fail("The timer is already " + secs + " seconds.");
    if (s.timerVote && now < s.timerVote.ends) fail("There's already a timer vote going. Wait for it to finish.");
    s.timerVote = { secs, by: pid, yes: { [pid]: true }, no: {}, ends: now + TIMER_VOTE_SECONDS * 1000 };
    log(s, now, nameOf(s, pid) + " asked to change the turn timer to " + secs + " seconds.");
    return settleVote(s, now);
  }
  function voteTimer(s, pid, yes, now) {
    const v = s.timerVote;
    if (!v || now >= v.ends) fail("That vote is over.");
    if (seatOf(s, pid) < 0) fail("Only players at the table can vote.");
    v.yes = v.yes || {}; v.no = v.no || {};
    delete v.yes[pid]; delete v.no[pid];
    (yes ? v.yes : v.no)[pid] = true;
    return settleVote(s, now);
  }
  // Close the vote once it has passed, can no longer pass, or ran out of time
  function settleVote(s, now) {
    const v = s.timerVote; if (!v) return s;
    const seated = pid => seatOf(s, pid) >= 0;
    const yes = Object.keys(v.yes || {}).filter(seated).length, no = Object.keys(v.no || {}).filter(seated).length;
    const need = votesNeeded(s);
    if (yes >= need) { s.turnSeconds = v.secs; s.timerVote = null; log(s, now, "Vote passed: turns are now " + v.secs + " seconds, starting next turn."); }
    else if (no > s.players.length - need) { s.timerVote = null; log(s, now, "Vote failed: the turn timer stays at " + turnLength(s) + " seconds."); }
    else if (now >= v.ends) { s.timerVote = null; log(s, now, "Not enough votes in time: the turn timer stays at " + turnLength(s) + " seconds."); }
    return s;
  }

  /* ---------- Handing off a seat mid-game ----------
     A player who has to step out posts an invite; someone who isn't playing takes over the same
     hand, score and turn. Their name shows as "NewName (OriginalName)". */
  function inviteHandoff(s, pid, now) {
    if (seatOf(s, pid) < 0) fail("You aren't playing at this table.");
    if (s.phase === "lobby") fail("You can only hand off your seat during a game. In the lobby, just remove yourself.");
    s.handoffs = s.handoffs || {};
    s.handoffs[pid] = now;
    log(s, now, nameOf(s, pid) + " is looking for someone to take over their hand.");
    return s;
  }
  function cancelHandoff(s, pid, now) {
    if (s.handoffs && s.handoffs[pid]) { delete s.handoffs[pid]; log(s, now, nameOf(s, pid) + " is staying in the game."); }
    return s;
  }
  function takeOver(s, oldPid, newName, device, now) {
    newName = String(newName || "").trim().slice(0, 20);
    if (!newName) fail("Type your name first.");
    if (!s.handoffs || !s.handoffs[oldPid]) fail("That seat has already been taken, or the invite was cancelled.");
    const p = s.players[seatOf(s, oldPid)];
    const original = p.origName || p.name;       // keep the first player's name even after several hand-offs
    p.origName = original;
    p.name = newName + " (" + original + ")";
    p.device = device;
    delete s.handoffs[oldPid];
    log(s, now, newName + " took over " + original + "'s hand.");
    return s;
  }
  // Rejoining your own seat from a different phone
  function claimSeat(s, pid, device) {
    const i = seatOf(s, pid); if (i < 0) fail("That seat is gone.");
    const p = s.players[i];
    p.device = device;
    if (p.ai && p.botted) { delete p.ai; p.name = p.origName || p.name.replace(/^🤖 /, ""); if (p.name === p.origName) delete p.origName; }   // back from the bot
    if (s.missed) delete s.missed[pid];
    return s;
  }
  function backToLobby(s, now) {
    const t = newTable(); t.players = s.players; t.seq = s.seq; t.turnSeconds = turnLength(s); log(t, now, "Back at the lobby.");
    return t;
  }
  function winners(s) {
    const totals = s.players.map(p => total(s, p.pid));
    const best = Math.min(...totals);
    return s.players.filter((p, i) => totals[i] === best).map(p => p.pid);   // ties all win
  }

  return { ROUNDS, SUIT_SYMBOL, card, isJoker, label, rankLabel, points, shuffle, validSet, arrangeRun, extendRun,
    tryAddToMeld, jokerSlotFor, meldSpotLabel, seatOf, nameOf, current, goalText, canTake, total, winners,
    newTable, join, leave, startGame, drawDeck, drawDiscard, callTake, goDown, addToMeld, swapJoker, discard,
    timeout, nextRound, backToLobby, inviteHandoff, cancelHandoff, takeOver, claimSeat,
    turnLength, votesNeeded, setTimer, proposeTimer, voteTimer, settleVote, statsFor,
    isBot, botMove, addBot, voteSeat, settleSeatVote, seatVoteCount, seatVotesNeeded, seatVoters, AI_SMARTS_LABEL, AI_SPEED_LABEL, SEAT_VOTE_SECONDS, aiOf, aiStep, aiTakes, aiDue, findMelds, AI_SPEED_SECONDS, aiTakeDue, freshFor, idleLimit, resumeGame, restartRound, restartGame, pausedToLobby, isTestPlayer, devSkipToRound, devSetPoints, readyUp, readyCount, readyNeeded, canUndo, undoPlay, canAskEndRound, proposeEndRound, voteEndRound, settleEndVote, endVoteWaiting, settleSummary, places, gameRecord, awards };
})();
/* ENGINE-END */
