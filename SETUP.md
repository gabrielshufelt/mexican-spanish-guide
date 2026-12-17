# Apapachos: setup guide

This takes about 20 minutes, once. You'll need:
- this repo (already done ✅)
- a free [Supabase](https://supabase.com) account
- the file **`vapid-private-key.txt`** that Claude sent you in chat (it is *not* in this repo on purpose)

App: `https://gabrielshufelt.github.io/mexican-spanish-guide/`
Admin dashboard: `https://gabrielshufelt.github.io/mexican-spanish-guide/admin/`

---

## 1. Create the Supabase project
1. Sign up at **supabase.com** → **New project**.
2. Name: `apapachos`. Pick a strong database password (you won't need it again). Region: **Canada (Central)** or **East US**.
3. Wait about 1 minute for it to finish setting up.

## 2. Connect the app to Supabase
1. In Supabase, open **Project Settings → API Keys**. Copy the **Publishable key** (or, on older projects, the `anon` `public` key).
2. Open **Project Settings → Data API** (or the **Connect** button at the top) and copy the **Project URL** (`https://xxxx.supabase.co`).
3. On GitHub, open `config.js` in this repo → ✏️ **Edit** → paste both values over the `PASTE_…` placeholders.
   You can also change `HER_NAME` here (it's how the app greets her). → **Commit changes**.
4. GitHub Pages redeploys within about a minute.

> These two values are meant to be public. The database's security rules decide who can see what.

## 3. Create the database
1. Supabase → **SQL Editor** → **New query**.
2. Paste everything from [`supabase/schema.sql`](supabase/schema.sql).
3. At the bottom, replace `YOUR_EMAIL@example.com` with **your** email (the one you'll use for the admin dashboard).
4. Click **Run**. It should say "Success. No rows returned".

## 4. Create the two accounts (yours and hers)
1. Supabase → **Authentication → Users** → **Add user → Create new user**.
2. Your email and a password. Tick **Auto Confirm User** → **Create user**.
3. Do it again for **her** email and a password you'll give her. Keep it simple; she types it once.
4. Then go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up" → **Save**. Now nobody else can create an account.

> Why passwords and not 6-digit email codes? Supabase's free built-in email only delivers to members of your Supabase team, so codes would never reach her inbox. With accounts you create yourself, nothing needs to be emailed.

## 5. Add the reminder function
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly **`daily-reminder`**.
3. Replace the sample code with everything from [`supabase/functions/daily-reminder/index.ts`](supabase/functions/daily-reminder/index.ts) → **Deploy function**.
4. Open the function → **Details** (settings) → turn **off** "Verify JWT with legacy secret" / "Enforce JWT verification" → **Save**.
   (The function checks for itself who can send a test, and only ever sends her the 10 pm reminder.)
5. **Edge Functions → Secrets** → add three secrets:

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | `BI4wJg-oJ-7nGxNNjbivRY8xNFat2uWJcNvl17D_0tik_3vPInCCraclj2gTCaK9ysYtaVU8so-YgfxQ391z4dQ` |
| `VAPID_PRIVATE_KEY` | the value inside `vapid-private-key.txt` |
| `VAPID_SUBJECT` | `mailto:` + your email, e.g. `mailto:you@gmail.com` |

## 6. Schedule it every hour
1. Find your **project ref**: it's the `xxxx` in `https://xxxx.supabase.co`.
2. **SQL Editor → New query** → paste [`supabase/cron.sql`](supabase/cron.sql), replace `YOUR_PROJECT_REF` → **Run**.

It runs hourly. For each phone, it only sends when it's **10 pm in her time zone** and she **hasn't finished** that day.

## 7. Check your dashboard
Open `…/mexican-spanish-guide/admin/` and sign in with **your** account. Add a few messages now (aim for a week's worth). She gets one each day she finishes.

---

## 8. Her iPhone (do this with her)
Her iPhone needs **iOS 16.4 or newer** for reminders (Settings → General → About → iOS Version).

1. Open **`https://gabrielshufelt.github.io/mexican-spanish-guide/`** in **Safari** (not Chrome; only Safari can add a web app to the Home Screen with notifications).
2. Tap **¡Vamos!**. The app shows how to add it to the Home Screen:
   tap **Share** (square with arrow) → **Add to Home Screen** → **Add**.
3. Close Safari. Open **Apapachos** from her Home Screen.
4. Sign in with **her** email and password.
5. Tap **Turn on reminders** → **Allow**.
6. Follow the Memrise screen: create a free Memrise account (website or app), choose **Spanish (Mexico)**, do the first lesson, come back and tap **"I did my first lesson ✓"**.
7. She lands on Home and starts her first flashcards. 🎉

**Test the reminder:** in your admin dashboard, tap **Send her a test reminder now**. A notification should appear on her phone within a few seconds.

### If something doesn't work
- **No "Turn on reminders" prompt / error**: make sure she opened the app from the Home Screen icon, not Safari. Afterwards you can turn it on from **Mi progreso → Turn on reminders**.
- **Notifications blocked**: iPhone Settings → Notifications → Apapachos → Allow Notifications.
- **No audio on cards**: the 🔊 buttons use the iPhone's built-in Spanish voice. For a Mexican accent, add **Paulina** in Settings → Accessibility → Spoken Content → Voices → Spanish (Mexico). Also check the silent switch.
- **Supabase project "paused"**: free projects pause after a week with no activity. Daily practice keeps it awake; if it ever pauses, press **Restore** in Supabase.
