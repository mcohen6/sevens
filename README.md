# Sevens

A live, shared card table for the family's game of Sevens (a 7-round rummy game played with 2 decks and 4 jokers).

**Play:** https://mcohen6.github.io/sevens/

- Everyone opens the link in Safari, taps "Sit down", and anyone can deal.
- The game state is shared live through a Google Firebase Realtime Database (project `sevens-e3cdf`).
- Settings such as the turn timer (`TURN_SECONDS`, default 120) are in `js/settings.js`.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The page skeleton. Loads the files below in order. |
| `css/styles.css` | The whole look: green felt table, cards, sheets, buttons. |
| `js/settings.js` | Numbers you can change (turn timer, bots, Firebase, turn alerts). |
| `js/rules.js` | The rules of Sevens, as pure functions on the game state. |
| `js/history.js` | Saving finished games and matching player names. |
| `js/online.js` | This phone's seats and the shared live table (Firebase). |
| `js/alerts.js` | Lock-screen alerts: "Your turn" and "someone sat down" (Web Push). |
| `js/screen-state.js` | What only this phone cares about (selected cards, menus). |
| `js/sounds.js` | Sound effects, plus Max's voice clips in `sounds/`. |
| `js/screens.js` | Drawing every screen: lobby, table, hand, sheets, settings. |
| `js/start.js` | Starts the app. |
| `sw.js` | Background helper that shows the alerts. |
| `tools/build.py` | Updates the `?v=` numbers in `index.html` after a change (so phones fetch fresh files), and can build a one-page copy with `--single OUT`. |

After editing any file in `css/` or `js/`, run `python3 tools/build.py` before committing.
