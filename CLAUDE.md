# Al-Shalfa repository – project guide

Read this first. It describes what is in this repository and how to build and update it.

**Someone else taking over (person or AI)? Start with `fuel-app/TAKEOVER.md`.** **Running without Claude? Read `fuel-app/RUN-WITHOUT-CLAUDE.md`.** **New chat? Read `fuel-app/HANDOFF.md` first** – release branch `claude/always-on-display-task-ha76x0` (push there to publish),
release flow, rules publishing, APK signing, emulator testing, what is waiting on the owner and his preferences.

## Working with the owner (read every new chat)

- The owner (IT support at EZ Storage, main owner in the app) builds this app **only with Claude** – no other AI tools (owner, 2026-12-21: "you and me only").
  Claude does not remember past chats: this file, `fuel-app/HANDOFF.md` and `fuel-app/RUN-WITHOUT-CLAUDE.md` are the shared memory – keep them updated after every change.
- Customers' goods are worth millions: be very careful, test every change on the emulator before publishing, never change stock / Goods IN / OUT /
  customer data without asking, ask first when anything is unclear. The company is a storage and space service provider (not a stock owner) and plans
  many more warehouses (general, frozen …) – build for growth (DHL-level WMS, strong data, digital reports).
- Reply in very short, simple English, one step at a time; the owner sends phone screenshots.
- Safety plan agreed 2026-12-21: company accounts + second admin, 2 copies of the signing key, monthly code ZIP, Firebase automatic daily backups,
  GitHub repository private (the owner does these two in the consoles – this session can't change repo settings).

## Projects

| Folder | What it is |
|---|---|
| `fuel-app/` | **EZ Staff** (was EZ Fuel) – EZ Storage staff app: attendance, overtime, payroll, fuel bills and claims (main, in production) |
| `android-app/` | **Always On Tasks** – Android floating checklist app |
| `windows-app/` | Always On Tasks for Windows (C# WinForms, built with Mono) |
| `aod.html` | Always-on-display web page |
| `index.html` | the original Al Shalfa website |

## Always On Tasks – Password Vault (2.1, versionCode 4, owner 2026-12-22)

- `android-app/` (package `com.alshalfa.tasks`, owner's own phone only). Home → "🔐 Password Vault" → `VaultActivity`: logins for social media,
  email, CCTV (per warehouse: device, brand, model, serial, IP, HTTP / server / RTSP ports, public IP / DDNS, admin user + password, **encryption /
  verification code**, viewer login, cloud / P2P ID, mobile app + account, installer), servers & apps, Wi-Fi + router, bank, other; corporate fields
  (responsible person, recovery email / phone, 2-step, backup codes, password-changed date). Field lists per kind in `VaultActivity.spec(cat)`.
  Warehouses / places are the owner's own list (add / rename / remove unused, unlimited); entries unlimited.
- Security: `VaultCrypto` – random 256-bit data key, AES-256-GCM; master password / PIN (6+) → PBKDF2-HMAC-SHA256 210,000 rounds wraps the key;
  fingerprint = Android Keystore key (`ezvault_bio`, biometric-strong, invalidated by new fingerprints) wraps the same key (Android 10+). File
  `noBackupFilesDir/vault.json` (never in Google backup, never online, never in git). FLAG_SECURE, locks on leaving the app / 3 min idle, copied values
  cleared after 45 s, 5 wrong tries → growing wait, "Forgot" = delete vault (type DELETE). Backup file `.ezvault` (own backup password, AES-GCM) save /
  restore (add-merge or replace).
- PDF "Credentials register" (`VaultPdf`, Android `PdfDocument`): all / by kind / by place / ticked logins, summary table + details + sign-off;
  passwords hidden unless switched on (then master password asked again). Save (file picker) or Share (`VaultFiles` provider, not exported,
  files in cache/vaultshare deleted after 15 min). `framework/gen.py` got the `authorities` / `grantUriPermissions` attrs.
- Needs the owner's `AlwaysOnTasks-signing-key.keystore` to build the APK that updates his phone (build.sh, store pass alshalfa unless he says otherwise).
  Layout / crypto tested on the PC (JVM with android-all); screens need checking on the phone.

## EZ Fuel (`fuel-app/`)

**What it does:** drivers and staff add each fuel bill (photo, date, station, odometer, litres, KD). The app works out
km since the previous bill, km/L and KD per litre. Every **10 bills** they create a claim (signature saved once), and
the PDF follows form **EZ-OPS-FUEL-002**. There's also a monthly report PDF and WhatsApp sharing.

**Online (production):** Firebase project **`ezfuel-20933`** (Auth email/password plus Firestore; photos are stored
in Firestore, on the Spark/free plan). Config is in `fuel-app/web/config.js`. With `firebase: null` the app runs
offline on each phone.

**Roles** (`users/{uid}.role`): `driver` (staff) → `supervisor` (verifies) → `manager` (approves, marks paid) →
`admin` (also allows new accounts and sets roles on the People page). New accounts start `active: false, pending: true`
until the admin taps **Allow**. Nobody can verify or approve their own claim.
5.0: "Turn off" on People asks for confirmation (it sat under the ticks and was tapped by mistake) and stores `offBy`/`offAt`;
a "Turn everyone back on" banner appears when 2+ accounts are off.
5.2: the **owner** (`owner/main` {uid, name, at}, claimed once by an admin on People → "Make me the owner"; only deletable in the
Firebase console) is the only one who changes people's access and settings: rules `isOwner()` guard users fields role, active, pending,
fuel, track, wh, sales, leaveDays, shiftId, allowedAt/By, offBy/At and user delete; other admins see People read-only (`canPeople()`,
`lockRow`). Before an owner is set every admin can (old behaviour). The owner doc is readable only by the owner (other admins get
permission-denied → `{hidden:true}` → locked, no name shown).
8.6.2 **second owners** (owner: "give all owner options to Harichandra", both stay owners): `owner/main.co` [uid] (≤ 3, `coNames`, `coAt`), set only by the main
owner on People → "👑 Add a second owner" (admins only; `coOwnerBox()`, `S.setCoOwners`). Rules: `isOwnerUid(u)` (main or co) → `isOwner()`, `isCEO()` / `isHR()`;
second owners may read owner/main but never change it, never change the main owner's users doc, and no owner's users doc can be deleted. App: `isOwnerUid()`,
`isMainOwner()`, `ownerUids()` (CEO / HR pings), `canPeople()` / `canDel()` use them; the main owner's People row is locked for second owners; `isMgmt` / auto `monitor`
stay main-owner only (tick "Management" for a second owner if wanted). `watchOwner` re-tries every 60 s after permission-denied, so a new second owner gets
the options without reopening. Functions logic takes `[main, ...co]`: second owners delete accounts / set admin passwords, never an owner's account.
Update approval: `appupdate/main` {mode latest|pin|off, version} (owner writes, everyone reads). Android takes an online update only
when allowed (`maybeUpdate`: pin = the update.json version must equal the allowed one; no doc = off). Owner card in Profile
("Allow this version" / "Always the latest" / "Pause updates"). iPhone/PC always load the newest website.
7.12.1: the owner's Profile card is one choice – "🧪 I check first, then release" (pin; the owner always gets the newest version first,
`maybeUpdate` treats `canPeople()` as early) with a big "✅ Release <version> to everyone" button when a newer version waits, or "⚡ Everyone at once"
(latest); "Pause all updates" link.
5.8: `users/{uid}.upd == true` (People → "Early app updates", owner-only field) = always the newest version; when the owner changes
appupdate/main or a person's tick, open phones check at once (`maybeUpdate(false, true)`, bypasses the 30-min throttle, quiet).
Claim status: `submitted → verified → approved → paid`, or `returned` / `rejected`.

**Security rules:** `fuel-app/firebase/firestore.rules`. They must be pasted into Firebase console → Firestore → Rules →
Publish whenever they change. They were tested with the Firebase emulator (`firebase emulators:start --only auth,firestore`,
project `demo-ezfuel`, `useEmulators: true` in a copy of config.js).

**Where it runs**
- iPhone and PC: GitHub Pages from branch `claude/always-on-display-task-ha76x0` at
  https://arunratnam.github.io/Al-Shalfa/fuel-app/web/ (`.nojekyll` at the root). Pushing to that branch updates it.
- Android: `fuel-app/android/EZ-STORAGES.apk` (WebView wrapper serving `web/` from assets at
  `https://appassets.androidplatform.net/web/`). minSdk 21, targetSdk 36.
  7.3: `onSaveInstanceState` keeps only the page hash (`page`), never `web.saveState()` – the WebView history went over Android's
  ~500 KB limit and crashed with TransactionTooLargeException when the app went to the background.

**Code**
- `fuel-app/web/` – plain HTML/JS with no build step: `app.js` (screens), `store.js` (`LocalStore` offline and
  `FirebaseStore` online), `pdf.js` (claim and monthly PDFs with jsPDF), `config.js`, `vendor/` (jsPDF, Firebase compat SDK).
- `fuel-app/android/` – `build.sh` (aapt + javac + dalvik-exchange + apksigner, no Gradle); `framework/gen.py` makes
  the Android attribute table from the Android 15 framework jar (`org.robolectric:android-all:15-robolectric-12650502`).
- Build: `ANDROID_ALL=<android-all.jar> KEYSTORE=<EZFuel-signing-key.keystore> ./build.sh`.
  Needs `apt-get install aapt apksigner zipalign dalvik-exchange`. Bump `versionCode` in `AndroidManifest.xml` for each release.

**Online updates (5.1):** the Android app updates its web files without a new APK. `web/update.json` (version + SHA-256 of
every web file, written by `tools/make-update.py`, also run by `build.sh`) is published with GitHub Pages; `WebUpdate.java`
(called from JS `EZAndroid.checkUpdate(C.updateUrl, now)` on start / when reopened, at most every 30 min) downloads the changed
files into `files/webnew`, verifies every hash, then swaps them into `files/web`, which `shouldInterceptRequest` serves before
the APK assets (same origin, so sign-in and data stay).
7.0 (later) iPhone / PC Home Screen app auto-updates too (`webAutoUpdate`): reads `update.json` (no-store) at start, when the app comes
back to the screen (visibilitychange / focus) and every 20 min; a new version reloads the page by itself, or shows the "New version ready"
bar while a form / sheet is open (`busy()`: sheets, focused inputs, new/edit routes, modules' `holdRefresh`). `sw.js` (cache ezfuel-v18) fetches
its own files with `cache: "no-cache"` and is registered with `updateViaCache: "none"`. Profile shows "App version … · Check now". JS shows "New version ready – Reload" (`EZUpdateReady`); Profile shows
the version and "Check for updates". A new APK (versionCode change) clears the downloads. **After changing web/, run
`python3 fuel-app/tools/make-update.py` and commit update.json** – that is what reaches the phones. Native (Java/manifest)
changes still need a new APK. JVM test approach: `WebUpdate.assets` hook + a ContextWrapper with getFilesDir/getSharedPreferences.

8.6.6 (owner: "update everyone without touching Reload"): a new version switches over by itself – `EZUpdateReady` (Android after the download, and
the web checker) reloads at once when nobody is busy (`updBusy()`: sheet open, input focused, new / edit page, modules' `holdRefresh`) or the app is in
the background; otherwise the bar says "it opens by itself when you finish" and `autoApply()` reloads within 3 s of them finishing. Android also re-checks
every 31 min while the app stays open. Older APK web code still shows its own Reload bar for that one step (the files are already swapped, so the next
app start opens the new version).

**Signing keys** are NOT in the repository (the repository is public). The owner keeps
`EZFuel-signing-key.keystore` (alias `app`) and `AlwaysOnTasks-signing-key.keystore` (alias `app`) privately.
Ask for them before building an Android update; without the same key, phones must uninstall first and lose saved data.

**Instant push (5.7):** web push for iPhone (Home Screen app) and PC: `C.vapidKey` in config.js, `firebase-messaging-compat` (10.12.2),
`sw.js` shows background messages; Profile → "Turn on notifications" saves the token in `pushtokens/{uid}` (owner-only write, no reads).
Server: `firebase/functions` (7.0: also `setUserPassword` callable – an admin sets a temporary password without email, `canSetPassword` in logic.js:
admin role only, never yourself, the owner's / another admin's only by the owner; sets `users.mustChangePw` → the app shows "Choose your own password" at sign in;
client `S.setUserPassword` POSTs the callable protocol with the ID token; People / staff file "🔑 Password" sheet also has "Send reset email" and shares the
temporary password on WhatsApp; Profile → Change password for everyone (`S.changePassword`). `pingPush`, firebase-functions v1 Firestore trigger on `ping/{id}` → `sendEachForMulticast` to the
recipients' tokens, sender excluded, dead tokens removed; `logic.js` pure + `_handle` testable against the emulator). Deployed by
the owner from his PC (`firebase deploy --only functions,firestore:rules`, package `firebase/ez-storages-server.zip`). Blaze plan,
$10 budget alert; Google Cloud free trial must be upgraded before ~25 Feb 2027.

**Testing:** Playwright (Chromium) end-to-end scripts drove the claim flow, roles and security checks. Serve
`fuel-app/web` with `python3 -m http.server` and test at phone size (Pixel 7) and desktop size.
`fuel-app/tests/accuracy.js` (4.6) seeds known data and checks the numbers on screen (payroll 582.813, OT per day type, hours,
km/L, CBM, dashboard, midnight dates in Kuwait time); run it after changing calculations. Dates shown or grouped by month must use
local time (`dateOf(ms)` / `today()`), never `new Date(ms).toISOString()` (UTC: wrong between 00:00 and 03:00 in Kuwait).

## Attendance, overtime and payroll (EZ Staff 2.0)

- Staff clock in and out on the Home screen by tapping their warehouse (Ardiya, Shuaiba, Mina Abdulla, Open Yard), and
  can switch warehouse during the day. GPS is saved and compared with the warehouse location set in Company settings.
- `attendance/{id}`: one entry per stay at a warehouse (`inAt`/`outAt` ms plus `inServer`/`outServer` server timestamps).
  The rules require the tap time to match the server clock (offline sync allowed up to 12 hours later, shown as "sent late").
  Supervisors and above add or correct entries for others (`source: "supervisor"`), never their own.
- OT per day = worked − normal hours (`settings.ot.standardHours`, 10 h for everyone), counted wherever the person worked;
  the whole day on the rest day (Friday) and on public holidays; rounded down to 15 minutes. Shifts only show the
  expected start. Staff may clock out at a different warehouse (`outWarehouse`, suggested from GPS).
  Stored in `ot/{uid}_{date}` as `pending`; supervisors, managers and the admin approve, change or reject it.
- 5.9 (EZ's rule, default `ot.calc = 1`): overtime = time worked after the shift's **Overtime from** time (`shift.otFrom`, default
  the shift end; Morning 06:00–15:00 → from 15:00 (owner: "until 5 pm = 2 h = 3 KD"), Day 08:00–18:00 → from 19:00), paid `ot.hourKD` = 1.500 KD per hour; on Friday and public
  holidays every hour; rounded down to `ot.roundTo` = 30 min. Payroll OT = approved hours × 1.500. `calc = 0` keeps the Labour Law rule below.
- 6.0 overtime approval in three steps (`ot.status` pending → checked → ceo → approved, or rejected; never your own):
  supervisor/manager **checks** (`checkedMin`, `customer`, `details`, `checkedBy`) → **CEO** approves / changes hours, sees KD (`ceoMin`,
  `ceoBy`) → **HR** adds to payroll (`approvedMin`, `decidedBy`). CEO = `users.ceo`, HR = `users.hr`, ticked only by the owner on
  People (office roles, admins included – no automatic HR for admins); the owner can do both steps. Rules `isCEO()` / `isHR()`. Payroll counts only `approved`; the rest is "waiting".
- 6.1 salaries: `pay/{uid}` and the Payroll page only for the owner, CEO and HR (`canSalary()`; rules read `isCEO() || isHR() || isOwner()`,
  write `isHR() || isOwner()`; before an owner is set every admin, as before). Other admins no longer see salaries. People's role list
  has "CEO" and "HR" (= role `manager` + `ceo`/`hr` tick, `roleKey()` / `roleName()`); choosing a plain role clears both ticks.
  CEO approval pings HR (and the owner) with hours, KD and the CEO's name (`pingHR`).
- 6.2 CEO = second only to the owner: People's "CEO" choice = role `admin` + `ceo` tick (`roleKey`: admin + ceo → "ceo"); `isHR()` (app and
  rules) also true for `ceo`, so the CEO also adds overtime to payroll and sets salaries. People access, roles and app updates stay owner-only.
- 6.3 HR urgent notice: ping items may carry `prio: "high"` (rules `pingItem` allow only "high"); `pingHR` sends it. Web: `urgentPing()` sheet
  that stays (one at a time, "+ N more"), system pop-up `requireInteraction`; Android `NotifyJob` channel `urgent` (IMPORTANCE_HIGH, vibration);
  push function passes `prio` → `sw.js` requireInteraction. HR dashboard banner `payBanner()` and "Add all N to payroll" (`otPayAll`).
  People list on phones: name on top, settings below (`.list.people`).
  7.1: wide tables scroll sideways on phones (`.card.flush.table-wrap` overflow-x auto – `.card.flush` hid it; cells nowrap; shadows at the edges);
  `markWideTables()` after every render adds "← Swipe the table to see all columns →" above tables wider than the screen.
- 6.3 (later): no `appupdate/main` doc = `latest` (auto update by default); Profile's first button is "Always the latest (auto update)".
- 6.4 managers and admins allow new accounts (`canAllow()`; dashboard "waiting to be allowed" list + bell; rules: `canApprove()` may change only
  active/pending/allowedAt/allowedBy on a pending, inactive account, not their own); roles and other settings stay owner-only. New sign-ups
  ping `_admin` and `_managers` (`pingAdd` lets pending users write both). Warehouse colours: IN light green, OUT light red
  (`.item.mv-in|mv-out`, `.mv-chip`, `tint()` → `.kpi-in|kpi-out`, `table.inout` columns; tokens `--in-*` / `--out-*` with dark variants).
- 6.5 profiles: sign-up is simple – **profile photo (required, camera or gallery, `signPhotoPicker`, sessionStorage `ezfuel-signup-photo`)**,
  full name, mobile (required, 8+ digits), department, vehicle (optional), email, password (the password is never stored in sessionStorage). Civil ID (front/back,
  number, expiry) is added later in Documents (`docs.js`, type "Civil ID"; Profile links to it). Profile: phone, nationality, emergency contact,
  photo; `profileBanner()` on home screens until done (`profileMissing`: full name, mobile, profile photo, emergency contact; never for the CEO
  or the owner). **Employee ID is owner-only** (rules protect `employeeId`; People row input `data-empid`; Profile shows it read-only).
  Profile pictures: `users.photo` + `avatars/{uid}` {photo, name, at} (≤80 KB, read by every active user, `S.watchAvatars` → `st.avatars`,
  `avatar(u)`; top bar, People, the waiting-to-be-allowed list, task assignees, announcements).
  7.2: two copies of each profile photo – small (400 px, ≤ 75 KB) in `users.photo` / `avatars` for lists, and full quality (1600 px,
  JPEG 0.9, ≤ 700 KB) in `photos/{uid}` {data, at} (read: the person and admins; written by the person, also from sign-up via
  sessionStorage `ezfuel-signup-photo-full`); the staff file loads it (`S.getPhotoFull`, cached in `st.fullPhotos`). `compressImage(file, max, limit, q0)`.
- 6.6 mobile numbers with a country code (`phoneField` select of 200 countries `CC`, top ones first; saved as "+91 9876543210" by
  `joinPhone`; older numbers without a code count as Kuwait +965 in `splitPhone`). Call + WhatsApp buttons (`contactBtns`: `tel:+…`,
  `https://wa.me/<digits>`) on People and on **More → Team contacts** (`#/team`, `viewTeam`) for everyone. The team list is the
  `avatars/{uid}` doc {name, phone, photo?, at}: written only by active people (`S.syncAvatar`, on Profile save and on login when out of date).
  6.8 **admins and above only** (`canSeeStaff()` = admin role, so admin / CEO / owner): Live map tab and `live`/`route` reads (rules `isAdmin()`),
  Team contacts (`avatars` read: admins or self), other people's photos in `avatar()`, phone numbers on the waiting list; everyone still
  writes their own `avatars` entry (`S.syncAvatar` once per login).
  6.8 (later): Team contacts open to everyone again via `contacts/{uid}` {name, phone, at} (no photo; read by every active person,
  written by the person; `S.watchContacts` → `st.contacts`, also written by `S.syncAvatar`); photos stay in `avatars` (admins only).
  Staff file `#/staff/<uid>` (`viewStaff`, admins and above): big photo (tap = larger), role, department, status, at work now, phone with
  Call / WhatsApp, email, employee ID, nationality, vehicle, shift, access ticks, joined, emergency contact, documents links. Opened by
  tapping a row in Team contacts (`data-href` rows, generic click handler) or a name / photo on People.
  Staff master file (`masterBar()` on People and Team contacts, admins and above; `staffMaster(kind, share)`): everyone allowed (all roles),
  PDF `EZPdf.buildStaffMaster` (A4 landscape, photo, name/email, role/department, employee ID + joined, mobile, nationality, shift,
  emergency contact, Civil ID and passport numbers + expiry, expired in red) and Excel (`EZBackup.xlsx`: sheets Staff (20 columns) and
  Documents); Download or Share (WhatsApp) each.
  7.9 (later) **the owner edits any staff member's details**: staff file → "✏️ Edit details" (`canPeople()`) → `#/staff/<uid>/edit` (`viewStaffEdit`):
  photo (small + full quality, `data-se-photo`, `st.staffPh`), name, employee ID, job title `jobTitle`, department, joining date `joinedOn`, mobile,
  nationality, vehicle, emergency contact, office notes. `S.editStaff(uid, fields, full)` updates `users` and keeps `contacts`, `avatars`, `photos`
  in step (rules: the owner may now write those three for anyone). Office notes live in `staffnotes/{uid}` {text, by, at} (office read, owner write –
  the person can read their own users doc, so notes are never kept there); `S.getStaffNotes`, cached in `st.staffNotes`.
  Profile "Save" goes back to Home.
  7.12.2 Profile → **Sign-in email** (owner only, `canPeople()`) (`S.changeEmail(email, pw)`: reauthenticate, `verifyBeforeUpdateEmail`; same uid, so owner / role / records stay);
  `profileOf` copies the new Auth email into `users.email` at sign-in, allowed by `isOwner()`. Sign-up: "Management / CEO? Skip photo and number" (`st.signupMgmt` → `users.mgmt`, shown as "says: management / CEO" to the office).
- Payroll (admin only): hourly wage = salary ÷ 26 ÷ 8, OT ×1.25, rest day ×1.5, holiday ×2 (editable in
  `settings/company`). Salaries live in `pay/{uid}`, readable and writable by the admin only.
  Staff, supervisors and managers never see salaries or KD for time; supervisors and managers approve OT in hours.
- Company settings (admin): warehouses with GPS location and radius, shifts (Morning 06:00–16:00, Day 08:00–18:00),
  OT rules, public holidays. Each person's shift is set on the People page.

## Team Leader (7.16.26)

- People role list: Driver / Staff, **Team Leader**, Supervisor, Manager, Admin, CEO, HR. Team Leader = role `driver` + `users.tl == true`
  (`roleKey()` → "tl", `roleName("tl")` = "Team Leader", `EZApp.roleOf(u)` used in the people pickers of tasks, schedule, announcements).
  Choosing it also ticks Warehouse IN/OUT (`wh`) and "🗓️ Updates the schedule" (`schedop`) – the owner can untick them; choosing any other role
  sets `tl: false` (the other ticks stay). A team leader is still staff everywhere else (attendance, OT, staff pings); the top bar shows
  "Name · Team Leader". Rules: `tl` is owner-only like `role`.

## Management = monitors only (7.12.3)

- 7.16.29 (owner) **LIVE clock-in for everyone**: the attendance card has a 5th button "● LIVE – Outside · delivery / on the road" (`liveBtn`, `LIVE_WH` =
  "other", the same id the clock-out sheet already used); `liveAsk` sheet asks "Where are you going? (optional)" (saved in `inLoc.place`) and says the
  location is shared. Switch warehouse also offers LIVE. While the open entry is LIVE: Android `syncTracking` starts TrackService for anyone (not only
  `track`), `intervalSec` 30 (APK clamps to ≥ 60 → GPS every 30 s, a point every ~60 s while moving, 10 min standing still); iPhone / PC `webLive()`
  = `watchPosition` high accuracy while the app is open → `S.sendLive` (live/{uid} + route arrayUnion; every ≥ 30 s when moved ≥ 20 m, else 5 min).
  Office: "● LIVE · outside" card in dashboard Sites (`.ops-site-live`) and Who's in, LIVE people on the Live map list with their place.
  Rules: `live` / `route` writes no longer need `tracked()` (any active person, own uid). CSS `.lv-dot` (red pulse; `.live-dot` is the green one).
- 7.16.28: `isMgmt` counts `monitor` only for office roles (supervisor / manager / admin) – a staff member / Team Leader who kept the tick from an
  office role had no clock card and nobody could untick it (the tick shows only for office roles); choosing Staff or Team Leader sets `monitor: false`.
  The clock card (`attendanceCard()`) is also at the top of My time.
- 7.16.27 (owner): supervisors, managers and admins clock in / out – "My attendance" sits right under the schedule card on their dashboard;
  people ticked "👔 Management – monitors only", the CEO and the owner still never clock in.
- `isMgmt(u)` (app.js, exported on `EZApp` with `staffOnly(list)` / `showPhoneOf(u)`): `users.monitor == true` or `ceo == true` or the owner. The owner's
  device sets its own `monitor: true` once (`watchOwner`), so other admins also see the owner as management. People: tick "👔 Management – monitors only"
  (office roles, owner only; rules protect `monitor` like role). Management never clocks in (`attendanceCard()` / `myCorner()` empty; More shows
  "My fuel bills" only with Fuel allowance), no profile banner, and is left out of: staff counts ("On site x/N"), `staffList()` (Time, OT, payroll,
  absent), team contacts, staff master file, live map, task / schedule / driver / docs / leave pickers (`A.staffOnly`). Their number is shown only to
  the owner and themselves; `contacts/{uid}` is written blank (name "" and phone "", so staff's Team contacts skips it) and `avatars.phone` "" (`S.syncAvatar(mgmt)`,
  `S.syncContact(u, mgmt)` on ticking, `editStaff(..., mgmt)`).
  `dropMgmt()` keeps management's own attendance and OT (e.g. a clock-in left open from before) out of `st.allAtt` / `st.allOt` (raw lists in
  `st.allAttRaw` / `st.allOtRaw`; re-run when users, owner, attendance or OT change), so Who's in, counts, OT to approve and payroll never show them.

## Managers and admins clock in, no overtime (8.6.3, owner: "managers, admins, without me, including Harichandra")

- 8.6.7 (owner): the **CEO** (`ceo == true`) never clocks in either – only monitors; an old open clock-in is hidden. `clocks(u)` (app.js) = everyone except the **main owner** and the CEO (`isMainOwnerU`: owner/main.uid, or `users.mainOwner == true`, which the owner's device writes
  once so other admins know too; rules protect `mainOwner`). Managers, admins, the CEO, second owners and people ticked "👔 Management" all clock in / out,
  share location while clocked in (`hasTrack` = `clocks`) and show in Who's in, staff counts, Time entries and the Hours & OT report (`staffList()`);
  `dropMgmt()` now hides only the main owner's attendance. The "Management" tick still keeps them out of pickers, the team list and hides their number.
- `noOt(u)` = role manager or admin (CEO and second owners included): `syncOtDay` never makes an `ot` doc, the clock card / My time say
  "Overtime: Not for managers / admins", their old OT is left out of `st.allOt`. Supervisors and staff keep overtime.
  Rules `ot` create: `otPerson()` – the person's role must be driver or supervisor (publish!).

- 8.6.4 / 8.6.5 (owner) **Regular shifts**: `tcfg()` always adds the built-in `REG_SHIFTS` (ids `regular` 08:00–17:00 and `regular6` 06:00–17:00, "Regular 6 to 5 pm no O/T"; no Remove button) – shifts with `noOt: true` (default "Regular 08:00–17:00", added when no shift has `noOt`;
  times / name changed in Company settings, each shift row has a "No overtime (Regular)" tick). People's shift picker shows "Regular 08:00–17:00 · no OT".
  `noOt(u)` is also true for anyone whose `shiftId` is a noOt shift: they clock in / out, hours are recorded, never an `ot` doc ("Overtime: None – Regular shift").
  App only (rules unchanged: a Regular staff member is still role driver / supervisor). Second owners clock in since 8.6.3.

## Fuel allowance (2.5)

- `users/{uid}.fuel`: `false` means attendance only (no bills, claims or fuel on Home). New accounts start with
  `fuel: false`; accounts without the field keep fuel. The admin ticks **Fuel allowance** per person on People.
- Rules: bills and claims create require `me().get('fuel', true) != false`; people can't change their own `fuel`.

## Live location (2.7)

- `users/{uid}.track == true` (admin ticks **Live location on duty** on People). While that person is clocked in, the
  Android app runs `TrackService` (foreground service, type location, permanent notification – 6.7: quiet channel `onduty`, IMPORTANCE_MIN,
  text just "On duty / Clocked in" at the owner's request; the location notice before the first clock in stays; stops at clock out, sign out
  or after 16 h). It sends a point about every 2 min when moving (every 10 min when still) via `TrackSender`
  (Firestore REST `:commit` with the user's refresh token): `live/{uid}` (latest) and `route/{uid}_{date}` (`points` appended).
- Office sees it in Time → **Live map** (Leaflet in `web/vendor/leaflet`; tiles: Esri World Street Map = English labels (CARTO now needs a key), OpenStreetMap = Arabic labels, Esri satellite; choice remembered): pins, today's route, past days.
- Rules: only tracked, active people write their own `live`/`route`; admins and above read (6.8; was office). iPhone/PC can't track in the background.
- `TrackSender` has no Android dependencies: test it on the JVM with the android-all jar against the emulator.

## Location on for everyone during work (8.6, owner: "location must be on during working hours, app closed or open")

- `hasTrack(u)` = everyone who clocks in (not management; the People tick "Live location on duty" is now a fixed "(everyone)" label, `users.track` unused).
  Android: `syncTracking` starts TrackService at clock in for everyone (foreground service → keeps running with the app closed).
  iPhone / PC: `webLive()` shares while the app is open for every clocked-in person (every 2 min, LIVE every 30 s; `live.dev: "web"`).
- Switching location off can't be blocked by any app – it is detected, the person is warned and the office is told:
  TrackService `check()` every 60 s + `onProviderDisabled/Enabled` → `state()` "ok" | "off" | "no-permission"; on change it writes
  `live/{uid}` {locOff, offReason, offAt} (`TrackSender.sendStatus`, updateMask, position kept) and shows a loud sticky notification
  (channel `locoff`, IMPORTANCE_HIGH, tap = location settings / app settings, repeated every 10 min); after 3 min off an urgent ping to
  `_managers` ("📍 Name: location is OFF"). The next position replaces the live doc (locOff gone); back on → `locOff: false` + notice removed.
  Bridge `locState()` / `openLocationSettings(why)`; the attendance card shows a red "📍 Turn your location ON" box (`locWarn()`, "Open settings").
  Web: geolocation denied → `S.setLocOff(true, "no-permission", "web")` and the same red box.
- Office (admins, `locIssues()`): red "Needs your action" tile "location OFF: names" → `#/time/map`; also an Android phone (`live.dev` != "web")
  silent 20+ min while clocked in ("no location 20+ min"). Live map list: "⚠ Location OFF since 10:15". No rules change (live writes: own uid).
- Needs APK 8.6 (versionCode 102) for the Android part; older APKs still track everyone (web update) but without the off detection.

## Warehouse IN / OUT (3.2)

- `web/warehouse.js` (first section in its own file; registers in `window.EZModules` with `pages`, `subscribe`, `afterRender`,
  `holdRefresh`; uses helpers from `window.EZApp`). Route `#/wh`, `#/wh/new/in|out[/customerId]`, `#/wh/edit/<id>`, `#/wh/m/<id>`,
  `#/wh/customers`, `#/wh/customer/<id>`.
- Access: supervisors and above, or `users/{uid}.wh == true` (People → "Warehouse IN/OUT"); rules `whStaff()`.
- `customers/{id}` (name, contact, phone, email, crNo, address, notes, active); `whmoves/{id}` (type in/out, no IN-YYYY-NNNN /
  OUT-YYYY-NNNN from a transaction on `whcounters/{type-year}`, date, time, warehouse, customer snapshot, vehicleNo, containerNo,
  customerRef, driverType (staff|customer|""), driverUid, driverName, driverLabel (optional; staff picked from users, or a typed name), items [{desc, pkg, qty, l, w, h (cm), cbm, sqm}], totals, notes, staffSig, otherName, otherSig).
  CBM = L×W×H/1e6×qty, SQM = L×W/1e4×qty (4.7: SQM still stored but no longer shown on notes, PDFs, summaries or CSV –
  box footprints laid side by side aren't real floor space; CBM only). Separate IN and OUT notes (no stock balance, no storage charges – owner's choice).
- Photos (3.3): up to 12 per note, shrunk to ≤1280 px / ~300 KB, in `whphotos/{id}` (whStaff read; owner or admin delete); note keeps `photoIds`;
  removed ones are deleted on save; the PDF adds them 2 per page.
- Damage (3.4): per line `dmg`, `dmgQty` (≤ qty), `dmgType`, `dmgNote`, `dmgPhotoIds` (≤ 6, in `whphotos`); note `hasDamage`,
  `totals.dmgQty`; the PDF shows qty, CBM, SQM and damaged (no L × W × H: sizes only work out the volume); list filter "⚠ Damaged"; damage report on the note; PDF damage section + captioned damage photos first.
- Dashboard and reports (3.5): `#/wh` starts with the daily movement per customer (any day, warehouse filter) and a daily PDF;
  `#/wh/reports/<yyyy-mm>/<customerId|all>` = monthly movement for the last 12 months (read with `S.movesBetween`, cached in
  `W.months`, cleared on new data), all customers or one, PDF `EZPdf.buildWhReport(d, cfg)`; customer page links to it.
- PDF `EZPdf.buildWhNote(m, cfg, photos)` (Goods Received / Delivery Note); list loads 3 months, a customer's page loads their whole history; CSV per line.
- 7.12 **customer movement report** on each customer's page (`custReportCard`, `W.crep` {cid, period, from, to}): periods This month / Last month /
  Last 3 months / This year / All time / Choose dates (`crRange`); `crData` = opening balance (all notes before the period), the period's notes in
  date order with running pcs / CBM balance, totals (notes, pcs, CBM IN / OUT, damaged), closing. KPIs on the page; ⬇ Download PDF / Share /
  Excel (Movements + Goods lines). PDF `EZPdf.buildWhCustomer(d, cfg, {by, pkgName, today})`: A. customer details, B. summary (opening / IN /
  OUT / closing × notes / pcs / CBM), C. movement register (date, note no, IN/OUT, job / ref / container, pcs and CBM IN / OUT, running balance),
  D. goods detail per note line (description, package, qty, CBM, damaged), prepared by / date.

## Inventory (7.12.4) – pages REMOVED in 7.16.27 (owner): `canInv()` is always false, no menu / page / People tick; the stock engine `EZInv`
(stockFor, stockAt, units, fq, itemKey, locOf) stays for Goods OUT "Pick from stock", EZ Scan and the warehouse map

- `web/inventory.js` (More → "Inventory"; owner + CEO, or `users.inv == true` – People tick "📦 Inventory reports", owner only, rules protect `inv`):
  stock worked out live from `whmoves` (nothing stored twice): buckets customer | warehouse | item (`itemKey` = lower-case description + package) |
  location (`loc`, upper-case, typed on each line, suggestions from a datalist). OUT lines picked from stock carry `stk` (item key) + `loc`; older OUT
  lines without them come off the same item FIFO by first IN date; a line without sizes takes the stock's CBM per piece.
- `#/inv` tabs Stock on hand (per customer, negative = red warning) / Report (Daily, Weekly Sat–Fri, Monthly, Choose dates: opening, IN, OUT, closing
  by customer and by item + location, day by day up to today) / Locations; filters warehouse, customer, search. `#/inv/i/<key>` item history.
  PDFs `EZPdf.buildStock` (also "by location") and `EZPdf.buildStockReport`; Excel (Summary, By item, Day by day, Stock now).
- Goods OUT form (warehouse.js): "📦 Pick from stock" sheet (`pickStock`, `EZInv.stockFor(cid, wh, excludeId)` = fresh query of the customer's notes)
  adds read-only lines; on save `checkStock` links a typed line that matches exactly one stock item (copies its sizes) and refuses more than is in stock;
  management (`isMgmt`) may "Save anyway" (stock from before the app). Old stock: make a Goods IN note ("Opening stock") with locations.
- 7.16.31 (owner: "whether stock is there or not, we still release the goods"): Goods OUT is **never blocked** by stock – `checkStock` still links
  typed lines to stock and copies sizes / CBM when it finds them, then the note saves (no "Not enough stock" / "Save anyway"); `askQty` has no maximum
  ("Not in the app's stock – it can still go out", "All N" only when there is stock); `scanAdd` adds a pallet that is not in stock from its label's
  note line (editable, no `stk`) and a location with nothing recorded adds a line with that location for the person to type. Stock may go negative (red).
- 7.12.5 **pieces per package + loose pieces**: an IN line may say `per` (pieces in each box / carton); the stock bucket keeps `per`. An OUT line
  from such stock carries `per` and may add `loose` (pieces from an opened box): stock counts in packages, `EZInv.units(it)` = qty + loose ÷ per
  (also CBM, `calc`); shown everywhere as "22 + 9 pcs" (`EZInv.fq(q, per)`, also PDFs via `o.fq` and Excel). Picker has Box + Pcs inputs; a
  loose-only OUT line is allowed; notes / totals / PDF show "2 + 3 pcs".
- 7.12.6 package **Pieces** (`pcs`; no "Pieces in each" box for it); each line has a **CBM** box: worked out (read-only) from L × W × H, or typed
  straight in when there are no sizes (`cbmIn` = line total). OUT lines from stock without sizes carry `cbmEa` (stock CBM ÷ stock qty) so CBM follows
  boxes + loose pieces (e.g. 5 of 40 pipes at 2 CBM = 0.250).

## Vehicles, maintenance and expenses (3.6)

- `web/vehicles.js` (module, `under: "more"`): `#/veh` (office list / staff "My vehicle"), `#/veh/v/<id>`, `#/veh/new|edit/<id>`,
  `#/veh/m/new/<vehicleId>|edit/<id>`; `#/exp`, `#/exp/new[/<vehicleId>]`, `#/exp/edit/<id>`, `#/exp/x/<id>`.
- `vehicles/{id}` (plate, model, type, assignedUid/Name, odometer, serviceKm/Months, lastServiceKm/Date, regExpiry, insExpiry, active);
  `vmaint/{id}` (office records; `driverUid` lets the driver read his); `expenses/{id}` EXP-YYYY-NNNN via `S.nextNo("expcounters")`,
  status submitted → verified (supervisor) → approved (manager/admin) → paid, or returned / rejected; never your own (rules).
  `vphotos/{id}` receipts (office or owner read); at least one photo is required on an expense (app and rules). Odometer = max(vehicle, assigned driver's fuel bills, records).
  5.6: paying an expense records `paidMethod` (Cash | Link paid | WAMD transfer), `paidByUid`; the owner then signs "Confirm and sign"
  (`receivedAt`, `receivedSig`, `receivedName`, once; rules: owner only, office can't), banner/bell until done; PDF section "Payment received".
  Alerts: service due ≤500 km / overdue, by months, registration/insurance ≤30 days → vehicle page, office dashboard and driver home.
- 7.0: expense types `CATS` start with Tea, sugar & pantry items, Meals / dinner, Taxi / transport, Water / drinks, Office supplies,
  Cleaning supplies, Mobile recharge (vehicle ones after). Office tab **📊 Report** (`expReport`, `reportData(period)` for a month or
  "Year YYYY"): staff expenses (not rejected; paid amount when paid) + `vmaint` costs as "Maintenance: <kind>"; KPIs total / staff /
  not paid yet / maintenance; by type, person, vehicle with bars; PDF `EZPdf.buildExpenseReport` and Excel (Summary + All entries),
  download or share (`reportFile`).
- 8.2 **company vehicles + fuel prices** (owner): vehicle types `VTYPES` Car, Van, Lorry, Frozen lorry, Pickup, Truck, Bus, Forklift,
  Other; vehicles also store `fuelType` (petrol | super | diesel | superDiesel, suggested diesel for lorry / truck / bus / forklift), `tankL`, `chassis`,
  `color`; vehicle page "⛽ Fuel" section (this month's KD / litres / km / km/L, last 8 bills with driver). `window.EZVeh` {FUELS, fuelName, list, find,
  mine, odometer}. **Fuel prices** `settings/fuel` {petrol, super, diesel, superDiesel (KD per litre), at, by, byUid} – card at the top of the office
  Fuel tab (`fuelPricesCard()`, admins save; `S.watchFuelPrices` → `st.fuelPrices`). **Fuel bill**: "Vehicle" select (🚗 My own vehicle = regular bill,
  or a company vehicle; default = the vehicle of my last bill, else the one assigned to me) + "Fuel" select with prices; the person types the amount
  and litres = amount ÷ price (read-only while a price is set, typed otherwise). Bills store `vehicleId`, `vehiclePlate`, `fuelType`, `price`;
  km / km/L and the odometer check run per person **and vehicle** (`billsWithMileage` key `ownerUid|vehicleId`); saving a higher odometer bumps the
  vehicle (`S.bumpVehicleOdo`; rules: any active person may update only odometer / odoDate / odoBy and only upwards). Claim receipts carry the
  plate and fuel (PDF station column "· plate"); a claim's vehicle = the one plate when all receipts share it.
- 8.6.8 (owner: "this is the document we have for vehicles in Kuwait – enough; other dates removed; upload or capture"): the vehicle form's documents card is
  now the **Kuwait registration card** (إجازة تسيير مركبة / daftar): `licPurpose` (`LIC_PURPOSES`), `regIssued`, `regOwner`, `regOwnerNo`, `insCo`, `insNo` (policy),
  **one expiry date** `regExpiry` (registration and insurance end together; saving sets `insExpiry: ""`, older vehicles fall back to `insExpiry`), `chassis`,
  `engineNo`, `shape`, `seats`, `weight`, `payload`; photo box "Registration card photo (front / back)" (Take photo / Choose, `regPhotoIds` in `vphotos`).
  The separate insurance date and "+ Add another document" are gone (old `vdocs` still show in the form so they can be removed). `vdocs()` = one item
  key "reg" "Registration card (daftar)", number = policy; renew sets `regExpiry` + `insNo`. Vehicle page "🪪 Registration card" (details, photo for office). No rules change.
- 8.6.9 (owner: "1st service at 1000 km, then every 5000"): vehicle `firstServiceKm` (form "First service at (km, new vehicle)"); while no service is
  recorded the reminder is "First service due in N km (at 1,000 km)" / overdue (warning from min(500, max(200, first/2)) km before), after that every
  `serviceKm` from the last recorded service. Vehicle page "Next service: First service at 1,000 km, then every 5,000 km".
- 8.6.10 (owner: "service reminder in the same place as the Civil ID expiry"): `svc(v)` in vehicles.js = next service {nextKm, left, first, dueDate, dd, odo,
  warnKm, level ok|warn|bad}; `EZVeh.serviceItems()` (office: every vehicle, others: their own) adds services due (≤ 500 km / ≤ 14 days) or overdue to the
  expiry slider (`.exs-svc` slide, "350 KM LEFT" / "100 KM OVER", office button "🔧 Record service" → `#/veh/m/new/<id>`) and a "🔧 Vehicle service" list on
  `#/expiry`. The driver's Home always shows "🔧 plate: next service at 6,020 km (620 km left)" while not yet due.
- 8.6.11 (owner: "vehicles tracked by the fuel bills, accurate"): a fuel bill on a company vehicle (new bill) is refused when its odometer is below the
  vehicle's latest reading (`EZVeh.odometer`, any driver, dated on / before the bill); a jump of more than 1,500 km over the last reading asks once
  ("tap Save bill again", `btn.__jumpOk`) – a typing slip would otherwise move the vehicle's km for good (rules: odometer only upwards).
  `odometer(v)` counts bills with `vehicleId === ""` (own car) no longer for the assigned driver's vehicle (only old bills without the field) and
  returns `src` ("fuel bill · driver" / record kind), shown on the vehicle page.
- 8.6.13 (owner: "staff own car too") **My car service** (`#/veh/mycar`, More tile for people with Fuel allowance, not management): `users.myCar`
  {plate, model, everyKm, everyMo, firstKm, services [{date, km, note, at}]} written by the person (`updateProfile` allows `myCar`; no rules change).
  Km = their own bills with `vehicleId ""` (or older bills without the field when no company vehicle is theirs) and recorded services; same `svcCore`
  as company vehicles. "✅ I did the service" (date + km, default today's km). Home: info line "🚗 My car: next service at …" while not due, then the
  expiry slider item `s:mycar` (`EZVeh.myCarItem()`). 8.6.14: "Is the car new or used?" chips – Used (default): last service km + date, or "Don't know?
  Count from today's km" (fills the km from the fuel bills + today); New: first service km. Save refuses a used car without a starting km.
- 8.6.15 (owner: "everyone can notice, reminder to the driver"): `EZVeh.serviceItems()` = every company vehicle for everyone (slider on every Home);
  `remindVehDocs` (managers / admins' app, re-run 5 s after each vehicles snapshot, safe because each reminder is kept in `vnotified`) also pings
  the assigned driver + `_managers` once per service and level: tag `svc|<nextKm>|<dueDate>|warn|bad`, "🔧 Service due soon / overdue: plate",
  high priority when overdue. Own cars stay private to the person.
- 8.6.16 (owner: "same place as the ID reminder"): the office banner "N vehicles need a service" is gone; a vehicle with a service plan but no
  service recorded (`serviceItems` → `{none: true}`) is a slider item "Service not recorded yet · ! TO RECORD" with "🔧 Record service" for the office.
- PDFs `buildExpense`, `buildVehicleHistory`. Modules can add `menu()` tiles to `#/more` and `banners()` on the home screens.
- 7.4 office **Dashboard = operations overview** (`viewOfficeOnline`): dark header (date, Live, on site / waiting for you / IN / OUT today),
  announcement slider, "Needs your action" tiles (new accounts, overtime step, fuel claims, + modules), the waiting-to-be-allowed list,
  Today tiles, Sites (one card per warehouse: who is in, IN / OUT today), My attendance, Live activity (today's clock in/out, goods notes,
  tasks done), Quick actions. Modules feed it with `dash()` → {tiles, actions, feed, sites, stats, quick} (warehouse, tasks, leave,
  vehicles, docs). **Fuel lives in the Fuel tab** (`viewFuelOffice`: my fuel bills card `myFuelCard()`, fuel KPIs, drivers table, claims to
  verify / approve / pay, latest bills); All claims = `#/claims/all`. CSS `.ops-*`.
- Office nav: Dashboard, Time, Fuel, Warehouse, Payroll, People, More ("Me" moved into More as "My time & fuel").
- 7.5 phone tab bar in the iPhone style (app.css end, phones only): floating frosted-glass capsule (`--nav-glass`, backdrop-filter blur),
  the open tab gets a wider soft red pill (`--nav-pill`, `flex-grow: 1.3`), press shrink; `--nav-h` 78px on phones so pages clear it. PC sidebar unchanged.
  High-graphics pass: glossy glass, a red gradient pill with glow (`.nav-pill`, added by `movePill()` in renderNav) slides from the
  last open tab to the new one, the icon pops; Quick actions get coloured gradient icon chips (cycle of 6 colours) and a press effect.
  7.16.17 (owner: "stylish, modern, match iPhone"): tab bar icons are `NAVI` in app.js (SF-Symbols look, `ti(outline, solid)`: thin outline
  `.o` when not selected, solid `.f` when selected, knock-outs in `--nav-knock`; own icons for Dashboard, Warehouse (building with roll-up door),
  Calculator (keypad), People, More …); the selected tab sits in a frosted white glass bubble (`--nav-bubble`) with a red icon + label instead of
  the red gradient block; grey `--nav-ink` labels; with 7 tabs the selected one grows only 1.08 so "Warehouse" fits.
  7.16.18 owner picked design "B" (of 3 mock-ups): phones get a smoky liquid-glass bar (dark see-through, blur, shiny top edge, white labels, same
  in light and dark mode) and the selected tab's icon becomes a glossy red 3D tile (`.ni` wrapper around each icon, radial red gradient, highlight,
  glow) that rises 24 px above the bar with a pop animation; the sliding `.nav-pill` is hidden on phones; "+ Add bill" keeps its own button. PC sidebar unchanged.
  4.5: the office dashboard starts with `myCorner()` = their own clock in / out card and "My fuel bills" (Add fuel bill) when they have
  Fuel allowance (office accounts need the tick too; the admin can tick themselves on People).

## Notifications and announcements (3.7)

- `web/notify.js`: the bell (`#/notif`, count via `window.EZBell.count()` in the top bar) is worked out from existing data:
  "To do" (OT to approve, claims to verify/approve/pay, accounts waiting, plus modules' `notify().todo`) and "Updates" from the
  last 30 days (claim history, OT decisions, announcements, modules' `notify().events`, e.g. expense decisions). Unread = newer
  than `users/{uid}.notifSeen` (set 2.5 s after opening the bell or announcements). No phone pop-ups yet (would need FCM + Cloud Functions).
- `announcements/{id}` (title, body, audience all|staff|office, pinned, until, byUid/byName, at): office writes; staff query
  `audience in [all, staff]` (rules hide "office" ones). Pinned and unseen ones show on the home screens; tile under More.
- 7.1: home screens and the office dashboard start with an announcement **slider** (`slider()` / `playSlider()` in notify.js, module flag
  `bannersFirst`): pinned and important ones always, others for 7 days; gradient cards (`.ann-slide.ann-pin|ann-imp|ann-norm` – not `.pin`,
  that is the map marker), scroll-snap swipe, dots, auto-advance every 5 s (paused 8 s after a touch), position kept in `N.slide`.
  `announcements.important` (checkbox "⚠ Important"): red, sorted after pinned, urgent pop-up (`prio: "high"`).
  Optional `announcements.photo` (data URL ≤ ~200 KB, 1000 px) → slide background with a dark shade, and on the announcement card.
  8.6.1 (owner: "touch and open this picture"): the photo on an announcement card (`.news-imgw`, `object-fit: contain`, "🔍 Tap to open") opens
  `A.photoViewer(src, title)` (app.js, also used for the staff file photo `photo-big`): full-screen black viewer, pinch / double-tap / wheel zoom up to 8×,
  drag to move, − / Fit / +, ⬇ Save and ↗ Share; one `history.pushState` while open so the phone's Back closes it (popstate listener only while open).
  Admins set `settings/company.annSpeed` (3/5/8/12 s) and `annMax` (5/8/12/20 slides) on the Announcements page (`annCfg()`).
- 7.16.10 **confirm back**: form tick "✅ Ask them to confirm" (`announcements.confirm`); each recipient gets "✅ Noticed – I confirm" on the card
  (`ackBox`), slider foot "✅ Tap to confirm →", bell to-do "Please confirm you noticed: …" until done. `annacks/{annId_uid}` {annId, uid, name, at}
  (rules: create only your own, id = annId_uid, fields fixed; read own or office; delete admin). Office / poster see "✅ Confirmed 5 / 8" with a bar,
  confirmed names + time and "Not yet" names (`ackList`, `recipients(n)` from audience: all / staff = not office roles / office / people).
  7.16.13: the slider's "✅ Tap to confirm" is a white pill (`.ack-slide[data-ack]`) that confirms in one tap and stays on Home (preventDefault inside the link);
  permission-denied = "the new Firebase rules are not published yet – tell the owner".
  7.16.14: office / the poster see a pill "✅ 3 / 8 confirmed" on the slide itself (`ackPill`, `[data-acks]`); tap = sheet with Confirmed (name, time)
  and Not yet (`ackList(n, true)`, data from `ackData(n)`).
  7.16.15 slider timing (`playSlider`): a 500 ms tick counts each slide's own time from when it shows (the old fixed setInterval could move on after
  1–2 s); a slide asking me to confirm never auto-advances; a slide with the confirmed count stays max(10 s, 2 × speed); 12 s pause after a touch.
  Owner (2026-12-03): 7.16-fb40d519 is the good, settled version – keep it. A "page jump log" (7.16.16, global touch / hashchange recorder) was
  tried and removed at the owner's request (the screen moved more with it); don't add global touch listeners again without asking.

## Pop-up notifications (4.2, free plan, no server)

- `ping/{uid}` (one person) and group docs `ping/_all`, `_staff` (drivers), `_office` (supervisor+), `_managers`, `_admin`:
  `{items: [{at, byUid, byName, title, body, href}], at}`. Senders append with `arrayUnion` via `S.ping(to, item)` / `EZApp.ping`;
  rules: the newest item must carry your own uid; readers may trim a list (web keeps the newest 30 once >40; rules allow ≥20).
  Pending users may ping `_admin` (new account). `S.pingDocs()` = which docs a role reads.
- Sent on: new account; fuel claim submitted/verified/approved/returned/rejected/paid; new OT day (from the owner's device);
  OT decision; new task (new assignees) / task done (to giver); leave request / decision; expense sent / verified / decided; new announcement.
- Web (all devices): `S.watchPings` → toast while open; on PC/browser a system pop-up when the tab is hidden if allowed (Profile → Notifications).
- Android: `NotifyJob` (JobScheduler, every 15 min, persisted across restarts) reads the docs with `NotifyCheck` (Firestore REST via
  `TrackSender.getDoc`, user's refresh token; JVM-testable) and shows notifications; tapping opens the `href` page.
  Bridge `startNotify(json)` (from `S.notifyInfo()` on sign in), `stopNotify()` (sign out), `checkNotify()` (Profile → Check now).

## Inquiries, proposals and job orders (4.3)

- `web/sales.js` (module, More → "Inquiries & jobs"): `#/sales` (tabs Follow-ups, Open, Jobs, Lost, All; search; KPIs; CSV),
  `#/sales/new`, `#/sales/edit/<id>`, `#/sales/i/<id>`. Access: managers, admin, or `users/{uid}.sales == true` (People → "Sales / inquiries"); rules `salesStaff()`.
- `inquiries/{id}`: no INQ-YYYY-NNNN (`salescounters/inq-YYYY`), `ref` = proposal reference = job order number `EZ-JO-00079-YM`
  (`salescounters/ref`, prefix `C.proposal.refPrefix`, 2 initials of the company; editable, unique in the app), customer fields, source,
  storageType general|food|frozen|container (food/frozen → Ardiya only, containers → Open Yard only, container units 20/40/40HC/45HC),
  warehouse, commodity, lines [{desc, qty, unit cbm|sqm|pallet|c20|c40|c40hc|c45hc|lump, rate KD/unit/month}], monthly, notes,
  status new → sent (PDF shared) → follow → won | lost; followups [{at, by, how, note}], nextDate; job: jobNo, jobStatus confirmed|receiving|storing|completed|cancelled.
- Proposal PDF `EZPdf.buildProposal` copies EZ's Word proposal (cover page with address panel/QR, page 2 letterhead, commodity/volume/location
  table, charges, notes, required documents, signatures, footer with ISO badges). Letterhead text in `config.js` `proposal`; artwork
  `web/img/proposal/{logo,watermark,qr,badges}.jpg` (removed for white-label copies). Notes / required documents / next reference
  number: Proposal settings (`salesconfig/main`, managers/admin).
- Pings: new inquiry → `_managers`; job confirmed → `_office`. Bell/home: follow-ups due.

## Job links, invoices and backup (4.4)

- `jobs/{inquiryId}` (written by `syncJob` in sales.js on every job change): jobNo, company, contact, phone, customerId, storageType,
  warehouse, jobStatus, startDate – no prices; read by whStaff and salesStaff. Confirming a job links (or creates) the warehouse customer.
- IN/OUT notes: optional "Job order" select (open jobs of the chosen customer) → `whmoves.jobId/jobNo`; shown on the note and its PDF.
  The job page lists its notes (`whmoves where jobId ==`, salesStaff may read whmoves) with IN, OUT and IN − OUT totals.
- `invoices/{id}`: INV-YYYY-NNNN (`salescounters/inv-YYYY`), jobId/jobNo, customer snapshot, month, from/to, date, dueDate (payDays from
  settings, default 30), lines [{desc, qty, unit, rate, amount}] prefilled from the job's rates, total, notes, status unpaid|paid|cancelled,
  paid fields, history. Routes `#/sales/inv/new/<jobId>`, `#/sales/inv/edit/<id>`, `#/sales/inv/<id>`; "Invoices" tab (unpaid, overdue,
  who owes money, CSV). PDF `EZPdf.buildInvoice` (letterhead helper `letterhead()`, amount in words `kdWords`). Bank details and
  payment days in Proposal & invoice settings. Overdue invoices: banner and bell for managers/admin.
- `web/backup.js` (admin, More → "Backup to Excel", `#/backup`): reads every collection and writes an .xlsx (own zip + SpreadsheetML
  writer, `EZBackup.xlsx(sheets)`), one sheet per collection plus warehouse lines, claim receipts, invoice lines; no photos/signatures/routes.
  Reminder banner after 35 days (last backup kept in localStorage `ezstaff-last-backup`).
- 4.9 "Start fresh" on the same page (admin): finds `attendance` and `ot` dated before a chosen date (default 2026-12-01, end of
  the training period), makes the attendance report PDF (`EZPdf.buildAttendanceReport`: summary per person + every clock in/out)
  and Excel (Summary, Attendance, Overtime sheets); the Delete button appears only after both are downloaded and needs "DELETE".
  Warehouse notes, fuel and everything else are kept (owner's choice). Rules: the admin may delete any attendance entry.

## Tasks / jobs (3.8)

- `web/tasks.js`: `#/task` (office: day view with filters, overdue, day PDF `buildTasks`; staff: "My tasks"), `#/task/t/<id>`,
  `#/task/new[/<copyFromId>]`, `#/task/edit/<id>`. `tasks/{id}`: title, details, date, time, priority (normal|urgent), assignees [uid],
  assigneeNames, warehouse, place, needPhoto, status open|started|done|cancelled, start/done fields, donePhotoIds (in `vphotos`), history.
- Office writes; assignees may only start / finish (rules `changes().hasOnly`). Staff query `assignees array-contains uid`;
  office loads the last 60 days. Staff Home shows "My tasks today" (Start / Done, done sheet with note and photos).
- Bell: new task for you, task done (for whoever gave it, and the admin), overdue.
- 7.5 tasks: choosing a warehouse shows "✓ Tick everyone at <warehouse> now (N)" (open attendance entries, `hereNow()`), staff rows say
  "● at <warehouse> now"; **responsible person** `leadUid`/`leadName` (always added to assignees, ⭐ on the task); "Photo needed" ticked by default.
  Only the chosen people finish it (big "✅ Mark as done · send photo proof" on top of the task page; others see "Only … can mark this task as done");
  only the giver or an admin edits / cancels / reopens / deletes (`canManage(t)`; rules: office update only if `isAdmin()` or `createdByUid` is you).
  Supervisors / managers get "My tasks today" on their dashboard too. Done → ping to the giver and the responsible person (with photo count), then
  "Share on WhatsApp?" sheet. Task report: PDF `EZPdf.buildTaskReport(d, cfg, photos)` (details, instructions, completion, photos) – Share PDF on
  WhatsApp / ⬇ PDF / WhatsApp message (text summary via wa.me).
  Owner's choice: everyone in the office sees all tasks. The dashboard **task board** (`.t-board` in `banners()`) lists every task not done yet (up to today; urgent, then overdue,
  then the rest), up to 5, "+ N more", each with "For: <avatar> full name ⭐" (`whoChips(t)`, also on every row of the Tasks list), date / warehouse / giver. Personal notices stay personal (`concern(t)`
  = assigned or gave it): bell to-do, menu badge and dashboard action count; "done" updates go to the giver and the responsible person.
  Tasks page opens on "Everyone", with a "Mine (given by me / for me)" tab. Announcements can go to chosen people
  (`audience: "people"`, `toUids`) and have a "Today only" button.

## Schedule orders / dock appointments (7.8)

- `web/schedule.js` (module, More → "Schedule orders"): `#/sched` (week strip Saturday–Friday with IN / OUT counts per day, IN / OUT filter,
  warehouse filter, day list, "not finished from earlier days", "coming later", KPIs booked / IN / OUT / expected CBM, **on time % (±30 min)**
  and **average turnaround** for the week; Week PDF `EZPdf.buildSchedule`, Share, Excel (sheets Schedule + Goods lines)), `#/sched/new[/<copyId>]`,
  `#/sched/edit/<id>`, `#/sched/o/<id>`.
- `schedorders/{id}`: SCH-YYYY-NNNN (`S.nextNo("whcounters", "sch-YYYY")`), type in|out, date, time (slot start), slotMin, dock, warehouse,
  customerId/Name (warehouse customers via `window.EZWh.customers()`), jobId/jobNo, customerRef, handling, priority normal|high, temp ambient|chilled|frozen
  + tempC, dg + dgClass, fragile, containers [{no, size, seal, truck, driver, phone}], items [{desc, pkg, qty, l, w, h, cbm, weight}], totals,
  team/teamNames/leadUid/leadName, forklifts, labour, equipment, notes, fileIds/fileNames (`schedfiles/{id}` {name, mime, data URL ≤ ~650 KB, ownerUid}),
  status scheduled → arrived (gate in) → working → done (gate out) | cancelled, actual {qty, cbm, dmgQty, lines} from the goods note, moveId/moveNo, history.
- Booking: 7.9 (later) supervisors and above **and warehouse staff** (`canBook()` = isOffice || hasWh; rules `whStaff()` for create / full edit and `schedfiles`). Dock double-booking warning (same warehouse + dock,
  overlapping slot; tap again to book anyway). Excel / CSV packing list import: own .xlsx reader (zip + `DecompressionStream("deflate-raw")`, sharedStrings,
  first sheet), heading row found in the first 15 rows, columns matched by heading words AND data type (text for description / package, numbers for the rest),
  TOTAL rows skipped, mapping editable in the sheet, file kept with the order.
  7.9 (later): the packing list button takes any file – .xlsx / .csv / .txt and Word .docx (biggest table, `readDocx`) are read into lines;
  PDF, photos (also "Photo of the list" camera button), old .xls / .doc are attached to the order (`attachOnly`) with a note to type the lines.
- On the day: the team / warehouse staff tap 🚚 Truck arrived → ▶ Start working → "✅ Finish: make the Goods IN / OUT note" (`EZWh.prefill(...)` fills
  warehouse, customer, job, truck, containers, ref, notes, lines with `pkgKey()`); saving the note (`data-sched`, `whmoves.schedId/schedNo`) closes the
  order (done, moveId/moveNo, `actual`) and pings the booker + responsible person with expected vs actual pcs. Order page: steps with times, gate in / out,
  on time / late, turnaround, expected → received variance ("2 pcs short against the advance notice"), containers, goods, documents (open / share),
  PDF `EZPdf.buildSchedOrder` (appointment, gate and performance, containers, expected goods).
- Rules: read whStaff / office / team member; create + full edit `canApprove()`; whStaff or team may only move status forward with the status fields;
  delete admin. Pings: team on booking, `_office` on a new booking, booker + responsible on arrived / done. Dashboard: "Schedule today" board
  (`.sch-board`), "Scheduled today" tile, late orders in Needs your action, truck arrivals in Live activity, Quick action "Schedule order".

- 7.9 **site visits** = schedule orders with `type: "visit"` (third tab "📍 Site visit"; form `data-kind="visit"` hides the warehouse-only parts `.sch-wh`
  and shows `.sch-vis`): purpose survey|pickup|inspection|meeting|delivery|other (`PURPOSES`), customer from the list or typed `custName`, siteAddress,
  mapLink → lat/lng (`parseLL`: "@lat,lng", "?q=lat,lng" or typed), contactName/Phone, siteNotes, vehicle; slotMin = expected duration. Page
  `viewVisit`: steps Scheduled → At site → Left site · report, 🧭 Navigate / 📞 Call / WhatsApp, "📍 Arrived at site" saves GPS (`arriveLoc`,
  `arriveDist` to the pin, ✓ within 300 m), report page `#/sched/visit/<id>` (`viewVisitReport`): checklist per purpose (`CHECKS`, stored in
  `check`), notes `report`, up to 8 photos (`vphotos`, `photoIds`), customer name + signature (`signName`, `sig`) → done, ping booker + responsible,
  "Share report" sheet. PDF `EZPdf.buildSiteVisit` (visit, on site, checklist, customer confirmation, photos). Next step (survey / pickup / meeting):
  "📝 Make a proposal" (`window.EZSales.prefill` → new inquiry with company, contact, phone, area, needs, CBM line) and "🗓️ Book the receiving (IN)"
  (`#/sched/new/<visitId>/in`: IN booking with the estimate as the goods line, fragile / DG from the answers). Purple chip / row / day count, "📍 Visits" filter.
  Rules: type may be `visit`; the team may also write arriveLoc, arriveDist, check, report, photoIds, signName, sig.

- 8.6.12 (owner: "customer postponed to tomorrow") **⏩ Postpone** on a schedule order / visit (office, `canBook()`; status scheduled → button under the
  day's buttons, any open order → next to Edit): sheet with Tomorrow / In 2 days / Next week, new date (today or later) + time, reason (suggestions) →
  `date`, `time`, `status: "scheduled"`, `postponedFrom` (first original date), `postponed` (count), `postponeNote`, `postponedAt/By`, history
  "Postponed 7 Dec 12:03 → 8 Dec 12:03"; ping team + lead + booker + `_office`. Flag "⏩ Postponed from …" on rows, the order page banner and the
  dashboard schedule card. No rules change (office full edit).

## Customer movement ledger (7.10, owner only) – REMOVED in 7.16.27 (owner); `ledger.js` deleted, `ledger` data and rules left as they are

- `web/ledger.js` (More → "Customer movement ledger", only `canPeople()` = the owner; rules `ledger/{id}` read / write `isOwner()`):
  the owner's own long-term record of each customer's goods IN / OUT by **job order number from QuickMove** (typed, with suggestions),
  for typing past months as well as new ones. `ledger/{id}`: customerId (warehouse customer) or typed customerName, `custKey` ("c:<id>" or
  "n:<name>"), jobNo, date, type in|out, ref (GRN / DO), desc, unit, qty, cbm, notes, createdAt/By, updatedAt/By.
- `#/ledger` month summary (month picker / ‹ ›, search customer or job): per customer opening (everything before the month) / IN / OUT / closing,
  qty and CBM, totals; PDF `EZPdf.buildLedgerSummary` (customer × job order rows), share, Excel (Summary + All entries).
  `#/ledger/c/<custKey>/<yyyy-mm>` statement: KPIs + one table per job order (opening, each movement with running balance, closing; compact
  `.led-st` so it fits a phone), job filter, PDF `EZPdf.buildLedger` / share. `#/ledger/new[/<custKey>[/<jobNo>]]` adds many lines at once
  (one customer + job, rows of date / IN-OUT / ref / description / qty / unit / CBM, written in one batch); `#/ledger/edit/<id>` changes or
  deletes one entry. Included in the Excel backup (also `schedorders`).
- 7.11 owner only, for good (owner's choice: no sharing tick). **Import from QuickMove** (`📥 Upload report` on `#/ledger`, `loadImport`):
  Excel / CSV / Word tables via `window.EZSheet` {xlsx, csv, docx} (exported by schedule.js); heading row and columns found by words + data type
  (`IF`, `guessCols`): date (Excel serial or text, day first), customer, job order, IN / OUT column (`typeOf`: inbound / outbound, GRN / DO…)
  or separate IN / OUT qty / CBM columns, qty, CBM, ref, description, unit; TOTAL rows skipped; defaults for missing customer / job / IN-OUT,
  "tell IN / OUT from the ref". Preview with New / Already in / Need a fix; duplicates (`dupKey`: customer, job, date, type, ref, qty, cbm) are
  skipped so the same report can be uploaded again; written in batches of 400 with `imported` = file name. `keyFor()` keeps one key per
  customer (picked, typed or imported with the same name).

## Leave (3.9)

- `web/leave.js`: `#/leave` (staff: balance + my requests; office tabs: To approve, On leave (today / next 30 days), Balances, All, Mine),
  `#/leave/new`, `#/leave/x/<id>`. `leaves/{id}`: ownerUid/Name, type (Annual, Sick, Emergency, Unpaid, Hajj, Maternity, Other), from, to,
  days = working days (without the rest day and holidays from settings), calDays, reason, photoIds (sick needs a certificate photo),
  status pending|approved|rejected|cancelled, decidedBy/Uid/At, decisionNote, history.
- Entitlement `users/{uid}.leaveDays` (default 30, admin sets on the Balances tab; protected in rules). Overlapping requests are refused.
- Rules: owner cancels while pending; office decides others' (not own); managers/admin can cancel approved leave. PDF `buildLeave`.
  Dashboard: "On leave today" and requests to approve; bell: decisions for the owner.

## Documents and expiry (4.0)

- `web/docs.js`: `#/docs` (staff: their own; managers/admin tabs: Expiring, By staff table, Company, Mine), `#/docs/d/<id>`,
  `#/docs/new[/<ownerUid>|/_company]`, `#/docs/edit/<id>`. `staffdocs/{id}`: ownerUid (`_company` for company documents), ownerName,
  type, number, issued, expiry, notes, photoIds (in `docphotos`, with `forUid` so the person can see photos a manager added).
- Private: rules allow only the person and managers/admin (`canApprove()`); supervisors see only their own. Reminders from
  60 days before expiry on home screens, dashboard, bell and More; PDF `buildDocs` (expiry report) and CSV.
- 6.9: `window.EZDocs` {staffSection(uid), personPdf(uid, share, onlyId)}: the staff file lists the person's documents (Civil ID, passport
  first), "Missing: Civil ID, Passport", Download / Share PDF and "+ Add". PDF `EZPdf.buildStaffDocs` = details + table + each document's photos
  (front / back captions, 2 per page). Each document page has "⬇ PDF"; staff get "Download my documents (PDF)". Expiry pop-ups
  (`remindExpiry`, from a manager's / admin's app 4 s after start): once per document at 60, 30, 7 days and expired (`staffdocs.notified`
  arrayUnion), ping to the person + `_managers`, high priority at ≤ 7 days.

## Expiry reminders (8.2.1, owner: "remind us on the home page until we confirm done")

- `web/expiry.js` (`window.EZExpiry`): one **"⏰ Expiry reminders"** card in the office Home / dashboard banners (`banners()`), up to 5 rows + "See all",
  and page `#/expiry` (More tile "Expiry reminders" with a count): staff / company documents expiring within 60 days or expired (`EZDocs`, managers /
  admins) and vehicle documents (`EZVeh.docItems()`, supervisors and above), soonest first. Each row: **✅ Renewed** (sheet: new expiry date – must be
  after the old date and not in the past – and number → `EZDocs.renew` / `EZVeh.renew`, clears the done mark) or **✓ Done** (optional note → `done`
  {exp, by, byUid, at, note}; hides it until the expiry date changes; "Show again" undoes). The office no longer gets the old "N documents expiring" banner
  (the card replaces it); staff still see their own documents / their vehicle as banners. Done items leave the bell, menu badges and dashboard counts.
- 8.2.2 (owner: "auto show and run under the announcements, same animation, clear, small font"): the Home card is now a small **slider** right under the
  announcement slider (`bannersFirst`, expiry.js loads after notify.js): one document per slide (`.exs-slide`, amber / orange ≤ 7 days / red expired,
  "⏰ Expiry 2 / 5", status pill, type · who, number · until, "See all →", ✓ Done / ✅ Renewed), dots, next slide every 4 s (`play()`), waits 12 s after
  a touch and while a sheet is open; touch listeners only on the slider itself. The announcement slider is untouched.
- 8.3.1 (owner: "show it to everyone"): the slider is on every app user's Home – staff see **their own** documents (`EZDocs.all()` is only theirs:
  rules keep other people's documents private) and **all company vehicles'** papers; items carry `canRenew` (office, or the person for their own document)
  and `canDone` (office only: managers / admins for staff documents, supervisors and above for vehicles); otherwise the slide shows "Open →".
  docs.js no longer shows its own "Your Civil ID …" banners, and the driver's vehicle banner is service-only (the papers are in the slider).
- 8.3.2 (owner: "attractive colours, well animated"): slides are purple → pink → orange (within 60 days), crimson → orange (≤ 7 days), deep red (expired,
  pulsing dot "Expired · 1 / 3"); slowly flowing gradient, a light sweep, glass icon tile that floats, big white "10 DAYS LEFT / 3 DAYS AGO" counter
  (`.exs-days`), content slides in when its slide shows (`.on`, set in `mark()`), a 4 s progress bar (`.exs-prog`, paused with `.hold`, restarted after a
  touch); `prefers-reduced-motion` turns the motion off. CSS only in `.exs-*`.
- 8.3.3 (owner: "everyone sees the Civil ID expiry report, only supervisors and above see the details and confirm done"): `docexp/{staffdoc id}`
  {ownerUid, ownerName, type, expiry, done, at} – no number – for staff documents within 60 days (not the company's, not management's), read by every
  active person; kept by `syncMirror()` in docs.js (office app: all documents, adds / updates / removes; each person's app: their own). Staff see
  everyone's entries in the slider (view only, "The office follows up"), vehicle papers without numbers. **Supervisors** now read every staffdoc and may
  change only expiry / number / updatedAt / updatedBy / done (Renewed / Done); `seeAll()` = supervisor+, `EZDocs.canAct`; Edit / Delete of other people's
  documents stays managers / admins (`hr()`). Rules: staffdocs read `isOffice()`, docexp (publish!).
- Staff documents: `staffdocs.done` (same shape); doc page has the two buttons; the Expiring tab also lists done ones ("✓ Done · …").
  Pop-ups (`remindExpiry`) now keep `notified` per date (`"<expiry>|<level>"`; older plain levels still count) so a renewed document reminds again.
- Vehicle documents: `regNo` + `regExpiry`, `insNo` + `insExpiry`, and `vdocs` [{id, type, number, expiry}] (types `VDOC_TYPES`: Municipality / food
  transport permit, MOI / traffic permit, Port pass (KPA), Fire extinguisher, Tracking device (GPS), Vehicle / gate pass, Other; "+ Add another document"
  rows `.vd-row` in the vehicle form, an expiry date is required); `docDone` {<reg|ins|vdoc id>: {exp, by, byUid, at, note}}; vehicle page "📄 Documents"
  (`docsCard`) with status and the two buttons. Reminders from 60 days (`DOC_WARN`, was 30); `alerts(v, noDocs)` – the vehicle banner for the office is
  service-only now. Pop-ups `remindVehDocs()` from a manager's / admin's app once per start: `_managers` + the assigned driver at 60, 30, 7 days and
  expired (high priority ≤ 7 days), kept in `vehicles.vnotified` ("<key>|<expiry>|<level>"). No rules change (vehicles: office writes; staffdocs: canApprove).
- Tested on the emulator: renew insurance (refuses a past date), mark a Civil ID done with a note, pop-ups to `_managers` and the driver, no repeat pop-ups.

## Google Play (4.1)

- `android/build-aab.sh` (after `build.sh`) makes `EZ-STORAGES.aab` without bundletool: aapt2 `--proto-format` link, dex compiled against
  its R, zip layout base/manifest|res|resources.pb|dex|assets + BundleConfig.pb, signed with jarsigner (upload key).
- Play requirements in the app: one-time location notice before the first clock in (`withLocationNotice`, localStorage
  `ezstaff-loc-notice`), Profile → "Delete my account" (`users.deleteRequested`; admin deletes on People → `S.deleteUser`),
  privacy policy `web/privacy.html` (company name / `contactEmail` from config.js).
- Listing text, data safety answers and images: `fuel-app/playstore/`.

## White label (3.1)

- `fuel-app/whitelabel/make.py customers/<id> [--apk]` builds another company's copy into `whitelabel/dist/<id>/`
  (git-ignored): config.js from `customer.json`, logo/icons, colours (recolours the EZ reds in app.css/app.js),
  index.html/manifest names, Firebase deploy files, Android app with its own `appId` (`aapt --rename-manifest-package`;
  Java stays in `com.ezstorage.fuel`; provider authority = `<appId>.files`), name and icons via `RES_DIR`.
- `customers/ezstorage` (reference), `customers/_template`, `customers/demo-alnoor` (test company on the emulator).
- App code reads `C.appName`/`C.companyName`; `i18n.js` maps them back to "EZ Staff"/"EZ Storage" for the dictionary.
  Defaults for warehouses, shifts and OT come from config (`C.warehouses`, `C.shifts`, `C.ot`).
- Guide for selling: `fuel-app/whitelabel/README.md`.

## Google Maps (3.0)

- Live map uses Google Maps JS API when a key is set: `settings/company.mapsKey` (Company settings) or `mapsKey` in
  `config.js` (restricted in Google Cloud to `arunratnam.github.io/*` and `appassets.androidplatform.net/*`; Maps JavaScript
  API + Geocoding API; project ezfuel-20933, free trial started 28 Nov 2026 – the owner must "Activate full account" after 90 days).
- Falls back to the free Leaflet map if Google refuses the key (`gm_authFailure`). Place names come from the Geocoder only for the
  selected person (cached), to stay within the free allowance; every row shows the distance to the nearest warehouse.

## Arabic (2.8)

- `web/i18n.js` translates the screens as they are drawn (MutationObserver), with `dir="rtl"`. Dictionary `AR`
  ("English text": "Arabic"), `PATTERNS` for dynamic text; a sentence is either fully translated or left in English.
  Elements with `data-notr` are skipped. PDFs stay English.
- Language: English / العربية buttons on the sign-in page and Profile; saved in `users/{uid}.lang` and localStorage.
- Vehicle number is optional for accounts (still needed on a fuel claim).

## Versions so far

EZ-STORAGES 10.7 (APK versionCode 119, versionName 10.7 – online versions "10.7-…"; app version numbers go on from 10.1 (owner); maintenance: cost / service set by management (under contract, free, paid), report / assign / fix / check / owner verify, regular services, checks with teams, owner-only money approval, payments and maintenance + expenses report; shelf location list per warehouse (added by itself + scan / type), 8 CBM shelf limit with emergency approval, new Pallet ID when moving goods, move goods shelf → shelf / warehouse → warehouse, customer goods in store, warehouse reports; search the item list on Goods IN / OUT, release / receive from the item list, received + expiry dates; expiry dates per goods line with FEFO picking, item list with stock per item; item list (SKU) demo with barcode / QR scan and Zebra 65 × 36 item labels, App settings: goods note format chosen by the owners, photo for each goods line, unsaved Goods IN / OUT kept on the phone, warehouse capacity dashboard, email; vehicle service reminders for everyone + driver pop-ups, My car service for staff own cars (new or used), postpone schedule orders, vehicle km from fuel bills with checks, service reminders in the Home slider, first service km, Kuwait registration card, Regular no-OT shifts, managers / admins clock in without OT, automatic updates without Reload; location on for everyone while clocked in, location-off alerts to the person and the managers; Goods IN pallet IDs + shipment over several shelves, More → Stock with totals by customer and warehouse; everyone sees staff document expiry, supervisors confirm; expiry reminders slider for staff and vehicle documents; company vehicles + fuel prices, litres from the amount; LIVE clock-in with live location; Team Leader position; operations schedule in the dashboard header, seen by all staff, booked by office only; payroll removed – Hours & OT report for HR, CBM & container calculator in its tab; live warehouse map: racks coloured by customer / age / CBM, find any customer's goods, office TV big screen; QR-code icon on scan buttons, clock in by tapping the warehouse again (no QR clock-in); scan pallet / location → Goods OUT with only the quantity to type, location QR codes, pallet IDs; EZ Scan: clock in by QR poster, pallet labels with QR, scan pallets onto Goods OUT, QR on goods notes; owner-only daily storage invoices from IN / OUT (Excel "Storage Data" format); Pieces package and typed CBM; inventory with pieces per box + loose pieces; management = monitors only; one-tap owner release of app updates; customer movement report PDF / Excel on each customer's page; QuickMove report import into the ledger; owner's customer movement ledger by job order with month statements; owner edits staff details, supervisors / warehouse staff book schedule orders; site visits with GPS check-in, checklist report, photos and customer signature; schedule orders / dock appointments with Excel packing list import, gate in / out, on time and turnaround; tasks show "For: name" everywhere; tasks: warehouse team, responsible person, only the chosen people finish, report PDF on WhatsApp; iPhone-style floating tab bar; operations dashboard, fuel in the Fuel tab; full-quality profile photos; announcement slider with photos, pinned and important; swipeable tables; password help: reset email or temporary password, iPhone/PC self-update; expense types for pantry / meals / taxi and an expenses + maintenance report; staff master file PDF / Excel; staff documents PDF + expiry pop-ups; live map, team contacts, photos and staff details only for admins and above; quiet "On duty" notification; team contacts with call / WhatsApp, country codes; staff profiles with photo and Civil ID; managers allow new accounts, green IN / red OUT warehouse colours; urgent HR notification + add all to payroll; CEO second only to the owner; salaries only for the owner, CEO and HR; CEO / HR in the People role list; three-step overtime approval: check, CEO, HR; overtime after 15:00 / 19:00 at 1.500 KD per hour, early-update testers, instant owner-approved online updates, instant web push, expense payment method + staff signed receipt, LIVE clock out away from a warehouse with GPS + typed place in outLoc, renamed from EZ Staff, owner-only people settings, online updates for the Android app, confirm before turning an account off, start fresh: delete training attendance after a PDF/Excel report, CBM only on warehouse notes, accuracy check, Kuwait-time dates, own clock-in and fuel bills on the office dashboard, job-linked IN/OUT notes, monthly storage invoices, Excel backup, customer inquiries, proposals and job orders, phone pop-up notifications, Google Play ready, document expiry alerts, leave requests, tasks/jobs, notification bell and announcements, vehicles, maintenance and expenses, "More" menu, warehouse dashboard and daily/monthly movement reports, goods IN/OUT with photos and damage records, white label for other companies, Google Maps live map with place names, map in English/Arabic/satellite, Arabic, live location map, GPS then network-location fallback with reason shown, attendance, per-person fuel allowance, overtime, payroll, payslips; APK `fuel-app/android/EZ-STORAGES.apk`, label "EZ-STORAGES" (5.3; was "EZ Staff"), same package
`com.ezstorage.fuel` so it updates EZ Fuel 1.x), Always On Tasks 2.1 (Android, Password Vault), Always On Tasks 1.0 (Windows).

## EZ Scan – QR codes (7.14)

- `web/scan.js` (`window.EZScan` {open(opts), parse, url, labels(note), qrSvg, qrPdf}); `vendor/qrcode.min.js` (qrcode-generator 1.4.4, MIT) makes codes,
  `vendor/jsQR.min.js` (jsQR 1.4.0, Apache-2.0, loaded only when the phone has no `BarcodeDetector`) reads them. Codes are links to the app
  (`C.updateUrl` + `#/scan/<kind>/…`), so a normal phone camera opens them too: `w/<warehouse>` clock-in poster, `l/<note>/<line>/<qty>/<label no>/<of>`
  pallet label, `n/<note>` goods note. Scanner = full-screen overlay (live camera, torch, "Photo of a QR" file fallback, type the code; beep + vibrate);
  opened by the top-bar scan button, the attendance card ("📷 Scan the warehouse QR…") and More → EZ Scan (`#/scan`, opens the camera at once).
- Clock in by QR: `A.qrClock(wh)` (app.js) – not clocked in → clock in, clocked in elsewhere → switch, clocked in here → clock-out sheet; GPS as always,
  the scan is stored inside `inLoc` {qr, qrDist, qrFar} (no rules change); success card with time and GPS distance; Time table / Sites show "📷 QR".
  Admins print one A4 poster per warehouse on `#/scan` (`postersPdf`).
- Pallet labels: Goods IN note → "🏷️ Pallet labels (QR)" → one per pallet / package or one per line, 4 A6 labels per A4 (customer, item, qty, CBM, big
  location, received, note, warehouse, job, container, QR). Scan → pallet card `#/scan/l/…` (whStaff): in stock now at that location (`EZInv.stockFor`),
  received, taken out, movements, "📤 Goods OUT from this pallet". Goods OUT form → "📷 Scan labels" (multi scan, `EZWh.scanAdd`): sets customer and
  warehouse from the first label, refuses other customers' pallets, labels already scanned (`form.scannedLabels`) and more than is in stock; same item +
  location adds to the same line. Goods note PDFs have a QR at the top ("Scan to check").
- 7.14.1 **scan first, type only the quantity**: Warehouse page / EZ Scan "📷 Scan → Goods OUT" (`openToOut`) and the OUT form's "📷 Scan pallet / location"
  (single scan, the camera closes): pallet label QR, typed / barcode **pallet ID** (`P<IN no without IN->-<line>-<label>`, e.g. P2026-0901-1-3, printed on
  every label, `EZWh.palletByPid` → `noteByNo`) or a **location code** (several goods there → `pickBucket`) fills customer, warehouse (date = today) and the
  line, then `askQty` asks "how many go out" (+ loose pcs, "All N", "Add & scan next"; never more than in stock). **Location codes**: EZ Scan → "📍 Print
  location codes (QR)" (`locLabels`: warehouse, ranges like `A-01-01..A-01-12`, "+ every location in use", 4 per A4, QR `#/scan/loc/<wh>/<code>`); scanning
  one opens `#/scan/loc/…` (`viewLocation`: everything stored there from `EZInv.stockAt(wh)`, per item "📤 Goods OUT"). Goods IN lines have a 📷 next to
  Location (refuses another warehouse's code). Plain scanned text = pallet ID or location code; phones with `BarcodeDetector` also read Code 128 / 39 / EAN.
- 7.14.2 (owner's choice): **no QR clock-in** – staff clock in / switch / out by tapping the warehouse as before; the attendance card has no scan
  button, the posters section is gone, an old `w/<wh>` code just opens Home (`A.qrClock` kept but unused). The top-bar scan button and the EZ Scan
  More tile show only for warehouse people (`hasWh()`). Scan buttons use `ICON.qr` (QR-code SVG, `.qi`) instead of 📷; photo buttons keep 📷.
- Android: CAMERA permission (`uses-feature camera required=false`; `framework/gen.py` has the `required` attr), `onPermissionRequest` grants video only to
  appassets / app.ez-storages.com; with CAMERA listed Android blocks the photo camera until it is allowed, so `onShowFileChooser` asks first (`REQ_FILE_CAMERA`).

- 8.4 (web) Goods IN lines carry the scanned **Pallet ID** (`it.pid`, note `pids` array for lookup, `EZWh.palletByCode`); the shelf
  location is one per IN note (`m.loc`, copied to every line's `loc` so stock / map / OUT work as before), set on the form or later on the note.
- 7.16.1 **Zebra label printers** (owner's ZT411, 4-inch, ZPL): the Location codes and Pallet labels sheets have a "🦓 Zebra label printer (ZPL)" box:
  label size (4×6, 4×3, 4×2, 3×2, 2×1 in), 203 / 300 / 600 dpi, QR + barcode / QR only / Code 128 only (remembered, localStorage `ezstaff-zebra`
  per kind `loc` / `pal`) → ⬇ / Share a `.zpl` file (`EZScan.zpl(items, cfg)`: one ^XA…^XZ per label, ^CI28, black head band, big code / customer,
  `LOC` box, lines shrunk to fit, ^BQN QR = the same app link as the PDF, ^BC Code 128 = location code or pallet ID) or a CSV for ZebraDesigner
  (pallets: PalletID, Customer, Item, Qty, Package, CBM, Location, GoodsIn, Received, Warehouse, JobOrder, Container, Label, QR). Print: USB stick
  in the ZT411's front port, Zebra Setup Utilities → Send file, or the Zebra Printer Setup app on Android. A4 PDFs unchanged.

## Live warehouse map (7.15)

- `web/whmap.js` (`window.EZMap` {parts, shape}; More → "Warehouse map", Warehouse page "🗺️ Warehouse map", location page "🗺️ See on the map"; access `hasWh()`):
  `#/map[/<warehouse>[/<location>]]` draws each warehouse from the location codes in the stock (`EZInv.stockAt(wh)`, nothing stored; re-read every
  60 s / when the app comes back): `parts(code)` "A-01-02" = zone A, bay 01, level 02 ("B03" → B / 03, "COLD-1" → COLD / 1); zones = cards, bays =
  rack columns with levels stacked (top level on top), levels missing in a bay drawn as faint spaces (`.mt.ghost`); locations used before but
  empty now = dashed. Modes: 🎨 customers (biggest customers get `PAL` colours, two customers = split tile), ⏳ age of the oldest goods (green < 30,
  yellow < 90, orange < 180, red), 📦 CBM heat. Locations with a note dated today glow yellow (`.today`). KPIs: used / all, empty, customers,
  CBM, sitting 90+ days, moved today; warning for stock without a location. Search (customer / item / location, no redraw) lights up matches and
  lists them (tap = flash); legend chips search a customer. Tap a rack → sheet with what is there (age in days) → location page (Goods OUT).
  📺 Big screen (PC / TV, hidden on phones): full screen, no bars, clock, refresh every 20 s, next warehouse every 40 s (`tv()`).

## No payroll – Hours & OT report for HR (7.16)

- Owner's choice: HR makes the payroll outside the app; the app gives accurate hours and overtime. The Payroll page, payslips, salaries
  (`salarySheet`, `ensurePay` now returns at once, `pay/{uid}` left untouched) and their PDFs are gone from the screens (`EZPdf.buildPayroll` /
  `buildPayslip` still in pdf.js, unused). The OT steps stay: check → CEO → HR **final approval** (was "add to payroll"; `otStep` "pay").
- `#/hours[/<yyyy-mm>[/<uid>]]` (old `#/payroll` links land here; `canHours()` = owner / CEO / HR / admins; button "📊 Hours & OT report (for HR)" on
  Time → entries): per person days worked, hours worked (closed clock-ins), approved OT normal / Friday / holiday, OT KD (fixed-rate rule only),
  waiting; warnings for waiting OT and open clock-ins. Person page = every day (warehouses, in / out, hours, OT asked / approved / status).
  PDF / Share via `EZPdf.buildAttendanceReport` (summary + every clock in / out), Excel sheets Summary, Attendance, Overtime (`hoursXls`).

## Cargo Calculator (7.16, made simple in 7.16.2 at the owner's request: "easy, quick, emergency use")

- `web/cbm.js` (`#/cbm`): tab bar "Calculator" for office and for staff where it fits, More → "Cargo Calculator" for everyone. 7.16.3 (owner):
  no page header, no home-screen button (only the dedicated tab), containers show **Load CBM** only (`FILL` 85 % of the full volume). Two tabs (`K.tab`):
  **📦 CBM** – unit cm / m / inch, lines L × W × H with a − / + quantity (+ Add another size, Clear), each line's CBM, big total CBM + pieces + CFT,
  "Fits in" 20ft / 40ft / 40ft HC: containers needed at the load CBM and % full.
  **🚢 Containers** (7.16.4: one screen – total card `.cq-tot` on top, one compact row per type) – coloured rows 20ft / 40ft / 40ft HC (`CONT`: inside size, Load CBM 28.2 / 57.6 / 64.9, pallets 120 × 100 10 / 21 / 21 (Euro 11 / 24 / 24),
  tons max) with − / + counts, "× N = Load CBM · pallets", and a total card (Load CBM, pallets, tons). CSS `.cq-*`. No share button (owner's choice).
  Inputs remembered on the phone (localStorage `ezstaff-cbm`); nothing stored online, no rules.
- 7.16.7 (owner: "full control"): under "Fits in" a selector All / 20ft / 40ft / 40ft HC (`K.fit`, `fitsView`; tapping a card also picks it):
  one type = one big card "3 × 40ft HC containers needed", "2 full + last one 22% full", Load CBM each, CBM space left, pallets.
- 7.16.19 high-graphics pass (owner: "more attractive", same family as the 3D tab bar): selected tab / unit / "Fits in" choice = glossy red 3D
  chip; inputs with inset depth and red focus glow; round red 3D − / + buttons (white on container rows); Total CBM and the Containers total card
  are a dark burgundy-to-navy glass card with a red glow and a line-drawn 3D box (`BOXART`); container cards are glossy 3D with a corrugated
  container drawing (`contArt()`) and a glowing fill bar.
- 7.16.20 (owner: "too spread out, not organised" / "sharp and crystal clear"): compact layout (smaller tabs, inputs, steppers, gaps; Total CBM =
  one row with pieces / CFT on the right), container rows show "20ft max 28.0 t" + "CBM · pallets" on two tidy lines, unused rows no longer faded,
  drawings faint behind text, solid white numbers with a slight text edge, antialiased text.
- 7.16.21 (owner: "fit all in one page" + "one clear button"): everything on one phone screen without scrolling (tabs and a red-outlined
  "↺ Clear all" button in one top row, smaller inputs, "Fits in" label beside its choice, compact cards); Clear all (`data-cq="clearall"`) empties
  every size, sets container counts to 0 and Fits in to All; the old "Clear" link is gone. Empty total = the same dark card.
- 7.16.22 (owner, PC): keyboard moves between the size boxes (`keydown` on `.cq input[data-cql]` only): Enter / → / ↓ = next (Length → Width →
  Height → Quantity → next size), ← / ↑ / Shift+Enter = back, Enter on the last Quantity adds a new size; arriving selects the number (typing replaces);
  `enterkeyhint="next"` for phone keyboards.

## Deactivate / delete staff accounts (7.16.23, owner only)

- `canDel(u)` (app.js) = `canPeople()` (the owner), not yourself, not the owner. People row: "Turn off / Turn on" + "🗑 Delete"; staff file
  `#/staff/<uid>` → **Account** card: "⏸ Turn off (deactivate)" (= `toggle-active`, confirm sheet, everything kept) and "🗑 Delete account + email".
- Delete sheet: lists what goes / what stays, type DELETE → `S.deleteAccount(uid)` = callable `deleteUserAccount` (functions/index.js `deleteAccount`,
  `logic.canDeleteAccount`: owner only, before an owner is set any allowed admin; never self or the owner): deletes the **Firebase Auth user** (email free
  to sign up again; user-not-found ignored) and `users`, `pay`, `contacts`, `avatars`, `photos`, `pushtokens`, `live`, `staffnotes`, `ping/{uid}`; writes
  `deleted/{uid}` {name, email, by, byUid, at} (server only, no rules). Work records (attendance, OT, bills, claims, whmoves, tasks…) stay.
  Not deployed (404) → `err.noServer` → banner + "Remove from the app only" (old `S.deleteUser`; the email then stays in Firebase → Authentication).
- Tested on the emulator (`--only auth,firestore,functions`): delete as owner, same email signs up again, staff / non-owner refused.

## Generator running hours (7.16.24, Fuel tab)

- `web/generator.js` (`#/gen`, `#/gen/log[/<genId>/<date>]`; office Fuel tab card `EZGen.card()` in `viewFuelOffice`, More tile "Generator hours", staff
  reminder banner until today is logged). Who: office or `users.gen == true` (People tick "⚡ Generator log" for non-office roles, owner only – rules protect `gen`).
- `generators/{id}` {name, warehouse, tank, active, at, by} (office writes, "⚙ Generators" sheet); `genlogs/{genId_date}` one per generator per day {genId, genName,
  warehouse, date, hours (0–24 decimal, typed as h + min, "Ran all day" / "Off"), litres (diesel pumped that day, 0 = none), meter (optional hour meter; hint
  "since the last reading" while typing, "Use as today's hours"), note, byUid/byName (first logger, kept), at, updatedAt, updBy}. Rules `genStaff()`,
  `genLogOk` (id = genId_date, hours 0–24, litres 0–20000); generator people change a log within 7 days, office any time; delete office.
- Report: Day / Week (Sat–Fri) / Month ‹ ›, generator chips; KPIs running hours of possible (24 × days up to today) + %, average per logged day, diesel pumped,
  **litres per hour fill to fill** (`fills()`: each pump's litres ÷ hours run after the pump before up to and including the pump day); "N days not logged";
  day-by-day table (bar of 24 h, missing days in amber), "Between diesel pumps" table. PDF `EZPdf.buildGenReport`, Excel (Summary, Day by day, Between pumps).
  Loads the last 400 days. Tested on the emulator: 10 / 20 / 24 / 16 h with 100 L then 150 L → 70 h of 96 h (73 %), 2.50 L/h.

- 8.6.17 (owner: "daily hours log is boring – only the pump day, hour meter, litres, 0.140 KD per litre, animated"): the page is now **⚡ Generator diesel**.
  A pump = `genlogs/{genId_date}` {pump: true, meter (hour meter at the pump), litres, price (default the last price, else 0.140), amount = litres × price,
  hours: 0 (rules need it), note, byUid…}; old daily logs are ignored. Worked out between pumps (`segs`, `stats`): hours ran = meter − meter before,
  litres / hour = this pump's litres ÷ those hours (tank filled each time), hours a day, KD / hour; meter now (estimated), litres a day, tank % left and
  next pump date when the generator has a tank size. Form: date, meter (must be above the pump before / below the one after), litres, price,
  amount live, preview "Since 1 Dec: ran 80 h in 4 days · 3.25 L / hour". Animated hero (`.gp-*`: flowing gradient, tank with moving diesel, count-up
  numbers via `afterRender`), L/h bars, pump list, Excel (Summary + one sheet per generator), WhatsApp summary. No daily reminder banner. No rules change.
- 8.6.18 (owner: "a real separate icon under Fuel, attractive and animated" + "auto calculated per day and per hour how many litres burnt"): `EZGen.card()` =
  animated **Generator tile** at the top of the office Fuel tab (also on staff Home for `gen` people): glossy orange 3D icon with a spinning fan, flickering bolt,
  blinking LED and exhaust puffs (`GENART`), "N L · KD this month", one row per generator with a tank ring gauge (`ring()`), "L/h · L/day · KD/day" and a
  "Next pump Nd" chip (red pulse ≤ 1 day); tap = `#/gen`. Page hero stays the 8.6.17 layout (owner: "this layout much better" – Litres / hour, Runs / day, KD / hour, "~N L a day"); pump rows show L/day; Excel and WhatsApp text include L/day and KD/day. CSS `.gx-*`, `.gp-run`.
- 8.6.19 (owner: "service details as well" + "every 300 hrs has to be service"): generator **service by the hour meter** – `generators/{id}.svcEvery`
  (default `SVC_EVERY` 300 running hours, changeable in ⚙ Generators) and `services` [{id, date, meter, kind (Oil + filter change / Full service / Repair /
  Battery / Other), cost, note, by, byUid, at}] (office writes, no rules change). `svcOf(g, o)`: next service = last service meter + every; hours left against
  the estimated meter now (last pump meter + hours a day × days since), ~days / date from hours a day; level warn (≤ max(24 h, 10 %) or ≤ 3 days) / bad.
  Page: "🔧 Service" card (next at, hours left, about date, coloured progress bar, every / last / meter now, "+ Service done" sheet with the meter now
  pre-filled, history with Delete), hero line "🔧 Next service at 1,300 h · in 120 h (~6 days)", tile chip "🔧 Service 120h", Excel (summary columns +
  "Service <generator>" sheet), WhatsApp text.
- 8.6.20 (owner: "option to add pictures – service and fuel pump day"): up to 6 photos (Take photo / Choose, shrunk to 1280 px / 300 KB) on the diesel pump
  form and the "+ Service done" sheet, kept in `vphotos` {data, ownerUid, createdAt} (office reads all, the person their own – no rules change); `photoIds`
  on the pump (`genlogs`) and on each service; pump rows show "📷 N" (photos on the pump page, removable), service history shows thumbnails → `A.photoViewer`.
- 8.6.21 (owner: "share monthly summary as a PDF"): "📄 Month summary PDF" on the Generator page → sheet (last 12 months, ⬇ Download / Share PDF);
  `monthData(ym)` + `EZPdf.buildGenMonthly(d)` (A4): A. summary (diesel L, cost, pumps, hours ran, L / hour, L / day, KD / day, services), B. by generator
  (+ total), C. diesel pumps of the month, D. services done, E. service status today, prepared / checked / approved.

## Operations schedule on the dashboard (7.16.5)

- The office dashboard's dark header keeps "Operations schedule" (was "Operations overview") + date but the 4 boxes (on site / waiting / IN / OUT) are gone: it shows
  `EZSched.hero()` (schedule.js) = booked operations (schedule orders: IN, OUT, site visits / surveys), open ones from the last 7 days ("Not finished")
  + today's done ones, grouped Today / Tomorrow / date, up to 6 rows (tap = `#/sched/o/<id>` details), "Full schedule →", "+ Add operation" for office.
  Staff and drivers get the same dark card (7.16.11: office and staff cards both titled "Operations schedule", owner's name for it) on Home via the module's `banners()`.
- Only supervisors, managers and admins add / change operations (`canBook()` = `isOffice()`; rules schedorders create / full update `isOffice()`,
  schedfiles create `isOffice()`); **every active person reads `schedorders`** (rules `active()`); warehouse staff / team still move the status forward.
  Customer documents on an order: office or warehouse staff only (`canFiles()`).
- 7.16.6 (owner): the booking form no longer shows "How long it takes", "Dock / bay", "Customer ref / DO / B/L", "Temperature" and "Required °C"
  (hidden inputs keep an older order's values; new orders save slotMin 60, dock "", customerRef "", temp ambient, tempC "").
- 7.16.8 **schedule sheet** (Google Sheets link in the dark card, `sheetBox()` / `editSheet()` in schedule.js): `settings/schedsheet` {url, name, who
  "owner" | "office", by, byUid, at} (rules: settings read active, write admin – no change). Only the owner sets it ("🔗 Add Google Sheet link" /
  "✏️ Change sheet link"); the green "📊 Schedule sheet ↗" button opens it (Android opens Sheets / the browser) for the owner, and for supervisors,
  managers and admins once the owner picks "Supervisors, managers and admins" (`who: "office"`). The "+ Add operation" button left the card
  (booking stays on Full schedule). Owner's plan: check it alone first, then open it to the office.
  7.16.9: third choice `who: "all"` = "Everyone – supervisors, managers and admins work on it, other staff only view it": office opens the link as saved,
  other active staff get the read-only `/preview` page (`previewUrl`, `sheetView()`; button text "View the full schedule (read only)"), also on the
  staff Home card. Real edit / view rights stay in Google Sheets → Share (office = Editor, staff = Viewer).
  7.16.12: the owner may let an admin change the link too: People tick "📊 Changes the schedule sheet link" (admins only, `users.sheet`, owner-only
  field in rules; `sheetEdit()` = owner or admin with `sheet`; settings write is already `isAdmin()`).

- 7.16.25 (owner): every active person sees the schedule (dashboard / Home card, order pages) but only supervisors and above, or people with the
  People tick "🗓️ Updates the schedule" (`users.schedop`, non-office roles, owner only – protected in rules) mark truck arrived / start / finish
  (`canWork()`); everyone else sees "👁 View only". Rules: the status-forward update is `isOffice() || schedop` (was whStaff or team).

- 7.16.27 (owner): a schedule order is started / finished only by its **responsible person ⭐** (`leadUid`), the person who **booked** it
  (`createdByUid`), the owner, or people with the "🗓️ Updates the schedule" tick (`schedop`; now offered for every role except the CEO, Team Leaders
  get it ticked). Everyone else (other supervisors too) sees "👁 View only – ⭐ <lead> (responsible) or <booker> starts and finishes this job."
  Other office people may still edit, cancel or reopen a booking. Rules `schedWorker()`. The schedule card rows show "⭐ lead · 👥 team" (`whoLine`).

## Storage invoices (7.13, owner only) – REMOVED in 7.16.27 (owner: tried for testing); `charges.js` deleted

- `web/charges.js` (only `canPeople()` = the owner; `EZCharges.canSee`; customer page "💰 Storage charges" button; owner's Excel "DAILY SALES AND STOCK" format): More → **Storage invoices** `#/charges` = month ‹ › + one card per customer (billing period,
  amount, **🧾 Make invoice** or "✓ INV-…") + **Created invoices**. `#/charges/c/<id>` = daily rate (`storagerates.daily`; older `weekly` ÷ 7) and billing
  day (`billDay` 1–28: period day N → day N−1 next month, 1 = calendar month, so 28–31 days by themselves) + the day-by-day table like the Excel
  "Storage Data" sheet (`bill()`: opening from all notes before, each day new shipment CBM / details from IN notes, removed CBM / details from OUT notes,
  closing, storage = closing × daily rate (exact per day, total rounded – matches Excel: ADELCO 14.03–13.04 at 0.177 = 746.878), offloading, other).
  Every cell can be changed before saving (`C.adj`, yellow rows, "Undo my changes"); **✅ Save invoice** → `EZSales.createStorage` (lines: storage,
  offloading, other; `storage` {mode "daily", rate, open, close, storageKD, offKD, otherKD, days[…]}); invoice page + PDF "SHIPMENT MOVEMENT SUMMARY" per day;
  Excel (sheets Storage Data + Invoice). A made invoice is changed by cancelling it and making it again. No rules change.

## Email (8.7, owner: "login for my email, read and send – not only Gmail, other mail as well; supervisor and above; only that person can read and write")

- `web/mail.js` (More → "Email", `#/mail`, `#/mail/m/<id>`, `#/mail/new`, `#/mail/imap`, `#/mail/setup/gmail|outlook`; `A.isOffice()` only). Three mailbox kinds,
  one page: **Gmail / Google Workspace** (Google Identity Services token client, scopes gmail.modify + gmail.send → Gmail API; setup
  `settings/company.gmailClientId` = Google Cloud OAuth client ID, Web, origin https://app.ez-storages.com, Gmail API on, consent screen Internal or
  External + test users), **Outlook / Hotmail / Microsoft 365** (MSAL browser 3.27 `vendor/msal-browser.min.js`, loaded only when used, sessionStorage
  cache → Microsoft Graph Mail.ReadWrite / Mail.Send / User.Read; setup `settings/company.msClientId` = Azure app registration, any org + personal
  accounts, SPA redirect https://app.ez-storages.com/), **Other email** over IMAP / SMTP through the callable function **`mailbox`**
  (`functions/mail.js`: imapflow + nodemailer + mailparser; ops test / list / get / att / star / trash / send (copy appended to Sent); only active
  supervisor / manager / admin callers; the person's own login comes with each call and is never stored or logged; blocks private-network hosts;
  presets Namecheap Private Email, Yahoo, Zoho, GoDaddy, Hostinger, iCloud, AOL, custom). Client `S.callFn(name, data)` (store.js, callable protocol, `noServer` on 404).
- Inbox / Unread / Starred (Outlook: Flagged) / Sent / All, search, show more; read (HTML in a sandboxed iframe, attachments download), Reply / Reply all /
  Forward (Gmail + IMAP: quote / original attachments added by the app; Outlook: Graph reply / forward adds them), star / flag, Bin; compose with attachments
  (Gmail 24 MB, IMAP 7 MB, Outlook 3 MB). `window.EZMail.compose({to, subject, body, files})` for later "Send by email" buttons.
- Privacy (owner's rule): nothing from any mailbox is written to Firestore; Google / Microsoft tokens only in memory / sessionStorage; `guard()` wipes
  everything when the app user on the phone changes; localStorage `ezstaff-mail-<uid>` keeps only {prov, email} and, only with "Remember on this phone",
  the IMAP login. Sign out = revoke + forget. Android app: Google and Microsoft block sign-in inside a WebView → those open `#/mail` in the phone's browser;
  Other email works inside the app. Tested with simulated Google / Microsoft / server replies (real IMAP not tested here – local test mail servers were blocked).
  8.7.1 (owner: "use my mail in this app only, not in the browser"): **Gmail inside the app** = IMAP / SMTP preset "Gmail (app password)"
  (imap.gmail.com 993 / smtp.gmail.com 465, `#/mail/imap/gmail`, help box: 2-Step Verification on → myaccount.google.com/apppasswords → 16 letters).
  Android: the Gmail card goes straight there (no browser); PC / iPhone: a sheet "Inside the app (app password)" or "Sign in with Google".
  Needs the `mailbox` function deployed.
  Needs the owner: Gmail / Outlook client IDs pasted on the Email page, and `firebase deploy --only functions` for Other email (new deps in package.json).

## Warehouse capacity (8.7.2, owner: "only my access – remaining warehouse CBM, total CBM and SQM, customers' start CBM, including Open Yard")

- `web/capacity.js` (More → "Warehouse capacity", `#/cap`; only the **main owner** – `A.isMainOwner()` (now on `EZApp`), rules `whcap/{id}`: `isMainOwner()` – publish!).
  One doc `whcap/main` {wh {<whId>: {cbm, sqm}}, start {"<customerId>|<whId>": {cbm, sqm, date, name}}, at, by}; read with onSnapshot only while the page is used.
- Customer now = start CBM + IN − OUT CBM from goods notes dated after the start date (`EZInv.stockAt("")` buckets' `ev`); no start typed = the app's own stock.
  SQM is typed per customer (Open Yard). Per warehouse: CBM / SQM left, used of total, % full, bar (green / amber ≥ 80 % / red ≥ 95 %); "All warehouses" total;
  customer rows (tap = edit start / Remove start), "+ Add customer start CBM", "✏️ Total space", "↻ Recalculate now".

- 8.7.4 (owner: "so simple and easy to read – only total shelves CBM and loading area total"): the 8.7.3 location-Excel upload and its tables are REMOVED.
  "✏️ Total space" asks Total shelves CBM + Loading area total CBM (+ SQM); saved `whcap/main.wh[<whId>]` {shelf, load, cbm = shelf + load, sqm}; the card shows
  "Shelves X + Loading area Y = Z CBM" and the CBM box uses Z (older saves with only `cbm` still work; `totC()`). Shuaiba 5,935.100 + 1,039.650 = 6,974.750.
  Old `whcap/loc_*` docs (if any were saved) are ignored; `EZSheet.book` stays in schedule.js. No rules change.
- 8.7.5 (owner: "I want this format, highly animated" – his Excel "SHUAIBA WAREHOUSE – LOCATION CAPACITY & OCCUPANCY DASHBOARD"): chips All warehouses /
  each warehouse (`K.sel`). A warehouse = `dash()`: navy animated hero (flowing gradient, light sweep, rack drawing, % full ring), SHELF LOCATIONS / LOADING AREAS /
  TOTAL REGISTERED, section table (levels, locations, available, occupied, unavailable + stacked bar; loading areas row), SHELF CBM / LOADING AREA CBM / TOTAL
  WAREHOUSE CBM (glowing) / AVAILABLE / OCCUPIED (= customers' CBM now) / UNAVAILABLE, shelf occupancy rate (striped bar) + NOTE, loading area table (code, type,
  capacity, allocated, remaining, status pill), customers. "⚙ Set up" sheet saves `wh[<id>]` {shelf, load, cbm, sqm, unC, note, secs [{name, levels, locs, occ, un}],
  areas [{code, type, cap, alloc}]}; section occupied empty = counted from goods-note location codes containing the section name (`secOcc`). Loading CBM = Σ areas.
  Entrance animations only on first show (`.cd-play`, `K.played`), count-up from the last shown value (`K.shown`), reduced-motion off. CSS `.cd-*`. No rules change.
  8.7.6 (owner: "red theme"): the dashboard uses the EZ red palette (hero, table heads, chips, total card) instead of navy.

## Unsaved Goods IN / OUT kept on the phone (8.7.7, owner: "screen touched by accident, app closed / went home – 10, 20 lines gone, start again")

- warehouse.js: every change on the Goods IN / OUT form (typing, add / remove line, scan, pick from stock, photos, damage photos, signature) is written to
  localStorage `ezstaff-whdraft-<uid>-<new-in|new-out|edit-<id>|sched-<schedId>>` (debounced 400 ms; at once when the app goes to the background –
  visibilitychange / pagehide – and when a link that leaves the form is tapped). Photos are kept while they fit; if the phone storage is full the lines are
  kept and the form says how many photos to take again. Kept 7 days.
- Opening the same form again brings it back ("📝 Your unsaved note is back – N lines … Start fresh"); Home / dashboard (`banners()`) and the Warehouse page
  show "📝 Not saved yet – kept on this phone · Continue →" (`#/wh/draft/<key>` for schedule-order notes). Cancel asks "Keep working / Leave – keep it for later /
  Throw it away". Saving the note clears the copy. Nothing goes to Firestore; no rules change. Form-scoped input/change listeners only (no touch listeners).

## Photo for each goods line (8.7.8, owner: "every item has an individual photo, the report shows it beside the line, keep the common photos")

- warehouse.js: each Goods IN / OUT line has "📷 Photo of this item" / "Choose" (up to `MAX_LINE_PHOTOS` = 3, 1280 px / 300 KB, `W.lph[key]` {keep, add},
  `drawLinePhotos`); saved in `whphotos` like the other photos, ids on the line `items[].photoIds` (`allPhotoIds` includes them, so removed ones are deleted).
  The common "Photos of the goods" box stays. Unsaved-note copies keep them too (`lph`).
- Note page: "Photo" column beside each line (first photo, "+N more" sheet, tap = `A.photoViewer` zoom). PDF `buildWhNote(m, cfg, photos, linePhotos)`:
  section "C. GOODS WITH PHOTOS" after the goods table – one card per line with photos: main photo 66 × 63 mm on the left (fit, not cropped), line no.,
  description, package, qty, CBM, location, pallet ID, damaged on the right, extra photos 28 mm under the details; later sections shift a letter. No rules change.

## App settings – goods note format (8.7.9, owner: "keep two formats selectable, only me and Harichandra, separate settings option")

- `web/appsettings.js` (More → "⚙️ App settings", `#/appset`; only the owners – `canPeople()` = main + second owners): card "📦 Goods IN / OUT note format"
  with two choices: **1 · Standard** (common photos only, as before) and **2 · Photo for each item** (8.7.8, default). Saved in `settings/appcfg`
  {whFormat "standard" | "photos", at, by, byUid}, read by everyone (warehouse.js watches it → `W.fmt`, `linePhotosOn()`).
- Standard: the form has no per-item photo buttons (a line that already has photos still shows them); the PDF puts item photos on the photo pages captioned
  "Line N: description" (dark, not red like damage). The note page still shows an item photo column when a note has them.
- Rules (publish!): `settings/{doc}` write = `(doc != 'appcfg' && isAdmin()) || (doc == 'appcfg' && isMainOwner())`. sw.js cache v31.
- 8.7.10 (owner: "don't give the setting to the 2nd owner, only me"): App settings = **main owner only** (`A.isMainOwner()`; rules `isMainOwner()`).

- 8.7.11 (owner: "data is so messy, make it clear"): the note page's 📍 Shelves card – each shelf is a small card: shelf code (wraps) + green CBM pill + ×
  on top, then one line per item ("150  Table", `shelfItems()`), pallet IDs small underneath; the "not on a shelf yet" box lists items the same way. CSS `.wh-shelf-*`.

- 8.7.12 (owner sent a customer's "Items List" PDF: "arrange the pictures this way"): with "Photo for each item" the goods note PDF's B. GOODS is one table
  `photoTable()` (pdf.js): red header No. / Description (bold, location · pallet · damage type small under it) / Package / Qty / CBM / Damaged / Photo (40 mm column,
  34 mm rows, photo fitted not cropped; 2–3 photos = big one + small ones under; "No photo"), zebra rows, total row. The old "C. GOODS WITH PHOTOS" cards are gone.
- 8.7.13 (owner: "box qty 10, 5 pieces in each = 50, sizes are for the box, release works it out itself"): the existing `per` field is now
  "Pieces inside each <package>" right under the sizes (`.wh-per`, label follows the package) with a live "10 × 5 = **50 pcs** total" (`pcsOf` / `pcsLine`
  in warehouse.js; OUT lines from stock show "2 × 5 + 3 = 13 pcs"), "Total pieces" in the form totals, "= 50 pcs" under Qty on the note page, PDF Qty
  "10 = 50 pcs" / photo table "= 50 pcs" and the total row "· N pieces inside" (`pcsN` in pdf.js). CBM stays sizes × boxes. No data / rules change.
- 8.7.14 (owner: "keep Box as before, this option only in its own package choice"): new package **"Pcs / Qty"** (`pq`, PKGS + pdf `PKG`). Only with it
  the Qty box is called "Pcs" and "Qty inside each pcs" (`per`) shows, with "10 × 5 = **50** total qty"; other packages hide it again (older lines that
  already have `per` still show it). Totals "Total qty inside", note page / PDF "= 50 total".
- 8.7.15 (owner: "one Pallet ID can't be on two items – it is unique"): Goods IN refuses a Pallet ID already on another line of the note or on any other
  saved note (`pidOnLine`, `pidInNotes` = whmoves `pids` array-contains, the note itself excluded when editing): scanning says why and doesn't add it;
  typing shows a red warning under the box (`pidWarn`, `.wh-pid-warn`); Save checks every ID against saved notes ("Checking Pallet IDs…", `data-pidok`) and stops
  with "Pallet ID X (line 2) is already used on IN-2026-0005 (OTIS)". No rules change.
- 8.7.16 (owner: "pallet ID and location not inside the description, separate; pcs / qty accurate in and out"): goods note PDF B. GOODS = `goodsTable()`
  (pdf.js, replaces `photoTable` and the plain table): own columns No. / Description / Location / Pallet ID (only when a line has one; codes never cut – one per
  line, font shrinks) / Package / Pcs / Qty / Qty each + **Total qty** (green, only when a line has `per`) / CBM / Dmg / Photo (only with item photos); total row
  with packages, total qty (non-`per` lines count their qty) and CBM. Note page table `goodsTableHtml()` has the same columns; summary "210 pcs = 2,260 total qty".
  Goods OUT: stock picker "100 × 12 = 1200 qty", quantity sheet "Going out: 3 × 12 + 5 = 41 qty" live.
- 8.7.17 (owner): Location and Pallet ID share one column "Location / Pallet ID" (location bold, pallet ID(s) grey under it); loose pieces have their own
  "Loose pcs" column (only when a line has `loose`); the "Qty each" column is gone – the package says "Pcs / Qty (12 each)"; "Total qty" only when a line has
  `per` (= qty × each + loose; other lines their qty); Description gets the freed width. PDF `goodsTable()` and note page `goodsTableHtml()` alike.
- 8.7.18 (owner): the "Total qty" column is now **"Units"** (PDF and note page); form "Total units", line "10 × 5 = 50 units", note summary
  "210 pcs = 2,260 units", stock picker / quantity sheet "= 1200 units".

- 8.7.19 **item list (SKU) per customer – DEMO** (owner: "try this as a demo before going final"): App settings → "📋 Item list (SKU)" Off / 🧪 Only me (demo) /
  Everyone (`settings/appcfg.items` "off" | "owner" | "all"; `itemsOn()` in warehouse.js: "owner" = main owner only). `whitems/{id}` {customerId, code (upper-case,
  unique per customer), name, pkg, per, l, w, h, note, active, at, by, byUid}; customer page "📋 Item list (N)" → `#/wh/items/<cid>` (table, + Add item, Edit sheet,
  untick "In use", Delete for admins; 8.7.20 optional `barcode` per item, scanned or typed, unique per customer). Goods IN / OUT lines get a "📋 Item" select (`skuPick`, options follow the chosen customer, `skuRefresh`; QR button `sku-scan` → `skuScan(row)` (8.7.21: takes the item barcode / QR / code AND the location code in any order – app location QR or a known location = location (IN: note shelf `#f-shelf`, OUT: the line's loc), else item via `itemByScan`; reopens the camera for the one still missing)); picking fills name
  (read-only), package, units each, sizes (`skuFill`) and saves `items[].sku`. Stock key `EZInv.keyOf(it)` = stk, else "sku:<code>", else desc + package – so the same
  item can't be typed two ways and each item keeps its own "each". Note page / PDF show the code under the description. Rules (publish!): whitems read / write `whStaff()`, delete `isAdmin()`.

- 8.7.22 (owner: "yes" to item labels): Item list page "🏷️ Print labels" → `EZScan.itemLabels(cust, items)` (scan.js): tick items + copies, A4 PDF 4 per page
  (`itemPdf`: red "ITEM · CUSTOMER" band, big code, name, package / each / size, QR = the item code as plain text, barcode line) and the Zebra box (kind "item",
  ZPL / CSV ItemCode…QR); 8.7.24 the item sheet's code box has its own scan button (`data-iscan="code"`, refuses Pallet IDs and links). The 📋 Item scan finds the item by that code (item match wins over a location of the same text).

- 8.7.23 (owner's ZT411 photos, item labels 65 × 36 mm): Zebra size "65x36" (`ZSIZES`; default for kind "item"); `zpl()` has a small-label layout for
  landscape labels under 45 mm high: QR on the left (≤ 40 % of the width), black band with the head (font shrinks to fit), big code, name on 2 lines, info lines
  wrapped to 2 lines; Code 128 only when the QR is off. Item labels' head = the customer name. Checked with a local ZPL preview (Labelary is blocked here).

- 8.7.25 (owner: "no location, description, warehouse on the Zebra sticker – those inside the code; only Pallet / SKU ID, customer, job number,
  goods-in date visible"): Zebra pallet labels (`palletItems`) print head = customer, big = Pallet ID, lines Job + Goods IN date; the QR holds
  "<app link> | IN-no | Item <sku> <desc> | Qty | CBM | Location | Warehouse | Label k/n" (the app link first, so app scanning works as before; `qrc` runs `zs`
  on the data). Zebra item labels show only customer + item code; QR "CODE | Customer | Item | info | Barcode" (`itemByScan` and the code scan take the part
  before the first "|"). Small-label layout: QR 47 % of the width when there is no name line, Job / date lines up to 3.4 mm. A4 PDFs unchanged.

- 8.7.26 (owner sent the A4 pallet label: "nice look like this, with my details, Zebra"): `zpl()` styled layout for labels with `fields`
  (any landscape size): black rounded band (company left, "LABEL k / n" / "ITEM" right), QR on the left (≤ 44 % width), captioned fields on the right –
  pallets CUSTOMER / PALLET ID (rounded box) / JOB NO / GOODS IN, items CUSTOMER / ITEM CODE (box); sizes shrink to fit (`fitS`, 0.7 per character).
  Pallet QR text shortened to keep 0.5 mm squares on 65 × 36: "<app link> | IN-no | <sku> <desc> | qty | CBM | Loc | warehouse | Cont".

- 8.7.27 (owner: "Zebra label sharable – send to my PC on WhatsApp and print"): the Zebra box's first button is "↗ Share (WhatsApp / PC)" (always shown;
  falls back to a download where the phone can't share), then "⬇ ZPL file"; help line Phone → PC via WhatsApp; the box remembers being open (`zcfg().open`).

- 8.7.28 (owner: Windows shows .zpl as a media playlist, "yes do it"): **🖨 Print on Zebra (this PC)** in the Zebra box (not in the Android app) =
  Zebra Browser Print (free Zebra helper on the PC): `bpDevice()` asks https://127.0.0.1:9101 then http://127.0.0.1:9100 for `default?type=printer`
  (else the first of `available`), `bpReq(base, "write", JSON {device, data: zpl})` (Content-Type text/plain). Help text in `.zb-bp`: install / start Browser
  Print, open https://127.0.0.1:9101/ssl_support once, allow local network access. Tested with a simulated service only. Hosting: `**/*.zpl` download as attachment;
  test stickers at /zebra/test-pallet-65x36-203dpi.zpl and -300dpi.zpl.

- 8.7.29 (owner: "item list only me, don't show others"): while App settings → Item list is "Only me", item codes are hidden from everyone else everywhere –
  note page Description, goods note PDF ("Item code"), Zebra pallet QR text (`EZWh.itemsOn()` exported for pdf.js / scan.js); the Item list page, picker and
  labels were already owner-only. Stock keys still use `sku`, so stock stays correct. No rules change.

- 8.7.30 (owner: "responsible person already set, but everyone can work on it – only the responsible person, all others monitor"): `canWork(o)` in
  schedule.js = **only the responsible person ⭐** (`leadUid`); an order without one = the person who booked it. Booker, owners and `schedop` people only watch
  ("👁 View only (monitoring) – only ⭐ name starts and finishes this job"); office still edits / cancels / reopens bookings. People's "🗓️ Updates the schedule"
  tick is hidden (`users.schedop` unused). Rules `schedWorker()` the same (publish!).

- 8.7.31 (owner: "give the customers' goods stock to every staff member"): More → **Stock** (`inventory.js`, `canInv()`) is now for every active
  person (was owner / CEO / People tick "📦 Stock reports" – that tick is hidden, `users.inv` unused). Rules: `whmoves` and `customers` read = `active()`
  (were whStaff / salesStaff) – publish! Writing goods notes is unchanged (whStaff).

- 8.7.32 (owner: "need expiry, tracking alert, FEFO"): **expiry date per goods line** – Goods IN lines have "📅 Expiry date" (`it.exp`, YYYY-MM-DD, next to the Pallet ID);
  the stock item key gets the suffix `~exp:<date>` (`EZInv.keyOf`), so each expiry batch is its own bucket (`b.exp`, `b.base` = key without it; `EZInv.baseOf`,
  `expOk`, `daysTo`, `expChip`, `expiring(days)`). **FEFO**: OUT lines without `stk` come off the earliest expiry first, then the first IN date (`build`);
  `checkStock` links a typed line to the earliest expiry when the goods sit in one location; "Pick from stock" sorts by expiry and marks "FEFO · take first",
  warns once when a later expiry is ticked while an earlier one stays; a scanned pallet with an older expiry elsewhere shows a FEFO toast. OUT lines carry `exp`.
  Item list: tick "📅 Has an expiry date (FEFO)" (`whitems.fefo`) → Goods IN refuses those lines without the date. Stock page tab **📅 Expiry** (Expired /
  ≤ 30 / ≤ 60 days / later), Expiry column in the items table and Excel (Expiry date, Days left); Home / dashboard alert card (`banners()` in inventory.js,
  office and warehouse people, expired or ≤ 30 days). Note page shows the expiry chip, PDF "Expiry: dd/mm/yyyy" under the description. CSS `.exp-*`. No rules change.
  8.7.33 (owner: "need add expiry date" – he didn't see it): the "📅 Expiry" date box moved into the line grid right after Qty (full width on phones),
  on Goods IN and typed Goods OUT lines (read-only on OUT lines picked from stock).
  8.7.34 (owner: "entering receive date and expiry date"): Goods IN lines also have "📥 Received" (`it.rcv`, empty = the note date; saved on every IN
  line), beside Expiry (two half-width boxes on phones). Stock `first` = the earliest line received date (age, FIFO, map age); Expiry tab has a Received
  column; note page / PDF show "Received dd/mm/yyyy" only when it differs from the note date (`goodsTable(…, noteDate)`). No rules change.
  8.7.35 (owner: "that option on the item add section also"): the Item list sheet has "📥 Received date" + "📅 Expiry date" (optional, `whitems.rcv` /
  `exp`); picking the item on a Goods IN line fills the line's empty Received / Expiry boxes (`skuFill`, IN only – still editable); Item list table shows both.
- 8.7.36 (owner: "release items from the item list; the item list has to become the stock list"): the Item list stays the catalogue (adding an item adds no
  stock – stock only comes from Goods IN), but each row now shows **In stock** (all warehouses, batches, earliest expiry; `EZInv.stockCust(cid)` + `skuBase(code)`,
  cached in `W.istk` 60 s, cleared on note save) and buttons **📥 Receive** (new Goods IN with the item's line filled: sku, name, package, each, sizes, received /
  expiry) and **📤 Release** (sheet: warehouse chips, "How many to release" split FEFO over the batches – earliest expiry, then received date – each editable →
  new Goods OUT with those stock lines). `W.prefill` {type, once, customerId, warehouse, lines}: ready itemRow lines, used once, skips the phone draft (refused
  with a toast when an unsaved note of that type is on the phone). No rules change.
- 8.7.37 (owner: "inbound item list needs search options"): the 📋 Item picker on Goods IN / OUT lines has a 🔍 button → `skuFind(row)` sheet: search the
  customer's items by code, name, barcode or note (all words must match, up to 60 shown), tap = picks it (fires the select's change → `skuFill`). Item list page
  search box shows from 4 items (was 9). No rules change.
- 8.9.1 **QuickMove connection** (owner: "connect EZ app to QuickMove"; their system is the ASP.NET web app at yamama.quickmovetech.com – reference only, behind
  their login, no public API found): our side is built, waiting for QuickMove's developer. `functions/quickmove.js`: **`qmWebhook`** (HTTPS POST JSON, header
  `x-ez-key` or `Authorization: Bearer` = `qmkeys/main.inKey`) reads a job order in many shapes (`parseJob`: {customer, jobOrder, lines} / job_no / number …),
  matches the warehouse customer (QuickMove id `qmId`, else same name, else new "From QuickMove"), writes `jobs/qm_<id>` {source "quickmove", jobNo, jobType,
  jobStatus (cancel → cancelled, close → completed), customerId, lines [{sku, desc, pkg, qty, per, l, w, h, cbm, loc, exp}], container, vehicle, ref, remarks},
  logs `qmlog`, pings `_office` for a new job. **`qmNoteOut`** (whmoves onWrite): notes with `jobId` "qm_…" → `qmout/{noteId}` {payload (`outPayload`: GRN / DO,
  our note no = Idempotency-Key, lines with pallet ID, location, expiry, damage), status waiting | sent | error} and POSTs to `qmkeys/main.outUrl` (key in
  `outHeader`, default Authorization Bearer); QuickMove's number back → `whmoves.qmNo` (note page "QuickMove no."); deleted / unlinked note → action "cancel".
  **`quickmove`** callable (main owner): retry waiting / test. App settings → "🔗 QuickMove connection" (main owner): make / renew the secret key, copy address +
  key, example message, Share with QuickMove, on / off, their address + key, Send a test, received / sent lists. Goods IN / OUT: QuickMove jobs show
  "QuickMove · JO · N lines"; "📥 Fill the N lines from the job order" (`qmFill`) + vehicle / container / ref. Rules (publish!): `qmkeys` isMainOwner,
  `qmout` / `qmlog` read isMainOwner, write server only. Needs `firebase deploy --only functions,firestore:rules`. Tested on the emulator (wrong key 401,
  job + customer match, note → POST with key, qmNo back, no repeat post).
- 8.9.2 (owner: "same customer sends the same item again with another expiry; the old batch is expired"): each expiry is already its own batch. Now
  **release skips expired batches** – `build` (inventory.js) sorts typed OUT lines' batches with the expired ones (expiry before the note date) last;
  `isExpired(b)` (warehouse.js) in `checkStock`, Pick from stock (expired rows red "⛔ Expired – only as a return to the customer", qty empty, never "FEFO · take
  first", confirm before adding), scan / addOut (toast), Item list Release (expired batches left out, banner + "Return expired to customer"). Expired goods leave
  only as **"Expired – returned to customer"**: OUT lines `expRet: true` (hidden input, chip on form / note page, PDF "EXPIRED - returned to customer"; build
  takes expired batches first for them); `itemReturn(x, dead)` makes that Goods OUT. **No expiry on the Item list** any more (sheet field removed, saved
  `exp: ""`, Receive / skuFill no longer copy it; table column = "FEFO"). **Pop-ups**: `remindStock()` (manager / admin app, 6 s after whmoves load) pings
  `_managers` per level – within 30 days, within 7 days (high), expired (high, "return them to the customer") – grouped, once per batch + expiry + level in
  `stockalerts/{id}` (rules: read / create isOffice, update / delete isAdmin – publish!). Home alert card says "Expired: return to the customer".

- 8.9.3 (owner: "customer searching option in and out and anywhere we need"): every long drop-down list (9+ choices, or any customer list with 4+) gets a
  🔍 button beside it (`searchSelects(root)` in app.js, run after each render and inside every sheet; `data-nosearch` skips one): a sheet with a search box
  (all typed words must match, up to 200 shown), tap = chooses it and fires `change`, so Goods IN / OUT jobs, item lists etc. follow as before. CSS `.ss-*`.
  8.9.4 (owner: "looks like Windows 95, make it modern"): the button is a red gradient rounded tile with a white line-drawn magnifier (SVG, no emoji);
  the search sheet has a rounded search box with the icon inside and a red focus ring.
  8.9.5 (owner): no search button beside Package (`data-nosearch` on package selects and the 📋 Item select, which has its own); the Item picker's
  search button (`sku-find`) now uses the same modern red `.ss-btn`.
  8.9.6 (owner: "33h 24m – what is this?" = a clock-in left open since the day before): Who's in rows use `sinceTxt(e)` – a clock-in from an earlier
  day shows its date ("since 9 Dec 08:10 · 33h 24m") and, from another day or over 16 h, a red "⚠ forgot to clock out?"; fix it with Edit (clock-out time).
  8.9.7 (owner: "give clock in and out for Harichandra"): People → CEO row has "⏱ Clocks in / out (CEO)" (`users.clockOn`, owner-only field in rules –
  publish!); `clocks(u)` = not the main owner and (not CEO or `clockOn`), so a ticked CEO gets the attendance card, location while clocked in and shows in Who's in.
  8.9.8 (owner: "Al Zooba received 1 shipment on 8 Dec but stock shows 0"): the customer page button "📋 Item list (0)" counted item codes in the catalogue,
  not stock (the stock was 4.940 CBM / 1 pcs in the customer report) – renamed "📋 Item codes list · N codes" so it is not read as stock.
- 8.9.9 **Move goods** (owner: "move an item from one shelf to another, part or the whole shelf, and a customer's goods from Shuaiba to Mina Abdulla –
  accurate, modern, user friendly"): `web/transfer.js` (More → "Move goods", Warehouse page "⇄ Move goods", location page "⇄ Move goods from here" / per customer
  "⇄ Move"; `hasWh()`). `#/mv` (hero, Shelf → Shelf / Warehouse → Warehouse cards, "Scan a shelf or pallet to start", recent moves), `#/mv/new/<loc|wh>[/<wh>/<loc>[/<cid>]]`
  (1 From: warehouse chips + customer, scan shelf / pallet; 2 What: the customer's stock there grouped by shelf, − / + / All per batch, loose pcs, "Move whole shelf",
  pallet ID chips to say which pallets go; 3 To: warehouse chips (wh kind), new shelf typed / scanned with suggestions (optional for a warehouse move), date, note;
  sticky dark bar "N items · qty · CBM → B-02-01" + "✅ Move now"; stock re-read fresh before saving, never more than is on the shelf), `#/mv/t/<id>` (green route card
  From → To, lines, Share on WhatsApp, admins "Cancel this move"). `whtransfers/{id}` MV-YYYY-NNNN (`whcounters/mv-YYYY`) {kind, date, time, customerId/Name, fromWh/Name,
  toWh/Name, toLoc, lines [{ik, desc, pkg, per, sku, exp, fromLoc, toLoc, qty, loose, cbm, pids}], totals, notes, status done | cancelled, createdAt/ByUid/ByName}.
  Stock engine (inventory.js `build(moves, exclude, trs)`): a move takes the batch off (fromWh, fromLoc) and puts the same batch (item key + expiry, received date,
  size, pallet IDs) on (toWh, toLoc); events `mvout` / `mvin` (`tr: true`, `EZInv.sgn`) – never counted as Goods IN / OUT (report "IN / OUT" unchanged, closing
  includes moves); stockFor / stockCust / stockAt also read whtransfers (`fetchTrs`, falls back to the notes alone if the rules are not published); stockAt(wh)
  now reads every note and keeps that warehouse's goods. `EZInv.follow(stock, ik, wh, loc, pid)`: a scanned pallet label / Pallet ID goes to where its pallet is now
  (Goods OUT scan, pallet card "now at …"). Capacity counts mvin / mvout. Excel backup has "Goods moved". Rules (publish!): whtransfers read active, create whStaff
  (own uid, kind loc | wh, status done), update admin only to cancel, delete admin. Tested on the emulator: 4 of 10 tables A-01-01 → B-02-01 with one pallet ID,
  chairs Shuaiba → Mina Abdulla; stock 6 + 4, Mina 5, totals unchanged (18 pcs, 8.240 CBM); typed Pallet ID found on its new shelf.
- 8.9.10 (owner: "all interconnected – stock, IN and OUT can't mismatch, perfect sync"): `EZInv.verify(cid, {moves, trs, trOnly})` builds the customer's stock
  before and after a change and returns batches that would go below zero only because of it (`problemText`). Used: **Move goods** save (also on the move's date and
  every day after – a back-dated move can't leave a later OUT / move short), **Cancel this move** (refused when the goods were already taken out / moved on from where it
  put them), **goods note save / edit, shelf × / put-away, Delete note** (`guardMoves` in warehouse.js, `trOnly`: refused when goods already moved would no longer be
  there – "Fix the note … or cancel that move first"). Goods IN note page "📍 Shelves" card lists **⇄ Moved later** (moves of its goods from its warehouse after its date,
  tap = the move) and points to ⇄ Move goods instead of × for moving. Item list stock cache cleared after a move (`EZWh.clearStock`). Everything that shows stock
  (Stock page, expiry alerts, Pick from stock, scans, pallet card, location page, warehouse map, capacity, item list) reads notes + moves through the one engine.
  Tested on the emulator: note edited down / deleted after a move → refused; edited up → fine; back-dated move → refused; cancel after the goods went out → refused.
- 8.9.11 (owner: "open a customer – all stock shown easy to understand: where the goods are and when moved; each warehouse report and overall report with
  remaining stock and details"): customer page **📦 Goods in store now** (`custStock` in warehouse.js, `W.cstk` 30 s cache from `EZInv.stockCust`): red hero (CBM, qty,
  warehouses, shelves), one card per warehouse → shelf (tap = location page) → item (qty pill, package, CBM, in since + days, pallet IDs, expiry chip, "⇄ Moved here
  10 Dec from A-01-01 (MV-…)"; tap = stock item page), buttons ⇄ Move goods (`#/mv/new/loc/_/_/<cid>` picks the warehouse holding the goods), 📄 Stock PDF / Share,
  Excel (Goods now + Moves), and "⇄ Moves of <customer>’s goods". Stock page tab **🏢 Warehouse report** (`viewWhRep`, `whRepData(list, cid)`): warehouse cards (CBM,
  customers, shelves, pcs, share bar, oldest goods days, moves in 30 days; tap = that warehouse's report, again = all), overall customer × warehouse CBM table, then per
  warehouse per customer: shelf, item, qty, CBM, since / days, last move; moves of the last 30 days. PDF `EZPdf.buildWhStock` (A. summary by warehouse, B. customers in
  each warehouse, then one page per warehouse with customer tables and moves; also the customer's Stock PDF), Excel (Summary, Customers x warehouse, Details, Moves 30 days).
- 8.9.12 (owner: "supervisor and above only, with allowed persons only, all controls with me"): Move goods (`#/mv`, More tile, ⇄ buttons on the Warehouse, location
  and customer pages), the customer page "📦 Goods in store now" and the Stock page "🏢 Warehouse report" tab are for `A.canMove()` = supervisors and above, or staff the
  owner ticks on People "⇄ Move goods & warehouse reports" (`users.mvgo`, non-office rows, owner-only field in rules). Rules (publish!): whtransfers create
  `isOffice() || mvgo`; `mvgo` protected like role. Stock on hand / Expiry / Report / Locations stay for everyone (8.7.31). Tested on the emulator: staff without
  the tick 403, with it 200, ticking yourself 403.
- 8.9.13 (owner: "no – including supervisor and above, only if I allow them"): `A.canMove()` = the owners (`canPeople()`) or `users.mvgo == true` – any role, supervisors,
  managers and admins included. People tick "⇄ Move goods & warehouse reports" on every row except the owners'. Rules (publish!): whtransfers create
  `isOwner() || mvgo`, cancel `isOwner() || (isAdmin() && mvgo)`. Tested: supervisor without the tick 403, with it 200, self-tick 403.
- 8.9.14 (owner: "while moving shelf → shelf or warehouse → warehouse, an option to give a new Pallet ID if we need"): each chosen line on Move goods has an
  optional "🏷️ New Pallet ID" box (typed or scanned, several with commas; `M.f.np`). Saved on the line as `newPids` and on the move as `newPids` (lookup); the
  stock engine (`moveTr`) gives the moved goods the new ID instead of the old ones (old IDs of the goods left behind stay). An ID already used on a Goods IN
  note or another move, or twice in the form, is refused; Goods IN also refuses an ID given on a move. `EZWh.palletByCode` / `palletByPid` fall back to
  `palletByMove` (whtransfers newPids → `{kind "b"}` where the pallet is now): EZ Scan opens its shelf, Goods OUT / Move goods scans find it. Move page,
  WhatsApp text show "New pallet: …". No rules change. Tested on the emulator: 4 of 10 tables A-01-01 → B-02-01 as PAL-NEW-1, same ID again refused, scan → B-02-01.
- 8.9.15 (owner: "all our shelves are 8 CBM maximum – alert; only if we approve in an emergency" + "not pallet, only shelves"): `EZInv.capCheck(o)` builds
  every shelf's CBM before and after a change (all notes + moves, o.moves / o.trs edit the lists) and returns shelves over the limit that the change makes fuller;
  `EZInv.capGuard(o)` shows a red pulsing "⚠ Over 8 CBM" sheet listing them ("Shelf A-01-01 (Shuaiba): 8.240 CBM (now 6.140)"). Owners, managers and admins
  (`canPeople() || canApprove()`) may "⚠ Approve – emergency" with a required reason → `overCap` {by, byUid, at, reason, max, items} saved on the note / move
  and an urgent ping to `_managers`; others get "Change it" / "📣 Ask a manager" (ping) and nothing saves. Checked on Goods IN save (`capNote` in warehouse.js),
  put on shelves / shelf × (`saveShelves`) and Move goods save. Note page Shelves card / move page show the approval; shelf CBM pill red when one note puts
  more than the limit on a shelf. Limit = `settings/appcfg.shelfMax` (default 8; App settings → "📍 Shelf limit", main owner; `EZWh.shelfMax()`). Pallets are
  not limited (owner). No rules change. Tested on the emulator: Cabinet 2.1 CBM → A-01-01 (6.14) = 8.24 → alert, reason required, approved move saved with overCap.
- 8.9.16 (owner: "every scanned location added to the warehouse by itself – no need to add again; we already stuck printed location labels in every
  warehouse, so also add by scanning – both options"): `web/locations.js` (More → "Shelf locations", Warehouse page "📍 Shelf locations", `#/locs[/<wh>]`;
  warehouse people or `canMove()`). `whlocs/{warehouseId}` {codes: {CODE: {at, by, byUid, src auto|scan|typed|stock}}, at}. **By itself**: Goods IN shelves and
  put on shelves (`regLocs` in warehouse.js), Move goods to a shelf (transfer.js), opening a scanned location (scan.js `fillLocation`), every location holding
  stock when the page opens (once per session). **By hand**: "Scan labels to add" (multi scan; a label's own warehouse wins) or "⌨️ Type codes / range"
  (A-01-01..A-01-12, `EZScan.expand`). Page: red hero, warehouse chips, KPIs Locations / In use / Empty / Over 8 CBM, search, zones (`EZMap.parts`) with one cell
  per shelf (CBM of the shelf limit bar, customers, tap = location page), "🏷️ Print codes" (`EZScan.locLabels(wh, codes)`, its sheet also has "+ Add every
  location on the shelf list"); admins / owners remove an empty code (×). Registered codes feed the location suggestions (`knownLocs`, Move goods datalist)
  and the warehouse map draws them as empty spaces. `window.EZLocs` {add, list, all}. Rules (publish!): whlocs read active, add whStaff / owner / mvgo
  (codes may only grow), remove codes / delete admins and owners. Tested on the emulator: stock shelves added by themselves, typed range, scanned code, remove.

## Maintenance (8.9.18, owner: "any maintenance work at all our facilities including staff accommodation – report, follow, re-confirm done")

- `web/maintenance.js` (More → "🛠️ Maintenance", `#/mt`, `#/mt/new`, `#/mt/edit/<id>`, `#/mt/j/<id>`; every active person reports and sees all jobs).
  `mtjobs/{id}` MT-YYYY-NNNN (`S.nextNo("expcounters", "mt-YYYY")`) {place (warehouse id | accom | office | other), placeName, area, cat, prio normal|urgent, title,
  desc, photoIds (`mtphotos` {data, ownerUid, createdAt}), status open → assigned → working → done → closed | cancelled, reportedByUid/By, at, assignUid/Name or
  vendor, due, assignedBy/Uid/At, startedAt, doneAt/By/ByUid/Note/PhotoIds, cost, confirmedAt/By/ByUid/Note, reopened, history}. Office assigns / edits / cancels /
  reopens; the assigned person (or office for outside companies) starts and marks fixed; the reporter or office – not the fixer – confirms or sends back.
  Pings: new report `_office` (urgent = high), assigned → person, fixed → reporter + assigner, not fixed → fixer (high), confirmed → fixer.
  Rules: mtjobs read active, create own with status open, update office or assigned person / reporter (no / reportedByUid unchanged), delete admin; mtphotos read active.
- 8.9.19 (owner: every cost to him, only he sees KD, no payment record): "💰 Needs money" → `mtcost/{id}` {jobId, jobNo, title, placeName, amount, forWhat, note,
  photos (≤ 2 data URLs), by, byUid, at, status waiting|approved|rejected, decidedAt, reason} (rules: read / update / delete `isMainOwner()`, create own + waiting);
  `mtjobs.money` waiting|approved|rejected + moneyNote (rules: only the main owner sets approved / rejected); work buttons hidden while waiting; owner card
  `ownerCosts(j)`, `decide()`, tab "money"; `settings/appcfg.mtOwner` = main owner uid (written by his app, `ownerSide()`) for the KD pings.

- 8.9.20 **services + owner verification + reports** (see HANDOFF 8.9.20): `mtplans` (regular services, auto jobs `pl_<plan>_<date>` 3 days before, next date moves on),
  owner verify (`verifiedAt`), "📄 Report to accounts / boss" PDF + mark sent (`submittedAt`, `reportNo`), "📨 Ask boss / accounts" approval-request PDF on waiting
  costs (`mtcost.asked`, job `moneyAsk`, then record their answer), "💵 Mark paid" → `mtpay` (main owner only).
- 8.9.21 owner page `#/mt/pay` "💵 Maintenance & expenses": paid maintenance (`mtpay`) + paid company expenses, month / overall 12 months, what for, where, PDF / Excel.

- 8.9.22 check / follow-up jobs (`kind: "check"`, `#/mt/new/check`) and teams on any job (`team`, `teamNames`, ⭐ `assignUid` sends the report); evidence photo
  required; giver / owner "✅ Mark done" (owner verifies at once) or "↩ Keep open – follow more".

- 8.9.23 reporter's optional company (`suggestVendor` / `suggestPhone`), office Home "🚨 Urgent maintenance" card, outside-company jobs keep a follow-up person as
  `assignUid` (+ `vendorPhone`), one-job PDF `jobPdf` (share / download) and "📲 WhatsApp <company>".

- 8.9.24 in-charge person per job / service (`respUid`, `respName`): only they submit it as done ("✅ Checked – submit as done"), then the owner verifies; rules allow
  `respUid` to update; Home card "🛠️ Maintenance – to do" for everyone (urgent first, "You are in charge" highlighted).

- 8.9.25 signatures: submit / confirm needs the signer's signature (`confirmSig`); outside-company jobs also the company person's (`vendorSig`, `vendorSigName`).

- 8.9.26 simple assign sheet "Who does the work?" (👷 Our staff / 🏗️ Outside company) with ONE person of ours (`assignUid` = `respUid`); their "✅ Done – sign and
  submit" closes the job in one step (photos, company signature, own signature) and sends it to the owner to verify.

- 8.9.27 everyone reports, management takes over: assign sheet "Cost / service" (`cover` service|free|paid, `coverNote`; office only in rules – publish!),
  shown on the job, rows, PDFs, Excel, WhatsApp; staff form / banner "Sent to management – they take it from here".

- 8.9.28 (warehouse): optional 🏭 MFG date per Goods IN line (`items[].mfg`, information only; bucket `b.mfg`), on the note page, PDF, Stock Expiry tab,
  item page and Excel. Received date still drives age / FIFO, Expiry drives FEFO. 8.9.29: the box is off by default – App settings → "🏭 Manufacturing (MFG) date" On / Off
  (`settings/appcfg.mfg`, `W.mfgOn`).

- 8.9.160 **Goods OUT releases the same CBM that came in with a shared total** (owner: "the same volume has to be released when I return this shipment or out – this shared volume based"): a line with sizes went out at L × W × H, so the share of the 📦 Total CBM (8.9.150) never left – stock showed 0 pcs but IN − OUT CBM (billing check, capacity, customer report, commission) kept the difference. Now a stock batch that has a Goods IN line with `cbmAdd` is `b.shared` (inventory.js, also after a move); warehouse.js `stkEa(b)` = batch CBM ÷ qty goes on the OUT line as `cbmStk` (hidden, wins over the sizes in `calc`, sizes read-only, "📦 Same CBM as received"), for Pick from stock, scans, Item list Release / Return. `checkStock` works it out again from the stock at save (typed lines too, also over several shelves); the last pieces of a batch take exactly the CBM left, so parts add up. Saved `items[].cbmStk`. Goods without a shared total work exactly as before. OUT notes saved before this keep the old CBM until opened → Edit → Save changes. No rules or server change, no new APK. Tested on the emulator with the owner's numbers (125.001 in / out, 7 + 40 + 43 = 41.798, typed sizes, old note, over stock, moved shelf). sw.js cache v174.
- 8.9.161 **Outside labour: customer + several warehouses** (owner: "optional which customer for that labour work" and "sometimes that labour goes to multiple warehouses"): labour.js form – place chips "tap one or more" (hidden `name="wh"` = ids joined by "|"); with 2+ a box "How much of the total is for each warehouse?" (`drawSplit`: equal by default, typed amounts stay and the others share the rest, "Share equally"; must add up to the total). Saved `lbjobs.whSplit` [{wh, name, amount}] (empty for one place), `wh` = the first, `whName` "Ardiya + Shuaiba". `splitOf(j)` / `shareOut(j, money)`: every payment is shared by those amounts, so `paidRows` (Expenses report, audit, business dashboard) gives one row per warehouse (ref "LB-…-P1 (1/2)") and a fully paid job has exactly each warehouse's amount. **For which customer? (optional)** select (`custId`, `custName`; warehouse customers, own `watchCustomers` so accountants see them too, `fillCust` when they load late). Shown on the list, job page, job PDF (C. COST BY WAREHOUSE), report "By customer" (PDF + Excel); not in the contractor's WhatsApp summary or statement. Jobs saved before work as they were. `EZApp.searchSelects` exported. No rules or server change. sw.js cache v175.
- 8.9.162 **Outside labour: one total for several warehouses** (owner: "this asks each warehouse amount, that's good, but we need one option total amount also instead of each warehouse"): with 2+ places the split box has two choices – **💰 One total amount** / **🏢 Each warehouse** (default, as 8.9.161). One total = box `#lb-one`; typing in it makes the single work line a Fixed amount with that KD (`oneLine`); with hours / days or several work lines it only shows their total (read-only). Saved `lbjobs.whs` [ids], `whSplit` [] (`oneTotal(j)`, `placeIds(j)`), `whName` "Ardiya + Shuaiba". The cost is NOT divided: labour report By place "Ardiya + Shuaiba", audit "Several warehouses (one total)" (`paidRows` wh "multi"), business dashboard = shared cost (not in any site's contribution). Place filter shows the job under each of its places. Edit can switch between the two. No rules or server change. sw.js cache v176.
- 8.9.163 **Outside labour & contractors: record day by day** (owner: "date wise … if we need we record day wise. Time, rate are optional"): each work line has "📅 Record day by day (optional)" (`dayRow`, `[data-d]` in labour.js, up to 62 rows a line). A row = Date (required) + Workers, Days or Hours, From / To (optional), Rate (optional, empty = the line's rate), Note. Saved `lbjobs.lines[].days` [{date, workers, from, to, qty, rate, amount, note}]; line amount = sum of the rows (`dayAmt`, `lineAmt`), line qty = worker-days / worker-hours; "Fixed amount" lines keep their typed amount and the rows are only a record. Per hour: hours come from From – To (past midnight counts to the next day) unless typed; switching Per day ↔ Per hour clears the rows' qty and rate. The job's date / dateTo (so also `ym`) follow the first / last recorded day (`daySpan`). Refused: no date, future date, exactly the same row twice, no rate on a paid row. Shown on the job page, job PDF "DAY BY DAY", Excel sheet "Day by day"; the WhatsApp summary gives the count and total only. Jobs without rows work as before. No rules or server change. sw.js cache v177.
- 8.9.167 (owner: "our staff is off since three days but he didn't clock out – sign him out and mark him off, or set until this date he is off"): **🌴 Put a staff member off** (`putOff` in leave.js; the owners only, `canPeople()`): button on More → Leave, and "🌴 Off" beside Edit in Time → Who's in on a clock-in left open from an earlier day. One sheet: staff, "Still clocked in since …" with the clock-out time (suggested 10 h after the clock-in; refused before the clock-in, in the future or over 20 h), kind (new "Day off" – never taken from the annual leave – or the usual leave types), from (day after the last clock-in) / until, note. Save closes the clock-in (partial update, server stamps kept, overtime day worked out as always via `A.syncOtDay`), writes `leaves` {status approved, byOffice: true, decidedByUid} and pings the person. Overlapping leave refused. "Not clocked in today" shows "🌴 Day off until 28 Dec" (`EZLeave.offOn` / `offText`), the dashboard banner adds "(until 28 Dec)". Cancel = open it on the Leave page → Cancel approved leave. Rules (publish – server zip rebuilt, owner runs EZ-server-update.bat; until then only the clock-out saves and the sheet says so): leaves create by `isOwner()` for someone else. Tested on the emulator (old and new rules, driver / supervisor refused). sw.js cache v181.
- 8.9.166 (owner: "I want to mention Auto only – remove the AI"): the switch and every work screen (Goods IN, Item list, vehicle registration card) say only **✨ Auto** – "ON – take the photo, the name and quantity fill by themselves", "✨ Looking at the photo…", "✨ Filled automatically – check…"; Arabic "تلقائي". `plain()` in ai.js takes the word AI out of server messages too (no server change). Only App settings → "✨ AI (Claude)" (main owner's set-up) keeps the name. Never write "AI" on staff screens again. Function unchanged. No rules or server change. sw.js cache v180.
- 8.9.165 (owner: "last time we bought 6 cards, 15 KD each, I need to claim that amount; I added only 5 cards"; and "simple logic – we recharge the card, submit to the office that we paid this much, and it is needed for the audit"): a fuel card's **opening balance no longer counts as money spent** in the Expenses / audit report (`EZFuelCard.paidRows` skips `method "Opening balance"`; before, 5 cards = 75 KD were counted there too). The money for new cards is claimed as one "Fuel card" expense (6 × 15 = 90 KD). "+ Recharge" on the Fuel cards page still counts, so a recharge claimed as an expense must not be saved there too (note on the form reworded). Card balances unchanged. The owner refused linking the expense to a card ("simple logic") – don't add it without asking. No rules or server change. sw.js cache v179.
- 8.9.164 (owner: "on expenses, inside What for add another one: Fuel Card"): expense type **"Fuel card"** after Mobile recharge (`CATS` in vehicles.js). Choosing it shows a yellow note (`fcNote`, `#exp-fcnote`): a recharge already recorded in Fuel → Fuel cards must not be added here too (the Expenses / audit report already counts `EZFuelCard.paidRows`, so it would count twice). The expense does not add money to a card's balance. No rules or server change. sw.js cache v178.
- **APK 10.7** (versionCode 119, versionName 10.7, 2026-12-22; owner: "give me new apk version"): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.159 (AI on Goods IN / Item list / vehicle card, CBM on the item list, crop after a camera photo). Online version 10.7-dc1e86c0. No native, web or rules change. Next APK: 10.8 / versionCode 120.
- 8.9.159 **Crop after a camera photo, everywhere** (owner: "wherever there is a capture option, after the click I need a crop option – if I don't need it, I leave the original"): new `web/crop.js` (loaded before the other modules, in sw.js precache). One capture-phase `change` listener holds back every file input with the `capture` attribute (all "Take photo" buttons) and those marked `data-crop` (single buttons that offer camera or gallery: profile, sign-up and announcement photo); the full-screen crop screen (`.crp`, corners / edges / move, Reset) then gives the page the untouched original ("Keep original", also the phone's Back button or any problem) or the cropped JPEG ("✂ Use cropped") through the same `change` event, so page code needs nothing. AI reads the cropped photo. New camera inputs only need `capture`. "Choose" (gallery, many photos) has no crop. `refresh()` / `updBusy()` wait while it is open. No rules or server change, no new APK. Tested with test photos in Chromium (Pixel 7 size), not on a real phone camera. sw.js cache v173.
- 8.9.158 **AI reads the vehicle registration card** (owner: "we give the daftar picture – the details have to come from it and fill by itself"): vehicle form (add / edit), for people AI is on for: the ✨ Auto (AI) switch (shared, `EZAI.autoBox("veh")`) and the card photo box are at the top; with Auto ON a new photo is read at once (sharper 2200 px copy sent, not saved; up to 3 photos) and fills plate, make / model, type, year, colour, purpose, issue date, owner + no., insurance, policy, expiry, chassis, engine, body, passengers, weight, load. `EZAI.cardWire` fills only empty boxes (or AI's own value; on a new vehicle also the untouched Type and default owner name) in orange; anything typed or saved stays and a different value on the card is a chip to tap (renewed card: "Expiry date: …"). Warnings: hard-to-read fields, chassis not 17 characters, expired card, dates that don't fit, plate / chassis already on another vehicle. Fuel is not on the card. "🔍 Open the card", "↻ Read again"; editing offers to read the saved photo. AI never saves. Auto OFF = nothing sent; AI off = the old form. Server `ai.js` op `vehcard` (**needs EZ-server-update.bat once**, zip rebuilt; until then the app says so). No rules change. Tested on the emulator with a pretend Claude server (made-up card), not yet with a real card. sw.js cache v172.
- 8.9.157 **CBM on the Item list** (owner: "add item has dimensions but no CBM – work it out, or let us type the CBM directly"): the item sheet has **CBM of 1 package** beside H: worked out from L × W × H (locked, updates while typing / after AI fills sizes), or typed when a size is empty (`whitems.cbm`, always CBM of ONE package; `itemCbm` / `itemEa` / `sizeCbm` in warehouse.js – sizes win). Item table "CBM each" shows both. Goods IN / Receive: an item with only a typed CBM sets the line's hidden `cbmEa` (`setEa`), so line CBM = CBM each × qty; saved on IN lines as `items[].cbmEa` so an edited qty follows; changing the item clears the old worked-out CBM. Goods OUT: the CBM of the goods really in stock still wins (`checkStock`). Below 0 refused, over 80 CBM per package warns. Existing items and notes unchanged. No rules or server change. sw.js cache v171. Known, not fixed yet (older): reloading the app straight on an unsaved Goods IN / OUT form can show the customer list empty because customers load after the form is drawn – leaving the page and opening it again brings the customer back.
- 8.9.156 **AI on the Item list** (owner, on the Item list page: "we need here also the auto option"): the same ✨ Auto (AI) switch (shared with Goods IN, `EZAI.autoBox("items")`) + "✨ Read an item list" card (`listBox(cid)`). Auto ON → "+ Add item" has **Photo of the item** (`itemBox` / `itemWire`, new items only, up to 3 photos, not kept): AI fills name, printed item code, package, units each, printed size; the **barcode is read by the phone's own reader** (`EZScan.readFile`, exact – our Pallet IDs, shelf labels and links are left out); filled boxes are orange, typed text is never changed; no code seen → chips "Use the barcode as the code" / "Use the next number: OTIS-001" (`EZWh.nextCode`, first word of the customer's name); warning when the code / barcode / name is already on the list. **List** (photo / PDF) → `reviewItems`: one row per item with editable code + name, items already on the list and repeated lines left out, no code on the paper = our next number in orange; "Save the ticked items" → `EZWh.addItems` (new codes only, never changes an existing item, adds no stock). Server `ai.js`: `code` + `per` on item answers, `code` + `name` on list lines – **needs EZ-server-update.bat once** (zip rebuilt); until then photos work without the printed code / units and the item list says the server part is old. No rules change. sw.js cache v170.
- 8.9.155 (owner: "one Auto box at the beginning – ticked = AI, unticked = manual"): Goods IN starts with the switch **✨ Auto (AI)** (`EZAI.autoBox`, only for people AI is switched on for in App settings; localStorage `ezstaff-ai-auto-<uid>`, starts OFF, remembered). OFF = nothing is sent to AI, no chips, no packing-list card; switching off while AI is reading throws the answer away; switching ON shows "✨ Describe with AI" on lines that already have a photo. No rules or server change. sw.js cache v169.
- 8.9.154 (owner: "quantity also – it guesses and puts the quantity, I correct it"): AI also fills the Qty box, with the package it saw (`fillQty` in ai.js), only while Qty is empty and the package is still the default Pallet; amber border until the person types in it, note "Qty 2 is a guess – count the goods."; a typed quantity / description is never changed; "+ New line" brings its quantity too. CBM / sizes stay typed. No rules or server change. sw.js cache v168.
- 8.9.153 **AI (Claude) on Goods IN** (owner: "I take the photo, AI identifies the item and writes the description itself, very short" + the packing-list reader; keep it to him first): `web/ai.js` (`window.EZAI` {on, photo, listBox, card}) + server `functions/ai.js` (callable `ai`, `@anthropic-ai/sdk`, model `claude-opus-5-6`, structured output, fallbacks "default"). **1)** "📷 Photo of this item" on a Goods IN line → AI fills the empty description ("Sofa 3-seater, grey"); quantity, package, printed size, printed expiry and other items in the photo ("+ New line") are only chips to tap; text the person typed is never overwritten ("✨ Describe with AI" chip instead); names already used for that customer (`EZWh.custNames`) are sent so the same item keeps the same name (the stock key is the description). **2)** "✨ Read a packing list" (photo(s) / PDF, up to 6 files, PDF ≤ 5 MB) → review sheet with our own checks (line sums against the printed total qty / CBM, sizes against CBM, no quantity, hard to read) → ticked lines go into the form (`EZWh.addLines`), container / truck / reference when empty. AI never saves anything; not on Goods OUT. **Set-up**: App settings → "✨ AI (Claude)" (main owner): paste the key (checked with Anthropic, saved by the server in `aikeys/main` – no rule opens it, no phone can read it), Off / Only me / Warehouse team and the monthly USD limit (`settings/appcfg.ai` {who, cap}, default 20), use and cost this month (`aiusage/{yyyy-mm}`, server only). Saving the first key switches it on for "Only me". No rules change. Needs the server deployed (EZ-server-update.bat; zip rebuilt) and a Claude API key with credit. Tested on the emulator with a pretend Anthropic server – then set up live by the owner 2026-12-22 (server deployed, key saved, mode Only me; first try "Successful"). sw.js cache v167.
- **APK 10.6** (versionCode 118, versionName 10.6, 2026-12-22; owner: "give me new apk and rules"): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.152 (total CBM shared over any number of lines). No native change. Rules unchanged since 8.9.137 (server zip matches). Next APK: 10.7 / versionCode 119.
- 8.9.152 (owner: "20 lines was only an example – no limit on lines"): no line limit on Goods IN (there never was one). `shareCbm` now shares in thousandths: every line gets the same share and the few left-over 0.001s go one each to the first lines (before, all rounding went onto the last line, which grew with many lines). Tested on the emulator: 250 lines 486.650 → 999.999, every line +2.053 / +2.054, lines add up exactly, saved total 999.999; the 8.9.151 tests pass again. sw.js cache v166.
- 8.9.151 (owner: "make sure both work – line by line and the total at the end – accurately"): the unsaved-note copy now keeps the 📦 Total CBM box (`cbmTotal` added to the fields `saveDraft` keeps – it was lost when the app closed). Tested on the emulator: line-by-line only (sizes + typed, no total → no `cbmAdd`, total 10.653); 20 lines 130 → 140.333 (0.517 each, last 0.510, lines add up exactly, stock 140.333, blank line ignored); edit shows the own CBM, clearing the total goes back to 130; a smaller total 12 → 11 (−0.5 each), too small refused; unsaved copy keeps the total; Goods OUT has no box. sw.js cache v165.
- 8.9.150 (owner: "20 lines, sizes give 130 CBM, the real total is 140 – type 140 at the end and share the extra 10 equally over the 20 lines"): Goods IN form has **📦 Total CBM for all lines (optional)** under the totals (`#wh-cbmtot`, `name="cbmTotal"`). `shareCbm(items)` (warehouse.js, run by `readItems`): lines with goods share (total − the lines' own CBM) equally (3 decimals, the last line takes the rounding), works up or down; a line going below 0 is refused. Each line shows "+ 2.500 CBM shared from the total → line CBM 52.500" (`[data-share]`); the line's own CBM box keeps the sizes / typed value. Saved: line `cbm` = own + share, `cbmAdd` = the share, note `cbmTotal`; editing shows the own CBM again (no double share); unsaved-note copies keep the total. Stock, reports, PDFs use the line `cbm` as before. Goods OUT unchanged. No rules change. sw.js cache v164.
- 8.9.149 (owner: "it's jumping – fix it permanently, without affecting our system"): when the same page is drawn again (new data, timers, other people's changes) and something above the screen grows or shrinks, the content used to slide because only the pixel position was kept. `route()` (app.js) now remembers the last heading (h1–h4) at / above the top of the screen (`pageAnchor`: text with numbers ignored + which copy of it) and after the new page, its module afterRender and the wide-table hints, scrolls by the difference so that heading sits exactly where it was (`holdAnchor`); the 8.9.126 pixel rule stays as the fallback. Only the screen position changes – no data, no rules. Tested on a Pixel 7: 400 px added above and removed again, the heading stayed at 115 px. sw.js cache v163.
- 8.9.148 (owner: "I don't need that information, it takes more space"): the grey explanation note at the bottom of the business dashboard ("Revenue = EZ-INV invoices by service month … Net profit only after finance checks the full month.") is removed. No rules change. sw.js cache v162.
- 8.9.147 (owner: "some customers we give as SQM, some as shelves – show SQM wise and shelf wise"; answer: both – price card, else locked shelves): business dashboard space block has a third switch **🗄 Shelves** (📦 CBM / ⬛ SQM / 🗄 Shelves, `unit()`), a line "Charged by: CBM N · SQM N · Shelves N customers" and each customer's own unit. `EZCap.summary()` → `chargeList()` (capacity.js): unit = the Billing check price card method (sqm → SQM, shelf → shelves, CBM methods → CBM; card qty used when the customer is in one warehouse), no card: locked shelves with SQM or a typed start SQM = SQM, locked shelves = shelves, else CBM; shelves = locked shelves, else shelves holding their goods; summary waits for the price cards (`EZBill.loaded`). Per warehouse `shLocs` / `shOcc` / `shAv` / `shLk` (shelf list, used, free, locked). Shelves view: Total shelves / Customers (shelves charged) / Booked (locked) / Free + % used, warehouse bars in shelves, customer lists with shelves + CBM held; CBM view tags non-CBM customers ("🗄 12 shelves"). Saved in bizsum for Ahilan / Taher. No rules change. sw.js cache v161.
- 8.9.146 (owner: "Available storage should be in CBM"): business dashboard (biz.js) shows CBM instead of m³ everywhere – Available storage card, site table "Free CBM" / "Goods held CBM", Goods IN / OUT tiles, Goods held, biggest customers. No rules change. sw.js cache v160.
- 8.9.145 (owner's phone: business dashboard space card "can't slide sideways, details missing" – warehouse rows were wider than the card, so the % and customers' CBM were cut off): `.bz-spw` columns `minmax(0, 1fr)`, `.bz-sw` / `.bz-swh` min-width 0, customer names wrap to 2 lines (no "…"), CBM / SQM value never cut (`.bz-swc b` nowrap). Tested on a Pixel 7 with a long customer name: nothing wider than the card. No rules change. sw.js cache v159.
- 8.9.144 (owner: "Ahilan and Taher – only the Business intelligence dashboard on their Home"): people on the Business dashboard 🔒 Access list (not the owners) get a Home that is only the full BI card (space CBM / SQM + Revenue, Expenses, Contribution, Outstanding, Goods notes, On site) and their own clock in / out card (`EZBiz.only()`, checked at the top of `viewOfficeOnline`; remembered in localStorage `ezstaff-bizonly-<uid>` so Home doesn't jump while the access list loads). The 8.9.143 space-only card is undone (they see the full card again). Their other pages / tabs are unchanged. No rules change. sw.js cache v158.
- 8.9.143 (owner: "Ahilan and Taher – on their Home only that, not everything like ours"): people allowed on the business dashboard (not the main owner) get a Home card "📦 WAREHOUSE SPACE" with only the CBM / SQM space block (no Revenue / Expenses / Contribution / Outstanding / Goods notes / On site boxes, no KD / CBM – `space(S, noKd)`), "Updated … ago" and "Open full dashboard →" (their full dashboard page unchanged). The main owner's card is unchanged. No rules change. sw.js cache v157.
- 8.9.142 (owner: "CBM wise as default; some customers we gave as SQM – select and view SQM also"): the business dashboard space block (Home card and `#/biz`) has a **📦 CBM / ⬛ SQM** switch (`unit()`, CBM default, remembered in localStorage `ezstaff-bzunit`; capture click listener stops the Home card link). SQM view: Total SQM, Customers (SQM charged), Booked SQM (locked shelves), Free + % used, bars per warehouse in SQM. Each warehouse row opens (▾) its customers with CBM or SQM (`EZCap.summary()` now gives `custs` [{name, cbm, sqm}]; saved in bizsum sites, also `sqmCu` / `sqmBk`). No rules change. sw.js cache v156.
- 8.9.141 (owner: "dashboard CBM wise, data automatically from warehouse capacity" + "some customers we charge per SQM – based on warehouse capacity and invoice, expenses, everything and revenue"): business dashboard Home card and `#/biz` start with **📦 SPACE · CBM & SQM** (`space(S)` in biz.js): Total / Occupied (customers' CBM incl. start CBM, number of customers) / Booked (locked shelves' free CBM) / Free CBM + % full, SQM line (used = customers' SQM + booked SQM, of the warehouses' SQM), one bar per warehouse (free of total CBM, SQM free, % full green / amber / red, revenue ÷ occupied CBM = "KD / CBM"). All from `EZCap.summary()` (now also sqm, sqmUsed, sqmBk, cust); saved in `bizsum.space` and per site (used, res, un, sqm, sqmUsed, cust, kdCbm) for the allowed people. Home tiles now Revenue, Expenses (all costs + not paid yet), Contribution, Outstanding, Goods notes (IN / OUT + CBM), On site now; the loading card keeps the same size. No rules change. CSS `.bz-sp*`, `.bz-sw*`, `.bz-spc`. sw.js cache v155.
- 8.9.140 (owner's phone screenshot: "Work and price not well organised" – the work line boxes were squeezed into one row): the old `.lb-line` style of the label sheet (scan.js) also hit the labour work lines; labour.js lines are now `.lbw-line` (own card, Kind of work + Paid side by side, Workers / Days / KD per day in one row of 3, Details, line total). No rules change. sw.js cache v154.
- 8.9.139 (owner: "not only hour and day – sometimes we pay amount wise"): Outside labour contractor sheet has "Usual fixed amount (KD) – paid by the job" (`lbparties.rateLump`); a work line paid "Fixed amount" (was "Fixed price", `basis lump`) fills its amount from it; shown in the contractor info, contractor page and Contractors Excel ("Fixed amount"). No rules change. sw.js cache v153.
- 8.9.138 (owner / IT: "under Expenses – sometimes we pay outside labour hour wise or day wise, and contractors for electrical, concrete, welding, maintenance; one technician may do welding, cement and carpentry at one time; company, individual or freelancer; sometimes a quotation; printable / sharable report, payment wise, with pictures"; answers: its own card under Expenses, same steps as company expenses, advance + balance, a saved contractor list): `web/labour.js` (Expenses page card "👷 Outside labour & contractors", `#/lb`, `#/lb/new/<labour|contract>`, `#/lb/edit/<id>`, `#/lb/j/<id>`, `#/lb/p/<partyId>`; supervisors and above + the Company expenses & audit Access people). `lbparties` {name, kind company | person | freelance, phone, idNo, trades [], rateHr, rateDay, note, active}; `lbjobs` LB-YYYY-NNNN (`expcounters/lb-YYYY`) {kind labour | contract, party snapshot, wh / whName, title, desc, date, dateTo, ym, lines [{trade, basis hour | day | lump, workers, qty, rate, amount, note}] (one line per kind of work, up to 20), total, quote {no, date, amount} + quotePhotoIds, photoIds (at least one photo of the work / bill / timesheet or quotation), status submitted → checked (manager, never own) → approved (main EZ Management) → part → paid | returned | rejected, payments [{date, amount, method, ref, type advance | part | final, photoIds (receipt required), rcvName, rcvSig (finger signature, optional), by}], paidTotal, history}; `lbphotos`. Payments by the main owner and the accountants ticked "💵 Pays and settles" (`EZAudit.info()`), never more than still owed. Work date can be in the past (jobs done days ago). Tabs To do / Jobs (month, place) / Still to pay / Contractors (statement page + PDF, Call / WhatsApp) / Report (month or year: by contractor, kind of work, place, payments; PDF + Excel Jobs, Work lines, Payments, Contractors). Job PDF (`buildGenMonthly`, now with optional `photos` pages and `wrap`): summary, work lines, quotation, payments, approvals, then quotation / work / receipt photos and receiver signatures; WhatsApp summary text. Payments go into Expenses → 📊 Report and the audit report (warehouse wise, `EZLabour.paidRows`, owed balance as not paid). Pings `_managers` + main owner → main owner → accountants + adder → adder. Rules (publish – server zip rebuilt): `lbSee()`, `lbOk()`; lbparties read / write lbSee, delete admin; lbphotos read lbSee, create own; lbjobs read auditOk / manager+ / own, create lbSee (submitted, closed month refused), update: adder fixes / resends, manager checks, main owner anything, payer adds exactly one payment (status part / paid, total unchanged); delete never. Tested on the emulator (Pixel 7): Sam adds freelancer Raju (welding 2 × 3 days × 15 + cement 40 fixed + carpentry 4 h × 2.5 = 140, quotation Q-77) → Mona checks → owner approves → accountant Anil pays 50 advance (cash, signed) + 90 final (bank) → Paid in full; audit rows LB-2026-0001-P1 / P2 under Ardiya; driver refused. sw.js cache v152.
- 8.9.137 (owner: "again my app is jumping" – the day after 8.9.136): the business dashboard Home card moved the page. Causes: the card started as one short line and grew to full size when the figures arrived (everything below moved down), and the owner's Home card saved `bizsum` on every redraw, whose snapshot redrew the page again. Fix (biz.js): the Home card never saves (saving stays on the 5-min timer and the dashboard page); the `bizsum` snapshot skips our own pending writes and, for the main owner, redraws only on `#/biz`; the loading card has the same size as the full card ("Loading the figures…", six "…" boxes, "✅ Nothing needs attention" line always there); a "still loading" result is no longer cached 30 s – `waitHome()` (one 3 s timer, max 2 min) redraws Home once when the figures are ready, only on Home and only when nobody is busy (`EZApp.busy()` = `updBusy`, new export). Tested on the emulator (Pixel 7, page scrolled to 700 px for 40–55 s): owner and Taher card height constant, scroll position unchanged. No rules change. sw.js cache v151.
- 8.9.136 (owner: "BI dashboard tracks all our new data, interconnected with every app function, and shows on Taher's and Ahilan's main page / Home"): biz.js `ops(ym)` adds an **🏭 Operations** section to `#/biz` (and to the saved `bizsum`, so allowed people see it): Warehouse (Goods IN / OUT notes + CBM of the month, goods held now, customers served, damage notes, expired batches, biggest customers by goods held – `EZInv.notes()` / `EZInv.live()`), Schedule (`EZSched.biz`: booked, done, on time, not finished), People (`EZApp.hoursRows`, on site now, OT approved / waiting, leave today `EZLeave.biz`, forgot to clock out), Fleet & fuel (all fuel bills when loaded `st.allBillsOk`, `EZTrips.biz`, `EZGen.biz`), Maintenance (`EZMaint.biz`), Sales (`EZSales.biz`), Documents (`EZExpiry.items`). Site table adds "Goods held m³" and "IN / OUT notes"; "What needs attention" adds expired batches, late schedule, urgent maintenance, OT waiting, expired papers. **Home card** (`homeCard`, `EZBiz.home()`): office dashboards show it right under the Operations schedule header (main owner live, allowed people from `bizsum` with "Updated … ago"): Revenue, Contribution + margin, Outstanding + overdue, Free storage, Goods held + IN / OUT, On site now, "⚠ N things need attention", Open full dashboard. The owner's app saves the summary every 5 min when a figure changed (was 30 min). Each part is read only when that page's data is loaded (`safe()`, "–" otherwise). No rules change. CSS `.bz-o*`, `.bz-home`, `.bz-hk*`. Tested on the emulator: 2 IN (30 CBM) + 1 OUT (5 CBM) → 25 m³ held, Shuaiba 15 / Ardiya 10; owner, Ahilan and Taher see the card at the top of Home, driver no card. sw.js cache v150.
- 8.9.135 (owner: "important business dashboard only for me and Ahilan, Taher"; plan EZ_STORAGE_BI_Dashboard_Plan.pdf; answers: revenue = app invoices + typed past, site = choose the warehouse on each invoice): `web/biz.js` (More → "Business dashboard", `#/biz`; main owner + people on its 🔒 Access tab, `bizcfg/main` {uids, names, past {ym: {whId: KD}}, log}). Main owner's app works it out live (`compute(ym)`) from EZ-INV invoices (`EZInvoice.all()`, by service month `ym`, cancelled left out, site = new required invoice field `wh` – "🏢 Warehouse (site)" select on the invoice form), typed revenue for months before the app ("✍️ Revenue before the app", used only when the site has no app invoice that month), costs = every row of the Company expenses & audit report for the month (`EZAudit.report(ym)`; row `wh` = a warehouse → that site's direct cost, else shared) and capacity (`EZCap.summary()`). Six cards: Revenue, Direct costs (+ shared), Site contribution (revenue − direct costs), Contribution margin %, Outstanding invoices (+ overdue), Available storage m³; company result line (all revenue − all costs, not paid yet); site table (revenue / costs / contribution / margin / free m³, "No data" – never 0 – when a site has no revenue source), best-site sentence; 6-month trend ("–" for months with no data); outstanding ageing by due date (not due, 1–30, 31–60, 61–90, 90+) + top debtors; "What needs attention" (overdue invoices, invoices without a site, costs without a warehouse, audit waiting / returned, unpaid costs, typed + app revenue both present). Saved as `bizsum/{ym}` (only when changed; current + previous month every 30 min while the owner's app is open) for the allowed people, who read only the summary ("Updated … ago", warning when older than 24 h) – never invoices, salaries or bills. Rules (publish!): `bizOk()`; bizcfg / bizsum read bizOk, write main owner. audit.js: a paid company expense without paidOn / paidAt no longer stops the report. Tested on the emulator: 500 + 300 + 50 KD invoices, 200 KD site costs + 40 shared → 850 / 600 / 75.0 % / 750 outstanding (300 overdue 36 days); invoice save refused without a warehouse; Ahilan (manager) and Taher (admin) added on Access see the summary, can't read invoices or write; driver refused. sw.js cache v149.
- 8.9.134 (review report fixes; owner: fuel bill stays as it is – no duplicate check): Cargo Calculator quantity must be a whole number 1, 2, 3… (`lineCbm` in cbm.js: blank, 0, −1, 1.5 → red "⚠ Quantity must be a whole number" on the line and Total CBM "—" with "Fix the quantity on size N", no container suggestion; quantity box min 1 step 1, − / + round down). Expiry slider / #/expiry rows show only the last 3 digits of a document number (`maskNo` in expiry.js, "No. •••123"; full number on the document page). Stock: when goods moves (whtransfers) or stock counts (stockadj) can't be read, `staleOn` (inventory.js) shows a toast "⚠ Stock NOT up to date…" (once a minute) and a red banner on the Stock page instead of silently using the notes alone. No rules change. sw.js cache v148.
- 8.9.133 (owner: "make the stock report more professional – customer details are missing; proper corporate-level report"): stock PDFs (Stock page Stock on hand / By location / Warehouse report, customer page Stock PDF + WhatsApp stock report) use new corporate parts in pdf.js (`corpHead` letterhead + dark title band with Ref STK- / CST- / WHR-date-time + "CONFIDENTIAL" + meta boxes, `corpCust` CUSTOMER DETAILS (name, contact, phone, email, CR / Civil ID, address from the warehouse customer record) + STORAGE SUMMARY (warehouses, locations, line items, qty, CBM / SQM, in store since), `corpKpi` tiles, `corpSec` headings, `table(..., {corp, onPage})` dark header + zebra rows + red total row, `corpRun` running header on later pages, `corpSign` certification text + Prepared / Checked / Authorised signatory (stamp) boxes, `corpFoot` company / page x of y). One customer = "STOCK STATEMENT" / "CUSTOMER STOCK STATEMENT" with the customer card; several = summary by customer / warehouse and each customer with a contact line. inventory.js `custDoc(id)` passes `custInfo` / `customer`; warehouse.js passes `customer: c`. Rows numbered, expiry shown under the description. No rules change. sw.js cache v147.
- 8.9.132 (owner: stock report options sheet – "select multiple, if I want I select everything"): `EZInv.repOpts` (inventory.js) Volume is now two tick chips 📦 CBM / ⬛ SQM (both, one, or none = qty only; qty always shown) and a "☑ Select all" button (CBM + SQM + Item code + Pallet ID). Saved choice and `op.vol` values unchanged (cbm / sqm / both / none). No rules change. sw.js cache v146.
- 8.9.131 (owner: "PDF report – warehouse details with percentage, customers holding CBM or shelves or SQM"): Warehouse capacity has **📄 PDF report** / **↗ Share PDF** (top of the page, for one warehouse or All warehouses; capacity.js `pdfData` / `capPdf` → `EZPdf.buildGenMonthly`): A. summary (total CBM, goods CBM %, booked-still-free CBM %, available %, unavailable %, % full, shelves occupied %, SQM used %), B. by warehouse (All) or sections + loading areas with % used (one warehouse), C/D. customers holding now (CBM, % of total, shelves with goods `shelvesOf`, SQM, total), booked / locked shelves by customer (reason, shelves, booked CBM, %, goods inside, free, SQM, total), sign-off with company stamp. No rules change. sw.js cache v145.
- 8.9.130 (owner: "need details for booked customer and CBM total or SQM total" + "on display breakdown view"): Warehouse capacity shows **📌 BOOKED CUSTOMERS · TOTALS** (capacity.js `bookSum` / `bookCard`): purple boxes Customers / Shelves / Booked CBM / Booked SQM, then one card per customer (biggest first): shelves, reason(s), warehouses (All view), number of bookings, Booked CBM, Goods inside CBM, Free CBM, SQM, fill bar; TOTAL card; "⬇ Excel – booked customers" (`bkXls`). On a warehouse's dashboard (above the bookings list) and on All warehouses (every warehouse together). Everyone who opens capacity sees it. No rules change. sw.js cache v144.
- 8.9.129 (owner: "tap and lock shelves – given to 2PL service or booked for a customer; adjust the CBM; select several shelves and make them an SQM booking"; answers: a locked shelf takes only that customer's goods, counts as used, owner types the SQM, main + second owners lock): Warehouse capacity → a warehouse → **🔒 Lock / book shelves** (owners, `canPeople()`) → tap shelves / loading areas in the section grids (bar "N selected · CBM", Clear, 📐 CBM, 🔒 Lock / book) → sheet: customer, reason 🤝 2PL service / 📌 Booked by the customer / ✏️ Other (note required), tick "Customer holds these shelves as SQM" + SQM, note. `whlocks/{wh}` {groups {gid: {codes, cid, cname, reason, note, sqm, at, by, byUid}}, caps {CODE: cbm}} (locations.js `lockOf`, `lockSheet`, `lockInfo`, `cbmSheet`, `lockGuard`; a code is in one group only). Tap a 🔒 shelf = info for everyone; owners change the booking, 📐 change CBM (`caps` override → `EZLocs.capOf`, "↩ Back to the list CBM"), unlock one shelf or all. Capacity: locked shelves count as used (section occupied, reserved CBM = CBM − goods taken off Available), line "N shelves locked for M customers · X CBM reserved · Y SQM booked", "🔒 LOCKED / BOOKED SHELVES" list; purple 🔒 cells with the customer in capacity, Shelf codes and the shelf picker. Only that customer's goods go on a locked shelf: picker refuses other customers' locked shelves (left out of ⭐ / Free only) and shows "🔒 Booked for <customer>" first; Goods IN save / put on shelves (`lockNote`, only newly added shelves) and Move goods (`lockGuard`) refuse; owners may confirm and put anyway. Rules (publish!): whlocks read active, write isOwner. Tested on the emulator: owner locked 2 shelves for BETA as 2PL 12 SQM + 1 for ADEL, CBM change, Available −19, supervisor picker / save refused for ADEL on BETA shelves, supervisor view only and whlocks write denied. sw.js cache v143.
- 8.9.128 (owner: "while putting goods on the shelves, besides scanning, let them choose a free shelf from the warehouse capacity view and tap it"): `EZLocs.pick(wh, {need, sub, onPick})` (locations.js) = sheet "🗺️ Choose a shelf · <warehouse>": these goods' CBM, search (shelf / customer), "Free only", ⭐ empty shelves that fit the goods (up to 6, smallest first, loading areas left out), then every section / level (folded, "N shelves · N empty · CBM free") with racks and shelf cells like Warehouse capacity (green empty / amber has goods / red over its CBM / grey closed, green ring = fits); tap = that shelf (closed refused, too small asks first). Goods IN note page "🗺️ Choose a shelf from the warehouse" under "Put on shelves – scan" → opens the Put on shelf sheet for that shelf; Goods IN form 🗺️ beside the shelf scan button fills the shelf box. Scanning works as before. For everyone who puts goods away (same people as before). No rules change. sw.js cache v142.
- 8.9.127 (owner: "give them the same view as mine – all shelves and sections – but they can't add or delete anything"): Warehouse capacity **📊 Summary** is now seen by warehouse people and Move-goods people too (capacity.js `own()` = main EZ Management account changes, `can()` = `own() || locsOk()` sees): same dashboard (all warehouses, sections, shelves, CBM, loading areas, customers), banner "👁 View only", no ⚙ Set up / 📥 Upload location Excel / + Add customer start CBM, customer rows not tappable; More tile opens `#/cap` for them ("👁 View only"). **📍 Shelf codes**: Scan labels to add / Type codes / × remove only for the main account (locations.js `own()`); codes still join by themselves from Goods IN, put on shelves, Move goods and the stock. Rules (publish!): `whcap/main` get also for whStaff / owners / mvgo (other whcap docs – invoices, invoice settings – stay main owner only; writes main owner only); `whlocs` removing codes / delete = `isMainOwner()` (adding stays for warehouse people). Tested on the emulator: supervisor sees the Shuaiba dashboard with no edit buttons, write whcap 403, read ezinvcfg 403, remove a code 403, auto-add OK; driver can't open it or read whcap; owner keeps all buttons and removes codes. sw.js cache v140.  v141: the Shelf codes hint "Add more by scanning" shows only for the main account.
- 8.9.126 (owner, Android: "I open or select a place and within 2 sec it moves to another place"): `route()` (app.js) – a new page (hash changed) now opens at the top (before, it kept the old page's scroll and then jumped when the data arrived); a redraw of the same page (new data, a choice, timers) puts the scroll back where the person was, also after the page was short for a moment while loading (`st.wantY` / `st.clampY`, restored on the next redraw if they didn't scroll since). Capacity / Shelf codes back-to-place still work. No rules change. sw.js cache v139.
- 8.9.125 (owner: "opening balance is not added by Jeganthan – management adds it; I already gave each card 15 KD"): the 15 KD typed as each card's "Recharge amount" is now its **opening balance, recorded by itself** – `autoOpen()` (fuelcard.js, after the data loads, only on management apps: `canPeople()` owners or admins) writes `fueltx/o_<cardId>` {kind top, method "Opening balance", amount = card `load`, date = the earliest of the first card bill / the day the card was added / today, `auto: true`} once for every card with no recharge (fixed id → never twice). Add card: "Money on the card / recharge amount (KD) · recorded as the opening balance"; the separate 8.9.124 opening box is gone. Driver Home while waiting: "⏳ Management is recording the money on the card". Drivers can't write recharges (rules: office only). Tested on the emulator: Jeganthan's card 15 KD + 5 KD bill → owner opens the app → 10.000 KD on both phones, reload makes no second record. sw.js cache v138.
- 8.9.124 (owner's phone: Jeganthan's card "−5.000 KD · Waiting for the first recharge" – the card was given with money on it but nothing was recorded): fuel card **🏁 Opening balance** (fuelcard.js `OPEN`, `noBal`, `firstBillDate`). A card with no recharge shows amber "⚠ Balance not set" (list pill, card picture, card page hero `.fc-hero.nobal`, staff Home "Used 5.000 KD" + "ask the office to record the money on the card") and a banner on the card page; the office button is "🏁 Opening balance" (instead of + Recharge) → the recharge sheet in opening mode: "Date given" (default the first card bill's date, must be on / before it), "Money on the card (KD)", method "🏁 Opening balance" first → `fueltx` top with `method "Opening balance"` (no rules change), history "🏁 Opening balance", low check after saving. **+ Add card** has "🏁 Money on the card now (KD)" → saved as the opening balance at once. Tested on the emulator: card bill 5 KD → −5 "Balance not set"; opening 15 KD dated the bill day → 10.000 KD on the office and the driver's Home; new card with 20 KD → 20.000 KD. sw.js cache v137.
- 8.9.123 (owner, Warehouse capacity start CBM sheet: "OUT can make auto deduction from the daily OUT record, IN also like that"): the notes were already counted (`compute`), but the sheet only listed hand-typed shipments, so it looked manual. The customer's start sheet table is now "📦 Shipments since the start (by date)": Start, every Goods IN / OUT note after the start date (🤖 auto · note no., grouped per note; moves "⇄ Moved", stock counts "📋 Stock count"), the typed shipments (✍ typed, ×), running total and **Now** (`autoRows` / `addsBox(st, r)` in capacity.js). A typed shipment with the same date, direction and CBM as a note is shown red "⚠ also on IN-… – counted twice" with a banner to remove it. The typed form is folded under "＋ Add a shipment that has NO goods note (rare)". Tested on the emulator: start 135 + IN-0002 32 (also typed 32) + typed 0.045 − OUT-0001 10 = 189.045, the typed 32 flagged. No rules change. sw.js cache v136.
- **APK 10.5** (versionCode 117, versionName 10.5, 2026-12-20; owner: "give me new version apk and rules"): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.122 (fuel cards, claims of any number of own-money bills). No native change. Rules = 8.9.122 (fuelcards, fueltx, card bills never claimed), server zip already rebuilt. Next APK: 10.6 / versionCode 118.
- 8.9.122 (owner: Oula fuel card photo – "from Jan we issue a fuel card for drivers, 15 KD now, later 35–40 KD; recharge when fuel gets low; every car has its card number; we track"; answers: card per car, office records recharges, low alert 5 KD adjustable, no more 10-bill claims – claims at the month end; then "some cards for the driver – whoever uses a personal vehicle", "make the picture I sent the card, attractive graphics, animated tracking", "all corners perfect"): `web/fuelcard.js` (`#/fc`, `#/fc/c/<id>`; office Fuel tab tile `EZFuelCard.tile()`; staff Home card per card). `fuelcards/{id}` {no, last4, kind veh | driver (own car), vehicleId / plate / vname or holderUid / holderName, load (KD per recharge), active, note, lowSent, lowAt} – one active card per vehicle / per driver, number unique. `fueltx/{id}`: kind "top" = recharge {cardId, date, amount, method Cash / Link paid / WAMD / Bank / Company card, ref, note, photoIds (vphotos), by, byUid} (office; admins edit / delete); kind "bill" id `b_<billId>` = copy of a fuel bill paid with the card {cardId, billId, amount, date, ownerUid, driverName, plate, odometer, station, litres} written by the driver's app (`syncBill` / `dropBill`) and kept right by office apps (`reconcile`, orphans removed after 10 min). Balance = recharges − card bills (office counts the bills themselves). `settings/fuelcard.low` (default 5, admins "⚙ Low alert"); at or below it the card turns red and one urgent ping per recharge goes to `_managers` + the vehicle's assigned driver / the card holder (`checkLow`, transaction on `lowSent` = number of recharges). **Fuel bill form**: "Paid with" chips 💳 Fuel card …1234-567 · N KD left (the company vehicle's card, or the card I hold for my own car) / 💵 My own money (claim); card bills save `payBy "card"`, `cardId`, `cardLast4`, still need photo + odometer, show "💳 Card …1234-567", warn when over the balance. **Claims**: any number of own-money bills (`toClaimF`, `CLAIM_MAX` 40, oldest first); card bills never go into a claim; Home "My own money · to claim N bills · Create claim (N)"; office drivers table "To claim (own money)". Card page: the card picture (`img/fuelcard.jpg` = the owner's card photo straightened, number / serial / KD removed – each card's own number is drawn on it), floating 3D card with shine, animated fuel gauge E–F (needle swings once per card), balance, by month (opening / recharged / used / closing), history, Excel (Cards, Recharges, Card bills). Expenses / audit report: recharges counted under Fuel ("Fuel card recharges", ref FC-<last4>-<date>). Rules (publish – server zip rebuilt, IT runs EZ-server-update.bat): fuelcards read active, write office, anyone only lowSent / lowAt, delete admin; fueltx read active, top create office (own byUid, card exists), bill copy own (id b_<billId>) or office; bills: a card bill can't get a claimId. Tested on the emulator: 22 rules checks; supervisor adds vehicle + driver cards (duplicate refused), recharges 15 + 15 with receipt; Ravi card bill 11 KD → 4 KD, low ping to managers; own-money bill 3 KD → claim of 1 bill; Kumar (own car) card bill 4 KD → 11 KD; Excel; Expenses report Fuel 30 KD. sw.js cache v135.
- 8.9.121 (owner: "Item code comes before the item / description"): stock report PDFs (Stock on hand, By location, Warehouse / customer stock) and their Excel sheets put the **Item code** column right before Item; Pallet ID stays after it (`skuH` / `skuV` in `buildStock`, flex column index follows). No rules change. sw.js cache v134.
- 8.9.120 (owner / IT, Stock_on_hand PDF of DOH: "stock report must show ITEM CODE / SKU or the Pallet ID, and when I send a customer stock report an option with CBM, SQM or without"): every stock report PDF / Excel / WhatsApp send first opens a small sheet (`EZInv.repOpts`, remembered in localStorage `ezstaff-stkopt`): Volume 📦 CBM / ⬛ SQM / CBM + SQM / Qty only, ticks "Item code (SKU)" (only while `EZWh.itemsOn()`) and "Pallet ID". Used by the Stock page (Stock on hand, By location, Warehouse report – not the period Report) and the customer page Stock PDF / Excel / "💬 Send stock report". pdf.js `buildStock` / `buildWhStock` take `o.vol` / `o.codes` (`stkSet`): Item code and Pallet ID columns (each pallet ID on its own line – `table(..., {wrap})` grows the row, never cut), CBM and / or SQM columns and totals (SQM = L × W of the package × qty, "-" when a line has no sizes), Warehouse column dropped when the report has one warehouse, widths from `layCols`; CBM matrix only with CBM. Excel: "Item code" + "SQM" columns, `EZInv.pickCols` drops what was not chosen. No rules change. sw.js cache v133.
- 8.9.119 (owner / IT: "supervisor can add the bills, manager check and approve for payment, final accountant (Muhasiba) pays and settles"; answers: EZ Management still approves, only accountants he ticks pay, salaries as before): Company expenses – **supervisors** add non-private bills and see only their own (query priv == false + byUid); manager "✔ Checked & approved – send to EZ Management"; EZ Management approves; **💵 Paid & settled** only by people on the 🔒 Access tab ticked "💵 Pays and settles" (`auditcfg/main.pay`, toggled per person; Remove also clears it) and the main owner; approving pings them; other Access people see "Waiting for the accountant to pay and settle (names)". Steps read Added → Checked & approved by manager → Approved by EZ Management → Paid & settled by accountant. Salaries / staff costs unchanged. Rules (publish – server zip rebuilt, IT runs EZ-server-update.bat): coexp / coexpphotos read + own create for `isOffice()` (non-private, own), creator edits for isOffice, pay = `auPayer()`. Tested on the emulator: 23 rules checks (supervisor adds / edits own, can't add salary, can't read others', can't check own; manager can't approve or pay; accountant can't pay without the tick or tick herself, pays with it, can't change a paid one) and the screens on a Pixel 7 (supervisor → manager → owner → accountant). sw.js cache v132.
- 8.9.118 (owner / IT: "from Jan we need to build a complete audit – all expenses covered, every single expense", "warehouse wise"; answers: add salaries & staff costs, utility & phone bills, supplier bills, container / forklift / crane hire, overtime staff food, generator diesel + commission into the audit; me + people I allow see it; bill photo, approval, month lock, change history required; manager checks, then me; salaries each person separately): `web/audit.js` (More → "Company expenses & audit", `#/au`, `#/au/x/<id>`, `#/au/new`, `#/au/edit/<id>`, `#/au/sal/<yyyy-mm>`). `coexp/{id}` CE-YYYY-NNNN (`expcounters/ce-YYYY`) {cat salary | staff (visa / residency / medical / ticket / end of service, `sub`) | elec | phone | supplier | hire | food | clean | gov | other, wh (warehouse id | office | accom | veh), date, ym (month it is for), staffUid/Name or payee, invNo, amount, sal {basic, allow, ot, ded} (net = amount), desc, photoIds (1–6, `coexpphotos` {data, ownerUid, priv}), priv (salary / staff costs), status submitted → checked (manager / admin, never own) → approved (main EZ Management only) → paid (method, ref, paidOn) | returned | rejected, history [{at, by, act, note, ch [[field, old, new]]}]}; private ones start as checked (no manager step). "💼 Salaries for a month": one line per person (warehouse guessed from that month's clock-ins, net KD), one salary sheet / WPS photo for all → one entry each. `auditcfg/main` {uids, names (🔒 Access tab, main owner), locks {ym: {at, by, total, paid, n, byWh}}, log}. **📊 Audit report** (month / year): every payment – staff expenses, petty cash, fuel claims, vehicle maintenance, facility maintenance, rent + extras, generator diesel + services (genlogs pumps / generators.services), agent commission paid (commmonths.paid) and company expenses – **warehouse wise** cards + accounts + audit checks (no receipt photo, no warehouse, waiting for check / approval, returned, staff with no salary entry, not paid yet); PDF `buildExpenseReport` with `title` "AUDIT REPORT", A2 by warehouse, ledger Warehouse column, lock note; Excel (Accounts, By warehouse, Ledger, Company expenses with salary parts, Not paid yet, Audit checks, Change record). **🔒 Close month** (main owner, past months): saves the totals; company expenses of that month can't be added / changed (rules) until he reopens; the report shows "⚠ changed after closing ±KD" when anything else moved. Staff expenses now ask "🏢 For which warehouse?" (`expenses.wh`, required for dates from 1 Jan 2027); report rows carry `wh` (petty cash = fund, facility maintenance = place, rent = accom, fuel / vehicle maintenance = veh). Rules (publish – server zip rebuilt, IT runs EZ-server-update.bat): `auditOk()`, `auOpen(ym)`, `ceOk`; auditcfg read auditOk / write main owner; coexp read auditOk or manager+ non-private, create auditOk or manager+ non-private (submitted; private checked), update as above with history only growing, delete never; coexpphotos likewise. Tested on the emulator: 31 rules checks (manager can't add / read salaries, can't check own, can't approve; accountant only after Access, pays but can't approve / change a paid one; closed month refuses even the owner until reopened; no delete; history can't be rewritten) and the screens on a Pixel 7 (crane hire → manager check → owner approve → paid WAMD, bulk salaries, report, PDF, Excel). sw.js cache v131.
- 8.9.117 (owner: "I open a section, tap a shelf to see its goods, then I want to go back – but there is only 'EZ Scan' and I have to start again"): the location page (`#/scan/loc/…`, scan.js `viewLocation`) shows **"← Back"** (`data-hback` → `history.back()`) when opened from inside the app; opened straight from a QR / link (a fresh tab) it keeps "← EZ Scan". Warehouse capacity and Shelf codes remember the scroll position when a shelf is opened (`K.ret` / `L.ret`, restored in `afterRender`), the open section stays open (`K.secOpen`) and the entrance animation doesn't replay. No rules change. sw.js cache v130.
- 8.9.116 (owner / IT: Save on the Shuaiba location Excel failed – "too many index entries for entity /whlocs/shuaiba"): Firestore allows 40,000 index entries per document and 1,534 codes × 14 fields went over it (the emulator does not check this). Each Excel code is now saved as `{at, src: "excel", x: "cbm|sec|lvl|rack|shelf|size|area|type|un|rem"}` (`EZLocs.enc`; about 12,300 index entries for Shuaiba); `EZLocs.meta` / `EZLocs.codes(wh)` decode it (`dec`), so capacity, shelf limits, Shelf codes and the map work as before. No rules change. sw.js cache v129.
- 8.9.115 (owner / IT: "two sections, Warehouse capacity and Shelf locations – confusing, proper solution?" → merge): **one More tile "Warehouse capacity"** with two tabs (`EZCapTabs(on)` in capacity.js, `.cap-tab*`): **📊 Summary 🔒 only you** (`#/cap`, main owner only, as before) and **📍 Shelf codes** (`#/locs`, the old Shelf locations page – warehouse people / `canMove()` / the main owner, `EZLocs.canSee()`). The main owner's tile opens Summary; everyone else's tile (same name) opens Shelf codes and sees only that tab. locations.js has no tile of its own any more; Warehouse page button "📍 Shelf codes". No data or rules change. sw.js cache v128.
- 8.9.114 (owner / IT: "warehouse capacity is wrong – read my Excel, add the shelves and volume yourself, replace the old one; when goods go in and out everything must work by itself"): Warehouse capacity → a warehouse → **📥 Upload location Excel** (main owner). `parseLocBook` (capacity.js, `EZSheet.book`) finds the sheet with "Location Code" + CBM (or L / W / H), reads section, level, rack, shelf, sizes, status, remarks; loading areas = section "Loading Area" or codes with -LA / MLB (type from the summary sheet). Preview (sections × levels, locations, CBM, loading areas, totals, duplicates / rows without CBM) → Save: every code goes into `whlocs/<wh>.codes` with {cbm, sec, lvl, rack, shelf, size, area, type, un, rem, src "excel"} (merge – old codes are kept, nothing deleted; owner's choice) and `whcap/main.wh[<wh>]` is replaced (`update` FieldPath) by {secs [{name, levels, key "SEC|LVL", locs, un, occ "", cbm}], areas [{code, type, cap, alloc ""}], shelf, load, cbm, xl {file, sheet, n, at, by}} (sqm / note kept). Occupied is counted by itself: a section's occupied shelves = stock codes whose whlocs entry has its key, its used CBM shown under the name; a loading area's allocated CBM = goods on that code unless typed. **Each shelf's own CBM is its limit** (`EZLocs.capOf(wh, code)`, else the App settings limit 8): `EZInv.capCheck` / `capGuard` ("Over 3.896 CBM" / "Shelf too full"), Shelf locations cells ("5.000 / 7.961 CBM", "Empty · 3.966 CBM"), the goods note Shelves card. Shelf locations group by "GR · Level 1" / "Loading areas"; the warehouse map draws zone = section-level, bay = rack, level = shelf (`EZMap.parts` reads `EZLocs.meta`). `EZLocs` {meta, capOf, codes}. Set up sheet keeps key / cbm / auto. Owner's Shuaiba file: GR L1 308 (1,753.043), M1 L1 303 (849.945), M1 L2 303 (870.093), M2 L1 307 (1,327.168), M2 L2 308 (1,134.850) = 1,529 shelves 5,935.100 + 5 loading areas 1,039.650 = 1,534 locations 6,974.750 CBM. No rules change (whlocs owner update, whcap main owner). Tested on the emulator with the owner's file: preview / save, occupied 2 shelves + MLB 0.500 from notes, 4.5 CBM on SH-M1-1-A-002 (3.896) refused, 3.5 fine, old code keeps 8, re-upload, Set up save keeps auto. Capacity dashboard "📍 SHELF CODES BY SECTION" (owner: "all location codes, CBM wise, GR one section, M1 one section, M2 one section"): one card per section (GR / M1 / M2 + LA loading areas: levels, shelves, CBM, used / free, CBM of goods, bar); tap = levels inside ("M1-1 · Level 1 · 303 shelves · 849.945 CBM", "Codes start with SH-M1-1-"), one row per rack in the Excel's order (A–Z, then A1 … R18) with its shelves (shelf no. + own CBM; used = goods CBM "of" CBM, amber; over = red; tap = location page). `codeBlock` / `rackGrid`, CSS `.cd-g*`, `.cd-r*`, `.cd-cs`. sw.js cache v127.
- 8.9.113 (owner / IT: "based on the price card generate the invoice in our invoice format from the daily IN / OUT – auto, but I edit every detail incl. CBM / SQM; accurate, company side"; answers: continue the EZ-INV series, round CBM UP, only me, mark paid + part payments): `web/ezinvoice.js` (+ `img/invart.js` = header / footer artwork taken from our own invoice PDF). Billing check customer page → "🧾 Make invoice for <month>" → `#/binv/new/<cid>/<ym>`: filled from the price card + goods notes (`EZBill.result`, lines' `iv` text like our invoices, zero lines left out) – every box editable (To, address, dates, Due / Service Date, Order No, Contact, Shipper, Location, Goods, Volume, Mode, Note, each line's particulars, CBM / SQM, rate, amount; CBM × rate = amount, the CBM in the text and Volume follow the box), + / remove / move lines, Preview PDF, "already made for this month" warning. Save = number from a transaction on `whcap/ezinvno` (first time asks the next number, e.g. 544), doc `whcap/ezinv_<n>` (main owner only by the existing whcap rules – no rules change) {kind "ezinv", no EZ-INV-0544, lines [{d, q, r, a}], total, calc (what the app worked out), pays, status unpaid / part / paid / cancelled, history}. `#/binv/i/<id>`: PDF / Share (A4 in points, measured from EZ-INV-0516: header, INVOICE, TO + details table, Shipper / Ship to, service grid, Note, navy No. / Particulars. / Amount. table, Net / Grand Total with "( … and Two Seven Three Only )", Terms & Conditions + BANK DETAILS, Received by; page 2 Prepared / Approved By, TERMS & CONDITIONS, REQUIRED DOCUMENTS, Signed By + company stamp), "changed by hand" note, 💵 Record payment (date, amount, Cash / Cheque / Bank transfer / Link / WAMD, ref; part payments), remove payment, ⛔ Cancel (reason, number stays used) / Restore, Edit, record of changes. `#/binv`: KPIs (invoiced / received this month, still to receive, overdue), tabs To receive / Overdue / Paid / All / By customer, Excel, ⚙ Invoice settings (`whcap/ezinvcfg`: next number – only upwards, bank lines "Label: value" (typed once – NOT in the public code), prepared by, signed by, terms, required documents, page 2 on / off). Home card for the main owner when invoices are overdue. Billing engine: CBM rounded UP to 2 decimals (`up2`, week / ship cards) – East West Nov comes to 715.075 (our invoice 715.055). Tested on the emulator: Beta 20 CBM × 8 + minimum → 300, edited to 25 CBM + unloading 55 = 395.000 → EZ-INV-0544, part payment 100, Alpha weekly → EZ-INV-0545 by itself, edit, overdue card, duplicate warning; supervisor: page refused, whcap read permission-denied. sw.js cache v125.
- 8.9.112 (owner / IT: "we are a storage and space service provider – charges depend on the customer"; answers: weekly CBM = first day of the week, ADELCO 0.177 KD per CBM a day, Bartone real volume, pay in 30 days): **💰 Billing check** `web/billing.js` (More → "Billing check", `#/bill`, `#/bill/c/<customerId>[/<yyyy-mm>]`; only the **main** EZ Management account). Price card per customer in `storagerates/{customerId}` (rules already `isOwner()` – no rules change): `method` day (each day's closing CBM × rate) | week (7-day blocks from the period start, CBM at the end of the first day, short week = round(rate ÷ 7, 3) × days) | ship (each Goods IN its own 7-day cycles from its date, cycles starting in the period, goods out off the oldest shipment) | month (CBM × rate; `basis` end / max / avg) | sqm / shelf (`qty` × rate); `rate`, `min` (minimum KD a month), `billDay` (1 = calendar month), `payDays` (30), `r2` (CBM to 2 decimals, default on for week / ship), `startCbm` + `startDate`, `note`, `ex {ym: [{n, q, r}]}` extra charges, `inv {ym: amount}` our real invoice → the page shows "App N KD more / less" or "✓ Same as our invoice". CBM from `EZInv.stockCust` (notes + stock-count adjustments; moves cancel out); it only reads – never changes stock or notes. Day-by-day table (folded), Excel (Billing + Day by day). Pure engine `EZBill.calc(ev, card, ym)`: tested against the invoices – East West 715.055, Bartone 1,611, Multipack 4,055, Bluestar 450 (19th–18th), Bibi 660, minimum 300; emulator: owner adds cards, supervisor has no tile and is refused by the rules. Invoices from it come later. sw.js cache v124.
- **APK 10.4** (versionCode 116, versionName 10.4, 2026-12-17; owner: "send me a new apk to install" – phones still ran old Stock screens after 8.9.111): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.111 (Stock count / Customer start CBM buttons). Native fix: `WebUpdate.check` is `static synchronized` (two update downloads at once mixed the app files). Installing it clears the mixed downloaded files (new versionCode) and uses its own fresh copies. Online version 10.4-66426d25. No web or rules change. Next APK: 10.5 / versionCode 117.
- 8.9.111 (owner / IT: "new stock update still missing" after reopening and Force stop – Profile said 10.3-06321f75, the Stock page and More tile were old): **cause found and reproduced** – `WebUpdate.check()` (Android) is not protected against running twice at once; two checks at the same time (start + owner-doc / Release ping + Check for updates, while 7 versions went out in one night) both used `files/webnew` and the second swap left most files missing in `files/web`, so the APK's own old copies (8.9.65) were served while the version label and saved hashes said new; later updates only fetch files whose hash changed, so the old ones stayed for good. JVM test with the real WebUpdate.java (scratchpad race/T2.java, slow local server): 1 check = 0 of 12 files old; 2 checks at once = 10 of 12 old, label new; a normal next update leaves 9 old; an update that changes every file = 0 old. Fix (web only, no APK): every text file of the app got a marker comment (js / css / html, newline for txt / zpl / webmanifest), so every phone downloads all of them fresh once (images unchanged since APK 10.3, served right); app.js `maybeUpdate` `go()` lets only one check run per 3 minutes (localStorage `ezstaff-updlock`), a later request waits and runs by itself (`st.updRetry`, newest wait wins), "Already checking for updates" when tapped. Next APK should also make `WebUpdate.check` synchronized. Tested on the emulator: Stock page buttons 📋 Stock count / 🏁 Customer start CBM, tile "· stock count ·"; 3 checks at once = 1; after the lock 1 more; a waiting request ran by itself. sw.js cache v123.
- 8.9.110 (owner / IT: Profile showed App files 10.3-06321f75 but the Stock page still had no Stock count / Customer start CBM buttons): the Android app had swapped in the new files but the open page never reloaded, so the old screens kept running. app.js `start()` keeps `st.bootVer` = `EZAndroid.webVersion()` when the page starts; `verCheck()` (every 60 s and when the app comes back to the screen) calls `EZUpdateReady(v)` once when the downloaded version differs – reload at once when nobody is busy, else after they finish. Tested with a pretend Android bridge: same version no reload, new version one reload, no loop. sw.js cache v122.
- 8.9.109 (owner / IT: "under Verified – EZ Management put our stamp, and always use our stamp on every document"): the company stamp (`window.EZStamp`) is no longer tied to a status – maintenance job PDF "Verified – EZ Management" card always shows it, fuel claim "Signature / Stamp" box always (approver's signature only when there is no stamp), expense and expense-type PDFs and leave always. pdf.js adds a jsPDF "initialized" hook that wraps `doc.output`: any PDF that drew no stamp (`coStamp` sets `doc.__ezStamped`) gets it at the bottom right of its last page (pages wider / taller than 120 mm); labels and stickers (scan.js pallet / poster / location / item labels, vtrips.js vehicle stickers) set `doc.__noStamp`. No rules change. sw.js cache v121.
- 8.9.108 (owner / IT, job PDF photo: "this report looks very messy – attractive, well organised, highly professional"): maintenance one-job PDF (`jobPdf`) redesigned: logo + red "MAINTENANCE JOB REPORT" / job no. / report date header, title band (tint, red edge) with kind · place and a green / amber status pill, numbered sections with a red marker and rule – 1 Job details (bordered 2-column grid, small grey labels), 2 The problem (soft box), 3 Timeline (dark header table: step / date & time / by, last step green, time on site), 4 Work done (box, by / date / photo count), 5 Sign-off (two cards: work checked & signed + signature | verified – EZ Management + company stamp; outside team signature card when there is one); then PHOTO EVIDENCE – before / after in a 3-column grid of equal framed cells, photos fitted and centred, "After photo 1" captions (up to 9 before / 12 after). Small header on later pages, footer company | job no. | page x of y. No rules change. sw.js cache v120.
- 8.9.107 (owner / IT: "Arabic version also EZ Management"): the Arabic screens say **EZ Management** where they said المالك / المالكون / مالك ثانٍ (i18n.js values, e.g. "حساب EZ Management ثانٍ", "لـ EZ Management والرئيس التنفيذي…"); "Owner, CEO and HR only" → "EZ Management, CEO and HR only". The vehicle registration owner (رقم المالك) stays. sw.js cache v119.
- 8.9.106 (owner / IT: "make it EZ Management everywhere instead of owner"): every screen, toast, sheet and PDF text that said "the owner / owners" now says **EZ Management** (People: "Make me EZ Management", "👑 Add a second EZ Management account", "(main EZ Management account)", maintenance "Waiting for EZ Management", Hours "HR, CEO, EZ Management and admins", rent, commission, petty cash …); i18n keys changed the same way (Arabic unchanged). Only words – code names (isOwner, owner/main, ownerUid…), rules and who can do what are unchanged; a vehicle's registered owner, the car owner and the landlord keep "owner". sw.js cache v118.
- 8.9.105 (owner / IT: "approve – not owner, should be EZ Management"): petty cash screens say **EZ Management** wherever they said "the owner" (fund approver "👑 EZ Management", "✔ EZ Management approves", "waiting for EZ Management to pay", set-up text). Labels only – the same people (owners; admins pay) do it. No rules change. sw.js cache v117.
- 8.9.104 (owner / IT: "Ardiya petty cash checked and approved by Safdar; Mina Abdulla and Shuaiba by me; Waleed adds bills under Expenses – those are claimed from petty cash too"): each fund has its own **approver** – ⚙ Set up funds → "✔ Checks & approves the claims" (`pcfunds.approverUid` / `approverName`; empty = the owner). Bills and claims copy `apprUid` (claims also `apprName`). Steps now Claimed → Approved (the fund's approver, or the owner; never your own) → Paid (admin / owner) → Received (holder signs); the manager-verify step is gone (old verified claims can still be approved). Approvers see their funds' bills / claims (`myView`, queries custUid == me and apprUid == me), the "✔ Checked – approve" button, Home / bell to-do; submit pings the approver (else the owners), approve pings the holder + `_admin` + owners. **Expenses → new expense** for a fund holder has "💵 Paid from": "Petty cash – <warehouse>" (default) or "My own money (staff expense)"; petty cash saves it as a petty cash bill (`EZPetty.addBill`, from "expense", photos kept) and opens the fund – no expenses doc. Rules (publish – server zip rebuilt, run EZ-server-update.bat): `pcAppr()`; pcbills / pcclaims read + approve / return / reject by isOwner or the claim's apprUid (not own); pay admin / owner; create must carry the fund's approverUid. Tested on the emulator: Sam (Ardiya) claims → manager and Safdar-paying refused, Safdar approves → owner pays; Waleed's expense "Paid from petty cash – Mina Abdulla" → bill on the fund, no expense, owner approves + pays, Safdar can't read Mina's claim. sw.js cache v116.
- 8.9.103 (owner / IT, paper "Petty Cash Register": "petty cash under Expenses – every bill with a picture, submitted to accounts"; answers: each warehouse its own fund, top up back to the fund amount, below zero allowed with a red warning, warehouse supervisor pays and adds the bill → manager verifies → accounts / owner approve and pay → supervisor confirms received and signs, like fuel claims): `web/pettycash.js` (Expenses page card "💵 Petty cash", `#/pc`, `#/pc/f/<warehouseId>`, `#/pc/c/<id>`; `window.EZPetty` {can, card, paidRows, todo}). `pcfunds/{warehouseId}` {float (default 200), custUid / custName (the cash holder), active} – owners "⚙ Set up funds". Holder adds bills `pcbills` {date, vno, payee, purpose, account, amount, photoIds (1–4 required, `pcphotos`), claimId ""}; cash on hand = fund − bills not paid back (red hero + warning below zero). "📤 Claim N bills" → `pcclaims` PC-YYYY-NNNN (`expcounters/pc-YYYY`) {opening, lines snapshot, total, status submitted → verified (manager / admin, never own) → approved → paid (admin / owner, method Cash / Link paid / WAMD / Bank) | returned / rejected (bills go back to the fund), receivedAt / receivedSig / receivedName}. Pings `_managers` → `_admin` + owners → holder (paid = urgent) → payer. Home banner + bell. PDF `EZPdf.buildPettyCash` in the register layout (# / date / voucher / payee / purpose / account / cash out / cash in / balance, refill row, approval + company stamp, payment received signature, bill photos 2 per page). Expenses → 📊 Report counts paid petty cash ("Petty cash · <warehouse>"). Rules (publish – server zip): pcfunds read active / write owner; pcbills / pcclaims read manager+ / owner / holder; holder creates; steps as above. Tested on the emulator: no photo refused, 150 + 80.5 = −30.500 warning, claim, holder can't verify own, driver refused, manager can't pay, verify → approve → pay WAMD → holder signs → fund back to 200.000. sw.js cache v115.
- 8.9.100 (owner / IT, claim PDF photo: "I removed my signature and added my stamp, but it's not here – all our documents go with our stamp"): the stamp was saved on the owner's Profile (`users.stamp`) but never reached `settings/stamp` (saved before the rules allowed it), so `window.EZStamp` was empty and no PDF showed it. `stampSync()` (app.js, every render + the settings/stamp snapshot): `EZStamp` = settings/stamp, else the main owner's own stamp; the main owner's app publishes his Profile stamp when settings/stamp is missing or different. Fuel claim **approval** with a company stamp needs no signature (sheet shows the stamp, `approverSignature` ""); claim PDF "Signature / Stamp" shows only the stamp, centred, once approved / paid (an old scribble / dot signature no longer shows). All other PDFs already use `coStamp`. No rules change. sw.js cache v113. 8.9.101: `stampSync()` also runs in `route()` and before every claim PDF, and falls back to the main owner's users doc stamp (`mainOwner` / owner uid in `st.users`) and an owner's own stamp. sw.js cache v114.
- 8.9.99 (owner / IT: "I paid Sinna today but he has no option to say received" – fuel claims): a **paid fuel claim is confirmed by the driver** like expenses. Mark as paid asks "How was it paid?" (Cash / Link paid / WAMD transfer / Bank transfer → `claims.paidMethod`, also `paidByUid`); the driver gets a Home banner "💵 Fuel claim … paid – Confirm and sign →" and a bell to-do; claim page card "You were paid … – Confirm and sign" (`claimRcv` / `claimRcvSheet`: finger signature + tick "I received …") → `receivedAt`, `receivedSig`, `receivedName`, history action "received", ping to whoever paid (else `_managers`). Status chip "Paid, to confirm" / "Paid ✓ received" (`claimChip`) in every claims list; office sees "Waiting for <driver> to confirm"; claim PDF E. adds "Received By" (signature, date · method). "Not paid yet" clears the received fields. Rules (publish – server zip rebuilt, run EZ-server-update.bat): the driver may update only receivedAt / receivedSig / receivedName / updatedAt / history once on their own paid claim. Only claims paid from 10 Dec 2026 ask for it (`RCV_FROM`; older paid claims stay plain "Paid"). Tested on the emulator: owner paid by WAMD → Ravi's banner → signed → owner sees it; Ravi changing the amount refused. sw.js cache v112.
- 8.9.98 (owner / IT: "customers bring goods many times, not once – we added a start CBM, they brought more last month; add CBM again, date wise"): Warehouse capacity → a customer with a start CBM → sheet **📦 More shipments (by date)**: table Start / each shipment (date, ＋ Brought in / − Taken out, note, CBM, running total, × remove) + form (chips Brought in / Taken out, date on / after the start and not in the future, CBM, note) → `whcap/main.start[<cid|wh>].adds` [{id, date, cbm (negative = taken out), note, at, by}]. Customer now = start + adds + Goods IN − OUT notes after the start (`compute`); row "· 2 added by date (+40.000 −15.000)". Only for shipments NOT made as a goods note (said in the form). No rules change. sw.js cache v110.
- 8.9.97 (owner: "stock count in the same place as Stock – too many tiles; customer start CBM there too, easy access"): the Stock count More tile is gone; the Stock page (`#/inv`) has a button row under the title (`.sc-quick`): **📋 Stock count** (warehouse people / office / owners, "● N open" while a count is open; `window.EZCount` {can, open} from stockcount.js) and **🏁 Customer start CBM** (main owner → `#/cap` Warehouse capacity, where "+ Add customer start CBM" lives). The Stock tile note says "· ● count open". Stock count page has "← Stock". No rules change. sw.js cache v109.
- 8.9.96 (owner / IT: "we didn't count stock for a long time – from 1 Jan we need every customer's exact stock"; answers: count both ways, owner approves, warehouse staff + office count): **📋 Stock count** `web/stockcount.js` (More → "Stock count", `#/count`, `#/count/c/<id>`, `/s/<wh>/<loc|_>` shelf, `/u/<customerId>` customer; Home banner while a count is open). Office / owners start a count (`stockcounts/{id}` SC-YYYY-NNNN via `whcounters/sc-YYYY`, name, `date` = stock "as on" end of that day (default 31 Dec 2026), status counting | approved | cancelled). Warehouse staff (`hasWh`) + office count **blind** (never see the app qty): By shelf (warehouse chips, shelf grid from stock + EZLocs shelf list, green when counted, scan a shelf label) – every item on the shelf needs a number (0 = not there), "Shelf is empty (all 0)", "＋ Found goods not in the list" (customer, item from their stock or typed: description, package, pcs each, expiry, CBM each); By customer (all their places, boxes may stay empty). `countlines/{countId_hash(cust|wh|ik|loc)}` {qty, loose, by…} – the same item + place is one doc (counting again changes it; an unchanged number keeps who counted it); shelf marker `kind "shelf"`. **Differences** tab (office / owners): app stock as on the date (notes + moves dated ≤ date, `EZInv.build`) vs counted, KPIs (counted / match / more / less / not counted – not counted stay as they are), warning for goods notes dated after the date, Excel / PDF (`buildGenMonthly`). **Approve** (owners only, `canPeople()`): `stockadj/{id}` per customer {kind "adj", countId, no, date, time "23:59", lines [{ik, desc, pkg, per, sku, exp, wh, loc, diff, app, counted, cbmEa}], status done}; inventory.js `fetchTrs` also reads stockadj (`fetchAdj`, live `I.adj`) and `build` → `adjTr` puts / takes each difference on the batch (events `tr` + `adj`, mvin / mvout – so Stock, reports, map, Goods OUT, capacity, item history "📋 Stock count" all follow); "↩ Cancel the approval" sets the stockadj docs cancelled and the count back to counting. Rules (publish – in the server zip, IT runs EZ-server-update.bat): stockcounts read whStaff / owner, create office / owner, update owner (office only cancel); countlines read / write whStaff / owner while the count is counting (own byUid); stockadj read active, create / cancel owner only. Tested on the emulator: supervisor starts, staff counts shelf A-01-01 (Coke 7 of 8, Rice 20, found Fanta 3), supervisor counts Sprite 6 of 5 by customer, staff can't write stockadj, owner approves → stock Coke 7 / Sprite 6 / Fanta 3, cancel approval → back to 8 / 5. sw.js cache v108.
- 8.9.95 (server): WhatsApp STOCK reply showed "500 cm" for Carton (medium) – package names cs / cm / cl now read "cartons", c20 / c40 "x 20ft / 40ft containers" (`PK` in functions/whatsapp.js). Server zip rebuilt; IT runs EZ-server-update.bat.
- 8.9.94 (server): Firebase refused the deploy ("Runtime Node.js 20 was decommissioned on 2026-10-30") – functions runtime now **nodejs22** (firebase.json, functions/package.json engines 22); server zip rebuilt. IT runs `EZ-server-update.bat` (downloads the zip, npm install, `npx firebase-tools login`, `deploy --only functions,firestore:rules --project ezfuel-20933`). No app change.
- 8.9.93 (IT: browser filled the saved email / password into the WhatsApp Connection boxes): whatsapp.js Connection IDs `autocomplete="off"`, token / app secret `autocomplete="new-password"` with own names; Save refuses IDs that are not long numbers (an email) and a token not starting with "EAA" (a saved password). No rules change. sw.js cache v107.
- 8.9.92 (owner / IT: "go with my number, company name EzStorage, auto reply, auto share IN and OUT and stock report through my app"): customers have a 💬 WhatsApp box (customer sheet: `waPhone` (empty = phone) + tick `waAuto` "send every Goods IN / OUT note automatically"); after a NEW note is saved the saving phone makes the PDF and calls `whatsapp` op **note** (`autoNote` in functions/whatsapp.js: any active warehouse person / office / owner; checks the note, the customer's tick and `wakeys/main.notesOn != false`; once per note via `waauto/{noteId}` {state sending|sent|error}); toast "💬 IN-… sent to … on WhatsApp". `sendDoc()`: within 24 h of the customer's last message a normal document with the full caption, else the approved template `tplDoc` (suggested **ez_document**, Utility, Document header, body "Dear {{1}}, please find attached {{2}} dated {{3}}. Thank you – EZ Storage."; params [customer, "goods received note IN-…", date]). Customers typing **STOCK / LAST / MENU** (also Arabic رصيد / مخزون) get their stock (IN − OUT per item from whmoves, "4 boxes + 2 pcs", CBM, total), last 5 notes, or the menu (`wakeys/main.stockOn != false`); unknown numbers are told to contact us; customers matched by `waPhone` or `phone`. Customer page "💬 Send stock report (WhatsApp)" (stock PDF `buildWhStock` → `EZWa.sendSheet`). Connection page section 5 "Automatic for customers" (two ticks) + 6 template help. Coexistence: `smb_message_echoes` (messages typed on the phone's WhatsApp Business app) are kept in the chat as "📱 Phone". Rules (publish!): `waauto` read waOk, server writes. Server zip rebuilt. Tested on the emulator with a pretend Meta (template when no open chat, document within 24 h, no repeat, driver refused, notes off, STOCK / LAST / MENU / unknown number, echo) and the customer sheet on a Pixel 7. sw.js cache v106.
- 8.9.91 (owner: "connect WhatsApp to our app with all functionality without respond.io – our own EZ app auto-replies; try with my number first"): **💬 WhatsApp** straight to Meta's WhatsApp Business Platform (Cloud API), no middle company. Server `functions/whatsapp.js`: **`waHook`** (Meta's webhook: GET verify token, POST checked with X-Hub-Signature-256 when an app secret is saved; incoming text / buttons / location / photos / files → `wamsgs` {chat, dir in, type, text, fileName, mediaId, waMsgId (no duplicates), at} + `wachats/{number}` {phone, name, customerId/Name (matched by the last 8 digits of a customer's phone), last, lastAt, lastDir, lastIn, unread}; pings the main owner + allowed people (href `#/wa/c/<number>`); auto-reply once a day per person when on; delivery / read ticks), **`whatsapp`** callable (main owner or `wacfg/main.uids`): ops test (hello_world template), text, doc (upload to /media, then document message or the approved template `tplDoc` with a document header + body values), media (opens a customer's file), read. Friendly errors for the 24-hour rule (131047), a bad token, numbers not on the test list (131030). App `web/whatsapp.js` (More → "WhatsApp"): `#/wa` chats (search, unread, "● open" reply window), `#/wa/c/<number>` chat bubbles (✓ / ✓✓ / blue read, auto-reply yellow, photo / file open, 📎 send a file, link the chat to a warehouse customer, 24 h window note), `#/wa/new` (customer or number, text or the test template), `#/wa/set` (main owner: Phone number ID, WABA ID, access token (password box, never shown again), app secret, on / off, webhook Callback URL + generated verify token with Copy, Send Hello World test, auto-reply text, goods note template name + language), `#/wa/access` (main owner ticks who uses it). Goods note page: "💬 Send by WhatsApp (EZ)" → `EZWa.sendSheet` (number from the note / customer, message, PDF made in the phone, sent from the company number). App settings has a link. Rules (publish!): `waOk()`; `wakeys` main owner only; `wacfg` read waOk, write main owner; `wachats` read waOk, update only unread / customer link / note; `wamsgs` read waOk, server writes only. Needs `firebase deploy --only functions,firestore:rules` and Meta: webhook URL + verify token, subscribe "messages". Tested with a pretend Meta server on the emulator (verify, wrong signature 401, incoming + duplicate + auto-reply + customer match + ping, text / PDF / photo, read ticks, staff refused) and the screens on a Pixel 7. sw.js cache v105.
- 8.9.90 (owner: "I don't want to add a new accommodation – add the one from the contract; mark and track the monthly rent, extra payments, proof attached, download / share paid receipts, all in expenses and audit"): the owner's app adds the flat by itself once (`seed()` in rent.js after the data loads: no places and no `rentcfg/main.seeded` → transaction creates `rentplaces/flat22` from `defaults()` (DEF + tpl), rent 300 KD from Dec 2026 (`SEED_FROM`), then `seeded: true`, so a deleted flat never comes back). **Payment receipt PDF** (`rcptPdf` / `rcptSheet`): "🧾 Receipt PDF" on each paid rent line and "🧾 PDF" on each extra → ⬇ Download / ↗ Share: logo, PAYMENT RECEIPT, ref RENT-yyyymm-PLACE[-Xn] (same as the Expenses audit report), amount + in words, accommodation, address, for (month / extra), paid on, mode (cheque no., bank, ref), paid to + mobile, receipt no., handed by, note, recorded by, proof count, signature line + company stamp, then each proof photo on its own page. "📷 Proof (N)", "📎 Add proof". No rules change. sw.js cache v104.
- 8.9.89 (owner: "add these details always by default – we have only one accommodation now"): New accommodation opens already filled with the default details (`defaults()` in rent.js): `DEF` = our current flat, company-level facts only (name, 300 KD, due 1st, Haris, area, flat, floor, block, plot, use, tenant / landlord company, contract rent, dates, electricity) – no person names / Civil ID / PACI in the public code – overlaid with `rentcfg/main.tpl` = the details of the accommodation the owners saved last (`saveTpl` after every save and on the 8.9.88 fill link; owners write, rentOk read). Banner "Default details are filled in – change anything that is different". Saving a name already used is refused. No rules change. sw.js cache v103.
- 8.9.88 (owner: "fill these details yourself; I need only the payment record – the day paid, payment mode, paid person and number"): rent.js accommodation form is short – Name, Monthly rent, Due day, Rent is paid to (chips), Name (optional) + Mobile number; every contract field (file / Word upload, area, PACI, flat, tenant, landlord, dates, electricity, usually paid by, bank, deposit, track from, note, photos) is folded under "📄 Contract details · N filled ✓". Private fill link `#/rent/fill/<base64url JSON>` (route in `pages.rent`; waits for the data, refuses people without access and a name already saved) opens New accommodation already filled – the link is sent to the owner only, no contract data in the code. Pay sheet: Amount, Paid on, Payment mode, Paid to (person) + Their mobile number (`rentpays.paidPhone`, default the Haris / landlord mobile); receipt no. + photo, cheque / transfer / cash details, receipt date, note under "More details (optional)"; no more "⚠ no receipt yet". Payment line "to Haris Ali (99887766)", Excel "Their mobile". No rules change. sw.js cache v102.
- 8.9.87 (owner: "fill these details always for this accommodation; apart from that very basic payment details; rent tracked only for expenses"): contract details stay fixed on the place once saved (Word upload fills them; no contract data is kept in the code – the repo is public). Haris name optional. Place form: bank / deposit / note / photos folded under "More details (optional)" (`.rn-more`). Pay sheet basic: amount, date, how, receipt no., paid to, receipt photo; cheque no. / bank / transfer ref / receipt date / note under "More details (optional)", cheque no. no longer required. No rules change. sw.js cache v101.
- 8.9.86 (owner: "need in English"): rent.js contract names come out in English – `toEn()` (known phrases `PHR`, names / company words `WORDS`, else letter-by-letter `tlWord`, "شركة X" → "X Co."); `parseContract` returns landlord, representative, tenant, signer in English (checked with the owner's contract – every party name came out in English); places saved with Arabic names show English on the contract card, form, Excel and pop-ups. Still editable. No rules change. sw.js cache v100.
- 8.9.85 (owner: "address, landlord / company details are fixed data, we update once we paid, and receipts attached with details"): rent.js accommodation form has **📄 Contract details (fixed)**: 📎 contract file (Word / PDF / photo; ≤ 650 KB, saved in `rentphotos` {data, name, mime, size, kind "contract"}, `rentplaces.cfile` {id, name, mime, size, at, by}); a **Word contract fills the form by itself** (`EZSheet.docxText` in schedule.js → `parseContract()` for the standard Kuwaiti Arabic rent contract: landlord company, representative + Civil ID, tenant + signer, flat no., PACI no., floor, area (`areaEn` → English), block, plot, use, start / end, rent in contract, deposit, due day, notice months, who pays electricity & water). New fields `paci`, `flatNo`, `floor`, `block`, `plot`, `use`, `tenant`, `tenantRep`, `landlordRep`, `landlordCid`, `ctRent`, `notice`, `util`. Place page "📄 Contract" card (address line, parties, rent in contract vs what we pay "+20 KD a month", utilities, period, "Tell them in writing before …", open / share the file). **Receipts**: pay sheet "🧾 Receipt no." + "Receipt date" (`rentpays.rcptNo` / `rcptDate`), receipt photos can be added later – paid cards show "⚠ no receipt yet" + "🧾 Add receipt"; extras have a receipt no. too; payment line, month PDF, Excel (Receipt no / date / photos, contract columns) and the Expenses audit report show them. No rules change. sw.js cache v99.
- 8.9.84 (owner: "we pay the rent to the Haris – Kuwait's name for the building guard / caretaker"): rent.js accommodation has **"Rent is paid to"** chips 🛡️ Haris (building guard) (default for new) / 👤 Landlord / 🏢 Real estate office (`rentplaces.collector`) + `harisName` (required for Haris), `harisPhone`; landlord fields optional (older places without the field = landlord). Cards "Rent to: Haris Abu Ahmed" + "📞 Haris" button; place page shows Haris + landlord; pay sheet "Paid to (who received the rent)" pre-filled (`rentpays.paidTo`), shown on the payment line; month PDF "Paid to" column, Excel "Rent paid to", "Received by", Haris name / mobile; Expenses report "Paid to / person" = the Haris; pop-ups say "to Haris …". No rules change. sw.js cache v98.
- 8.9.83 (owner: "everything accurately mentioned with details, clear accounts and audit-like"): Expenses → 📊 Report is an accounts / audit report. `reportData` rows carry ref (EXP no., VM-…, claim no., RENT-yyyymm-PLACE[-Xn], MT no.), date, paid on, account (Staff expense / Vehicle maintenance / Fuel / Accommodation / Facility maintenance), type, paid to / person, vehicle, details, method / cheque / ref, approved by, paid / recorded by, receipts count, staff confirmed (expenses `receivedAt`), status, KD; facility maintenance paid (`mtpay`, main owner only, `EZMaint.paidRows`); `d.kinds` (paid / not paid per account), `paidTotal`, `audit` {noRcpt, notConf, waiting}. Screen: Paid out / Not paid yet / Entries, "📒 Accounts" card, "🔎 Audit checks" card (`auditLine`). PDF `buildExpenseReport` A4 landscape: summary boxes, A. accounts summary, B. payments ledger with running total ("NONE" receipts in red), C. not paid yet, D. by type + by person / paid to side by side, E. audit checks, F. sign-off with company stamp; footer entries / generated by. Excel sheets Accounts, Ledger (running total), Not paid yet, By type, By person, Audit checks. No rules change. sw.js cache v97.
- 8.9.82 (owner: "don't add a separate accommodation – make it all expenses under Expenses, only inside" + "fuel stays the same as now, but fuel paid amounts are also tracked as expenses"): Accommodation rent has no More tile and no Home card any more – it opens only from a card at the top of **Expenses** (`EZRent.card()` in vehicles.js `viewExpenses`, owners + allowed people only: this month's rent + extras, paid, "⛔ N overdue"); the rent page has "← Expenses"; data still loads for the pop-ups (`banners` only runs `ensure()`). Expenses → 📊 Report now counts **everything paid**: staff expenses, vehicle maintenance, **fuel claims paid** (`st.all` status paid, by paid date, paid amount; category "Fuel claims (paid)") and, for rent people only, **rent + extras paid** (`EZRent.paidRows(period)`, by paid date). KPIs Fuel paid / Accommodation; PDF "EXPENSES REPORT" boxes Total / Staff exp. / Not paid / Maintenance / Fuel paid / Rent (full width); Excel summary lines. Fuel bills and claims themselves unchanged. No rules change. sw.js cache v96.
- 8.9.81 (owner: "main rent is 300 KD; sometimes we pay 10 / 15 KD extra for maintenance or other services like staff documents"): rent.js **➕ Extra payment** on each accommodation's month card (`extraSheet`): what for (`XK`: 🛠️ Maintenance, 📄 Staff documents, 💡 Electricity / water, ✏️ Other – details required), details, amount, date, how paid, note, up to 2 receipt photos → `rentpays/{place_ym}.extras` [{id, kind, what, amount, paidOn, method, note, photoIds, by, byUid, at}] (arrayUnion, merge – kept separate from the rent; Undo of the rent keeps the extras, clearing only the rent fields). Card "➕ Extras this month" list with × (confirm) and 📷, "Rent 300 + extras 25 = 325 KD"; hero "➕ Extras · Total spent"; year view and place page show extras; month PDF kpis Extras / Rent + extras + section C. EXTRAS, year PDF Extras / Total columns, Excel "Extras" sheet. Fix: Mark paid after Undo pre-fills the rent again (was 0). No rules change. sw.js cache v95.
- 8.9.80 (owner: "we pay our accommodation rent every month – it just goes into the 100 expenses"; answers: owners + people I allow, only staff accommodation, cheque / transfer / cash, staff list + cost per person): `web/rent.js` (More → "Accommodation rent", `#/rent`, `#/rent/p/<id>`; only the owners (`canPeople()`) and people on its 🔒 Access tab – `rentcfg/main` {uids, names}). `rentplaces/{id}` {name, area, address, landlord, landlordPhone, rates [{from ym, amount}] (💱 Change rent = new rate from a month), dueDay 1–28, from (track payments from), start / end (contract), deposit, payHow, bank, staff [uid] + staffNames, others (typed names), note, active / stopYm (⏹ Stop), photoIds (contract), notified, history}; `rentpays/{placeId_ym}` {due, amount (part payments allowed), paidOn, method cheque | transfer | cash, chequeNo, bank, chequeDate, ref, handedBy, note, photoIds (receipt), by…}; `rentphotos/{id}`. Every month's rent is worked out by the app; states paid / part / due soon (≤ 3 days) / overdue / not due. Tabs Month (red hero: rent, paid, still to pay, per person; "Not paid from earlier months" box; cards with status, due date, living + KD each, payment line, 💵 Mark paid / Change / Undo, 📞 Landlord), Accommodations, Year (12-month grid ✓ ◐ ✗), Access (owners only). "Who lives here" = tick app users + typed names; a person ticked here is taken off their other accommodation. Home card (`banners`) for these people: overdue / due soon / contract ending ≤ 60 days; pop-ups (`notified` "ym|soon|over", "end|date|60|30|ended") to the owners + allowed people. PDF (`buildGenMonthly`: month or year) / Excel (Rent and payments, Who lives where, Accommodations). Rules (publish!): `rentOk()` = isOwner() or uid in rentcfg/main.uids; rentcfg write isOwner; rentplaces delete isOwner; rentphotos create own. `EZApp.ownerUids` exported. Tested on the emulator: flat 350 KD due 5th from Nov, 4 living (87.500 each), Dec paid by cheque with photo, Nov overdue on Home + contract 47 days; staff not allowed 403 / no menu, allowed after Access, can't change access. sw.js cache v94.
- 8.9.79 (owner: "attach this stamp on all reports' signature section"): the **company stamp** = the main owner's stamp (Profile → "Company stamp", main owner only), saved in `users.stamp` and published to `settings/stamp` {data, at, by, byUid} (rules: settings write `doc in ['appcfg','stamp']` → `isMainOwner()` – publish!); every app watches it → `window.EZStamp`. `EZPdf.coStamp(doc, cx, cy, size)` draws it on the signature section of: fuel claims (Signature / Stamp, once approved / paid), goods IN / OUT notes and damage reports (company box), expenses (approval, once approved / paid), leave (HR / Admin, approved), invoices (Authorized signature), proposals (for the company), payroll / payslip / daily warehouse / generator / customer movement reports (Prepared by), maintenance job PDF (checked and signed), maintenance & expenses report, approval request and monthly maintenance report. Signatures no longer carry the stamp themselves (8.9.77 `withStamp` / `stampP` / pads return the plain signature). sw.js cache v93.
- 8.9.78 (owner: "I want to remove my signature" → "delete saved signature"): Profile → Signature has a red **Remove** button (`del-sig`, confirm sheet) → `users.signature = ""`; papers already signed keep theirs, the next approval / claim asks to sign again by finger. `.btn.danger` styled red (also the stamp's Remove). No rules change. sw.js cache v92.
- 8.9.77 (owner: "I want to add my stamp on signature" → "everywhere I sign"): Profile → **My stamp** (office roles; `users.stamp`, PNG ≤ 420 px; `updateProfile` allows `stamp`, rules already let a person change it): Take photo / Choose (`stampSheet`), `stampFromFile` makes the paper see-through (light / grey pixels → transparent, ink keeps its colour), trims it, preview next to the saved signature. Every signature the person makes gets the stamp over its right end (`composeStamp`; `signaturePad(host, true)` for their own pads, `withStamp(url)` sync for the saved signature – preloaded in `route()` by `stampReady()`, `stampP(url)` async): claim approval ("Signature / Stamp"), claims they create, expense "Confirm and sign", goods IN / OUT note staff signature (and the damage report), maintenance sign-offs and maintenance report PDFs. Customer / driver / company-person signatures never get it. Signatures made before stay as they were. No rules change. sw.js cache v91.
- 8.9.76 (owner: "look-wise very attractive same like now but well organised – easy to read and understand for staff"): staff **My time** (`viewMyTime`) redesigned: clock card, month chips, red month hero (`.ots-hero.mtm-hero`: MY TIME · month, Days / Regular / OT approved (white) / OT waiting in one row), rule chips "🕕 Start 6 am → OT from 4 pm", "🕗 Start 8 am → OT from 6 pm", "🗓️ Friday / holiday → all hours OT" (fixed-rate rule, not managers / Regular shifts); "My days" = one card per day (`.mtm-day`): red date tile (day number + weekday; Friday / holiday orange "all hours are overtime"), each clock-in "Ardiya  5:58 AM → 6:05 PM" ("● now" green while open), Regular box (blue) and Overtime box coloured by status with plain words (⏳ Waiting for supervisor / 👀 Checked · CEO next / ✔ CEO approved · HR next / ✅ Approved green / ❌ Not approved, "🔄 corrected"). Light + dark from theme variables. No rules change. sw.js cache v90.
- 8.9.75 (owner: "enter again one by one, everyone from the beginning – full options, only me and Harichandra"): `ownAll()` (app.js) = the owners (main + second owners, `canPeople() && isHR()`). For them "+ Add attendance" (`entrySheet`) and "⏱ + Add missing OT" (`otAddSheet`) list every person who isn't pending or the main owner, **also people turned off** (`handStaff`, "(turned off)"), any date up to today, and may **replace a final approved day** with “Final approve now” (`directFields`; rules already let HR update approved → approved). Green "👑 Owner – full options" banner in both sheets; the OT sheet pre-fills the latest step's hours. Supervisors / managers / other admins unchanged. Tested on the emulator: owner replaced Ravi's approved 2 h with 3 h final approved; turned-off Kumar listed. No rules change. sw.js cache v89.
- 8.9.74 (owner: "put this change on the system from the beginning – whoever missed OT; OT amount 1.5 KD per hour"): `otSweep` now covers every day from **2026-12-01** (was the last 31 days): missing OT days are made, pending ones worked out again, and on the owner's / CEO's app (`isCEO() && isHR()`) days already **checked / CEO approved / final approved** are corrected in place with the 8.9.73 rule (status kept; `otMin`, `workedMin`, `shift` and every step's minutes set to the new hours; `recalc` {at, by, old, rule}) – only when no step changed the hours by hand (all step minutes = the old `otMin`); rejected, by-hand (`manual`) and direct days are left. Chip "· 🔄 corrected (was 1h)". `tcfg().ot.hourKD` fixed at 1.5 (Company settings box read-only "Fixed: 1.500 KD per hour"). Tested on the emulator: Ravi approved 1 h → 2 h approved (3.000 KD), missing 2 Dec day made (1 h), a checked day changed by hand (1h 30m) left, rate 1.5 although settings said 2. No rules change (owner = CEO + HR may update each step). sw.js cache v88.
- 8.9.73 (owner: "simple – full shift 10 hrs, office start times 8 am and 6 am, follow from there"): the overtime shift of a day follows the person's **first clock-in**, not the shift on People: `shiftAt(u, inAt)` (app.js) picks the overtime shift whose start is nearest (in before 7:00 → 6 am shift, overtime from 4 pm; otherwise 8 am shift, overtime from 6 pm; coming late doesn't move it); `firstIn(entries, date)`. Used in `dayCalc`, the OT sheet `otSpan` and the clock card. A Regular (no-OT) person keeps their shift. My time / OT sheet text explain it. Tested on the emulator with the People shifts set wrong on purpose: Ravi (People: Day) 05:58–18:05 → 2 h from 4 pm; Kumar (People: Morning) 07:55–20:10 → 2 h from 6 pm. No rules change. sw.js cache v87.
- 8.9.72 (owner: "very serious – regular working hours are 10 hrs: who starts 8 am finishes 6 pm, OT from 6 pm; who starts 6 am finishes 4 pm, OT from 4 pm"): every shift with overtime now ends, and its overtime starts, **exactly 10 hours after its start** (`WORK_MIN` 600, `hhmmOf`, `tcfg()` rewrites `end` / `otFrom` of every non-noOt shift; a saved "Overtime from" no longer counts – the live settings had Morning 06:00–15:00 / OT 15:00 and Day 08:00–18:00 / OT 19:00). `otFromMs(date, sh)` (start + 10 h, past midnight goes to the next day) in `dayCalc` and the OT sheet `otSpan`. Company settings: End and Overtime from are read-only for OT shifts (only the start is changed), note "Normal working time is 10 hours". Defaults Morning 06:00–16:00, Day 08:00–18:00. `otSweep` also re-works pending days (not typed by hand, not yet checked) from the last 31 days with the new rule; `otStep` hides a pending day recalculated to 0. Checked / CEO / approved days are left as decided. Regular (no-OT) shifts unchanged. Tested on the emulator: Day shift 07:55–20:10 → 2 h (was 1 h), Morning 05:58–18:05 → 2 h (was 3 h), Day 08:00–18:40 → 30 min. No rules change. sw.js cache v86.
- 8.9.71 (owner: "not complicated – the report same as before, only add Next service km; reminder only when 500 km are left, by the odometer"): the 8.9.70 "B. NEXT SERVICE" section is REMOVED; the vehicle history PDF is the old layout with "Next service  7,138 km" in A. VEHICLE (in place of the empty Insurance box). Service reminders / notifications are **odometer only**: `svcCore` sets a months due date only when the vehicle has no km plan, so the slider, banners, driver / manager pop-ups start at 500 km left (`SVC_WARN_KM`) and turn overdue at the service km. Vehicle page "Km left: 4,862 km left". No rules change. sw.js cache v85.
- 8.9.70 (owner: "vehicle report has to show the next service details; reminder from 500 km before the service km"): service reminder starts exactly **500 km before** the service km for every service, first service included (`SVC_WARN_KM` in vehicles.js; was half of the first-service km, min 200), or 14 days before a date. Vehicle history PDF has a new **B. NEXT SERVICE** section (next service at km / date, km left / overdue, days left, service plan, "Reminder from 6,638 km (500 km before)", coloured status bar OK / DUE SOON / OVERDUE; `info.next` = `svc(v)`, `info.plan`); repairs and expenses become C. Vehicle page adds "Km left · reminder from N km" (`nextLeft`). No rules change. sw.js cache v84.
- 8.9.69 (owner: "this vehicle was serviced today but Jeganthan's phone still shows it overdue"): staff read only their own `vmaint` records, so a service the office recorded never reached their phones (vehicle page "Last service: Not recorded", slider "862 KM OVER"). Office apps now copy the newest "Service / oil change" record onto the vehicle (`syncSvc()` in vehicles.js, 1.5 s after vehicles / vmaint load: `lastServiceKm`, `lastServiceDate`, `lastServiceSync`; once per vehicle + date + km), and `lastService(v)` takes the newer of the records (`histService`) and those fields – so every phone, slider and reminder sees the service. Runs on any supervisor+ phone that opens the app. Tested on the emulator: service record 14 Dec at 1,862 km → staff page "Last service 1,862 km · Dec 14, 2026", next 6,862 km, no overdue slide. No rules change. sw.js cache v83.
- 8.9.68 (owner: "give the barcode reader to everyone"): EZ Scan is for **every active person** – the top-bar scan button and the More tile "EZ Scan – barcode reader" no longer need `hasWh()`. Reads barcodes on every phone / PC: where the browser has no `BarcodeDetector` with 1D formats (iPhone, PC Chrome / Edge, Firefox) `vendor/zxing.min.js` (@zxing/library 0.21.3, Apache-2.0, `vendor/zxing-LICENSE.txt`, loaded only when the scanner opens, also in sw.js precache) reads Code 128 / 39 / 93, EAN-13 / 8, UPC-A / E, ITF, Codabar, QR and Data Matrix (`loadZx`, `jsqrReader` → ZXing then jsQR, frames up to 1280 px); "Photo of a code" uses the same reader. A code that is not an app code – or a plain barcode / Pallet ID scanned by someone outside the warehouse (`code.raw`, `handle`) – shows a result card (`foreign()`, `.sc-res`: "Barcode number" / "Link" / "Scanned code", big monospace value, Copy, Share, Open link, Scan again). Warehouse people keep pallets / locations / Goods OUT as before; vehicle stickers work for everyone. Tested in Chromium without BarcodeDetector: Code 128 SH-GR-W-02-003, EAN 6281007012348, Code 39 read from photos; staff see the card, the owner opens the location page. No rules change. sw.js cache v82.
- 8.9.67 (owner: "all Excel downloads like the OT sheet – well organised, eye catchy"): `EZBackup.xlsx` styles every plain sheet by itself (`autoStyle` in backup.js; sheets with `cols` or `plain` keep their own look): red title band "EZ STORAGE · SHEET", dark red line "N lines · made date · EZ-STORAGES" (`s.sub` / `s.title` optional), dark red wrapped header, zebra rows with thin borders, status words coloured (green done / approved / returned / in, amber waiting / pending, red out / rejected / expired), first column bold, number formats per column (#,##0.000 / #,##0; ids / phones / years plain), "Total" rows red, cell indent, frozen header, filter, auto column widths, landscape, footer. Covers stock, warehouse, trips, staff master, Hours & OT, schedule, maintenance, generator, vehicles, backup. No rules change. sw.js cache v81.
- 8.9.66 (owner: "no need to type end mileage – when another driver or the same driver takes the vehicle again he scans and types the starting mileage"): **Return vehicle = one tap** (note optional, no km box). The next take (any driver) fills the last returned trip's `endKm` / `km` from its starting km (`lastBack(vid)` query, `endAt`, `endBy`, `endByUid`); until then the trip shows "km when taken next" (Excel "next start"); a handover still closes the open trip with the new start km; office "Close" trip km is optional. Rules (publish!): vtrips return without `endKm`; any active person may set `endKm` / `km` / `endAt` / `endBy` / `endByUid` once on a returned trip without km (≥ its start). Tested on the emulator: Indika takes 120,450 → returns (no km) → Kumar takes at 120,530 → Indika's trip 80 km; changing a filled km refused. sw.js cache v80.
- 8.9.65 (owner: "QR not fit A4 – give small 70 × 40 mm"): vehicle QR stickers are now **70 × 40 mm** (`stickerPdf(list, kind)` in vtrips.js): QR 35 mm on the left, red "COMPANY VEHICLE" band, big plate, name · type, "SCAN TO TAKE OR RETURN", company. Choices in the sheet: ⬇ A4 sheet (3 × 7 = 21 per page, grey cut lines), ⬇ PDF one sticker per page (70 × 40 mm pages for a label printer), ↗ Share, and the 🦓 Zebra box (kind "veh", new size "70x40" in `ZSIZES`, default for vehicles; styled layout: band company / VEHICLE, QR left, PLATE NO box, name). `EZScan.zebraBox` / `zebraWire` exported. No rules change. sw.js cache v79.
- 8.9.64 **Vehicle trips – scan a QR sticker to take / return a company vehicle** (owner: "every vehicle gets a barcode sticker; the driver scans it with his mobile, the app registers he took the van at this time with the starting mileage"): `web/vtrips.js` (More → "Vehicle trips", `#/vt`, `#/vt/v/<vehicleId>`, `#/vt/m/<yyyy-mm>`). QR sticker = app link `#/scan/v/<vehicleId>` (scan.js `parse` kind "v" → `#/vt/v/<id>`; a normal phone camera opens it too); office prints A4 stickers 4 per page (`stickerPdf`, "🏷️ QR stickers" on `#/vt` and the vehicle page). Scan page: animated hero (plate, name, mileage now = max(vehicle odometer, trips' km), status); free → "🚚 Take vehicle now" with starting km (pre-filled with the last km, refused below it, asks again for a jump over 1,500 km) + "Going to / job"; mine → "✅ Return vehicle" with end km (≥ start) + note; someone else's → "🤝 Take over" (closes their trip with my start km, `handover: true`, pings them); one vehicle at a time. GPS saved when found (`outLoc` / `inLoc`, 12 s max). `vtrips/{id}` {vehicleId, plate, vname, vtype, driverUid, driverName, status out | back, outAt, outDate, startKm, outLoc, outNote, inAt, inDate, endKm, km, inLoc, inNote, handover, closedBy/ByUid, from}; `vehicles.use` {tripId, uid, name, at, km} while out; the vehicle odometer moves up with each scan. Home banner: "🚚 <plate> is with you · since · start km → Return", or "Taking a company vehicle? Scan" (people with fuel allowance / an assigned vehicle / earlier trips). Office `#/vt`: KPIs out now / in the yard / trips / km this month, tabs Out now (running time, "Close" a forgotten trip with the km), All vehicles (cards green yard / red out), Trips (month chips, vehicle filter, ⬇ Excel), Report (by vehicle and by driver: trips, km, time out, bars); dashboard action "vehicles out 14+ hours"; Live map status "🚚 plate ·"; Vehicles list "🚚 Out · name". Rules (publish!): vehicles update by any active person only `use` (themselves / null for their own) + odometer upwards; vtrips read active, create own status out, update office or close an open trip (own, or `handover`), delete admin. Tested on the emulator: take 120,450 → handover at 120,500 (50 km) → return 120,562 (62 km), odometer 120,562, use cleared; setting another person's `use` refused; stickers PDF; plate on the Live map. sw.js cache v78.
- 8.9.63 (owner: "add attendance with OT directly for whoever missed – straight to final approval and payment"): the CEO, HR and the owner (`canDirect()` = `isHR()`) get a green tick "⚡ Final approve now – goes straight to payment" (ticked by default) on "⏱ + Add missing OT" (`otAddSheet`) and "+ Add attendance" (`entrySheet`, shown when the day gives overtime). Ticked = the OT doc is saved `status: "approved"`, `direct: true`, with checked / CEO / approved minutes and names all theirs (`directFields`), `manual: true` so `syncOtDay` leaves it; it counts in the OT sheet amount and the Hours & OT report at once; pings the person and the owners / `_admin` (`directPing`). Chip "OT 3h ⚡ final approved". Supervisors / managers see no tick (normal steps). Rules (publish!): office `ot` create only pending / checked / rejected, or approved with `direct` by `isHR()`; update to approved with `direct` by `isHR()` from any step except approved. Tested on the emulator: owner OT 3 h → approved 4.500 KD; Friday attendance 08:00–14:00 → 6 h approved; supervisor: no tick, forced direct write permission-denied. sw.js cache v77.
- 8.9.62 (owner: the 8.9.61 box said "Lal Chand has the role staff" – People showed him as Driver / Staff): his `users.role` was the old value "staff" (not a real role; rules `otPerson()` needs driver / supervisor), and People's select showed the first option, so picking Driver / Staff again changed nothing. `badRole(u)` / `roleFix()` (app.js, run from `dropMgmt`): the owner's app (`canPeople()`) sets any role outside driver / supervisor / manager / admin to "driver" once per session; the OT by-hand save also fixes it first when the owner saves. Tested on the emulator: role "staff" → saved as driver, OT saved. No rules change. sw.js cache v76.
- 8.9.61 (owner's PC screenshot: "Save overtime" for Lal Chand, Friday 11 Dec → "You don't have permission to do that"): the rules allow office to add OT by hand (tested again on the emulator: new day, existing pending day, Regular shift – all saved), so the refusal comes from the live data / live rules. `otWhy(u, d, err)` (app.js) now explains a refused save in a sheet: you are not supervisor+ / turned off; the person has no account record; the person's role on the server is not driver / supervisor (rules `otPerson()`); the saved day belongs to someone else; otherwise "the Firebase rules on the server are out of date – publish the latest rules"; plus a details line (role on server, saved status, your role). No rules change. sw.js cache v75.
- 8.9.60 (owner: "some people can't clock in at Mina Abdulla – whatever they tap, allow it as long as they are within range; location must stay on"): clock-in / switch stay by hand (tap the warehouse, nothing auto-selected), location still required. `whRange` now allows at least 300 m (even if a warehouse's distance is set lower) plus the phone's accuracy up to 300 m (was 150). `rangeCheck(whId, loc)`: when the first reading is out of range it takes one fresh high-accuracy GPS reading (up to 15 s) and uses whichever is in range / closer; still refused → urgent-free ping to `_managers` once a day per person + warehouse ("📍 Name couldn't clock in at Mina Abdulla – 667 m from the saved location (GPS ±m)… set the warehouse location again"), and the sheet says "Really at …? Step outside / near a door and tap Try again – the office has been told". Company settings: "Use my location here" waits for an accurate GPS fix (refuses worse than ±150 m – a rough network fix made wrong pins), and "🗺️ Check on map" shows each saved pin. Tested on the emulator: 667 m refused + ping; 500 m with ±250 m allowed. No rules change. sw.js cache v74.
- 8.9.59 (owner: "OT amount added only once the CEO approved" + "Excel more professional, well designed"): OT sheet rows carry `paid` = status `ceo` or `approved`; only those get an OT Amount (others show — / "KD after CEO approval"), the KD total counts only them (hero "KD · CEO approved · N waiting"). Excel = styled sheet: red title band, info boxes (location, department, month, rate | total hours, lines, amount CEO approved, waiting), dark red header, zebra rows, Friday rows orange, coloured status (Waiting check / Waiting CEO / CEO approved / Final approved / Rejected / Not sent), red total row, notes, landscape fit to width. backup.js `xlsx()` now takes styled cells `{v, st:{b, i, sz, color, bg, h, wrap, fmt, border}}` and sheet options `cols`, `merges`, `heights`, `freeze`, `grid`, `landscape` (`styleBook()`; plain sheets unchanged). No rules change. sw.js cache v73.
- 8.9.58 (owner, dark-mode screenshot: "OT sheet not stylish – make it nice"; the white `.ots-head` boxes had pale text in dark mode): Time → 📋 OT sheet = red gradient hero ("OT SHEET · Dec-26", month, 📍 location, 🏢 department; glass boxes OT hours / lines and a white KD box "KD · 1.5 / h" for CEO / HR / owner); phones (< 760 px) get one card per line (`.ots-c`: date + status, NAME + big red hours, "🕘 7:00 PM → 1:00 AM" pill + green KD, work details with a side bar, ✏️ Edit; Friday / holiday cards orange) and a TOTAL card; PC keeps the table (`.ots-tw`) with a dark red header, striped rows and a soft red total row. All colours from the theme variables, so light and dark both work. No rules change. sw.js cache v72.
- 8.9.57 (owner: "a bit of change – easy to read"): claim PDF vehicle band taller (9 mm) with bigger text – "VEHICLE 1 OF 4" 8.5 pt red, plate + name 11 pt bold black, "Company vehicle · Diesel" 9.5 pt dark grey, red "N bills"; subtotal row 8 mm, "Subtotal" + "120,000 – 120,450 km | 450 km run | 10.0 km/L" 9.5 pt dark, litres and red KD 10 pt bold. No rules change. sw.js cache v71.
- 8.9.56 (owner: "now it looks flat – our red theme, but a professional blend"): claim PDF vehicle band = soft red tint (`tint(RED, 0.09)`, border `tint(RED, 0.35)`) with a solid red accent on the left, red "VEHICLE 1 / 4", bold plate, the vehicle name in red, grey "Company vehicle · Diesel", red "N bills"; subtotal row light grey, "Subtotal" bold, odometer / km / km/L grey, litres bold, KD bold red (`vehBar` / `vehSub` in pdf.js). Replaces 8.9.55's grey. No rules change. sw.js cache v70.
- 8.9.55 (owner: "too much colour – make it nice and professional", fuel claim PDF with 4 vehicles): the red "VEHICLE 1 OF 4" bars are now a light grey band with a thin dark accent on the left – small grey "VEHICLE 1 / 4", bold plate + name, grey "Company vehicle · Diesel", "N bills" (`vehBar` in pdf.js); subtotal rows are white with grey text and bold litres / KD (`vehSub`). Only the title stays red. No rules change. sw.js cache v69.
- **APK 10.3** (versionCode 115, versionName 10.3, 2026-12-14): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.65 (vehicle trips + 70 × 40 mm QR stickers, direct final-approved OT). Online version 10.3-18415fcd. Rules sent again (8.9.63 ot direct, 8.9.64 vehicles `use` + vtrips); server zip rebuilt. No native change. Next APK: 10.4 / versionCode 116.
- **APK 10.2** (versionCode 114, versionName 10.2, 2026-12-13): built with the owner's key (same certificate SHA-256 e900a055…), carries web 8.9.54 (OT sheet, vehicles by name / owner, fuel claims by vehicle). Online version 10.2-73e75aef. Rules unchanged since 8.9.44 (sent again with it). No native change. Next APK: 10.3 / versionCode 115.
- 8.9.54 (owner sent his Excel OT sheet: "time entries in this format from the sign records, and an option to add anyone missed"): Time → **📋 OT sheet** tab (`otSheet` / `otSheetData` / `otSpan` / `otSheetXls` in app.js): month chips (last 3), staff select, All overtime / ✅ Approved only; header cards Location ("ALL - N WAREHOUSE" when every warehouse appears, else the names), Department, Month ("Dec-26"), OT Hourly Rate (KWD), total hours, total KD; table Date (1-Dec-26), Employee Name (upper case), Work Details (customer - details from the supervisor's check), From / To (OT start = the shift's Overtime-from time or the first clock-in on Friday / holidays, to = last clock-out; or the typed `ot.fromT` / `toT`), Total Hours, OT Rate / OT Amount (CEO / HR / owner, fixed-rate rule), Status, Edit; TOTAL row. ⬇ Excel / ↗ Share in the same layout. "⏱ + Add missing OT" (office) now has OT from / OT to (after midnight fine, fills hours) saved as `ot.fromT` / `toT`. No rules change. sw.js cache v68.
- 8.9.53 (owner: "My car has to show that person's name – registered under that person"): own-car groups carry `who` = the person's name (`ownerNameOf(uid, b)` in app.js, saved in `claims.byVeh`); `vehLabel` "Own vehicle 1527074 · Toyota Corolla (Indika)", cards "Own vehicle of Indika", claim PDF bar / photo captions; the own plate falls back to `users.myCar.plate`. My car service page: "Registered to <name> (own car)" and a read-only "Registered to (car owner)" box; saving stores `myCar.owner` / `ownerUid`. No rules change. sw.js cache v67.
- 8.9.52 (owner: "not only vehicle number, the vehicle name also has to show"): company vehicle = its make / model (else type), own car = the person's My car model (`vehNameOf(key, uid)` in app.js); groups carry `name` (saved in `claims.byVeh`), `vehLabel` = "15-27074 · Isuzu NPR"; vehicle cards show the name under the number (`.vg-name`), bill rows "🚚 plate · name", claim PDF vehicle bars "15-27074 ISUZU NPR", photo captions, bills CSV Vehicle column. No rules change. sw.js cache v66.
- 8.9.51 (owner: "track each vehicle with all the bills drivers add on it"): a **company vehicle's km run from its previous fill by ANY driver** (was per driver +
  vehicle, so two drivers sharing a lorry counted the same km twice). `billsWithMileage` keys company vehicles by `vehicleId` alone; office uses `vehPrevMap()`
  (every driver's bills, cached on `st.allBills`); new bills save the vehicle's last reading at save time – `prevOdo`, `prevBy`, `prevDate` (from `EZVeh.odometer`,
  i.e. the vehicle doc bumped by every bill) – because staff read only their own bills. Bill rows say "+500 km (since Kumar's fill)" (`prevByOther`); vehicle page
  `fuelSection` uses `prevOdo` too. Own cars stay per person. Tested: Indika 246,300 → Kumar 246,800 → Indika 247,300 = 500 + 500 km, vehicle month 2,249 km. No rules change. sw.js cache v65.
- 8.9.50 (owner: "Indika drove several vehicles – each one separate on the form, in the system and down the chain"): fuel claims and reports split
  **by vehicle** (key = bill `vehicleId`, "" = the person's own car, plate from `users.vehicle`). app.js `vehGroupsOf(list, ownPlate, dist)` → one group per
  vehicle {key, own, plate, label, fuelType, rows, ids, count, litres, amount, km (only that vehicle's odometer), kmpl, startOdo, endOdo, from, to};
  `claimVeh(c)` (saved `claims.byVeh` wins, else worked out from the receipts + the driver's bill history), `vehMileage` (km = each vehicle's km added up, no
  odometer range across vehicles), `vehCards` / `vehSummary` (animated cards, red company / blue own). New claims save `byVeh`, `ownVehicle` and `vehicle` =
  every plate ("Own vehicle 1527074, 15-27074, …"); `mileageOf` / `claimMileage` use the groups when a list mixes vehicles. Claim PDF (2+ vehicles,
  `multiVehicle` in pdf.js): A "Vehicles (4)", B receipts grouped under a red "VEHICLE 1 OF 4: plate · company / own · fuel" bar with a subtotal row (odometer
  from – to, km, km/L, litres, KD), C summary + per-vehicle table with total, D / E (`signOff`, moved to page 2 when needed), photos in the same order with the
  plate. One-vehicle claims keep the old layout. Claim page "By vehicle", receipts grouped; Create claim page by vehicle; monthly report page + PDF per-vehicle
  table; office driver rows "last odometer · plate", "N vehicles"; bills CSV Vehicle = the bill's own plate + Company / own; claims CSV Vehicles + By vehicle.
  No rules change. sw.js cache v64.
- **APK 10.1** (versionCode 113, versionName 10.1; owner: "APK version we go from 10.1"): built with the owner's key (same certificate SHA-256 e900a055…),
  carries web 8.9.49 (location lock, clock out needs location). Online versions are now "10.1-…" (make-update.py takes versionName); older APKs still take
  them (WebUpdate compares the version text only). No native change since 8.9.27. Next APK: 10.2 / versionCode 114.
- 8.9.49 (owner: "our app can't allow sign in while location is off" + "block clock in / out while location is off"): the 8.9.48 red lock now covers
  **the whole app for everyone who clocks in, from the moment they sign in** (clocked in or not; `locLockState()` no longer needs an open clock-in; the main owner,
  the CEO without clockOn and pending accounts are never locked). Android: `EZAndroid.locState()` (off / no-permission); web: `navigator.permissions` state
  (`st.webPerm` denied / prompt) + `webLocProbe()` (getCurrentPosition every 60 s and when the app comes back: error 1 = blocked, 2 = phone location off,
  `st.webLocOff`). Lock buttons: 📍 Allow location (`loc-check` → `getLocation()`, which makes Android / the browser ask; marks the Play location notice seen),
  ⚙️ Open location settings (Android), ↻ Check again, Sign out. **Clock out needs a location** too (refused "📍 Location is OFF – turn it on to clock out",
  red hint in the sheet); clock in / switch already needed it (8.9.46). Office corrections by hand (Edit) are unchanged. No rules change. sw.js cache v63.
- 8.9.48 (owner: "after they come to work and clock in they can't switch off their location; location off before clock in = not allowed"): no app can block the
  phone's own location switch (only a company-managed / device-owner phone can), so while a person is clocked in and the location is off or blocked for the
  app, the whole app is locked behind a red full-screen "📍 Turn your location ON" (`locLock()` / `locLockState()` in app.js, `#loc-lock`, z-index 45 so the
  Clock out sheet still opens): ⚙️ Open location settings (Android), ↻ Check again, "Finished work? Clock out". Checked after every render, every 10 s,
  and on web through `navigator.permissions` (geolocation change → unlocks by itself). The office is still told (locOff, 8.5). Clock in without a location
  was already refused (8.9.46). No rules change. sw.js cache v62.
- 8.9.47 (owner, after trying it: "auto change not accurate sometimes – don't switch automatically, keep clock-in / switch by hand; within-range
  clock-in stays"): the 8.9.46 automatic warehouse switch (`autoSwitchWatch` / `autoSwitch`, route watch) is REMOVED; staff switch by hand as before.
  The range check (`whRange`, `outOfRange`, no clock-in without a location) stays for clock-in and Switch warehouse. Old auto-switched entries still show
  "🔄 switched by itself". No rules change. sw.js cache v61.
- 8.9.46 (owner: "clock in only at the added warehouse location; out of range only LIVE; no random location; forgot to switch → after 15 min it
  switches itself"): `whRange(whId, loc)` (app.js) = inside the warehouse's radius + the phone's accuracy (max 150 m); clock in (`attIn`) and Switch warehouse
  (`attSwitch` / `switchTo`) at a warehouse need it – otherwise sheet "📍 You are not at Ardiya – 5.9 km (allowed 300 m)", "your location shows you at
  Shuaiba" button, ↻ Try again, LIVE (`outOfRange`). No location = no clock-in (LIVE too). A warehouse without GPS saved in Company settings can't be
  checked (allowed). `getLocation` takes fresh fixes (maximumAge 5 s GPS / 60 s network). **Auto switch** (`autoSwitchWatch` from `syncTracking`,
  `autoSwitch`): the person's own app watches `route/{uid}_{today}` (Android service points, also from while the app was closed, and web points); the
  first place (another warehouse, or outside every warehouse = LIVE when all warehouses have GPS; points with accuracy > 300 m ignored) where they
  stayed 15 min (`AUTO_MIN`) switches the open clock-in, dated when they got there (`S.switchWarehouse(…, at)`; rules allow 12 h back), `inLoc.auto`
  → "🔄 switched by itself" tag, not "Sent late". Runs when the app is open / next opened. No rules change. sw.js cache v60.
- 8.9.45 (owner: "staff display must show their own OT only, not others"): checked – staff load only their own `attendance` / `ot` (queries by
  ownerUid; rules read `mine() || isOffice()`), the office Time / Hours / OT pages are office-only. Staff Home "This month" now shows Regular hours (not total
  worked) + "My overtime approved / waiting". Tested as staff: no other person on Home, My time, Time entries, Hours, OT. sw.js cache v59.
- 8.9.44 (owner: "manual add only by supervisors and above, not staff themselves"): `otAddSheet` / `entrySheet` refuse anyone but office
  (`isOffice()`) and never list yourself. Rules (publish!): a person's own `ot` create / update may not carry `manual`, `manualBy…` fields and can't change a
  day the office added by hand (`resource.data.manual`); attendance by hand was already office-only for others (`source: "supervisor"`). Tested on the
  emulator: staff own manual OT 403, change the office's manual day 403, own attendance by hand 403, normal own OT 200. sw.js cache v58.
- 8.9.43 (owner: "overtime not mixed with the regular hours – show OT separately; add OT and attendance by hand when someone forgot or the phone was
  repaired; whoever works on Friday comes under OT automatically; easy format, accurate calculation, OT amount"): Time → **Time entries** is now one row per
  person per day, grouped by date (`teDays`, `timeEntries` in app.js): the clock-ins (Edit each), **Regular** box (blue) and **Overtime** box (orange, KD under
  it for the CEO / HR / owner) side by side, OT status, "Set OT by hand"; Friday / holiday dates and rows in orange "all hours are overtime". Top boxes:
  Regular hours, Overtime (Friday / holiday part), OT approved (+ waiting), OT amount (all OT × 1.500 KD / h, approved part). `dayCalc` returns `regular`
  (= worked − the time that counts for OT, before rounding) and `otRaw`. **⏱ + Add overtime** (`otAddSheet`, office, never yourself): staff, date, hours +
  minutes, reason chips (forgot / phone repaired / no signal / outside the app / correction), customer, details → `ot/{uid_date}` pending with `manual: true`,
  `manualBy/ByUid/At/Note` (shows "✍ Added by hand" everywhere; `syncOtDay` never overwrites a manual day; replaces only a pending / rejected day); ping
  `_office`. "+ Add attendance" (was "+ Add entry") has reason chips and a live preview of regular / OT / KD. **Friday OT for everyone**: `otDay(u, date)` =
  clocks, not manager / admin (`noOtRole`), and a Regular (no-OT) shift gets OT on Friday / holidays (`regShift`); `dropMgmt` keeps Regular-shift OT.
  `otSweep()` (office phones, 8 s after data loads): makes the missing pending OT day for closed clock-ins from the last 31 days (not before 2026-12-01) –
  never changes an existing one. My time: "Regular hours" KPI and Regular / OT per day. Hours & OT report: "Regular h" column (summary, person page, Excel).
  CSV = one line per person per day with Regular / Overtime / status / KD. `S.saveOtDay(day, strict)`. No rules change. sw.js cache v57.
- 8.9.42 (owner: "maintenance not finished – they did the work and we watch if it works properly, or the team comes back tomorrow – need a pause option"):
  maintenance.js **⏸ Pause – continue later** (job page, while the team is on site / working; whoever may start / finish it, the reporter, or office): sheet with
  reasons `PAUSE` (👁 Observation – checking it works properly, 📅 Team comes back tomorrow, 🗓️ another day, 🔩 waiting for spare parts, 💰 waiting for
  approval / cost, ✏️ other – note required), team back date (default tomorrow, not in the past) + time, note → `mtjobs.paused` {at, by, byUid, reason, note, back,
  backTime}; ping like the other steps. **▶ Resume work** → status working, the pause moves to `pauses` [{from, to, reason, note, by, back}] and `pauseMs` adds up;
  finishing / cancelling a paused job closes its pause (`upd` → `unpause`). Job page amber banner "⏸ Paused – reason · since · team back tomorrow 09:00 · note",
  chip "⏸ Paused · back tomorrow 09:00" in lists; timeline + PDF list each pause / resume; "On site" time leaves paused time out. LIVE card: "N working · N paused",
  a paused job turns amber (gear stops, "⏸ Paused" step, dashed bar, glowing reason box, "Paused since 20:23 · worked 5h 28m"); the running time of working jobs
  leaves earlier pauses out (`data-pm`). No rules change. sw.js cache v56.
- 8.9.41 (owner: "I need this format pics report" – App settings "Photo for each item"): the Damage Report PDF's C. DAMAGED ITEMS table has a **Photo** column
  (42 mm, rows 40 mm, `buildDamageReport(m, rep, cfg, photos, itemPh)`): up to 3 photos of each damaged item (damage photos, then the line's own photos) beside it –
  1 = fitted big, 2–3 = big + small ones under, "No photo"; a 4th+ photo and the note's common photos follow on photo pages. Details row "Photos: N beside the items
  + N on the next pages". No rules change. sw.js cache v55.
- 8.9.40 (owner sent his paper "Damage Report – Ibiza": return damaged items to the customer, ready-made damage remarks, photos, report from dispatch): warehouse.js –
  Warehouse page "⚠ Damage return" (`W.dmgNext` → `W.dmgMode` on a new Goods OUT; an edited note with `dmgReturn` keeps it): banner, every new line (typed, Pick from
  stock, scan) starts Damaged + "↩ Returned to the customer (damaged goods)" (`items[].dmgRet`, OUT only, also a tick on any OUT line); damaged qty empty = the line qty.
  Damage box "Quick remarks" chips (`DMG_NOTES`, `data-wa="dmg-pre"`, append to dmgNote, set What is wrong). Note `dmgReturn: true`; list "· ↩ returned to the customer";
  note page "📄 Damage report" (any note with damage) → sheet: report type, 1. summary (`dmgAuto`), observations (one per line, chips `OBS`), prepared by, received by
  (customer) → ⬇ / ↗ PDF; saved on the note `dmgRep` {type, summary, obs, by, rcv, at} when you may edit it. PDF `EZPdf.buildDamageReport(m, rep, cfg, photos)`
  in the standard EZ layout: logo, red DAMAGE REPORT / customer / note no., A. DETAILS, B. SUMMARY, C. DAMAGED ITEMS (No. / Description / Qty / Damage / Remarks,
  red header, rows grow with the text, total), D. OBSERVATIONS (bullets), E. SIGN-OFF (prepared by + signature, received by customer + signature on OUT), then
  PHOTO PROOF pages (damage photos captioned "Item N: … – 3 damaged", item photos, note photos). Goods note PDF says "DAMAGED - returned to customer". No rules change. sw.js cache v54.
- 8.9.39 (owner: "when work starts, the main display has to show maintenance on going, with details, professional animated"): maintenance.js registers a
  second module `{bannersHigh: true, banners: liveCard}` so the card sits right under the sliders on every Home / office dashboard (everyone). `liveCard()` lists
  jobs on site (`onSite`: status working, or team arrived while assigned / open), urgent first, up to 4 + "N more": dark red → orange flowing card (`.mtl`,
  light sweep), red "● LIVE" pill, count; each job = glass row with a spinning gear tile, title + URGENT tag, place · spot · kind, who (company / person) +
  reporter, step chips Arrived / Working / Finished / Checked (green when done), running bar, "▶ Started 12:13 · 1h 15m working" (`.mtl-run[data-since]`,
  refreshed every 30 s by one timer, no redraw); tap = the job. Reduced-motion turns animations off. No rules change. sw.js cache v53.
- 8.9.38 (owner: "Subair created a maintenance job – give him (the person who raised it) the job from here: when the maintenance team came, started, until
  finished; then Subair checks, after that I verify; signatures of Subair and the maintenance team, picture proof, report to share / download"): maintenance.js –
  the reporter (`isRep`, `canFollow`: not a check job, live, no cost waiting) gets **🚚 Maintenance team arrived** (`arrivedAt`, `arrivedBy`; an open job becomes
  assigned), **▶ Work started** (`startedAt`, `startedBy`), **✅ Work finished** (fixedSheet in reporter mode: what was done, at least 1 photo, the maintenance
  team's name + signature required → `vendorSig` / `vendorSigName`, label `teamName(j)` = company or "Maintenance team"; status done), then **👍 Yes, it is fixed**
  (canCheck: the reporter may always check, own signature) → closed → the owner verifies. Each step pings the owner, the assigner and the person in charge
  (`followPing`). Job page timeline card (`steps2`, `.mt-tl`: reported / arrived / started / finished / checked / verified + "On site 1h 20m"); job PDF has a
  TIMELINE section and "Checked and signed: <reporter>" + "<team>: <name>" signatures. The assigned person keeps their own buttons. No rules change
  (reporters could already update their jobs). sw.js cache v52.
- 8.9.37 (owner: "agent commission is confusing – simple: fixed a month or a week, or per CBM / per SQM of the month's holding; which month; start from a CBM
  I give"): commission.js simplified. Pay types `month` (fixed a month; old `fixed` = month), `week` (KD a week × days in the month ÷ 7), `cbm`, `sqm` (old `pct`
  still worked out, not offered). Always the **month-end holding** (today for this month; no daily average). Deal `startCbm` / `startSqm` / `startDate` ("as on"):
  holding = start + goods IN − goods OUT dated after it (`holdAt`; empty = the app's own stock); SQM from goods lines' L × W × qty (bucket sizes). One sheet
  "+ Add customer commission": 1 customer, 2 agent (pick or "＋ New agent…" typed), 3 how paid (4 chips), 4 starting CBM / SQM + date ("The app has now …"),
  5 paid from month, live red preview "December: holding 194 CBM · 140 SQM → 194.000 KD". Month rows: type pill, 📦 CBM / ⬛ SQM chips "held on 30 Nov",
  the sum ("194.000 CBM × 1.000 KD = 194.000 KD"), ✏️ Adjust (typed CBM or SQM + KD, reason), 📈 Monthly holding sheet (month, CBM, SQM, commission, last
  12 months from the start). Tab "Customers & agents". PDF / Excel with CBM + SQM columns. No rules change. sw.js cache v51.
  Tested: Umami start 150 CBM on 1 Oct + 44 CBM on 15 Nov at 1.000/CBM → Oct 150, Nov 194, Dec 194; per SQM 0.5 → 70.000; 35 KD a week → 155.000.
- 8.9.36 **Agent commission** (owner: "customers through agents – fixed amount or by the customer's CBM; worked out every month; adjust / change;
  records kept; very confidential – only people I allow, nobody else even sees it"): `web/commission.js` (More → "Agent commission", `#/comm`; only the
  **main owner** and the people he adds on the page's 🔒 Access tab – `commcfg/main` {uids, names}; nothing on People). Agents `commagents`, customer deals
  `commdeals` {agentId, customerId, rates [{from YYYY-MM, type fixed | cbm | pct, amount, rentType cbm | fixed, rent, basis avg | end, note}], to, history} –
  "Change commission" adds a rate from a month (older months keep the old one), "End" sets the last month. CBM = the customer's stock from the goods notes
  (all warehouses, `EZInv.stockCust` events): **daily average** over the month (default) or month-end. Months `commmonths/{ym}` {lines [{…, cbm, cbmSet, calc, adj,
  adjNote, total}], total, status open | confirmed, paid {agentId: {amount, method, note, at, by}}, history}: finished months are saved by the app by themselves
  (`autoRun`, last 24 months), open months follow the stock (`sync`), ✏️ Adjust (typed CBM and / or + / − KD with a reason), 💵 Mark paid per agent, ✅ Confirm
  locks the month (only the main owner reopens), PDF (`buildGenMonthly` with `title / sub / foot`), Excel month / all months, record of changes.
  Example tested: UMAMI 150 CBM from 1 Oct + 44 CBM on 15 Nov at 1.000 KD / CBM → Oct 150.000, Nov 173.467, Dec 194.000 (1.200 from Dec → 232.800).
  Rules (publish!): `commOk()` = isMainOwner or uid in commcfg/main.uids; commcfg write main owner; delete main owner; confirmed months only the main owner.
  Tested on the emulator: staff 403 on every collection and on adding themselves; allowed person 200; allowed person can't change a confirmed month. sw.js cache v50.
- 8.9.35 (owner: OT approval row squeezed into a narrow column by the 3 buttons): `otRow` (app.js) is a card `.day-row.ot-row` – name + date left, "OT 2h 30m" + KD right
  on top; chips "⏱ Worked 12h 48m" / "🕘 shift"; customer + work details full width with a red left bar; "✔ Checked by …"; buttons along the bottom (equal width on
  phones, "See time entries" under them; right-aligned on PC). CSS `.ot-*`. No rules change.
- 8.9.34 (owner: "I'm talking about internal shelves / location moving" – clear, not too far down, easy to read): Move goods (transfer.js)
  – form lines: name + "Pallet · 2 here · 3.240 CBM" with the − 2 + All stepper on the same row (also on phones, smaller), one chip row (expiry,
  "📥 In 11 Dec", pallet ID buttons), "🏷️ + New Pallet ID (optional)" is a small link that opens the box (`npopen`, `.mvx-np.open`); shelf header
  in one row. Move page `#/mv/t/<id>`: the wide table is now item cards (name · package, qty · CBM, green "MA-GR1-S-9 → SH-GR-W-02-003" route chip,
  expiry / pallet / new pallet chips) – no sideways scrolling. CSS `.mvx-chipsrow`, `.mvx-ilist`, `.mvx-it*`, `.mvx-rt2`. No rules change.
- 8.9.33 (owner: "make the move details clear without going too far down, easy to read"): customer page "📦 Goods in store now" item rows
  (`custStock` in warehouse.js) = line 1 name · package + CBM on the right, line 2 small chips (expiry, "📥 In 11 Dec · today", 🏷️ pallet IDs),
  line 3 one move line "⇄ MA-GR1-S-9 → here · 11 Dec MV-2026-0003" (short dates without the year this year); the shelf CBM shows only when a shelf
  has 2+ items ("2 items · 6.480 CBM"). CSS `.cs-l1`, `.cs-chips`, `.cs-c`, `.cs-mv`. About half the height. No rules change.
- 8.9.32 (owner: "web page full screen display, good resolution, always keep" + "clean and neat, like a global web page"): PC only –
  pages use the whole width beside the menu (`main` max-width none ≥ 900 px, 28 px sides; 16.5 px text ≥ 1600 px; antialiased text); pages with a
  form (`main:has(form.stack)`) stay a centred 1180 px column; ⛶ **Full screen** button in the top bar (`fsOk()` = PC browser, not the Android app;
  `fsToggle()`, choice in localStorage `ezstaff-fs`; a browser only allows full screen after a click, so with it on the first click on the page
  re-enters it – one-time click listener); Item list search box styled (`.wh-isearch`). Phones unchanged. No rules change.
- 8.9.31 (owner, PC: "why can't I move with the arrow keys and see the details?"): wide tables (`markWideTables()` in app.js) on a PC (hover + fine
  pointer) get ‹ › buttons in the hint ("Click the table, then use the ← → keys (or Shift + mouse wheel)…"), `tabindex=0` + keydown on the table
  only (← → 80 px, Shift ×4, Home / End), focus on click; thicker grab-able scrollbar; on screens ≥ 1200 px a page with a wide table grows to 1600 px
  (`main:has(.table-wrap.wt)`); Item list names wrap. Phones unchanged ("Swipe"). No rules change.
- 8.9.30 (owner: "within 30 days of expiry show higher, in red"): inventory.js `bannersHigh: true` → app.js `banners()` puts it right after the
  `bannersFirst` sliders; card `.exp-alert.red` (pulsing `.exp-pulse`), chips ≤ 30 days red (`.exp-soon`), expired solid red (`.exp-bad`).

## Own domain (live 2026-12-02)

- **LIVE:** https://app.ez-storages.com (Firebase Hosting, SSL OK). `config.js` `updateUrl` = https://app.ez-storages.com/ (new APKs and online
  updates check there); `web/index.html` forwards any `*.github.io` visit to it (GitHub Pages still serves the files so older APKs keep updating;
  Play privacy URL https://app.ez-storages.com/privacy.html. History below.


- Owner's domain **ez-storages.com**; app address will be **https://app.ez-storages.com** (GitHub Pages custom domain). Root `index.html`
  forwards any `*.ez-storages.com` visit to `/fuel-app/web/`. Order: 1) DNS CNAME `app` → `arunratnam.github.io` at the registrar,
  2) once it resolves, GitHub repo Settings → Pages → Custom domain `app.ez-storages.com` (writes `CNAME`; github.io links then redirect),
  Enforce HTTPS, 3) then config.js `updateUrl`, privacy link, Firebase Auth authorized domains and the Maps key referrer get the new address.
- Owner chose **Firebase Hosting** (no GitHub / no name in DNS): Firebase Hosting custom domain `app.ez-storages.com` → Namecheap CNAME
  `app` → `ezfuel-20933.web.app`. `.github/workflows/firebase-hosting.yml` publishes `fuel-app/web` on every push to the release branch
  (copies it to `fuel-app/firebase/public`, `FirebaseExtended/action-hosting-deploy@v0`, channel live, project ezfuel-20933); it does nothing
  until the repo secret `FIREBASE_SERVICE_ACCOUNT` (service account JSON from Firebase → Project settings → Service accounts) is added.
  The GitHub Pages custom-domain plan above is dropped (no CNAME file). After go-live: config.js `updateUrl` → https://app.ez-storages.com/,
  Firebase Auth authorized domain + Maps key referrer `app.ez-storages.com/*`.
