// js/settings.js - Game settings (turn timer, bots, Firebase connection). Change numbers here.
// Loaded by index.html in order; tools/build.py joins all files into one page for the Claude copy.
/* =====================================================================
   1. SETTINGS — change these to adjust the game
   ===================================================================== */
const TURN_SECONDS = 120;        // seconds each player gets per turn (lower it for testing)
const BOT_TURN_SECONDS = 6;      // a player named "test bot" plays itself: waits this long, draws, discards a random card
const TIMER_CHOICES = [120, 90, 60, 45]; // turn timer options in Settings (TURN_SECONDS is the starting choice)
const TIMER_VOTE_SECONDS = 60;   // how long a mid-game vote to change the timer stays open
const TIMER_VOTES_NEEDED = 3;
const SUMMARY_MIN_SECONDS = 120; // the end-of-game summary stays up at least this long
const SUMMARY_READY_NEEDED = 3;  // after that, this many "Ready" taps send everyone back to the lobby
const SUMMARY_AUTO_SECONDS = 300; // ...and at this point everyone goes back to the lobby anyway    // yes votes needed to change the timer mid-game (everyone, if fewer players than this)
const WARNING_SECONDS = 30;      // play Max's "30 seconds left" clip when your own turn reaches this many seconds
const MAX_TAKES_PER_ROUND = 3;   // TAKEs each player may make per round
const MIN_PLAYERS = 2;           // the family plays with 5; 2+ lets you test with fewer
const MAX_PLAYERS = 5;
const TABLE_ID = "family";       // one shared table; change to start a separate table
const OTHER_PLAYERS_TIMEOUT_GRACE_MS = 4000; // other phones wait this long past the deadline before acting for an absent player
// Firebase connection (from the Firebase console > Project settings > Your apps > Web app).
// Leave as null to run inside claude.ai instead.
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyC0FQFDXQLbbstXdt1I6o5VT1hMTveoOho",
  authDomain: "sevens-e3cdf.firebaseapp.com",
  databaseURL: "https://sevens-e3cdf-default-rtdb.firebaseio.com",
  projectId: "sevens-e3cdf",
  storageBucket: "sevens-e3cdf.firebasestorage.app",
  messagingSenderId: "707644529725",
  appId: "1:707644529725:web:818462be8548def14d9e54",
};
const FIREBASE_SDK_VERSION = "10.12.2";
// Turn alerts (Web Push). PUSH_WORKER_URL is Max's free Cloudflare Worker that sends the pings;
// leave it "" and the 🔔 switch stays hidden. VAPID_PUBLIC_KEY matches the private key inside that Worker.
const PUSH_WORKER_URL = "https://sevens-push.maxcohen6.workers.dev";
const VAPID_PUBLIC_KEY = "BFefahVJ7iLTBEt8-1psmLlvkRO7r3DMVAsQtZzCJD7tIC8ExG7HHcFqbpoMhUpnDHRdg5kBACxw19jZ0VoOkfE";
const CHAT_KEEP = 50;            // how many recent chat messages are kept

