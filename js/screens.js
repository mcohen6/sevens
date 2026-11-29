// js/screens.js - Drawing the screens: lobby, table, hand, sheets, settings.
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   6. DRAWING THE SCREEN — small helpers, then one function per screen.
   All names typed by players are set as text, never as HTML.
   ===================================================================== */
/* Easter egg (Max's request): anyone named Jeff shows on screen as just 🐢. Only what's displayed
   changes; the saved name stays "Jeff", so stats and history still count it as Jeff.
   Catches "Jeff", "jeff 🎉", "Jeff!!" (any emoji/symbols right after the name go too). */
const TURTLE_NAMES = /\bjeff\b(?:\s*(?:\p{Extended_Pictographic}|[\u200d\ufe0f!*~]|[\u{1F3FB}-\u{1F3FF}]))*/giu;
function turtle(text) { return String(text).replace(TURTLE_NAMES, "🐢"); }

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = turtle(v);
    else if (k === "aria-label") el.setAttribute(k, turtle(v));
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(turtle(String(kid))));
  return el;
}

// One playing card. opts: size ("big" | "mini"), selected, onclick, as (what a joker stands for), fresh
// iPhones sometimes draw ♥ ♦ as colorful emoji; this invisible mark asks for the plain card-suit shape
const TEXT_STYLE = "\uFE0E";
function cardEl(id, opts = {}) {
  const c = Engine.card(id);
  const cls = ["card", opts.size, c.joker ? "joker" : "", c.suit === "H" || c.suit === "D" ? "red" : "", opts.selected ? "sel" : "", opts.fresh ? "fresh" : ""].filter(Boolean).join(" ");
  const tag = opts.onclick ? "button" : "div";
  const el = h(tag, { class: cls, onclick: opts.onclick, "aria-label": Engine.label(id), "aria-pressed": opts.onclick ? String(!!opts.selected) : null },
    ...(c.joker
      ? [h("span", { class: "jk", "aria-hidden": "true", text: "🃏" })]
      : [h("span", { class: "ix", "aria-hidden": "true" }, h("span", { class: "r", text: Engine.rankLabel(c.rank) }), h("span", { class: "s", text: Engine.SUIT_SYMBOL[c.suit] + TEXT_STYLE })),
         h("span", { class: "pip", "aria-hidden": "true", text: Engine.SUIT_SYMBOL[c.suit] + TEXT_STYLE })]));
  // A joker in a meld: show the number it's standing in for, under the 🃏
  if (c.joker && opts.as) el.append(h("span", { class: "as", "aria-hidden": "true", text: opts.as }));
  return el;
}
function backEl(count) { return h("div", { class: "card big back", "aria-label": count + " cards in the draw pile" }, h("span", { class: "r", text: String(count) })); }

let nameInput = null; // kept across redraws so typing isn't interrupted
function render() {
  if (ui.drag) { ui.drag.pendingRender = true; return; }   // don't pull the hand out from under a finger mid-drag
  const app = document.getElementById("app");
  const scrollY = window.scrollY;
  app.replaceChildren();
  if (dbProblem === "nodb") app.append(screenMessage("Open this game from its claude.ai link", "The shared table only works inside claude.ai while you're signed in. Ask Max for the link."));
  else if (dbProblem === "offline") app.append(screenMessage("Can't reach the table", "Check that you're online, then reload the page."));
  else if (dbProblem) app.append(screenMessage("Can't reach the table", "Your access to the shared table stopped working (" + dbProblem + "). Reload the page to try again."));
  else if (!loaded) app.append(screenMessage(slow ? "Still connecting…" : "Connecting to the table…", slow ? "The table can't be reached yet. Check your connection; this page keeps trying." : ""));
  else if (!state || state.phase === "lobby") app.append(screenLobby());
  else if (Engine.seatOf(state, me()) < 0 && !ui.watching) { app.append(screenWhoAreYou()); if (ui.takeover) { const t = takeoverSheet(state); if (t) app.append(t); } }
  else app.append(...screenGame());
  if (ui.history && loaded) app.append(historySheet());
  if (ui.rules) app.append(rulesSheet());
  if (ui.install) app.append(installSheet());
  if (ui.stats && loaded) app.append(statsSheet());
  if (ui.toast) app.append(h("div", { class: "toast", role: "status", text: ui.toast }));
  updateChat();
  window.scrollTo(0, scrollY);
  tick();
}
function screenMessage(title, body) {
  return h("div", { class: "lobby" }, h("h1", { text: "Sevens" }), h("h2", { text: title }), body ? h("p", { class: "tag", text: body }) : null);
}

/* ---------- Lobby: sit down, then start ---------- */
function screenLobby() {
  const s = state || Engine.newTable();
  const seated = Engine.seatOf(s, me()) >= 0;
  if (!nameInput) {
    nameInput = h("input", { type: "text", id: "name", placeholder: "Your name", maxlength: "20", autocomplete: "nickname" });
    nameInput.value = local.get("sevens.name", "");
  }
  const sit = async (asTest) => {
    const name = nameInput.value.trim();
    if (!name) { showToast("Type a name first."); return; }
    const pid = asTest || !activePid || !myPids.length ? newPid() : activePid;
    const token = myTokens[pid] || newPid();
    if (!asTest) local.set("sevens.name", name);
    const ok = await act((st, now) => Engine.join(st, pid, name, now, token, asTest));
    if (ok) { saveToken(pid, token); adoptPid(pid, !asTest); if (asTest) nameInput.value = ""; render(); }
  };
  const seats = [];
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = s.players[i];
    if (!p) { seats.push(h("div", { class: "seat emptyseat" }, h("span", { class: "n", text: "Empty seat" }))); continue; }
    const mine = myPids.includes(p.pid);
    seats.push(h("div", { class: "seat" },
      h("span", { class: "n", text: p.name }),
      p.ai ? h("span", { class: "muted small", text: Engine.AI_SPEED_LABEL[p.ai.speed] + " · " + Engine.AI_SMARTS_LABEL[p.ai.smarts] }) : null,
      mine ? h("span", { class: "badge me", text: p.pid === me() ? "You" : "This phone" }) : null,
      h("button", { class: "btn ghost", "aria-label": "Remove " + p.name, onclick: () => act((st, now) => Engine.leave(st, p.pid, now)) }, "Remove")));
  }
  return h("div", { class: "lobby" },
    h("div", { class: "lobbytop" }, settingsButton()),
    ui.menu ? settingsDrawer(s) : null,
    h("div", { class: "brand" }, h("div", { class: "suits", "aria-hidden": "true" }, h("span", { text: "♠" + TEXT_STYLE }), h("span", { class: "red", text: "♥" + TEXT_STYLE }), h("span", { text: "♣" + TEXT_STYLE }), h("span", { class: "red", text: "♦" + TEXT_STYLE })),
      h("h1", { text: "Sevens" }), h("p", { class: "tag", text: "Seven rounds, two decks, four jokers. Everyone sits down here, then anyone can deal." })),
    tablesBar(),
    h("div", { class: "seats" }, seats),
    h("div", { class: "row" }, nameInput,
      h("button", { class: "btn primary", disabled: busy, onclick: () => sit(false) }, seated ? "Change my name" : "Sit down")),
    h("div", { class: "row" },
      h("button", { class: "btn primary", disabled: busy || s.players.length < MIN_PLAYERS, onclick: () => act((st, now) => Engine.startGame(st, now)) },
        s.players.length < MIN_PLAYERS ? "Waiting for players" : "Deal round 1 (" + s.players.length + " players)")),
    // Add a computer player to an empty seat
    s.players.length < MAX_PLAYERS ? (ui.addingBot
      ? h("div", { class: "builder" },
          h("b", { text: "🤖 Add a bot" }),
          botLevelPicker(),
          h("div", { class: "row" },
            h("button", { class: "btn primary", disabled: busy, onclick: async () => { if (await act((st, now) => Engine.addBot(st, ui.botAi, now))) { ui.addingBot = false; render(); } } }, "Add bot"),
            h("button", { class: "btn ghost", onclick: () => { ui.addingBot = false; render(); } }, "Cancel")))
      : null) : null,
    // Secondary actions as three small tiles
    h("div", { class: "tiles" },
      s.players.length < MAX_PLAYERS && !ui.addingBot ? h("button", { class: "tile", onclick: () => { ui.addingBot = true; render(); } }, h("span", { class: "ti", text: "🤖" }), "Add a bot") : null,
      h("button", { class: "tile", onclick: summonPlayers }, h("span", { class: "ti", text: "📣" }), "Summon players"),
      h("button", { class: "tile", onclick: () => { ui.stats = true; render(); } }, h("span", { class: "ti", text: "🏆" }), "Family stats"),
      h("button", { class: "tile", onclick: () => { ui.history = true; render(); } }, h("span", { class: "ti", text: "📊" }), "Player history")),
    h("button", { class: "btn link", onclick: () => sit(true) }, "Add a test player on this phone (for trying the game alone)"),
    h("p", { class: "muted small", text: "Turn timer: " + Engine.turnLength(s) + " seconds (change it in Settings ⚙︎). When time runs out you automatically draw from the pile and discard that card." }),
    h("div", { class: "row lobbylinks" },
      h("button", { class: "btn link", onclick: () => { ui.rules = true; render(); } }, "📖 How to play"),
      canInstall() ? h("button", { class: "btn link", onclick: () => { ui.install = true; render(); } }, "📲 Add to Home Screen") : null));
}

/* ---------- Table picker (several tables at once) ----------
   A compact grid: one tile per table with its status and who's sitting there; tap to switch.
   "＋ Start new table" shows only when every table already has a game going. Hidden entirely
   when there's just one table and it's open, so the usual lobby looks the same as before. */
function tablesBar() {
  const canNew = allTablesBusy();
  if (tableIds.length < 2 && !canNew) return null;
  const statusOf = s => !s || s.phase === "lobby" ? "Open" : s.phase === "paused" ? "Paused" : s.phase === "gameOver" ? "Game over" : "Round " + s.round + "/7";
  return h("div", { class: "tables" },
    h("h3", { text: "Tables" }),
    h("div", { class: "tgrid" },
      tableIds.map(id => {
        const s = id === currentTable ? state : peeks[id];
        const names = s && s.players && s.players.length ? s.players.map(p => p.name).join(", ") : "Nobody yet";
        const open = !s || s.phase === "lobby";
        return h("button", { class: "tchip" + (id === currentTable ? " on" : ""), "aria-pressed": String(id === currentTable), onclick: () => { if (id !== currentTable) openTable(id); } },
          h("span", { class: "tn" }, h("b", { text: tableName(id) }), h("span", { class: "badge" + (open ? " open" : ""), text: statusOf(s) })),
          h("span", { class: "tp", text: names }));
      }),
      canNew ? h("button", { class: "tchip new", disabled: busy, onclick: startNewTable }, h("b", { text: "＋ Start new table" }), h("span", { class: "tp", text: "Every table is playing" })) : null));
}

/* ---------- How to play: the family rulebook (Max's Sevens Rulebook doc), shown inside the app ----------
   Kept in the app so anyone can read it without a Claude account. Update this if the rulebook changes. */
function rulesSheet() {
  const close = () => { ui.rules = false; render(); };
  const sec = (title, ...kids) => h("div", { class: "rules-sec" }, h("h3", { text: title }), ...kids);
  const p = (b, text) => h("p", {}, b ? h("b", { text: b + " " }) : null, text);
  const list = (items, ordered) => h(ordered ? "ol" : "ul", {}, items.map(x => h("li", {}, ...(Array.isArray(x) ? [h("b", { text: x[0] + " " }), x[1]] : [x]))));
  const table = (head, rows) => h("div", { class: "tablewrap" }, h("table", {},
    h("thead", {}, h("tr", {}, head.map(x => h("th", { text: x })))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(x => h("td", { text: String(x) })))))));
  return h("div", { class: "overlay", onclick: e => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "sheet full rules", role: "dialog", "aria-label": "How to play" },
      h("div", { class: "row rhead" }, h("h2", { text: "📖 How to play", style: "flex:1" }), h("button", { class: "btn", onclick: close }, "Close")),
      p("", "Sevens is a rummy-style game for 5 players, played over 7 rounds with 2 decks and 4 jokers (108 cards). Each round, everyone races to lay down that round's required melds and then get rid of every card in their hand. Cards left in your hand at the end of a round count against you. The lowest total after round 7 wins."),
      table(["Round", "Melds to go down", "Fewest cards"], [[1, "1 set + 1 run", 7], [2, "2 sets", 6], [3, "2 runs", 8], [4, "2 sets + 1 run", 10], [5, "2 runs + 1 set", 11], [6, "3 sets", 9], [7, "3 runs", 12]]),
      h("p", { class: "muted small", text: "A set needs at least 3 cards and a run at least 4. You hold 12 cards right after drawing, so in round 7 a player with three 4-card runs goes down and out on the same turn." }),
      sec("Cards and melds",
        table(["Card", "Points left in hand"], [["2 through 7", 5], ["8 through King", 10], ["Ace", 20], ["Joker", 50]]),
        p("Set.", "3 or more cards of the same rank, in any suits. With two decks a set can hold exact duplicates (two 7♥ and a 7♠). In rounds with more than one set, the sets can be the same rank."),
        p("Run.", "4 or more cards of the same suit in a row. An ace can be low (A-2-3-4) or high (J-Q-K-A), but a run can't wrap around (Q-K-A-2 is not allowed)."),
        p("Jokers.", "There are 4. A joker is wild: it can stand in for any card in a set or run, and a meld can hold any number of them."),
        p("Swapping a joker.", "Only jokers in a run can be swapped; a joker in a set stays put. If a joker in a run stands for a card you hold, you can swap your real card in and take the joker. You must play that joker onto a meld the same turn: another meld, or back onto the same one (with A♥ 2♥ 🃏 4♥ down, swap in your 3♥ and put the joker on as the 5♥). You can never keep it, and you can only do this after you've gone down."),
        p("Bigger melds are fine.", "Sets and runs can be longer than the minimum, and other players can add to them later.")),
      sec("Dealing and turns",
        list(["Shuffle both decks and the 4 jokers together.", "Deal 11 cards to each player.", "The dealer takes 1 more (12 cards).", "The rest is the face-down draw pile.", "The dealer starts the round by discarding 1 card face up.", "The deal moves one seat left each round."], true),
        h("p", {}, h("b", { text: "A normal turn" }), " (play passes to the left):"),
        list([["Draw.", "Take the top discard or the top face-down card. You always draw first, even with 1 card left. You may discard a card you just picked up."],
              ["Play (optional).", "Go down if you can. Once you're down, play cards onto any melds on the table."],
              ["Discard.", "Finish by discarding 1 card. If you got rid of your last card while playing, you don't discard."]], true)),
      sec("TAKE (claiming a discard out of turn)",
        p("", "When someone discards, anyone other than the next player can call TAKE, including on the dealer's opening discard."),
        list(["The next player decides first: \"No, I want it\" (they pick it up as their draw) or \"Yes, you can take it\" (they draw from the pile instead).",
              "If they let it go, the first player who called TAKE gets the discard plus 1 card from the pile, with no discard (11 cards becomes 13).",
              "Each player can TAKE 3 times per round, no more.",
              "Once you've gone down, you can't TAKE for the rest of the round."], true)),
      sec("Going down and going out",
        p("Going down.", "On your turn, after drawing, lay down all of the round's required melds at once. Leftover cards stay in your hand."),
        p("Playing off melds.", "Once down, add cards to any meld on the table, yours or anyone's, as long as it stays a valid set or run. Only on your own turn."),
        p("Undo (app).", "Until you discard, ↩ Undo takes back what you just laid down this turn, one step at a time. Any extra time it earned goes back too."),
        p("Extra time.", "Going down adds 30 seconds to your clock, or puts it back to 1 minute if you had less than 10 seconds left. Playing onto a meld with less than 10 seconds left puts your clock back to 15 seconds."),
        p("Going out.", "The round ends the moment someone has no cards left: by discarding their last card, or by playing it onto a meld."),
        p("Empty draw pile.", "Shuffle the discards (except the top card) into a new pile.")),
      sec("Scoring and winning",
        p("", "When a round ends, everyone else adds up the cards left in their hand. The player who went out scores 0. Lowest total after 7 rounds wins, and ties all win."),
        p("Stuck round.", "Once everyone is down, anyone can ask to end the round where it stands (for when leftover cards can't go anywhere). Every player has to agree. If they do, everyone counts the cards left in hand and nobody scores 0."),
        h("p", { class: "muted small", text: "Example: caught with a joker, an ace and two 9s = 50 + 20 + 10 + 10 = 90 points." })),
      h("button", { class: "btn primary", onclick: close }, "Got it")));
}

/* ---------- Summon players: a ready-made text with the link, sent from your own phone ----------
   Opens the iPhone share sheet (pick Messages and the family group chat), or Messages directly if
   sharing isn't available, or copies the text as a last resort. Nothing is sent without you pressing Send. */
function summonText() {
  const s = state || Engine.newTable();
  const url = location.origin + location.pathname + (currentTable !== TABLE_ID ? "?table=" + encodeURIComponent(currentTable) : "");
  const open = MAX_PLAYERS - s.players.length;
  const who = s.players.filter(p => !p.ai).map(p => turtle(p.name));
  const where = tableIds.length > 1 ? " at " + tableName(currentTable) : "";
  const line = "🃏 Who's up for Sevens?" + (who.length ? " " + who.join(", ") + (who.length > 1 ? " are" : " is") + " at the table" + where + "." : "")
    + (open > 0 ? " " + open + (open > 1 ? " seats" : " seat") + " open." : "");
  return { text: line + " Join here: " + url, url };
}
async function summonPlayers() {
  const { text } = summonText();
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  if (/iPhone|iPad|Android/i.test(navigator.userAgent)) { location.href = "sms:&body=" + encodeURIComponent(text); return; }
  try { await navigator.clipboard.writeText(text); showToast("Copied! Paste it into a text to the family."); } catch (e) { showToast(text); }
}

/* ---------- Joining mid-game from a new phone ---------- */
function screenWhoAreYou() {
  const open = state.players.filter(p => state.handoffs && state.handoffs[p.pid]);
  const rejoin = async p => {
    const token = newPid();
    if (await act(st => Engine.claimSeat(st, p.pid, token))) { saveToken(p.pid, token); adoptPid(p.pid); resetSelection(); render(); }
  };
  return h("div", { class: "lobby" },
    h("h1", { text: "Sevens" }),
    tablesBar(),
    open.length ? h("div", { class: "seats" }, h("h2", { text: "Someone needs a stand-in" }),
      open.map(p => h("button", { class: "seat", onclick: () => { ui.takeover = p.pid; render(); } }, h("span", { class: "n", text: p.name }), h("span", { class: "badge", text: "Take over" })))) : null,
    h("h2", { text: (tableIds.length > 1 ? tableName(currentTable) + ": a" : "A") + " game is in progress. Which player are you?" }),
    h("div", { class: "seats" }, state.players.map(p => h("button", { class: "seat", onclick: () => rejoin(p) }, h("span", { class: "n", text: p.name }), h("span", { class: "muted", text: "That's me" })))),
    h("button", { class: "btn link", onclick: () => { ui.watching = true; render(); } }, "Just watch"));
}

/* ---------- The game table ---------- */
function screenGame() {
  const s = state, my = me(), seated = Engine.seatOf(s, my) >= 0;
  const req = Engine.ROUNDS[Math.max(0, s.round - 1)];
  const turnPid = Engine.current(s);
  const out = [];

  // Top bar: round, goal, clock, menu
  out.push(h("div", { class: "top" },
    h("div", { class: "round" }, h("h1", { text: "Round " + s.round + " of 7" }), h("div", { class: "goal", text: (tableIds.length > 1 ? tableName(currentTable) + " · " : "") + "Go down with " + Engine.goalText(req) })),
    s.phase === "playing" ? h("div", { class: "timer", id: "timer", "aria-label": "Time left this turn", text: "" }) : null,
    h("button", { class: "iconbtn", "aria-label": Sound.muted ? "Turn sound on" : "Turn sound off", onclick: () => { Sound.toggle(); render(); } }, Sound.muted ? "🔇" : "🔊"),
    settingsButton(),
    voteBanner(s), seatVoteBanner(s), endRoundBanner(s)));   // timer vote (if one is open) sits inside the sticky top bar so it's always visible

  // Players strip
  // Players strip: one equal-width tile per player so everyone fits on screen at once.
  // Each tile: name (underlined = you, gold border = whose turn), cards in hand, total points,
  // TAKEs left as red dots, and a DOWN tag once they've gone down.
  const strip = h("div", { class: "players" }, s.players.map(p => {
    const cards = (s.hands[p.pid] || []).length, takesLeft = MAX_TAKES_PER_ROUND - (s.takes[p.pid] || 0);
    const pips = h("div", { class: "pips", "aria-label": takesLeft + " TAKEs left" });
    for (let i = 0; i < MAX_TAKES_PER_ROUND; i++) pips.append(h("span", { class: i < takesLeft ? "" : "used", text: "●" }));
    return h("div", { class: "pchip" + (p.pid === turnPid ? " turn" : "") + (p.pid === my ? " me" : ""), "aria-label": p.name + (p.pid === my ? " (you)" : "") + ", " + cards + " cards, " + Engine.total(s, p.pid) + " points" },
      h("div", { class: "nm", text: p.name }),
      h("div", { class: "cnt" }, String(cards), h("span", { class: "unit", text: " cards" })),
      h("div", { class: "meta", text: Engine.total(s, p.pid) + " pts" }),
      s.down[p.pid] ? h("span", { class: "badge", text: "Down" }) : pips);
  }));
  strip.style.setProperty("--seats", String(s.players.length));
  out.push(strip);

  // Table: status line, piles, melds, recent moves
  const table = h("div", { class: "table" });
  const top = s.discard[s.discard.length - 1];
  const myDraw = s.phase === "playing" && turnPid === my && s.turn.stage === "draw";
  // What's happening (left) beside the draw pile and discard (right), in one row to save space
  table.append(h("div", { class: "tablehead" }, statusLine(s, my), h("div", { class: "piles" },
    h(myDraw ? "button" : "div", { class: "pile", onclick: myDraw ? () => act((st, now) => Engine.drawDeck(st, my, now)) : null, "aria-label": myDraw ? "Draw from the pile" : null },
      backEl(s.deck.length), h("span", { class: "cap", text: "Draw pile" })),
    h(myDraw && top != null ? "button" : "div", { class: "pile", onclick: myDraw && top != null ? () => act((st, now) => Engine.drawDiscard(st, my, now)) : null, "aria-label": myDraw ? "Take the discard" : null },
      top != null ? cardEl(top, { size: "big" }) : h("div", { class: "card big", style: "opacity:.25" }), h("span", { class: "cap", text: "Discard" })))));
  table.append(meldsView(s, my));
  // Just the latest move here; the full list lives in the Moves tab at the bottom
  const lastMove = s.log[s.log.length - 1];
  if (lastMove) table.append(h("div", { class: "log", "aria-live": "polite" }, h("div", {}, "Last move: ", ...moveText(lastMove.m))));
  out.push(table);

  if (seated && s.phase === "playing") out.push(dock(s, my));
  // Round / game results: a sheet over the table. Anyone can close it on their own phone (Max's request);
  // a slim bar then stays at the bottom with the scores button and the next step.
  if (s.phase === "roundOver" || s.phase === "gameOver") out.push(ui.closedSheet === sheetKey(s) ? resultsBar(s) : scoreSheet(s));
  if (s.phase === "paused") out.push(pausedSheet(s));
  if (ui.menu) out.push(settingsDrawer(s));
  if (ui.takeover) out.push(takeoverSheet(s));
  return out;
}

// One line telling you what's happening and what you can do
function statusLine(s, my) {
  if (s.phase === "paused") return h("div", { class: "status alert", text: "Game paused." });
  if (s.phase !== "playing") return h("div", { class: "status", text: "Round over." });
  const turnPid = Engine.current(s), tn = Engine.nameOf(s, turnPid), top = s.discard[s.discard.length - 1];
  const mine = turnPid === my, st = s.turn.stage;
  if (st === "draw" && s.takeCalls.length) {
    const caller = Engine.nameOf(s, s.takeCalls[0]);
    if (mine) return h("div", { class: "status alert" }, h("b", { text: caller }), " called TAKE on the " + Engine.label(top) + ". Take the discard to keep it, or draw from the pile to let " + caller + " have it.");
    return h("div", { class: "status alert" }, h("b", { text: caller }), " called TAKE on the " + Engine.label(top) + ". Waiting for " + tn + " to decide.");
  }
  if (mine) {
    if (st === "opening") return h("div", { class: "status" }, h("b", { text: "Your deal." }), " Start the round by discarding one card.");
    if (st === "draw") return h("div", { class: "status" }, h("b", { text: "Your turn." }), " Draw from the pile or take the discard.");
    if (ui.swapEnd) return h("div", { class: "status" }, h("b", { text: "Which end?" }), " Pick where the joker goes on that run.");
    if (ui.swap) return h("div", { class: "status" }, h("b", { text: "Now tap the meld" }), " where the joker should go. It can go back on the same one.");
    return h("div", { class: "status" }, h("b", { text: "Your turn." }), s.down[my] ? " Play onto any meld, then discard." : " Go down if you can, then discard one card.");
  }
  return h("div", { class: "status" }, h("b", { text: tn }), st === "opening" ? " is opening the round." : st === "draw" ? " is drawing." : " is playing.");
}

// Melds on the table: one compact row per player (a suit mark + their name, then their melds).
// Tap a meld to target it. Rows follow seat order, so a player's row stays in the same place all round.
const SEAT_SUITS = [["♠", ""], ["♥", "red"], ["♣", ""], ["♦", "red"]];
function meldsView(s, my) {
  if (!s.melds.length) return h("div", { class: "empty-table", text: "No melds on the table yet." });
  const wrap = h("div", { class: "melds" });
  s.players.forEach((p, i) => {
    const ms = s.melds.filter(m => m.owner === p.pid);
    if (!ms.length) return;
    const [suit, red] = SEAT_SUITS[i % 4];
    wrap.append(h("div", { class: "mrow" + (p.pid === my ? " mine" : "") },
      h("div", { class: "owner" }, h("span", { class: "suit " + red, "aria-hidden": "true", text: suit + TEXT_STYLE }), h("span", { class: "on", text: p.pid === my ? "You" : p.name })),
      h("div", { class: "meldlist" }, ms.map(m => h("button", {
        class: "meld" + (ui.target === m.id ? " target" : ""), "aria-label": (p.pid === my ? "Your " : p.name + "'s ") + (m.type === "set" ? "set: " : "run: ") + m.cards.map(Engine.label).join(" "),
        onclick: () => onMeldTap(m),
      }, m.cards.map((id, k) => cardEl(id, { size: "mini", as: Engine.isJoker(id) ? Engine.meldSpotLabel(m, k) : null })))))));
  });
  return wrap;
}
// Make the joker swap (end = "high"/"low" for a run, or left out to let the game pick)
function doSwap(meldId, cardId, targetId, end) {
  const my = me(); ui.swapEnd = null;
  act((st, now) => Engine.swapJoker(st, my, meldId, cardId, targetId, now, end)).then(ok => { if (ok) ui.selected = []; render(); });
}
function onMeldTap(m) {
  const s = state, my = me();
  if (ui.swap) {
    const { meldId, cardId } = ui.swap; ui.swap = null; ui.target = null;
    // Work out where the joker could land (same meld allowed); if a run could take it at either end, ask which
    const src = s.melds.find(x => x.id === meldId), slot = src ? Engine.jokerSlotFor(src, cardId) : -1;
    if (src && slot >= 0) {
      const jokerId = src.cards[slot];
      const base = m.id === meldId ? Object.assign({}, src, { cards: src.cards.map((id, i) => i === slot ? cardId : id) }) : m;
      const hi = base.type === "run" ? Engine.tryAddToMeld(base, [jokerId], "high") : null;
      const lo = hi ? Engine.tryAddToMeld(base, [jokerId], "low") : null;
      if (hi && lo && hi.low !== lo.low) { ui.swapEnd = { meldId, cardId, targetId: m.id, hi, lo }; render(); return; }
    }
    doSwap(meldId, cardId, m.id);
    return;
  }
  ui.target = ui.target === m.id ? null : m.id;
  render();
}

// Your hand plus the buttons for what you can do right now
function dock(s, my) {
  const hand = (s.hands[my] || []).slice();
  const staged = ui.builder ? ui.builder.groups.flatMap(g => g.cards) : [];
  const shown = sortHand(hand.filter(id => !staged.includes(id)));
  const turnPid = Engine.current(s), mine = turnPid === my, st = s.turn.stage;
  const sel = ui.selected;
  const d = h("div", { class: "dock" });
  const btns = h("div", { class: "row" });

  if (ui.builder) d.append(builderView(s, my));

  if (mine && st === "draw") {
    const top = s.discard[s.discard.length - 1];
    btns.append(
      h("button", { class: "btn primary", disabled: busy, onclick: () => act((st2, now) => Engine.drawDeck(st2, my, now)) }, s.takeCalls.length ? "Draw from pile (let them TAKE)" : "Draw from pile"),
      top != null ? h("button", { class: "btn", disabled: busy, onclick: () => act((st2, now) => Engine.drawDiscard(st2, my, now)) }, (s.takeCalls.length ? "No, I want the " : "Take the ") + Engine.label(top)) : null);
  } else if (mine && (st === "opening" || st === "play") && !ui.builder) {
    const target = ui.target && s.melds.find(m => m.id === ui.target);
    if (st === "play" && s.down[my] && target && sel.length) {
      const fits = !!Engine.tryAddToMeld(target, sel);
      // A joker added to a run could sit at either end: offer both when both work and give different results
      const hi = target.type === "run" && sel.some(Engine.isJoker) ? Engine.tryAddToMeld(target, sel, "high") : null;
      const lo = hi ? Engine.tryAddToMeld(target, sel, "low") : null;
      const addWith = end => act((st2, now) => Engine.addToMeld(st2, my, target.id, sel.slice(), now, end)).then(ok => { if (ok) { ui.selected = []; ui.target = null; render(); } });
      if (hi && lo && hi.low !== lo.low) {
        const endLabel = m => Engine.rankLabel(m.low) + "–" + Engine.rankLabel(m.low + m.cards.length - 1);
        btns.append(h("button", { class: "btn primary", disabled: busy, onclick: () => addWith("high") }, "Joker on high end (" + endLabel(hi) + ")"),
          h("button", { class: "btn primary", disabled: busy, onclick: () => addWith("low") }, "Joker on low end (" + endLabel(lo) + ")"));
      } else btns.append(h("button", { class: "btn primary", disabled: busy || !fits, onclick: () => act((st2, now) => Engine.addToMeld(st2, my, target.id, sel.slice(), now)).then(ok => { if (ok) { ui.selected = []; ui.target = null; render(); } }) }, fits ? "Add " + sel.length + " to that meld" : "Doesn't fit that meld"));
      if (sel.length === 1 && Engine.jokerSlotFor(target, sel[0]) >= 0)
        btns.append(h("button", { class: "btn", onclick: () => { ui.swap = { meldId: target.id, cardId: sel[0] }; ui.target = null; render(); } }, "Swap for joker"));
    }
    // Go down. With the hint on and the round's melds already in your hand, the button glows and opens with them filled in
    if (st === "play" && !s.down[my]) {
      const found = ui.goDownHint ? canGoDown(s, my) : null;
      btns.append(h("button", { class: "btn" + (found ? " glow" : ""), onclick: () => {
        ui.builder = { groups: found ? found.map(g => ({ type: g.type, cards: g.type === "run" ? Engine.arrangeRun(g.cards).cards : g.cards.slice() })) : [] };
        ui.target = null; ui.selected = []; render();
      } }, found ? "✨ Go down" : "Go down…"));
    }
    // Undo: take back the last thing you laid down this turn (before you discard)
    if (Engine.canUndo(s, my) && !ui.builder) btns.append(h("button", { class: "btn ghost", disabled: busy, onclick: () => act((st2, now) => Engine.undoPlay(st2, my, now)).then(ok => { if (ok) { resetSelection(); render(); } }) }, "↩ Undo"));
    const discardable = sel.length === 1;
    btns.append(h("button", { class: "btn " + (sel.length === 1 ? "primary" : ""), disabled: busy || !discardable, onclick: () => act((st2, now) => Engine.discard(st2, my, sel[0], now)).then(ok => { if (ok) resetSelection(); render(); }) },
      sel.length === 1 ? "Discard " + Engine.label(sel[0]) : "Select 1 card to discard"));
    if (ui.swap) btns.append(h("button", { class: "btn ghost", onclick: () => { ui.swap = null; render(); } }, "Cancel swap"));
    // Swapped joker going onto a run that could take it at either end: choose the end
    if (ui.swapEnd) {
      const se = ui.swapEnd, endLabel = m => Engine.rankLabel(m.low) + "–" + Engine.rankLabel(m.low + m.cards.length - 1);
      btns.replaceChildren(
        h("button", { class: "btn primary", disabled: busy, onclick: () => doSwap(se.meldId, se.cardId, se.targetId, "high") }, "Joker on high end (" + endLabel(se.hi) + ")"),
        h("button", { class: "btn primary", disabled: busy, onclick: () => doSwap(se.meldId, se.cardId, se.targetId, "low") }, "Joker on low end (" + endLabel(se.lo) + ")"),
        h("button", { class: "btn ghost", onclick: () => { ui.swapEnd = null; render(); } }, "Cancel swap"));
    }
  } else if (!mine) {
    if (Engine.canTake(s, my)) {
      const top = s.discard[s.discard.length - 1];
      btns.append(h("button", { class: "btn take", disabled: busy, onclick: () => act((st2, now) => Engine.callTake(st2, my, now)) }, "TAKE the " + Engine.label(top) + " (" + (MAX_TAKES_PER_ROUND - (s.takes[my] || 0)) + " left)"));
    } else if (st === "draw" && s.takeCalls.includes(my)) {
      btns.append(h("div", { class: "muted small", text: s.takeCalls[0] === my ? "You called TAKE. Waiting for " + Engine.nameOf(s, turnPid) + "." : "You called TAKE, but " + Engine.nameOf(s, s.takeCalls[0]) + " called first." }));
    }
  }

  // Hand header: count on the left, a small "Arrange" button on the right that shows/hides the sort toggles
  d.append(h("div", { class: "handhead" },
    h("span", { class: "hc" }, "Your hand · " + hand.length + " cards" + (sel.length ? " · " + sel.length + " selected" : ""),
      ui.goDownHint && canGoDown(s, my) ? h("span", { class: "hint", text: " ✨ You can go down!" }) : null),
    h("button", { class: "chipbtn" + (ui.handMenu ? " on" : ""), "aria-expanded": String(!!ui.handMenu), onclick: () => { ui.handMenu = !ui.handMenu; local.set("sevens.handMenu", ui.handMenu); render(); } }, "Arrange " + (ui.handMenu ? "▴" : "▾")),
    !ui.handMenu ? null : h("div", { class: "sorts" },
      h("div", { class: "seg", role: "group", "aria-label": "Sort your hand" },
        [["number", "By number"], ["suit", "By suit"]].concat(ui.order[my] ? [["custom", "My order"]] : []).map(([k, lbl]) => h("button", { class: ui.sort === k ? "on" : "", "aria-pressed": String(ui.sort === k), onclick: () => { ui.sort = k; local.set("sevens.sort2", k); render(); } }, lbl))),
      h("div", { class: "seg", role: "group", "aria-label": "Where aces go" },
        [[false, "A low"], [true, "A high"]].map(([k, lbl]) => h("button", { class: ui.acesHigh === k ? "on" : "", "aria-pressed": String(ui.acesHigh === k), onclick: () => { ui.acesHigh = k; local.set("sevens.acesHigh", k); render(); } }, lbl))),
      // Spread / Condensed: condensed overlaps the cards so only each card's corner shows (per phone)
      h("div", { class: "seg", role: "group", "aria-label": "Hand layout" },
        [[false, "Spread"], [true, "Condensed"]].map(([k, lbl]) => h("button", { class: ui.condensed === k ? "on" : "", "aria-pressed": String(ui.condensed === k), onclick: () => { ui.condensed = k; local.set("sevens.condensed", k); render(); } }, lbl))))));
  const freshIds = Engine.freshFor(s, my);   // cards you just drew / picked up / TAKE'd
  const handEl = h("div", { class: "hand" + (ui.condensed ? " tight" : ""), "aria-label": "Your hand. Press and hold a card to drag it to a new spot." }, shown.map(id => {
    const el = cardEl(id, {
      selected: sel.includes(id), fresh: freshIds.includes(id),
      onclick: () => { if (ui.justDragged) return; ui.selected = sel.includes(id) ? sel.filter(x => x !== id) : sel.concat(id); render(); },
    });
    el.dataset.id = id;
    return el;
  }));
  enableHandDrag(handEl, my);
  d.append(handEl);
  if (btns.childNodes.length) d.append(btns);
  return d;
}
// The go-down hint: the round's melds if this hand already has them (cached per hand, since render runs often)
let hintCache = { key: "", found: null };
function canGoDown(s, pid) {
  if (!s || s.phase !== "playing" || s.down[pid] || !s.hands[pid]) return null;
  const key = s.round + ":" + s.hands[pid].slice().sort((a, b) => a - b).join(",");
  if (hintCache.key !== key) hintCache = { key, found: Engine.findMelds(s.hands[pid], Engine.ROUNDS[s.round - 1]) };
  return hintCache.found;
}
// Sort the hand. "By number": A, 2, 3 … K with suits in a fixed order inside each number.
// "By suit": ♠ ♥ ♣ ♦ (alternating colors), A to K inside each suit. Jokers always go last.
// "A low" / "A high" moves aces to before the 2s or after the kings, in either sort.
function sortHand(ids) {
  // Your own dragged order: cards you placed keep their spot, new cards go on the end
  if (ui.sort === "custom") {
    const saved = (ui.order[me()] || []).filter(id => ids.includes(id));
    ui.sort = "number"; const fresh = sortHand(ids.filter(id => !saved.includes(id))); ui.sort = "custom";   // new cards: in number order
    return saved.concat(fresh);
  }
  const suitOrder = { S: 0, H: 1, C: 2, D: 3 };
  const rv = c => (c.rank === 1 && ui.acesHigh ? 14 : c.rank);
  return ids.sort((a, b) => {
    const A = Engine.card(a), B = Engine.card(b);
    if (A.joker || B.joker) return (A.joker - B.joker) || a - b;
    if (ui.sort === "suit") return (suitOrder[A.suit] - suitOrder[B.suit]) || (rv(A) - rv(B)) || a - b;
    return (rv(A) - rv(B)) || (suitOrder[A.suit] - suitOrder[B.suit]) || a - b;
  });
}

/* ---------- Press and hold a card, then drag it to a new spot in your hand ----------
   A quick tap still selects. Holding still for HOLD_MS picks the card up; moving your finger
   before that scrolls the page as normal. Dropping saves your order on this phone and switches
   the hand to "My order" until you tap By number / By suit again. */
const HOLD_MS = 300;
function enableHandDrag(handEl, pid) {
  // Stop the page from scrolling while a card is being dragged (iOS needs a non-passive listener)
  handEl.addEventListener("touchmove", e => { if (ui.drag) e.preventDefault(); }, { passive: false });
  handEl.addEventListener("contextmenu", e => e.preventDefault());
  handEl.addEventListener("pointerdown", e => {
    const cardNode = e.target.closest(".card");
    if (!cardNode || ui.drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const startX = e.clientX, startY = e.clientY;
    let timer = null, lastX = startX, lastY = startY;
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp);
    };
    // Picking the card up: a floating copy follows the finger, the real card stays as a faded placeholder
    const pickUp = () => {
      const r = cardNode.getBoundingClientRect();
      const float = cardNode.cloneNode(true);
      float.classList.add("floating"); float.classList.remove("sel");
      float.style.left = r.left + "px"; float.style.top = r.top + "px";
      document.body.append(float);
      cardNode.classList.add("ghost");
      ui.drag = { node: cardNode, float, dx: startX - r.left, dy: startY - r.top, pendingRender: false };
      if (navigator.vibrate) navigator.vibrate(15);
    };
    // While dragging: move the copy, and slide the placeholder to the spot under the finger
    const onMove = ev => {
      lastX = ev.clientX; lastY = ev.clientY;
      if (!ui.drag) {
        if (Math.hypot(lastX - startX, lastY - startY) > 8) cleanup();   // finger moved first: it's a scroll, not a hold
        return;
      }
      ev.preventDefault();
      const dg = ui.drag;
      dg.float.style.left = (lastX - dg.dx) + "px"; dg.float.style.top = (lastY - dg.dy) + "px";
      const over = document.elementFromPoint(lastX, lastY);
      const other = over && over.closest(".hand .card");
      if (other && other !== dg.node && other.parentNode === handEl) {
        const r = other.getBoundingClientRect();
        handEl.insertBefore(dg.node, lastX < r.left + r.width / 2 ? other : other.nextSibling);
      }
    };
    // Dropping: save the new order and redraw
    const onUp = () => {
      cleanup();
      const dg = ui.drag; if (!dg) return;
      dg.float.remove(); dg.node.classList.remove("ghost");
      ui.drag = null;
      ui.order[pid] = [...handEl.querySelectorAll(".card")].map(n => Number(n.dataset.id));
      local.set("sevens.order", ui.order);
      ui.sort = "custom"; local.set("sevens.sort2", "custom");
      ui.justDragged = true; setTimeout(() => { ui.justDragged = false; }, 50);   // the drop isn't also a tap
      render();
    };
    timer = setTimeout(pickUp, HOLD_MS);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onUp);
  });
}

// Table chat: pinned to the very bottom of the screen, below your cards. It is built once and only
// its message list is refreshed, so the keyboard stays open while the game updates around it.
/* Bottom bar: two tabs, "Chat" (people talking) and "Moves" (game actions), with unread counts.
   It can be hidden down to a thin strip with a small button that still shows both counts.
   Hidden/shown, the open tab and what you've already read are remembered on this phone. */
let chatInput = null, chatList = null, chatMore = null, chatInputRow = null, chatFull = null, chatMini = null, tabChat = null, tabMoves = null, miniBtn = null;
ui.chatHidden = local.get("sevens.chatHidden", false);
ui.chatTab = local.get("sevens.chatTab", "chat");          // "chat" | "moves"
ui.seenChat = local.get("sevens.seenChat", 0);             // time of the newest chat message you've seen
ui.seenMoves = local.get("sevens.seenMoves", 0);           // time of the newest game move you've seen
function unreadChat() { return chat.filter(m => m.t > ui.seenChat && !myPids.includes(m.pid)).length; }
function unreadMoves() { return state && state.log ? state.log.filter(l => l.t > ui.seenMoves).length : 0; }
const badge = n => n ? h("span", { class: "count", text: n > 99 ? "99+" : String(n) }) : null;
function buildChat() {
  const bar = document.getElementById("chatbar");
  chatInput = h("input", { type: "text", id: "chat", placeholder: "Say something to the table", maxlength: "200", autocomplete: "off", enterkeyhint: "send" });
  chatInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); sendChat(); } });
  chatList = h("div", { class: "msgs", "aria-live": "polite" });
  chatMore = h("button", { class: "btn link", onclick: () => { ui.chatOpen = !ui.chatOpen; updateChat(); } });
  const setTab = t => { ui.chatTab = t; local.set("sevens.chatTab", t); updateChat(); };
  const setHidden = v => { ui.chatHidden = v; local.set("sevens.chatHidden", v); updateChat(); };
  tabChat = h("button", { class: "ctab", onclick: () => setTab("chat") });
  tabMoves = h("button", { class: "ctab", onclick: () => setTab("moves") });
  chatInputRow = h("div", { class: "row" }, chatInput, h("button", { class: "btn", onclick: sendChat }, "Send"));
  reactRow = h("div", { class: "reacts", "aria-label": "Reactions: tap, or hold to make it bigger" }, REACTIONS.map(reactButton));
  chatFull = h("div", { class: "chat" },
    h("div", { class: "handhead" }, h("div", { class: "ctabs", role: "tablist" }, tabChat, tabMoves),
      h("div", { class: "row" }, chatMore, h("button", { class: "btn link", "aria-label": "Hide chat", onclick: () => setHidden(true) }, "Hide ▾"))),
    chatList, reactRow, chatInputRow);
  // Hidden: a thin strip with one small button showing both unread counts
  miniBtn = h("button", { class: "minichat", "aria-label": "Show chat and moves", onclick: () => setHidden(false) });
  chatMini = h("div", { class: "chatmini" }, miniBtn);
  bar.append(chatFull, chatMini);
  // keep the hand dock sitting just above the bar, whatever its height
  new ResizeObserver(() => document.documentElement.style.setProperty("--chat-h", bar.offsetHeight + "px")).observe(bar);
}
// One chat line (hand-off invites get a "Take over" button for anyone not already playing)
// A move's text with each card ("10♥", "K♠", "Joker") shown as a little card-colored chip:
// red for ♥ ♦, black for ♠ ♣, on the same cream as the real cards so both colors read on the green table
const CARD_IN_TEXT = /((?:10|[2-9AJQK])[♠♥♦♣]|\bJoker\b)/g;
function moveText(text) {
  return String(text).split(CARD_IN_TEXT).filter(Boolean).map(part => {
    if (!/^((10|[2-9AJQK])[♠♥♦♣]|Joker)$/.test(part)) return part;
    const red = /[♥♦]/.test(part);
    return h("span", { class: "cardtxt" + (red ? " red" : ""), text: part === "Joker" ? "🃏 Joker" : part + TEXT_STYLE });
  });
}
/* ---------- Reactions (Max's request) ----------
   Tap an emoji to send it to the table; press and hold to make it bigger (up to 4× after 3 seconds).
   Everyone sees it float up over the table at that size, and it's kept in the chat. */
const REACTIONS = ["👏", "😂", "😱", "🔥", "😭", "🎉"];
const REACT_MAX = 4, REACT_GROW_MS = 3000;
let reactRow = null;
function reactButton(emoji) {
  const b = h("button", { class: "react", "aria-label": "Send " + emoji, text: emoji });
  let start = 0, raf = 0;
  const sizeNow = () => 1 + (REACT_MAX - 1) * Math.min(1, (Date.now() - start) / REACT_GROW_MS);
  const grow = () => { b.style.transform = "scale(" + (1 + (sizeNow() - 1) * 0.45).toFixed(2) + ")"; raf = requestAnimationFrame(grow); };
  const stop = () => { cancelAnimationFrame(raf); b.style.transform = ""; b.classList.remove("holding"); };
  b.addEventListener("pointerdown", e => { e.preventDefault(); start = Date.now(); b.classList.add("holding"); try { b.setPointerCapture(e.pointerId); } catch (x) {} grow(); });
  b.addEventListener("pointerup", () => { if (!start) return; const size = Math.round(sizeNow() * 10) / 10; start = 0; stop(); sendReaction(emoji, size); });
  b.addEventListener("pointercancel", () => { start = 0; stop(); });
  b.addEventListener("contextmenu", e => e.preventDefault());
  return b;
}
async function sendReaction(emoji, size) {
  if (!backend || !tableApi) return;
  const pid = me() || "guest";
  const name = (state && Engine.seatOf(state, pid) >= 0) ? Engine.nameOf(state, pid) : (local.get("sevens.name", "") || "Guest");
  try { await tableApi.chatSend({ pid, name, react: emoji, size, t: Date.now() }); } catch (e) { showToast("Couldn't send that. Try again."); }
}
// A reaction floating up over the table on every phone
function floatReaction(m) {
  const size = Math.max(1, Math.min(REACT_MAX, Number(m.size) || 1));
  const el = h("div", { class: "floatreact", "aria-hidden": "true" }, h("span", { class: "fe", text: m.react }), h("span", { class: "fn", text: turtle(m.name || "") }));
  el.style.left = (12 + Math.random() * 64) + "%";
  el.querySelector(".fe").style.fontSize = Math.round(40 * size) + "px";
  document.body.append(el);
  setTimeout(() => el.remove(), 2800);
}
function chatLine(m) {
  if (m.react) {   // a reaction in the chat list: the emoji, a little bigger if it was held
    const e = h("span", { class: "remoji", text: m.react }); e.style.fontSize = Math.round(16 * Math.min(2.5, Math.max(1, Number(m.size) || 1))) + "px";
    return h("div", { class: "msg" + (myPids.includes(m.pid) ? " mine" : "") }, h("b", { text: (m.name || "Someone") + ": " }), e);
  }
  const line = h("div", { class: "msg" + (myPids.includes(m.pid) ? " mine" : "") + (m.kind === "handoff" ? " invite" : "") }, h("b", { text: (m.name || "Someone") + ": " }), m.text);
  const stillOpen = m.kind === "handoff" && state && state.handoffs && state.handoffs[m.seat];
  if (stillOpen && !(state && Engine.seatOf(state, me()) >= 0)) line.append(" ", h("button", { class: "btn take mini", onclick: () => { ui.takeover = m.seat; render(); } }, "Take over"));
  else if (m.kind === "handoff") line.append(h("span", { class: "muted", text: stillOpen ? " (waiting for someone)" : " (done)" }));
  return line;
}
function updateChat() {
  const bar = document.getElementById("chatbar");
  bar.hidden = !(loaded && backend);
  if (bar.hidden) return;
  if (!chatInput) buildChat();
  const moves = state && state.log ? state.log : [];
  // Whatever is on screen right now counts as read
  if (!ui.chatHidden) {
    if (ui.chatTab === "chat" && chat.length) { const t = Math.max(...chat.map(m => m.t || 0)); if (t > ui.seenChat) { ui.seenChat = t; local.set("sevens.seenChat", t); } }
    if (ui.chatTab === "moves" && moves.length) { const t = moves[moves.length - 1].t || 0; if (t > ui.seenMoves) { ui.seenMoves = t; local.set("sevens.seenMoves", t); } }
  }
  const uc = unreadChat(), um = unreadMoves();
  bar.classList.toggle("collapsed", ui.chatHidden);
  chatFull.style.display = ui.chatHidden ? "none" : ""; chatMini.style.display = ui.chatHidden ? "" : "none";
  const kids = (...k) => k.filter(Boolean);
  miniBtn.replaceChildren(...kids(h("span", { text: "💬" }), badge(uc), h("span", { class: "sep", text: "·" }), h("span", { text: "🎲" }), badge(um), h("span", { class: "muted", text: " ▴" })));
  if (ui.chatHidden) return;
  tabChat.className = "ctab" + (ui.chatTab === "chat" ? " on" : ""); tabChat.replaceChildren(...kids("💬 Chat", badge(uc)));
  tabMoves.className = "ctab" + (ui.chatTab === "moves" ? " on" : ""); tabMoves.replaceChildren(...kids("🎲 Moves", badge(um)));
  tabChat.setAttribute("aria-selected", String(ui.chatTab === "chat")); tabMoves.setAttribute("aria-selected", String(ui.chatTab === "moves"));
  chatInputRow.style.display = ui.chatTab === "chat" ? "" : "none";
  reactRow.style.display = ui.chatTab === "chat" ? "" : "none";
  const items = ui.chatTab === "chat" ? chat : moves;
  const shown = ui.chatOpen ? items.slice(-30) : items.slice(-2);
  chatList.className = "msgs" + (ui.chatOpen ? " open" : "");
  chatList.replaceChildren(...(shown.length
    ? shown.map(x => ui.chatTab === "chat" ? chatLine(x) : h("div", { class: "msg move" }, ...moveText(x.m)))
    : ui.chatTab === "chat" ? [] : [h("div", { class: "none", text: "No moves yet." })]));   // empty chat takes no room (the typing box says what it's for)
  chatMore.hidden = items.length <= 2;
  chatMore.textContent = ui.chatOpen ? "Show less" : "Show more";
  chatList.scrollTop = chatList.scrollHeight;
}
async function sendChat() {
  const text = chatInput.value.trim().slice(0, 200);
  if (!text || !backend) return;
  const pid = me() || "guest";
  const name = (state && Engine.seatOf(state, pid) >= 0) ? Engine.nameOf(state, pid) : (local.get("sevens.name", "") || "Guest");
  chatInput.value = "";
  try { await tableApi.chatSend({ pid, name, text, t: Date.now() }); }
  catch (e) { chatInput.value = text; showToast("Couldn't send that message. Try again."); }
}

// Building the round's melds before going down (nothing is saved until "Lay them down")
function builderView(s, my) {
  const req = Engine.ROUNDS[s.round - 1], g = ui.builder.groups, sel = ui.selected;
  const sets = g.filter(x => x.type === "set").length, runs = g.filter(x => x.type === "run").length;
  const ready = sets === req.sets && runs === req.runs;
  const stage = type => {
    const ok = type === "set" ? Engine.validSet(sel) : !!Engine.arrangeRun(sel);
    if (!ok) { showToast(type === "set" ? "A set is 3+ cards of the same rank (jokers wild)." : "A run is 4+ cards in a row of one suit (jokers wild)."); return; }
    const cards = type === "run" ? Engine.arrangeRun(sel).cards : sel.slice();
    g.push({ type, cards }); ui.selected = []; render();
  };
  return h("div", { class: "builder" },
    h("div", { class: "small" }, h("b", { text: "Go down: " }), "need " + Engine.goalText(req) + ". You have " + sets + " set" + (sets === 1 ? "" : "s") + " and " + runs + " run" + (runs === 1 ? "" : "s") + ". Select cards below, then make a set or run."),
    g.length ? h("div", { class: "groups" }, g.map((grp, i) => h("button", { class: "meld", "aria-label": "Remove this " + grp.type, onclick: () => { g.splice(i, 1); render(); } },
      grp.cards.map(id => cardEl(id, { size: "mini" })), h("span", { class: "kind", text: grp.type + " ✕" })))) : null,
    h("div", { class: "row" },
      h("button", { class: "btn", disabled: sel.length < 3 || sets >= req.sets, onclick: () => stage("set") }, "Make set"),
      h("button", { class: "btn", disabled: sel.length < 4 || runs >= req.runs, onclick: () => stage("run") }, "Make run")),
    h("div", { class: "row" },
      h("button", { class: "btn primary", disabled: !ready || busy, onclick: () => act((st, now) => Engine.goDown(st, my, g.map(x => ({ type: x.type, cards: x.cards })), now)).then(ok => { if (ok) { ui.builder = null; ui.selected = []; } render(); }) }, "Lay them down"),
      h("button", { class: "btn ghost", onclick: () => { ui.builder = null; render(); } }, "Cancel")));
}

/* ---------- Round results and final standings ---------- */
// Which results sheet is showing (so closing one round's scores doesn't hide the next round's)
function sheetKey(s) { return s.phase + ":" + s.round + ":" + (s.gameId || s.gameStarted || ""); }
function closeSheet() { ui.closedSheet = sheetKey(state); render(); }
function closeBtn() { return h("button", { class: "iconbtn closex", "aria-label": "Close and look at the table", onclick: closeSheet }, "✕"); }
// The slim bar shown after closing the results: reopen them, or go on
function resultsBar(s) {
  const reopen = h("button", { class: "btn", onclick: () => { ui.closedSheet = null; render(); } }, s.phase === "gameOver" ? "🏆 Results" : "📋 Scores");
  const next = s.phase === "gameOver" ? null
    : h("button", { class: "btn primary", disabled: busy, onclick: () => act((st, now) => Engine.nextRound(st, now)) }, s.round >= 7 ? "See final results" : "Deal round " + (s.round + 1));
  return h("div", { class: "resultsbar" }, h("span", { class: "rt", text: s.phase === "gameOver" ? "Game over" : "Round " + s.round + " is over" }), h("div", { class: "row" }, reopen, next));
}
function scoreSheet(s) {
  if (s.phase === "gameOver") return gameSummary(s);
  const lr = s.lastRound, over = s.phase === "gameOver";
  const win = over ? Engine.winners(s) : [];
  const rows = s.players.map(p => ({ p, last: lr ? lr.points[p.pid] : 0, tot: Engine.total(s, p.pid) })).sort((a, b) => a.tot - b.tot);
  const title = over ? (win.length > 1 ? "Tie! " : "") + win.map(pid => Engine.nameOf(s, pid)).join(" & ") + (win.length > 1 ? " win" : " wins") : lr && lr.winner ? Engine.nameOf(s, lr.winner) + " went out" : lr ? "Round ended by vote" : "Round over";
  return h("div", { class: "overlay" }, h("div", { class: "sheet", role: "dialog", "aria-label": "Scores" },
    h("div", { class: "row shead" }, h("h2", { text: title, style: "flex:1" }), closeBtn()),
    h("p", { class: "muted", text: over ? "Final totals after 7 rounds. Lowest score wins." : "Round " + s.round + " of 7 is done. Points are the cards left in each hand." }),
    h("table", { class: "scores" },
      h("thead", {}, h("tr", {}, h("th", { text: "Player" }), h("th", { class: "num", text: over ? "Last round" : "This round" }), h("th", { class: "num", text: "Total" }))),
      h("tbody", {}, rows.map(r => h("tr", {}, h("td", { text: r.p.name }), h("td", { class: "num", text: String(r.last) }), h("td", { class: "num", text: String(r.tot) }))))),
    over
      ? h("button", { class: "btn primary", disabled: busy, onclick: () => act((st, now) => Engine.backToLobby(st, now)) }, "Back to the lobby")
      : h("button", { class: "btn primary", disabled: busy, onclick: () => act((st, now) => Engine.nextRound(st, now)) }, s.round >= 7 ? "See final results" : "Deal round " + (s.round + 1))));
}

/* ---------- Paused: everyone's turn timed out in a row. Any player picks what happens next ---------- */
function pausedSheet(s) {
  const my = me(), seated = Engine.seatOf(s, my) >= 0;
  const choose = fn => act((st, now) => fn(st, my, now));
  return h("div", { class: "overlay" }, h("div", { class: "sheet", role: "dialog", "aria-label": "Game paused" },
    h("h2", { text: "Game paused" }),
    h("p", { class: "muted", text: "Everyone's turn ran out in a row, so the game stopped. Round " + s.round + " of 7. What next?" }),
    seated ? h("div", { class: "pausebtns" },
      h("button", { class: "btn primary", disabled: busy, onclick: () => choose(Engine.resumeGame) }, "Keep playing"),
      h("button", { class: "btn", disabled: busy, onclick: () => choose(Engine.restartRound) }, "Restart round " + s.round),
      h("button", { class: "btn", disabled: busy, onclick: () => choose(Engine.restartGame) }, "Restart the whole game"),
      h("button", { class: "btn take", disabled: busy, onclick: () => choose(Engine.pausedToLobby) }, "Back to the main menu"))
      : h("p", { class: "muted", text: "A player at the table can pick what happens next." }),
    h("p", { class: "muted small", text: "Restarting the round deals it again and keeps earlier rounds' scores. Restarting the game starts round 1 with everyone's score at 0. The main menu empties the seats so people sit down again." })));
}

/* ---------- End-of-game summary: places, awards, stats, then Ready votes ---------- */
const ORDINAL = n => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
function gameSummary(s) {
  const my = me(), seated = Engine.seatOf(s, my) >= 0;
  const rows = Engine.places(s), aw = Engine.awards(s);
  const names = pids => pids.map(pid => Engine.nameOf(s, pid)).join(" & ");
  const medal = { 1: "🥇", 2: "🥈", 3: "🥉" };
  const win = rows.filter(r => r.place === 1);
  const sec = v => Math.round(v) + "s a turn";
  const award = (icon, what, a, val) => a ? h("div", { class: "award" }, h("span", { class: "what", text: icon + " " + what }), h("span", { class: "who", text: names(a.pids) }), h("span", { class: "val", text: val(a.value) })) : null;
  const sinceEnd = Date.now() - (s.gameOverAt || Date.now()), open = sinceEnd >= SUMMARY_MIN_SECONDS * 1000;
  const ready = !!(s.ready && s.ready[my]), cnt = Engine.readyCount(s), need = Engine.readyNeeded(s);
  return h("div", { class: "overlay" }, h("div", { class: "sheet full", role: "dialog", "aria-label": "Game summary" },
    h("div", { class: "row shead" }, h("h2", { text: (win.length > 1 ? "Tie! " : "") + win.map(r => r.name).join(" & ") + (win.length > 1 ? " win!" : " wins!"), style: "flex:1" }), closeBtn()),
    h("p", { class: "muted small", text: "Final totals after 7 rounds. Lowest score wins." }),
    // 1st to 5th
    h("div", { class: "podium" }, rows.map(r => h("div", { class: "pl" + (r.place === 1 ? " first" : "") },
      h("span", { class: "pos", text: (medal[r.place] || "") + " " + ORDINAL(r.place) }), h("span", { class: "nm", text: r.name }), h("span", { class: "tot", text: r.total + " pts" })))),
    // Awards
    h("div", { class: "awards" },
      award("🐌", "Most points", aw.mostPoints, v => v + " pts"),
      award("⚡", "Fastest turns", aw.fastest, sec),
      award("🐢", "Slowest turns", aw.slowest, sec),
      award("🎁", "Most discards picked up by others", aw.mostTaken, v => v + (v === 1 ? " card" : " cards")),
      award("🃏", "Most jokers", aw.mostJokers, v => v + (v === 1 ? " joker" : " jokers"))),
    // Everyone's numbers
    h("div", { class: "tablewrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Player", "Total", "Avg turn", "Timeouts", "Picked up", "Jokers"].map((t, i) => h("th", { class: i ? "num" : "", text: t })))),
      h("tbody", {}, rows.map(r => { const st = Engine.statsFor(clone(s), r.pid);
        return h("tr", {}, h("td", { text: r.name }), h("td", { class: "num", text: String(r.total) }),
          h("td", { class: "num", text: st.turns ? Math.round(st.turnMs / st.turns / 1000) + "s" : "–" }), h("td", { class: "num", text: String(st.timeouts) }),
          h("td", { class: "num", text: String(st.discardsTaken) }), h("td", { class: "num", text: String(st.jokers) })); })))),
    h("p", { class: "muted small", text: "Picked up = your discards someone else took (drawn or TAKE). " +
      (s.players.filter(p => !History.isTester(p)).length >= 2 && !s.devUsed ? "Saved to Player history." : "Test game, so it isn't saved to Player history.") }),
    // Moving on
    open
      ? h("p", { class: "small", text: cnt + " of " + need + " ready. When " + need + " players tap Ready, everyone goes back to the lobby." })
      : h("p", { class: "small" }, "Take a look! Ready votes count in ", h("b", { id: "summary-left", text: "" }), "."),
    h("p", { class: "muted small" }, "Back to the lobby automatically in ", h("span", { id: "summary-auto", text: "" }), "."),
    h("div", { class: "row" },
      seated ? h("button", { class: "btn " + (ready ? "" : "primary"), disabled: busy, "aria-pressed": String(ready), onclick: () => act((st, now) => Engine.readyUp(st, my, now)) },
        ready ? "✓ Ready (tap to undo) · " + cnt + "/" + need : "Ready for the lobby · " + cnt + "/" + need) : null,
      h("button", { class: "btn", onclick: () => { ui.history = true; render(); } }, "Player history"))));
}

/* ---------- Player history: spreadsheet of every player, past games, cleanup, download ---------- */
/* ---------- Add to Home Screen (Max's request) ----------
   iPhones can't add a web app from a button, so this shows the 3 taps in Safari. Hidden once Sevens
   is already running from the Home Screen, and inside the claude.ai copy (which has its own link). */
function isStandalone() { try { return !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches); } catch (e) { return false; } }
function canInstall() { return !!FIREBASE_CONFIG && !isStandalone(); }
function installSheet() {
  const close = () => { ui.install = false; render(); };
  const step = (n, text) => h("li", {}, h("b", { text: n + ". " }), text);
  return h("div", { class: "overlay", onclick: e => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "sheet", role: "dialog", "aria-label": "Add to Home Screen" },
      h("div", { class: "row shead" }, h("h2", { text: "📲 Add Sevens to your Home Screen", style: "flex:1" }), h("button", { class: "iconbtn closex", "aria-label": "Close", onclick: close }, "✕")),
      h("p", { class: "muted", text: "Sevens then opens full screen with its own card icon, like a regular app." }),
      h("ol", { class: "steps" },
        step(1, "Open this page in Safari (not inside Messages or another app)."),
        step(2, "Tap the Share button: the square with an arrow pointing up, at the bottom of the screen."),
        step(3, "Scroll down and tap \"Add to Home Screen\", then tap Add.")),
      h("p", { class: "muted small", text: "On Android: tap the ⋮ menu in Chrome, then \"Add to Home screen\"." }),
      h("button", { class: "btn primary", onclick: close }, "Got it")));
}

/* ---------- Family stats (Max's request) ----------
   Built from player history (every saved game, all tables): a leaderboard, all-time records and
   head-to-head results (in games two people both played, who finished higher). */
function familyStats(hist) {
  const rows = History.table(hist);
  const games = Object.values(hist.games).sort((a, b) => a.at - b.at);
  const keyOf = p => History.canonical(hist, p.key || History.keyOf(History.cleanName(p.name)));
  const nameOf = k => (hist.players[k] || {}).name || k;
  const rec = { bestGame: null, worstGame: null, mostRoundsOut: null, streak: null, mostJokers: null };
  const streakNow = {}, outs = {};
  games.forEach(g => (g.players || []).forEach(p => {
    const k = keyOf(p);
    if (!rec.bestGame || p.total < rec.bestGame.v) rec.bestGame = { k, v: p.total, at: g.at };
    if (!rec.worstGame || p.total > rec.worstGame.v) rec.worstGame = { k, v: p.total, at: g.at };
    const o = (p.scores || []).filter(x => x === 0).length;          // rounds where they went out (scored 0)
    if (!rec.mostRoundsOut || o > rec.mostRoundsOut.v) rec.mostRoundsOut = { k, v: o, at: g.at };
    outs[k] = (outs[k] || 0) + o;
    streakNow[k] = p.place === 1 ? (streakNow[k] || 0) + 1 : 0;      // wins in a row (counting only games they played)
    if (!rec.streak || streakNow[k] > rec.streak.v) rec.streak = { k, v: streakNow[k] };
  }));
  rows.forEach(r => { if (!rec.mostJokers || r.jokers > rec.mostJokers.v) rec.mostJokers = { k: r.key, v: r.jokers }; });
  // head to head: h2h[a][b] = { w, l, t } for a against b
  const h2h = {};
  games.forEach(g => { const ps = (g.players || []).map(p => ({ k: keyOf(p), place: p.place }));
    ps.forEach(a => ps.forEach(b => { if (a.k === b.k) return; const x = ((h2h[a.k] = h2h[a.k] || {})[b.k] = h2h[a.k][b.k] || { w: 0, l: 0, t: 0 });
      if (a.place < b.place) x.w++; else if (a.place > b.place) x.l++; else x.t++; })); });
  return { rows, rec, h2h, outs, nameOf, games: games.length };
}
function statsSheet() {
  const close = () => { ui.stats = false; render(); };
  const st = familyStats(history), nm = st.nameOf;
  const fmtDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const recCard = (icon, what, r, val) => r && r.v != null ? h("div", { class: "award" }, h("span", { class: "what", text: icon + " " + what }), h("span", { class: "who", text: turtle(nm(r.k)) }), h("span", { class: "val", text: val(r) })) : null;
  let body;
  if (!st.games) body = [h("p", { class: "muted", text: "No games saved yet. Finish a game with 2 or more real players and the stats start here." })];
  else {
    const me1 = ui.h2hFor && st.rows.some(r => r.key === ui.h2hFor) ? ui.h2hFor : st.rows[0].key;
    const vs = st.h2h[me1] || {};
    body = [
      h("h3", { class: "sh", text: "♠ Leaderboard" }),
      h("div", { class: "tablewrap" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Player", "Games", "Wins", "Win %", "Avg pts", "Rounds won"].map((c, i) => h("th", { class: i ? "num" : "", text: c })))),
        h("tbody", {}, st.rows.map(r => h("tr", {},
          h("td", { text: turtle(r.name) }), h("td", { class: "num", text: String(r.games) }), h("td", { class: "num", text: String(r.wins) }),
          h("td", { class: "num", text: Math.round(100 * r.wins / r.games) + "%" }), h("td", { class: "num", text: String(r.avgScore) }),
          h("td", { class: "num", text: String(st.outs[r.key] || 0) })))))),
      h("h3", { class: "sh", text: "♥ Records" }),
      h("div", { class: "awards" },
        recCard("🏅", "Best game", st.rec.bestGame, r => r.v + " pts · " + fmtDate(r.at)),
        recCard("🔥", "Longest win streak", st.rec.streak && st.rec.streak.v ? st.rec.streak : null, r => r.v + (r.v === 1 ? " win" : " wins in a row")),
        recCard("🚪", "Most rounds won in a game", st.rec.mostRoundsOut, r => r.v + " of 7 · " + fmtDate(r.at)),
        recCard("🃏", "Most jokers (all time)", st.rec.mostJokers, r => r.v + " jokers"),
        recCard("😅", "Roughest game", st.rec.worstGame, r => r.v + " pts · " + fmtDate(r.at))),
      h("h3", { class: "sh", text: "♣ Head to head" }),
      h("div", { class: "seg wrap", role: "group", "aria-label": "Pick a player" }, st.rows.map(r =>
        h("button", { class: r.key === me1 ? "on" : "", "aria-pressed": String(r.key === me1), onclick: () => { ui.h2hFor = r.key; render(); } }, turtle(r.name)))),
      h("div", { class: "h2h" }, Object.keys(vs).length ? Object.keys(vs).sort((a, b) => (vs[b].w - vs[b].l) - (vs[a].w - vs[a].l)).map(k => {
        const x = vs[k];
        return h("div", { class: "h2hrow" }, h("span", { class: "n", text: "vs " + turtle(nm(k)) }),
          h("span", { class: "rec" + (x.w > x.l ? " up" : x.w < x.l ? " down" : ""), text: x.w + "–" + x.l + (x.t ? "–" + x.t : "") }));
      }) : [h("div", { class: "muted small", text: "No games against anyone yet." })]),
      h("p", { class: "muted small", text: "Head to head counts the games two players both played: a win means finishing higher. Shown as wins–losses(–ties). " + st.games + " games saved." }),
    ];
  }
  return h("div", { class: "overlay" }, h("div", { class: "sheet full", role: "dialog", "aria-label": "Family stats" },
    h("div", { class: "row shead" }, h("h2", { text: "🏆 Family stats", style: "flex:1" }), h("button", { class: "iconbtn closex", "aria-label": "Close", onclick: close }, "✕")),
    ...body));
}

function historySheet() {
  const hist = history, rows = History.table(hist);
  const close = () => { ui.history = false; ui.cleanup = false; render(); };
  const games = Object.values(hist.games).sort((a, b) => b.at - a.at);
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const download = () => {
    const blob = new Blob([History.csv(hist)], { type: "text/csv" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "sevens-player-history.csv" });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  const change = fn => backend.historyTransact(fn).catch(e => showToast(e.message || "Couldn't save that."));
  let body;
  if (ui.cleanup) {
    // Cleanup: rename a player, or fold one record into another
    const all = Object.entries(hist.players).map(([key, p]) => ({ key, ...p })).sort((a, b) => a.name.localeCompare(b.name));
    const live = all.filter(p => !p.mergedInto);
    body = [h("p", { class: "muted small", text: "Rename a player, or merge two records that are the same person. Merged games count for the player you pick, and future games under that name go there too." }),
      ...all.map(p => {
        const input = h("input", { type: "text", value: p.name, maxlength: "20", "aria-label": "Name for " + p.name });
        const typed = rows.find(r => r.key === History.canonical(hist, p.key));
        return h("div", { class: "cleanrow" },
          p.mergedInto
            ? h("div", { class: "row" }, h("span", { text: p.name + " → merged into " + ((hist.players[History.canonical(hist, p.key)] || {}).name || "?") }),
                h("button", { class: "btn mini", onclick: () => change(x => History.unmerge(x, p.key)) }, "Undo merge"))
            : h("div", {}, h("div", { class: "row" }, input, h("button", { class: "btn mini", onclick: () => change(x => History.rename(x, p.key, input.value)) }, "Rename")),
                typed ? h("div", { class: "muted small", text: "Typed as: " + typed.names.join(", ") }) : null,
                h("select", { "aria-label": "Merge " + p.name + " into", onchange: e => { if (e.target.value) change(x => History.merge(x, p.key, e.target.value)); } },
                  h("option", { value: "", text: "Merge into another player…" }), live.filter(o => o.key !== p.key).map(o => h("option", { value: o.key, text: o.name })))));
      }),
      h("button", { class: "btn", onclick: () => { ui.cleanup = false; render(); } }, "Done cleaning up")];
  } else {
    body = [
      rows.length ? h("div", { class: "tablewrap" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Player", "Games", "Wins", "Avg place", "Avg score", "Best", "Avg turn", "Timeouts", "Picked up", "Jokers"].map((t, i) => h("th", { class: i ? "num" : "", text: t })))),
        h("tbody", {}, rows.map(r => h("tr", {}, h("td", { text: r.name }),
          [r.games, r.wins, r.avgPlace, r.avgScore, r.best, r.avgTurnSec == null ? "–" : r.avgTurnSec + "s", r.timeouts, r.discardsTaken, r.jokers].map(v => h("td", { class: "num", text: String(v) }))))))) 
        : h("p", { class: "muted", text: "No finished games yet. Stats appear here after your first full game." }),
      games.length ? h("h3", { text: "Past games" }) : null,
      ...games.slice(0, 30).map(g => h("div", { class: "small" }, h("b", { text: fmtDate(g.at) + ": " }),
        (g.players || []).map(p => ORDINAL(p.place) + " " + ((hist.players[History.canonical(hist, p.key)] || {}).name || p.name) + " (" + p.total + ")").join(", "))),
      h("div", { class: "row" },
        h("button", { class: "btn", disabled: !games.length, onclick: download }, "Download spreadsheet"),
        h("button", { class: "btn", disabled: !rows.length, onclick: () => { ui.cleanup = true; render(); } }, "Clean up names"))];
  }
  return h("div", { class: "overlay", onclick: e => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "sheet full", role: "dialog", "aria-label": "Player history" },
      h("div", { class: "row", style: "justify-content: space-between" }, h("h2", { text: ui.cleanup ? "Clean up names" : "Player history" }),
        h("button", { class: "iconbtn", "aria-label": "Close player history", onclick: close }, "✕")),
      ...body));
}

// Menu buttons for stepping out: post an invite in the chat, or cancel it
function handoffControls(s) {
  const my = me();
  if (s.phase === "lobby" || Engine.seatOf(s, my) < 0) return null;
  const open = s.handoffs && s.handoffs[my];
  const invite = async () => {
    if (await act((st, now) => Engine.inviteHandoff(st, my, now))) {
      try { await tableApi.chatSend({ kind: "handoff", seat: my, pid: my, name: Engine.nameOf(state, my), text: "has to step out. Can someone take over my hand?", t: Date.now() }); } catch (e) {}
      ui.menu = false; render();
    }
  };
  return h("div", { class: "seats" },
    h("div", { class: "muted small", text: open ? "Your hand-off invite is in the chat. Keep playing until someone takes over." : "Need to step out? Invite someone to take over your hand. Your cards, score and turn stay as they are." }),
    open ? h("button", { class: "btn", onclick: () => act((st, now) => Engine.cancelHandoff(st, my, now)) }, "Cancel hand-off, I'm staying")
         : h("button", { class: "btn", onclick: invite }, "Hand off my seat"));
}

/* ---------- Taking over someone's hand: pick your name ---------- */
let takeInput = null;
function takeoverSheet(s) {
  const p = s.players.find(x => x.pid === ui.takeover);
  if (!p || !(s.handoffs && s.handoffs[p.pid])) { ui.takeover = null; return null; }
  if (!takeInput) { takeInput = h("input", { type: "text", id: "takeover-name", placeholder: "Your name", maxlength: "20", autocomplete: "nickname" }); takeInput.value = local.get("sevens.name", ""); }
  const original = p.origName || p.name;
  const go = async () => {
    const name = takeInput.value.trim(); if (!name) { showToast("Type your name first."); return; }
    const token = newPid();
    local.set("sevens.name", name);
    if (await act((st, now) => Engine.takeOver(st, p.pid, name, token, now))) { saveToken(p.pid, token); adoptPid(p.pid); ui.takeover = null; ui.watching = false; resetSelection(); render(); }
  };
  return h("div", { class: "overlay" }, h("div", { class: "sheet", role: "dialog", "aria-label": "Take over a hand" },
    h("h2", { text: "Take over " + original + "'s hand" }),
    h("p", { class: "muted", text: "You'll play their cards, score and turns from here. Your name will show as \"Your name (" + original + ")\"." }),
    takeInput,
    h("div", { class: "row" }, h("button", { class: "btn primary", disabled: busy, onclick: go }, "Take over"), h("button", { class: "btn ghost", onclick: () => { ui.takeover = null; render(); } }, "Cancel"))));
}

/* ---------- Hidden test tools: only shown to a player named "test…" ---------- */
function testTools(s, my) {
  const canSkip = s.phase === "playing" || s.phase === "roundOver" || s.phase === "paused";
  const lastRound = s.phase === "playing" ? s.round - 1 : s.round;   // rounds that have points so far
  const skip = r => act((st, now) => Engine.devSkipToRound(st, my, r, now)).then(ok => { if (ok) { resetSelection(); ui.menu = false; render(); } });
  const grid = lastRound > 0 ? h("div", { class: "tablewrap" }, h("table", {},
    h("thead", {}, h("tr", {}, h("th", { text: "Player" }), Array.from({ length: lastRound }, (_, i) => h("th", { class: "num", text: "R" + (i + 1) })))),
    h("tbody", {}, s.players.map(p => h("tr", {}, h("td", { text: p.name }),
      Array.from({ length: lastRound }, (_, i) => {
        const inp = h("input", { type: "number", inputmode: "numeric", min: "0", class: "pts", value: String((s.scores[p.pid] || [])[i] || 0), "aria-label": p.name + " round " + (i + 1) + " points" });
        inp.addEventListener("change", () => act((st, now) => Engine.devSetPoints(st, my, p.pid, i, inp.value, now), { quiet: false }));
        return h("td", { class: "num" }, inp);
      })))))) : h("div", { class: "muted small", text: "Points can be edited once a round has finished." });
  return h("div", { class: "group" }, h("h3", { text: "🛠 Test tools" }),
    h("div", { class: "muted small", text: "Only test players see this. Games changed here aren't saved to Player history." }),
    canSkip ? h("div", { class: "row rounds" }, h("span", { class: "small", text: "Skip to round:" }),
      Array.from({ length: 7 }, (_, i) => h("button", { class: "btn mini" + (s.round === i + 1 ? " primary" : ""), disabled: busy, onclick: () => skip(i + 1) }, String(i + 1)))) : null,
    h("div", { class: "small", text: "Points by round (change a number, then tap away):" }), grid);
}

/* ---------- Settings button (top right) ---------- */
function settingsButton() {
  return h("button", { class: "iconbtn", "aria-label": "Settings", onclick: () => { ui.menu = true; render(); } }, "⚙︎");
}

/* ---------- Timer vote banner: shown to everyone while a vote is open ---------- */
function voteBanner(s) {
  const v = s.timerVote; if (!v || Date.now() > v.ends) return null;
  const my = me(), seated = Engine.seatOf(s, my) >= 0;
  const yes = Object.keys(v.yes || {}).length, need = Engine.votesNeeded(s);
  const mine = v.yes && v.yes[my] ? "yes" : v.no && v.no[my] ? "no" : null;
  const vote = yesVote => act((st, now) => Engine.voteTimer(st, my, yesVote, now));
  return h("div", { class: "vote", role: "status" },
    h("div", {}, h("b", { text: Engine.nameOf(s, v.by) }), " wants turns to be ", h("b", { text: v.secs + " seconds" }),
      " (now " + Engine.turnLength(s) + "). " + yes + " of " + need + " yes votes so far · ", h("span", { id: "vote-left", text: "" }), " left"),
    seated ? h("div", { class: "row" },
      h("button", { class: "btn" + (mine === "yes" ? " primary" : ""), disabled: busy, "aria-pressed": String(mine === "yes"), onclick: () => vote(true) }, "Yes"),
      h("button", { class: "btn" + (mine === "no" ? " take" : ""), disabled: busy, "aria-pressed": String(mine === "no"), onclick: () => vote(false) }, "No")) : null);
}

// Ending a stuck round (Max's rule): once everyone is down, anyone can ask; every player must say yes
function endRoundBanner(s) {
  if (s.phase !== "playing") return null;
  const my = me(), seated = Engine.seatOf(s, my) >= 0, v = s.endVote;
  if (!v) {
    if (!seated || !Engine.canAskEndRound(s, my)) return null;
    return h("div", { class: "endask" }, h("button", { class: "btn link", disabled: busy,
      onclick: () => act((st, now) => Engine.proposeEndRound(st, my, now)) }, "Nobody can go out? Vote to end the round"));
  }
  if (Date.now() > v.ends) return null;
  const waiting = Engine.endVoteWaiting(s);
  const mine = v.yes && v.yes[my] ? "yes" : v.no && v.no[my] ? "no" : null;
  const vote = yesVote => act((st, now) => Engine.voteEndRound(st, my, yesVote, now));
  return h("div", { class: "vote", role: "status" },
    h("div", {}, h("b", { text: Engine.nameOf(s, v.by) }), " wants to end the round here. Everyone counts the cards left in hand. ",
      "Everyone has to agree" + (waiting.length ? " (waiting on " + waiting.map(p => p.name).join(", ") + ")" : "") + " · ", h("span", { id: "endvote-left", text: "" }), " left"),
    seated ? h("div", { class: "row" },
      h("button", { class: "btn" + (mine === "yes" ? " primary" : ""), disabled: busy, "aria-pressed": String(mine === "yes"), onclick: () => vote(true) }, "Yes, end it"),
      h("button", { class: "btn" + (mine === "no" ? " take" : ""), disabled: busy, "aria-pressed": String(mine === "no"), onclick: () => vote(false) }, "No, keep playing")) : null);
}

// Bot level picker (speed + smarts), used in the lobby and in the missed-turns vote. Remembered on this phone.
function botLevelPicker() {
  const seg = (key, labels, aria) => h("div", { class: "seg", role: "group", "aria-label": aria },
    Object.keys(labels).map(k => h("button", { class: ui.botAi[key] === k ? "on" : "", "aria-pressed": String(ui.botAi[key] === k),
      onclick: () => { ui.botAi = Object.assign({}, ui.botAi, { [key]: k }); local.set("sevens.botAi", ui.botAi); render(); } }, labels[k])));
  return h("div", { class: "botpick" },
    h("div", { class: "row" }, h("span", { class: "muted small", text: "Speed" }), seg("speed", Engine.AI_SPEED_LABEL, "Bot speed")),
    h("div", { class: "row" }, h("span", { class: "muted small", text: "Smarts" }), seg("smarts", Engine.AI_SMARTS_LABEL, "Bot smarts")));
}
// Vote about a player who keeps missing turns: boot them, find a replacement, or let a bot play
function seatVoteBanner(s) {
  const v = s.seatVote; if (!v || Date.now() > v.ends) return null;
  const my = me(), name = Engine.nameOf(s, v.target), need = Engine.seatVotesNeeded(s, v.target);
  const canVote = Engine.seatVoters(s, v.target).some(p => p.pid === my);
  const mine = (v.votes || {})[my];
  const vote = choice => act((st, now) => Engine.voteSeat(st, my, choice, ui.botAi, now));
  const btn = (choice, label, cls) => h("button", { class: "btn" + (mine === choice ? " primary" : "") + (cls ? " " + cls : ""), disabled: busy, "aria-pressed": String(mine === choice), onclick: () => vote(choice) },
    label + " (" + Engine.seatVoteCount(s, choice) + ")");
  return h("div", { class: "vote", role: "status" },
    h("div", {}, h("b", { text: name }), " missed " + ((s.missed || {})[v.target] || 3) + " turns in a row. " + (need === 1 ? "1 vote decides" : need + " votes decide") + " · ", h("span", { id: "seatvote-left", text: "" }), " left"),
    v.target === my ? h("div", { class: "small", text: "Everyone else is deciding. Make a move on your turn to show you're back." })
    : canVote ? h("div", { class: "row" }, btn("boot", "Boot"), btn("replace", "Replace"), btn("bot", "🤖 Bot")) : null,
    canVote && v.target !== my ? botLevelPicker() : null,
    canVote && v.target !== my ? h("div", { class: "muted small", text: "Boot = cards back in the pile · Replace = invite someone · Bot = computer plays until they're back" }) : null);
}

/* ---------- Settings drawer: text size, turn timer, test players, hand-off, end game ---------- */
function settingsDrawer(s) {
  const mine = mySeats(), my = me(), seated = Engine.seatOf(s, my) >= 0;
  const inGame = s.phase !== "lobby";
  const close = () => { ui.menu = false; ui.confirmEnd = false; render(); };
  const v = s.timerVote && Date.now() <= s.timerVote.ends ? s.timerVote : null;
  // Text size (this phone only)
  const sizeSeg = h("div", { class: "seg", role: "group", "aria-label": "Text size" },
    [["small", "Small"], ["medium", "Medium"], ["large", "Large"]].map(([k, lbl]) =>
      h("button", { class: ui.textSize === k ? "on" : "", "aria-pressed": String(ui.textSize === k),
        onclick: () => { ui.textSize = k; local.set("sevens.textSize", k); applyTextSize(); render(); } }, lbl)));
  // Turn timer (whole table): set in the lobby, vote during a game
  const pick = async secs => {
    if (await act((st, now) => Engine.proposeTimer(st, my, secs, now)) && inGame) {
      try { await tableApi.chatSend({ pid: my, name: Engine.nameOf(state, my), text: "wants turns to be " + secs + " seconds. Vote at the top of the table!", t: Date.now() }); } catch (e) {}
      close();
    }
  };
  const timerSeg = h("div", { class: "seg", role: "group", "aria-label": "Turn timer" },
    TIMER_CHOICES.map(sec => h("button", { class: Engine.turnLength(s) === sec ? "on" : "", "aria-pressed": String(Engine.turnLength(s) === sec),
      disabled: busy || !seated || !!v || Engine.turnLength(s) === sec, onclick: () => pick(sec) }, sec + "s")));
  const timerNote = !seated ? "Sit down to change the timer."
    : v ? "A vote for " + v.secs + " seconds is open. Vote at the top of the table."
    : inGame ? "A game is going, so choosing a new time starts a " + TIMER_VOTE_SECONDS + "-second vote. It needs " + Engine.votesNeeded(s) + " yes votes (yours counts) and starts with the next turn."
    : "Applies to everyone at the table.";
  return h("div", { class: "overlay side", onclick: e => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "drawer", role: "dialog", "aria-label": "Settings" },
      h("div", { class: "row", style: "justify-content: space-between" }, h("h2", { text: "Settings" }),
        h("button", { class: "iconbtn", "aria-label": "Close settings", onclick: close }, "✕")),
      h("div", { class: "group" }, h("h3", { text: "Text size" }), sizeSeg, h("div", { class: "muted small", text: "Only changes this phone." })),
      // Turn alerts (only shown once the push helper is set up)
      PUSH_WORKER_URL && FIREBASE_CONFIG ? (() => { const st = Alerts.status(); return h("div", { class: "group" }, h("h3", { text: "🔔 Turn alerts" }),
        h("div", { class: "seg", role: "group", "aria-label": "Turn alerts" }, [[true, "On"], [false, "Off"]].map(([k, lbl]) =>
          h("button", { class: Alerts.on() === k ? "on" : "", "aria-pressed": String(Alerts.on() === k), disabled: k && !st.can, onclick: () => Alerts.setOn(k) }, lbl))),
        h("div", { class: "muted small", text: st.text })); })() : null,
      h("div", { class: "group" }, h("h3", { text: "Go-down hint" }),
        h("div", { class: "seg", role: "group", "aria-label": "Go-down hint" }, [[true, "On"], [false, "Off"]].map(([k, lbl]) =>
          h("button", { class: ui.goDownHint === k ? "on" : "", "aria-pressed": String(ui.goDownHint === k), onclick: () => { ui.goDownHint = k; local.set("sevens.goDownHint", k); render(); } }, lbl))),
        h("div", { class: "muted small", text: "Shows \"✨ You can go down!\" when your hand has this round's melds, and fills them in for you. Only changes this phone." })),
      // Sound check: plays Max's three recordings in a row so you can hear they work on this phone
      h("div", { class: "group" }, h("h3", { text: "Sounds" }),
        h("button", { class: "btn", onclick: () => { if (Sound.muted) Sound.toggle(); Sound.testClips(); setTimeout(render, 500); } }, "🔊 Test sounds"),
        h("div", { class: "muted small", text: "Plays the 3 recordings: your turn, 30 seconds, time's up (" + Sound.clipStatus() + " loaded). No sound? Flip the iPhone's silent switch off and turn the volume up." })),
      h("div", { class: "group" }, h("h3", { text: "Turn timer" }), timerSeg, h("div", { class: "muted small", text: timerNote }),
        h("div", { class: "muted small", text: "When time runs out, the player automatically draws from the pile and discards that card." })),
      inGame && mine.length > 1 ? h("div", { class: "group" }, h("h3", { text: "Players on this phone" }),
        mine.map(p => h("button", { class: "seat", onclick: () => { activePid = p.pid; savePids(); resetSelection(); close(); } }, h("span", { class: "n", text: p.name }), p.pid === me() ? h("span", { class: "badge me", text: "Playing" }) : null))) : null,
      h("div", { class: "group" }, h("h3", { text: "Player history" }),
        h("button", { class: "btn", onclick: () => { ui.menu = false; ui.history = true; render(); } }, "📊 See everyone's stats")),
      h("div", { class: "group" }, h("h3", { text: "Sound" }),
        h("button", { class: "btn", onclick: () => { Sound.toggle(); render(); } }, Sound.muted ? "🔇 Sound is off. Turn it on" : "🔊 Sound is on. Turn it off"),
        h("div", { class: "muted small", text: "No sound? Check that your iPhone's ring/silent switch isn't on silent." })),
      inGame && seated ? h("div", { class: "group" }, h("h3", { text: "Step out" }), handoffControls(s)) : null,
      inGame && Engine.isTestPlayer(s, my) ? testTools(s, my) : null,
      inGame ? h("div", { class: "group" }, h("h3", { text: "Game" }),
        ui.confirmEnd
          ? h("div", { class: "row" }, h("span", { text: "End this game for everyone?" }),
              h("button", { class: "btn take", onclick: () => { ui.menu = false; ui.confirmEnd = false; resetSelection(); act((st, now) => Engine.backToLobby(st, now)); } }, "Yes, end it"),
              h("button", { class: "btn ghost", onclick: () => { ui.confirmEnd = false; render(); } }, "Keep playing"))
          : h("button", { class: "btn", onclick: () => { ui.confirmEnd = true; render(); } }, "End game and go back to the lobby")) : null));
}

