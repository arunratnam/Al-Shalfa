# EZ-STORAGES app – Takeover plan (for a new person or a new AI)

Made 2026-12-22, version facts updated 2027-01-02: app 13.0 (web 8.9.246). **No passwords or keys are in this file** – the code is on GitHub.
Print this page and keep it with the "Handover box" below.

---

## Part A – What the owner prepares now (the "Handover box")

Keep these in **2 safe places** (office safe + one more), on paper or in a password manager, plus 2 USB sticks.

| # | Item | Why it is needed |
|---|---|---|
| 1 | **GitHub** login (account that owns `arunratnam/Al-Shalfa`) + 2-step backup codes | the app's code; pushing publishes the app |
| 2 | **Google account** that owns Firebase project `ezfuel-20933` (+ backup codes) | all data, sign-in, rules, server, hosting, bills |
| 3 | **Namecheap** login (domain `ez-storages.com`) | the address app.ez-storages.com – renew every year |
| 4 | **Google Play Console** login (if the app is on Play) | Android store |
| 5 | **`EZFuel-signing-key.keystore`** file + its password (alias `app`) | every new Android APK must be signed with it, or phones lose their data |
| 6 | Payment card details for Firebase (Blaze plan) and Namecheap | if a bill fails, the app stops |
| 7 | Meta / WhatsApp Business login (if WhatsApp is used) | WhatsApp connection |
| 8 | A monthly **code ZIP** (GitHub → Code → Download ZIP) and the monthly **Excel backup** (app: More → Backup to Excel) | copy of everything, even if an account is lost |
| 9 | Names + phone numbers of the people allowed to take over (see Part D) | so the family / company knows who to call |

**Do these once (strongly advised):**

- Add a **second trusted admin** to GitHub, Google / Firebase and Namecheap (company person, not only you).
- In the app, a **second EZ Management account** already exists (People → second owner) – keep it.
- ✅ **Firestore protection is on (owner, 2026-12-25)**: daily backup kept 98 days, point-in-time recovery 7 days, delete protection.
  Google Cloud → Firestore → (default) → Disaster Recovery. A restore always goes into a NEW database, never over the live one. Login passwords
  (Firebase Authentication) are not in these backups. Still to do: check the first backup is in the list, one test restore, second admin,
  check that Billing no longer says "Free trial" (the trial would end about 27 Feb 2027).
- The Claude API key (App settings → AI) was renewed 2026-12-25, no expiry; change it once a year or when anyone has seen it. It stops
  if its linked account leaves the Claude organization. Never screenshot Firestore Studio `aikeys`, `wakeys`, `qmkeys` (secret keys).
- Make the GitHub repository **private** (GitHub → Settings → General → Danger zone → Change visibility).
- Write a short letter: "If I cannot work, [name] may open the Handover box and give it to [developer / IT company]."

---

## Part B – The 4 documents a new person / AI must read (all in the code)

1. `fuel-app/TAKEOVER.md` – this file (start here).
2. `fuel-app/HANDOFF.md` – how to release, test, publish rules, build the APK, what is waiting, the owner's preferences.
3. `CLAUDE.md` (top folder) – the full map: every screen, every data collection, every rule, and why.
4. `fuel-app/RUN-WITHOUT-CLAUDE.md` – simple guide to keep the app running and what to check when something breaks.

They are updated after **every** change, so they are always current. Nothing important lives only in a chat.

---

## Part C – Message to paste into a new AI (Claude or any coding AI)

Give the AI access to the GitHub repository (or upload the code ZIP), then paste this:

> You are taking over the EZ-STORAGES staff + warehouse app of EZ Storage (Kuwait), a storage and space service provider.
> The code is in GitHub `arunratnam/Al-Shalfa`, release branch `claude/always-on-display-task-ha76x0` (pushing there publishes the live app
> https://app.ez-storages.com). Before doing anything, read in this order: `fuel-app/TAKEOVER.md`, `fuel-app/HANDOFF.md`, `CLAUDE.md`,
> `fuel-app/RUN-WITHOUT-CLAUDE.md`. Rules: customers' goods are worth millions – never change stock, Goods IN / OUT or customer data
> without asking; test every change on the Firebase emulator first (see HANDOFF "Testing"); never put passwords, keys or personal data in
> the code (the repository may be public); ask me when anything is unclear; reply in short, simple English, one step at a time.
> After every change, update `HANDOFF.md` and `CLAUDE.md` with a short note, raise the `sw.js` CACHE number and run
> `python3 fuel-app/tools/make-update.py`. Confirm you have read the four files and tell me the current version from `fuel-app/web/update.json`.

For an Android APK, also give the AI the keystore file (from the Handover box) **only in that chat** – never put it into GitHub.

---

## Part D – If a person (developer / IT company) takes over

- Skills needed: **JavaScript + HTML + Firebase (Firestore, Auth, Cloud Functions)**. No special framework – common skills.
- Give them: Part A items they need (GitHub + Firebase access as a **second admin**, not your own password), and Part B files.
- First week: they read the 4 files, run the app on the emulator, and make one small text change on a test copy. Only then real changes.
- They must keep the same release branch, the same signing key and the same Firebase project – otherwise phones and data break.
- Advice: choose and introduce this person **now**, while everything works.

---

## Part E – Where everything is (quick map)

| What | Where |
|---|---|
| Live app (iPhone / PC) | https://app.ez-storages.com |
| Android app file | `fuel-app/android/EZ-STORAGES.apk` (versionCode 131, version 13.0; next 13.1 / 132) |
| Screens (code) | `fuel-app/web/*.js` – plain JavaScript, no build step |
| Security rules | `fuel-app/firebase/firestore.rules` (publish in Firebase console → Firestore → Rules) |
| Server package | `fuel-app/firebase/ez-storages-server.zip` (run `EZ-server-update.bat` on the IT PC) |
| Data | Firebase project `ezfuel-20933` (Google) |
| Automatic publish | GitHub Actions `.github/workflows/firebase-hosting.yml` |

---

## Part F – Monthly check (5 minutes, owner or IT)

1. Firebase bill paid, Namecheap domain not expiring.
2. App: More → Backup to Excel → keep the file.
3. GitHub → Download ZIP → keep the file.
4. Open the app on one phone: Profile shows the latest version.
5. The Handover box is still complete (Part A).
