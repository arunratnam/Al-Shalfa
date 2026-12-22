# How to run and update the EZ app without Claude

This guide is for EZ Storage management and for any developer you hire later.
It uses simple English. **No passwords or keys are written here** (this code is on GitHub). Keep those in the company safe.

---

## 1. What the app is made of

| Part | Where it lives | Who owns it |
|---|---|---|
| The app's code | GitHub, repository `arunratnam/Al-Shalfa`, folder `fuel-app/` | the company's GitHub account |
| The data (staff, stock, Goods IN / OUT, customers, bills…) | Google **Firebase**, project `ezfuel-20933` | the company's Google account |
| The web address | **app.ez-storages.com**, domain bought at Namecheap | the company's Namecheap account |
| Android app (EZ-STORAGES.apk) | file `fuel-app/android/EZ-STORAGES.apk`, also Google Play | the company's Google Play account |
| Android signing key | file `EZFuel-signing-key.keystore`, **not on GitHub** | kept by the owner |

**The app does not run on Claude.** If Claude or Anthropic stops, the app and the data keep working.
Only new changes stop until a developer continues.

---

## 2. Keep these safe (do it now)

1. **Accounts:** GitHub, Google (Firebase / Google Cloud), Namecheap, Google Play.
   - Each should be in the company name, with 2-step verification on.
   - Add a **second trusted admin** to each one.
2. **Passwords** are written on paper or in a password manager, kept in the office safe and in one more safe place.
3. **The signing key** `EZFuel-signing-key.keystore` and its password: keep 2 copies, for example 2 USB sticks in 2 different places.
   If it is lost, phones must delete the app and install it again, which loses the data saved on the phone.
4. **A copy of the code**, once a month: GitHub → repository → green **Code** button → **Download ZIP**. Keep it offline.
5. **Data backup:**
   - In the app: More → **Backup to Excel** (admin). Do it every month.
   - Better: ask a developer to turn on Firebase **automatic daily backups** (Firestore "scheduled backups" or "point-in-time recovery").
6. **Bills:** Firebase is on the **Blaze** (pay as you go) plan. Keep the payment card valid, or the app stops. The budget alert email goes to the owner.

---

## 3. How the app is published (normal update)

The code is plain **HTML + JavaScript** (no build tools). The screens are in `fuel-app/web/`.

1. Change the files in `fuel-app/web/`.
2. In `fuel-app/web/sw.js`, raise the number in `CACHE = "ezfuel-vNNN"` by one.
3. Run `python3 fuel-app/tools/make-update.py`. This writes `web/update.json`, which tells the phones a new version is ready.
4. Save the change in git (commit) and **push to the branch `claude/always-on-display-task-ha76x0`**.
5. GitHub publishes it by itself to app.ez-storages.com in about 2 minutes (file `.github/workflows/firebase-hosting.yml`).
6. Phones update by themselves. To check, open Profile → **Check for updates**.

**Test before you publish.** On a PC, run `python3 -m http.server` inside `fuel-app/web` and open it in Chrome at phone size.
Use a test Firebase (the emulator, see `CLAUDE.md` → Testing), not the real data.

---

## 4. Security rules and the server

- **Who can see and change what** is set in `fuel-app/firebase/firestore.rules`.
- When this file changes, it must be **published**. Use either way:
  - Firebase console → Firestore → **Rules** → paste → **Publish**, or
  - on the office PC, run `firebase deploy --only firestore:rules --project ezfuel-20933`.
- **Server functions** (push notifications, delete account, WhatsApp, email, QuickMove) are in `fuel-app/firebase/functions/`.
  Publish them with `firebase deploy --only functions,firestore:rules --project ezfuel-20933`, or with the `EZ-server-update.bat` file on the IT PC.
- If a screen says "permission denied" after an update, the rules were usually **not published yet**.

---

## 5. New Android app (APK) – only when needed

Most changes reach Android phones online (step 3). A new APK is needed only for Android-side changes (camera, location service, notifications).

1. On Ubuntu Linux: `apt-get install aapt apksigner zipalign dalvik-exchange`.
2. Download the Android 15 classes jar `org.robolectric:android-all:15-robolectric-12650502` from Maven Central.
3. In `fuel-app/android/AndroidManifest.xml`, raise `versionCode` by one and set a new `versionName`.
4. Run `ANDROID_ALL=<that jar> KEYSTORE=<EZFuel-signing-key.keystore> ./build.sh` inside `fuel-app/android`.
5. **Always use the same signing key.**
6. Share the new `EZ-STORAGES.apk`. For Google Play, also run `build-aab.sh` and upload `EZ-STORAGES.aab`.

---

## 6. Where to read about every part

- **`fuel-app/TAKEOVER.md`**: the takeover plan – handover box, message to paste into a new AI.
- **`CLAUDE.md`** (top folder): the full map of the app. Every screen, every data collection, every rule, and why it was built that way.
- **`fuel-app/HANDOFF.md`**: release steps, the owner's preferences, what is waiting.
- **`fuel-app/SETUP.md`**: first Firebase setup.
- **`fuel-app/tests/accuracy.js`**: checks the numbers (payroll, overtime, km/L, CBM). Run it after changing any calculation.

A new developer should read `CLAUDE.md` first. Another AI coding tool can also read it and continue.

---

## 7. Who can continue the work

- **Any web developer** who knows JavaScript and Firebase. These skills are very common.
  - When you hire one, give them this file, `CLAUDE.md` and `HANDOFF.md`.
  - Let them start with small fixes, and check each change on a test copy first.
- **Another AI coding tool** can read the same guides.
- **Learning it yourself:** start with free HTML / JavaScript courses (w3schools.com, YouTube), then the Firebase "Get started" guide. Small text and screen changes are possible after a few weeks. Bigger changes need more experience.

**Advice:** find a local developer or IT company **now**, while everything works. Let them learn the app slowly, so they are ready if needed.

---

## 8. If something breaks – first checks

| Problem | First check |
|---|---|
| Nobody can open the app | Firebase bill paid? app.ez-storages.com domain renewed at Namecheap? |
| "Permission denied" | Publish the latest `firestore.rules` (step 4). |
| Phones don't get the new version | Was `update.json` made and pushed? Profile → Check for updates. |
| Notifications / WhatsApp / email stopped | Publish the server functions (step 4). |
| Data deleted by mistake | Restore from the Firebase backup, or from the last Excel backup. |
| A new version is wrong | In GitHub, go back to the last good version of the files and publish again (step 3). |
