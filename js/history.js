// js/history.js - Player history: saving finished games and matching names to players.
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.

/* HISTORY-START
   Player history: every finished game is saved with each player's name matched to a player record.
   Matching: emoji and symbols are ignored, case doesn't matter, and a name that starts with a known
   player's name counts as them ("Max 🎉" and "Max!!" are both Max). Anything else is a new player.
   Max can rename players or merge two records from the History page; merges are remembered, so old
   and future games follow along. Stored shape:
   { games: { id: record }, players: { key: { name, mergedInto? } }, aliases: { cleaned name: key } } */
const History = (() => {
  function blank() { return { games: {}, players: {}, aliases: {} }; }
  // Firebase drops empty objects, so put them back
  function normalize(h) { h = h || {}; h.games = h.games || {}; h.players = h.players || {}; h.aliases = h.aliases || {}; return h; }
  // "Max 🎉!!" -> "Max"   (letters, numbers, spaces, apostrophes and hyphens are kept)
  function cleanName(n) { return String(n || "").normalize("NFKC").replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim(); }
  // database-safe key for a cleaned name: lowercase, spaces become _
  function keyOf(clean) { return clean.toLowerCase().replace(/ /g, "_"); }
  // Follow merges to the record that's actually in use
  function canonical(h, key) { const seen = new Set(); while (h.players[key] && h.players[key].mergedInto && !seen.has(key)) { seen.add(key); key = h.players[key].mergedInto; } return key; }
  // Find (or create) the player record for a typed name
  function resolve(h, rawName, create = true) {
    const clean = cleanName(rawName) || "Player";
    const k = keyOf(clean);
    if (h.aliases[k]) return canonical(h, h.aliases[k]);
    if (h.players[k]) return canonical(h, k);
    // starts with a known player's name, followed by nothing or a space ("Max the great" -> Max); longest match wins
    let best = null;
    for (const pk of Object.keys(h.players)) {
      const pn = pk;  // keys are the lowercase names records were created with
      if (k === pn || k.startsWith(pn + "_")) { if (!best || pn.length > best.length) best = pk; }
    }
    if (best) { if (create) h.aliases[k] = best; return canonical(h, best); }
    if (!create) return null;
    h.players[k] = { name: clean };
    return k;
  }
  // Testing doesn't count (Max's request): anyone named "test" ("Test", "test 2", "TEST🎉") and
  // test players added with "Add a test player" are left out. A game needs 2+ real players to be saved.
  function isTester(p) { return !!p.bot || /^test(\b|\d|$)/i.test(cleanName(p.origName || p.name)); }
  // Add one finished game (does nothing if it's already saved)
  function addGame(h, rec) {
    if (!rec || !rec.id || rec.dev || h.games[rec.id]) return h;   // games changed with test tools are never saved
    rec = JSON.parse(JSON.stringify(rec));
    rec.players = (rec.players || []).filter(p => !isTester(p));
    if (rec.players.length < 2) return h;
    rec.players.forEach(p => { p.key = resolve(h, p.name); });
    h.games[rec.id] = rec;
    return h;
  }
  function rename(h, key, name) { const clean = cleanName(name); if (!clean || !h.players[key]) return h; h.players[key].name = clean; return h; }
  // Fold one player's record into another's (their games now count for `into`)
  function merge(h, from, into) {
    from = canonical(h, from); into = canonical(h, into);
    if (from === into || !h.players[from] || !h.players[into]) return h;
    h.players[from].mergedInto = into;
    return h;
  }
  function unmerge(h, key) { if (h.players[key]) delete h.players[key].mergedInto; return h; }
  // One row per player (merged records folded in), for the spreadsheet view
  function table(h) {
    const rows = {};
    for (const g of Object.values(h.games)) for (const p of g.players || []) {
      const key = canonical(h, p.key || resolve(h, p.name, false) || keyOf(cleanName(p.name)));
      const r = rows[key] || (rows[key] = { key, name: (h.players[key] || {}).name || p.name, games: 0, wins: 0, places: [], totals: [], best: null,
        turns: 0, turnSec: 0, timeouts: 0, discardsTaken: 0, jokers: 0, names: new Set(), last: 0 });
      r.games++; if (p.place === 1) r.wins++; r.places.push(p.place); r.totals.push(p.total);
      r.best = r.best == null ? p.total : Math.min(r.best, p.total);
      if (p.turns && p.avgTurnSec != null) { r.turns += p.turns; r.turnSec += p.avgTurnSec * p.turns; }
      r.timeouts += p.timeouts || 0; r.discardsTaken += p.discardsTaken || 0; r.jokers += p.jokers || 0;
      r.names.add(p.shownAs || p.name); r.last = Math.max(r.last, g.at || 0);
    }
    return Object.values(rows).map(r => Object.assign(r, {
      avgScore: Math.round(r.totals.reduce((a, b) => a + b, 0) / r.games),
      avgPlace: Math.round(r.places.reduce((a, b) => a + b, 0) / r.games * 10) / 10,
      avgTurnSec: r.turns ? Math.round(r.turnSec / r.turns) : null,
      names: [...r.names],
    })).sort((a, b) => b.wins - a.wins || a.avgPlace - b.avgPlace || a.name.localeCompare(b.name));
  }
  // Spreadsheet download: one row per player per game
  function csv(h) {
    const cols = ["Date", "Game", "Player", "Name typed", "Place", "Total", "Round scores", "Turns", "Avg turn (s)", "Timeouts", "Discards others took", "Jokers"];
    const q = v => { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const lines = [cols.join(",")];
    Object.values(h.games).sort((a, b) => a.at - b.at).forEach(g => (g.players || []).forEach(p => {
      const key = canonical(h, p.key);
      lines.push([new Date(g.at).toISOString().slice(0, 16).replace("T", " "), g.id, (h.players[key] || {}).name || p.name, p.shownAs || p.name,
        p.place, p.total, (p.scores || []).join(" "), p.turns, p.avgTurnSec, p.timeouts, p.discardsTaken, p.jokers].map(q).join(","));
    }));
    return lines.join("\n");
  }
  return { isTester, blank, normalize, cleanName, keyOf, canonical, resolve, addGame, rename, merge, unmerge, table, csv };
})();
/* HISTORY-END */

