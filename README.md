# Apapachos 💗

A small, personal web app for learning Mexican Spanish. Every day takes about 20 minutes:

1. **Flashcards with spaced repetition**: 10 new words plus the reviews that are due (20–30 cards). Each word is shown in a natural Mexican example sentence and has audio.
   - **Difícil** → the card comes back after about 5 more cards, and she has to pass it before she's done
   - **Más o menos** → tomorrow, with gaps growing after that (2, 3, 5… days)
   - **Fácil** → in 5 days, then 13, 33…
2. **One Memrise lesson** of Spanish (Mexico). Self-reported.
3. **Rewards**: XP, levels, a 🔥 streak (with one free streak freeze a week), badges, confetti, and a personal message.

A daily push reminder goes out at 10 pm, skipped on days she has already practiced. There's also an admin dashboard (`/admin/`) for writing messages and checking her progress.

**Setup:** see [SETUP.md](SETUP.md).

## Files
- `index.html`, `app.js`, `styles.css`: the app (no build step; plain JS modules)
- `deck.json`: 977 cards (`w` word, `m` meaning, `s` Spanish sentence, `t` translation). Card order is the learning order; don't reorder existing cards, because progress is stored by position. Append new cards at the end.
- `config.js`: Supabase URL/key, names, settings
- `admin/`: the dashboard
- `supabase/`: database schema, reminder function, hourly schedule

## Credits
Word selection and order is based on the Spanish frequency data from Jeff Doozan's
[spanish_data](https://github.com/doozan/spanish_data) / [6001_Spanish](https://github.com/doozan/6001_Spanish)
(CC BY 4.0), curated for Mexican usage. Definitions and example sentences were written for this app.
