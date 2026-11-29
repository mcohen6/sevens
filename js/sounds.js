// js/sounds.js - Sounds: effects made in the browser plus Max's recorded clips in sounds/.
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   5b. SOUNDS — short effects made in the browser (no sound files to load).
   iPhones only allow sound after the first tap on the page, and the
   ring/silent switch mutes web sounds, so the first tap "unlocks" audio.
   ===================================================================== */
// Max's recorded "your turn" clip (2.4 s, trimmed from his upload), kept in sounds/ (phones cache it; the one-page Claude copy embeds it).
// All three are MP3, which every iPhone decodes reliably (the original .m4a files are kept in project files).
const YOUR_TURN_CLIP = "sounds/your-turn.mp3";
// Max's "30 seconds left" warning clip (3.3 s, trimmed from his upload)
const WARNING_CLIP = "sounds/warning.mp3";
// Max's "time's up" clip (2.4 s, trimmed from his upload)
const TIMES_UP_CLIP = "sounds/times-up.mp3";

const Sound = (() => {
  let ctx = null, muted = local.get("sevens.muted", false), loadingClips = false;
  const clips = { yourTurn: null, warning: null, timesUp: null };   // decoded recordings, filled in after the first tap
  // Decode one recording (null if the phone can't decode it)
  async function decode(url) {
    try {
      const data = await (await fetch(url)).arrayBuffer();
      return await new Promise((ok, bad) => { const p = ctx.decodeAudioData(data, ok, bad); if (p && p.then) p.then(ok, bad); });
    } catch (e) { return null; }
  }
  // Decode the recorded clips once the audio engine exists. Anything that fails is tried again on the next tap.
  const CLIP_URLS = { yourTurn: YOUR_TURN_CLIP, warning: WARNING_CLIP, timesUp: TIMES_UP_CLIP };
  async function loadClip() {
    if (loadingClips || !ctx) return; loadingClips = true;
    for (const k of Object.keys(CLIP_URLS)) if (!clips[k]) clips[k] = await decode(CLIP_URLS[k]);
    loadingClips = false;
  }
  // Backup player for the recordings: plain <audio> tags, "unlocked" by playing them silently during the first tap
  // (iPhones only let a page start sound after a tap). Used if the audio engine couldn't decode a clip.
  const tags = {};
  function unlockTags() {
    for (const k of Object.keys(CLIP_URLS)) {
      if (tags[k]) continue;
      try { const a = new Audio(CLIP_URLS[k]); a.preload = "auto"; a.muted = true; const p = a.play(); if (p && p.then) p.then(() => { a.pause(); a.currentTime = 0; a.muted = false; }, () => {}); tags[k] = a; } catch (e) {}
    }
  }
  function playTag(k) { const a = tags[k]; if (!a) return false; try { a.muted = false; a.currentTime = 0; const p = a.play(); if (p && p.catch) p.catch(() => {}); return true; } catch (e) { return false; } }
  function playBuffer(buf, vol = 1) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = vol; src.connect(g).connect(ctx.destination); src.start();
  }
  // Create the audio engine on the first tap anywhere (required by iOS Safari)
  // iPhones also pause the audio engine ("interrupted") after a call, a notification, or locking the screen,
  // so every tap, and coming back to the page, wakes it up again.
  function unlock() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; } }
    if (ctx && ctx.state !== "running") { try { ctx.resume(); } catch (e) {} }
    unlockTags();
    loadClip();
  }
  ["touchstart", "touchend", "click", "keydown"].forEach(ev => document.addEventListener(ev, unlock, { capture: true }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && ctx && ctx.state !== "running") { try { ctx.resume(); } catch (e) {} } });
  // One soft tone: frequency (Hz), start delay (s), length (s), wave shape, loudness
  function tone(freq, at, len, type = "sine", vol = 0.18, slideTo = null) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02);
  }
  // A short burst of noise, like a card sliding on felt
  function swish(at, len, vol = 0.12) {
    const t = ctx.currentTime + at, n = Math.floor(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = 2500; g.gain.value = vol;
    src.connect(f).connect(g).connect(ctx.destination); src.start(t);
  }
  // A card sliding: noise through a filter that sweeps from bright to soft, fading in then out
  function slide(at, len, vol = 0.14) {
    const t = ctx.currentTime + at, n = Math.floor(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = "lowpass"; f.Q.value = 0.8;
    f.frequency.setValueAtTime(6500, t); f.frequency.exponentialRampToValueAtTime(1200, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + len * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(ctx.destination); src.start(t); src.stop(t + len + 0.02);
  }
  // The game's sound effects
  const effects = {
    // Max's three recordings: the audio engine if the clip decoded, else the <audio> backup, else a chime
    yourTurn: () => { if (clips.yourTurn) playBuffer(clips.yourTurn); else if (!playTag("yourTurn")) { tone(660, 0, 0.18); tone(880, 0.12, 0.28); } },
    warning: () => { if (clips.warning) playBuffer(clips.warning); else if (!playTag("warning")) { tone(880, 0, 0.15); tone(880, 0.2, 0.15); } },
    timesUp: () => { if (clips.timesUp) playBuffer(clips.timesUp); else if (!playTag("timesUp")) tone(440, 0, 0.5, "sine", 0.15, 220); },
    // Drawing a card: a soft slide off the pile, a little "flip", then a warm pop as it lands in your hand
    draw: () => {
      slide(0, 0.16, 0.16);                                     // card sliding off the deck (bright to soft)
      tone(1400, 0.13, 0.05, "triangle", 0.05, 900);            // the flick of the card turning over
      tone(330, 0.17, 0.12, "sine", 0.16, 220);                 // soft "thup" as it lands
      tone(1047, 0.19, 0.22, "sine", 0.05); tone(1568, 0.22, 0.25, "sine", 0.035);   // tiny sparkle on top
    },
    discard: () => { swish(0, 0.08, 0.14); tone(180, 0, 0.08, "triangle", 0.12); },       // card snap on table
    take: () => { tone(520, 0, 0.12, "square", 0.08); tone(520, 0.15, 0.12, "square", 0.08); tone(780, 0.3, 0.2, "square", 0.08); }, // "TAKE!" call
    goDown: () => { [523, 659, 784].forEach((f, i) => tone(f, i * 0.07, 0.4, "triangle", 0.12)); },       // rising chord
    play: () => tone(988, 0, 0.09, "triangle", 0.1),                                      // click onto a meld
    tick: () => tone(1200, 0, 0.05, "square", 0.05),
    chat: () => { tone(1320, 0, 0.07, "sine", 0.09); tone(1760, 0.07, 0.09, "sine", 0.07); },          // new chat message                                      // last seconds of your turn
    roundWin: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, "triangle", 0.14)); }, // you went out
    roundEnd: () => { tone(440, 0, 0.25, "sine", 0.12, 330); },                             // someone else went out
    // Deck being shuffled (between rounds): a riffle of quick card flicks, then the cards squaring up
    shuffle: () => {
      for (let i = 0; i < 26; i++) swish(i * 0.032 + Math.random() * 0.01, 0.022, 0.05 + Math.random() * 0.03);
      for (let i = 0; i < 22; i++) swish(0.95 + i * 0.03 + Math.random() * 0.01, 0.022, 0.05 + Math.random() * 0.03);
      swish(1.7, 0.28, 0.09);
    },
    gameOver: () => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.14, 0.4, "triangle", 0.14)); },
  };
  return {
    play(name) {
      if (muted || !ctx || !effects[name]) return;
      const go = () => { try { effects[name](); } catch (e) {} };
      if (ctx.state === "running") return go();
      // woken from an interruption without a tap: try to resume, and play if that works
      try { const p = ctx.resume(); if (p && p.then) p.then(() => { if (ctx.state === "running") go(); }, () => {}); } catch (e) {}
    },
    // For the Settings "Test sounds" button: how many of Max's recordings are ready, and play them in a row
    clipStatus() { return Object.keys(CLIP_URLS).filter(k => clips[k]).length + " of 3"; },
    testClips() { unlock(); ["yourTurn", "warning", "timesUp"].forEach((k, i) => setTimeout(() => this.play(k), i * 3600)); },
    get muted() { return muted; },
    get ready() { return !!ctx && ctx.state === "running"; },   // sound is unlocked on this phone (after the first tap)
    toggle() { muted = !muted; local.set("sevens.muted", muted); unlock(); if (!muted) this.play("play"); },
  };
})();

// Compare the table before and after a change and play the matching sound (at most one per change)
let soundPrev = null;
function playSoundsFor(prev, next) {
  if (!prev || !next || (next.seq || 0) <= (prev.seq || 0)) return;
  const my = me();
  if (next.phase === "playing" && (next.deals || 0) > (prev.deals || 0)) {
    Sound.play("shuffle");
    if (myPids.includes(Engine.current(next))) setTimeout(() => Sound.play("yourTurn"), 2200);   // the dealer opens the round
    return;
  }
  if (next.phase === "gameOver" && prev.phase !== "gameOver") return Sound.play("gameOver");
  if (next.phase === "roundOver" && prev.phase === "playing") return Sound.play(next.lastRound && myPids.includes(next.lastRound.winner) ? "roundWin" : "roundEnd");
  if (next.phase !== "playing" || prev.phase !== "playing") return;
  if ((next.takeCalls || []).length > (prev.takeCalls || []).length) return Sound.play("take");
  const pd = Object.keys(prev.down || {}).filter(k => prev.down[k]).length, nd = Object.keys(next.down || {}).filter(k => next.down[k]).length;
  if (nd > pd) return Sound.play("goDown");
  const meldCards = st => (st.melds || []).reduce((a, m) => a + m.cards.length, 0);
  if (meldCards(next) > meldCards(prev)) return Sound.play("play");
  const turnPid = Engine.current(next);
  // "your turn" for any seat this phone plays (a phone holding test seats hears it for each of them)
  if (next.turn.seat !== (prev.turn && prev.turn.seat) && myPids.includes(turnPid) && !Engine.aiOf(next, turnPid)) return Sound.play("yourTurn");
  if ((next.discard || []).length > (prev.discard || []).length) return Sound.play("discard");
  if (prev.turn && prev.turn.stage === "draw" && next.turn.stage === "play") return Sound.play("draw");
}

