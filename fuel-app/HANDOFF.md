# EZ-STORAGES – handoff for a new chat (updated 2026-12-16, online 8.9.111 (update.json 10.4-66426d25, APK 10.4) / APK 10.3 versionCode 115)

Read this first in a new chat, then the matching section of `CLAUDE.md` (the full feature guide) before changing a feature.

## 1. Branch and where the app runs

- Repository `arunratnam/Al-Shalfa`. **Release branch: `claude/always-on-display-task-ha76x0`** (the repository's default branch `main` is old).
  Work on the release branch and push to it – the owner allows this, and every push publishes the app:
  `git fetch origin claude/always-on-display-task-ha76x0 && git checkout -B claude/always-on-display-task-ha76x0 FETCH_HEAD`
- Every push runs the GitHub Actions workflow "Publish app to Firebase Hosting" → **https://app.ez-storages.com** (and GitHub Pages, for old APKs).
- iPhone / PC load the newest version by themselves. Android phones take online updates of `fuel-app/web` (no new APK) once the
  owner releases them (Profile → "✅ Release <version> to everyone", or "⚡ Everyone at once").
- Firebase project `ezfuel-20933` (Auth + Firestore, Blaze plan, Cloud Functions in `fuel-app/firebase/functions`).

## 2. Release flow for every web change

1. Edit files in `fuel-app/web/` (plain JS, no build step). Add Arabic for new texts in `web/i18n.js` (`AR` dictionary).
2. `python3 fuel-app/tools/make-update.py` – writes `web/update.json` (what Android phones download). New JS file? Also add it to
   `web/index.html`, `web/sw.js` FILES (and bump its CACHE name).
3. Commit (end the message with the attribution lines the session gives), `git push -u origin claude/always-on-display-task-ha76x0`.
4. Check the publish ran:
   `gh api "repos/arunratnam/Al-Shalfa/actions/runs?per_page=3" --jq '.workflow_runs[]|[.name,.head_sha[0:7],.status,.conclusion]|@tsv'`
   If "Publish app to Firebase Hosting" did not start for the new commit:
   `gh api -X POST repos/arunratnam/Al-Shalfa/actions/workflows/firebase-hosting.yml/dispatches -f ref=claude/always-on-display-task-ha76x0`
5. Tell the owner the new version (from update.json) and to tap Release in Profile.
6. The cloud container cannot open app.ez-storages.com / *.web.app (proxy 403): test locally (section 5).

## 3. Firestore rules and the server (owner publishes)

- `fuel-app/firebase/firestore.rules` reaches production only when the **owner** publishes it: Firebase console → Firestore Database → Rules
  → paste the whole file → Publish. Send him the file (copy it to the scratchpad and send it). A "permission-denied" right after a new
  feature almost always means the new rules are not published yet.
- Or from his PC: unzip `fuel-app/firebase/ez-storages-server.zip`, `cd ez-storages-server/functions && npm install && cd ..`,
  `firebase deploy --only functions,firestore:rules`. Rebuild the zip whenever rules or functions change
  (unzip, copy `firestore.rules` / `functions/*` into `ez-storages-server/`, zip again).
- New permission = an owner-only People tick: add the field to BOTH protected lists in `match /users/{uid}` (`changes().hasAny([...])`).

## 4. Android APK (only for native Java / manifest changes, or a phone that is stuck)

- Needs the owner's **`EZFuel-signing-key.keystore`** (alias `app`). It is NOT in the repository (public) – ask the owner to upload it
  in the chat; keep it in the scratchpad, never commit it. The default password in `build.sh` works for it.
- Tools: `apt-get install -y aapt apksigner zipalign dalvik-exchange` (if missing). Android jar: download
  `https://repo1.maven.org/maven2/org/robolectric/android-all/15-robolectric-12650502/android-all-15-robolectric-12650502.jar`.
- Bump `versionCode` in `fuel-app/android/AndroidManifest.xml` (now 115, versionName 10.3), then
  `cd fuel-app/android && ANDROID_ALL=<jar> KEYSTORE=<keystore> ./build.sh`.
- Check `apksigner verify --print-certs EZ-STORAGES.apk` → SHA-256 `e900a055038465f2af3bdb0522b1a4f9d1c77bb75a6f0dc9397e559c18ab9763`
  (same key = installs over the old app, nobody loses data). Commit the APK and send it to the owner (SendUserFile).

## 5. Testing locally (Firebase emulator + Playwright)

- `npm i firebase-tools` in the scratchpad (Java is installed). From `fuel-app/firebase`:
  `firebase emulators:start --only auth,firestore --project demo-ezfuel` (add `functions` for the callable functions).
- Copy `fuel-app/web` to the scratchpad and replace the `firebase: {...}` line of its `config.js` with
  `firebase: { apiKey: "demo-key", authDomain: "demo-ezfuel.firebaseapp.com", projectId: "demo-ezfuel", appId: "1:1:web:1" }, useEmulators: true,`
  then `python3 -m http.server 8766` there.
- Seed by REST: Auth emulator `accounts:signUp`, Firestore PATCH with header `Authorization: Bearer owner` (bypasses rules). Make the owner:
  a user with role `admin` + doc `owner/main` {uid, name}. Test users used so far: own@ez.test (owner), s1…s6@ez.test (staff), password secret123.
- Playwright + Chromium are preinstalled (`require('playwright')`); test at phone size 412 × 860.
- After changing calculations run `fuel-app/tests/accuracy.js`.

## 6. Waiting on the owner (2026-12-08)

### Where we stopped (2026-12-16, latest) – START HERE
- **WhatsApp LIVE (2026-12-16):** company number **+965 6030 8464** on the Cloud API (moved out of the WhatsApp Business app – it can no longer be
  used in the phone app; chat only in EZ app → WhatsApp). Phone number ID 1417580028115820, WABA 1822179485751506, Meta app published, webhook verified +
  field **messages** subscribed, **permanent System User token** "EZ APP" (assets: app + WhatsApp accounts, full access) saved in the app. Tested: customer
  "Hi" arrives, reply from the app arrives. Server deployed by IT with `EZ-server-update.bat` (runtime nodejs22). Payment card added to the WABA
  (Mastercard ···9668, **expires 02/2027** – remind them to renew). Template **ez_document** (Utility, Document header, English `en`) submitted, was
  "In review". The Meta business account is the IT person's personal Facebook – he wants to keep it that way (advised 2-factor login).
- **To do (IT person):** enter ez_document / en on the Connection page when Active, test "Send by WhatsApp (EZ)" on a goods note, tick customers'
  "send automatically". Later maybe change to another company number (change Phone number ID only; one number at a time).
- **PLANNED – AI auto-replies on WhatsApp (IT person agreed, "soon we start"):** Claude answers customer WhatsApp messages from `waHook`
  (English + Arabic): company info / services / hours, the customer's own stock and last notes (existing STOCK / LAST data), new inquiries → Inquiries &
  jobs, hand-over to staff when unsure or asked (alert the office). Needs: Anthropic API key (stored like the WA token, server-only), the company's
  services / hours / price rules (asked for – not received yet), a monthly spending limit, server update. Cost quoted: Sonnet 5.5 ≈ $8–10 per 1,000
  replies (recommended start), Opus 5.5 ≈ $15–20, Haiku 5.5 ≈ $1; Meta service replies within 24 h are free.

### Where we stopped (2026-12-15)
- Online **8.9.91** (update.json 10.3-7ea9c9c7), APK 10.3 (versionCode 115; next APK 10.4 / 116). Release branch `claude/always-on-display-task-ha76x0`.
- Just built: **💬 WhatsApp** (8.9.91, Meta WhatsApp Cloud API, no respond.io) – `functions/whatsapp.js` (`waHook` webhook + `whatsapp` callable) and
  `web/whatsapp.js` (#/wa chats, #/wa/c/<number>, #/wa/new, #/wa/set connection, #/wa/access) + goods note "💬 Send by WhatsApp (EZ)". Tested only with a
  pretend Meta server on the emulator – **not yet with the real Meta account**.
- **Waiting on the owner (WhatsApp):** 1) `firebase deploy --only functions,firestore:rules` from the new `firebase/ez-storages-server.zip` (also publishes
  every rule still waiting: rent 8.9.80, stamp 8.9.79, wa 8.9.91); 2) App → More → WhatsApp → ⚙️ Connection: paste Phone number ID, WABA ID, access token
  (never in chat); 3) Meta → WhatsApp → Configuration → Webhook: Callback URL `https://us-central1-ezfuel-20933.cloudfunctions.net/waHook` + the verify token
  from the app, subscribe field **messages**; then "📲 Send Hello World" to his own number (must be on Meta's test recipient list) and reply "Hi".
- **Next WhatsApp steps once it works:** permanent token (Meta Business → System user → token with whatsapp_business_messaging + management), an approved
  template `goods_note` (Document header, body {{1}} customer {{2}} note no {{3}} date) → App settings box "Goods note template", then move the real company
  number (coexistence with the WhatsApp Business app, if Meta offers it in Kuwait – otherwise the number leaves the phone app). Ideas offered: auto-send on
  note save, menu buttons (stock / my goods) for customers.
- **Rent (8.9.80–8.9.90):** the owner's app adds "Mahboula flat 22" by itself once the rules are published; he then types the Haris name via Edit.
  Personal contract data (names, Civil ID, PACI) never goes into the code – the repo is public.
- Still unanswered: 8.9.82 – count fuel claims in Expenses by paid date (current) or bill date?

### Where we stopped (2026-12-12)
- Latest web: **8.9.111** (company stamp on every PDF); before: **8.9.108** (professional maintenance job report PDF); before: **8.9.107** (Arabic also says "EZ Management"); before: **8.9.106** (the app says "EZ Management" instead of "owner" everywhere); before: **8.9.105** (petty cash says "EZ Management" instead of "the owner"); before: **8.9.104** (per-fund approver – Ardiya Safdar, others the owner; Expenses "Paid from petty cash"); before: **8.9.103** (petty cash per warehouse under Expenses – bills with photos, claim → manager verifies → admin / owner pay → holder signs; RULES in the server zip: pcfunds / pcbills / pcclaims / pcphotos; capacity: more shipments by date on a customer start CBM; 8.9.97 Stock count button + Customer start CBM on the Stock page, no own tile; 8.9.96 Stock count – shelf by shelf / by customer, owner approves differences; RULES in the server zip: stockcounts / countlines / stockadj; 8.9.93 WhatsApp Cloud API: chats, auto-reply, goods notes to customers – needs functions deploy + rules + Meta setup; 8.9.90 rent: flat added by itself, payment receipt PDFs with proof; 8.9.89 rent: New accommodation filled with default details; 8.9.88 rent: short form + private fill link, basic payment – date, mode, paid to + mobile; 8.9.87 rent contract details from the Word file + receipt no.; 8.9.84 rent paid to the Haris; 8.9.83 audit-style Expenses report; 8.9.82 rent inside Expenses, fuel + rent in the Expenses report; 8.9.81 rent extra payments; 8.9.80 Accommodation rent page – owners + allowed people; RULES to publish: rentcfg / rentplaces / rentpays / rentphotos; earlier settings/stamp rules too)
- Built 2026-12-11/12 (details in section 8 and CLAUDE.md 8.9.30 – 8.9.36): red "expiring within 30 days" card higher on Home (8.9.30); PC: arrow keys /
  ‹ › on wide tables (8.9.31), full-width pages + ⛶ Full screen button (8.9.32); compact customer "Goods in store now" (8.9.33) and Move goods
  shelf → shelf screens (8.9.34); overtime approval rows as tidy cards (8.9.35); **🔒 Agent commission** (`web/commission.js`, 8.9.36) – main owner +
  people on its own Access tab (`commcfg/main.uids`; never on People), agents / customer deals (fixed KD, KD per CBM, % of rent; daily-average or
  month-end CBM from the goods notes), finished months saved by themselves, adjust with reason, mark paid, confirm (locks; only the main owner reopens),
  PDF / Excel, record of changes. 8.9.37 made it simple (see 8.9.37 note): Umami = Per CBM 1.000, start 150 CBM as on its date → Nov / Dec 194 KD.
- Accuracy check (`fuel-app/tests/accuracy.js`) run 2026-12-12: OT 23.250, hours 33h 47m, km/L, CBM, Kuwait dates PASS; the payroll / payslip checks FAIL
  only because those pages were removed in 7.16 – the test still needs updating to read the Hours & OT report (not done yet).
- **Waiting on the owner:** publish the latest `firestore.rules` (8.9.36 commOk / commcfg / commagents / commdeals / commmonths + all earlier ones),
  then More → Agent commission → 🔒 Access → allow **Asma** (only her, owner's choice); set up Umami's agent; tap Release in Profile;
  `firebase deploy --only functions`; fuel prices / vehicles.

### Where we stopped (2026-12-11)
- Latest web: **8.9.29** (commit 66574f4, published). APK **8.9.27 (versionCode 112)** built, committed, sent to the owner.
- Built 2026-12-10/11 (details in section 8 and CLAUDE.md "Maintenance" + 8.9.27–8.9.29): maintenance module 8.9.18–8.9.27 (everyone reports,
  management decides "Cost / service" = under contract / free / paid, `mtjobs.cover`, office-only in rules), 🏭 MFG date per Goods IN line (8.9.28),
  then **off by default** – App settings → "🏭 Manufacturing (MFG) date" On / Off (`settings/appcfg.mfg`, 8.9.29; owner: too many dates confuse staff).
- Terms the app uses: **FEFO** = First Expired, First Out (lines with an expiry date – earliest expiry leaves first, expired batches only as
  "returned to customer"); **FIFO** = First In, First Out by the Received date for goods without expiry. Owner confirmed FEFO is the right word.
- **Waiting on the owner:** publish the latest `firestore.rules` (8.9.27 mtjobs `cover` line + everything listed below), tap Release in Profile,
  `firebase deploy --only functions`, fuel prices / vehicles. Optional offers he did not answer (don't do unless asked): hide Received behind a link,
  "📷 Add photos" on every maintenance job.

### Where we stopped (2026-12-10)
- Latest: web **8.9.13-935373b9**, APK **8.9.13 (versionCode 110)** built, committed and sent to the owner. sw.js cache **ezfuel-v45**.
- Built today (details in CLAUDE.md, notes 8.9.3 – 8.9.13): 🔍 search button beside long drop-downs (`searchSelects`), Who's in "forgot to clock out?",
  CEO "⏱ Clocks in / out" tick (`users.clockOn`), customer page "📋 Item codes list · N codes" (not stock), **⇄ Move goods** (`web/transfer.js`,
  `whtransfers`, shelf → shelf and warehouse → warehouse; the stock engine in inventory.js follows moves; `EZInv.verify` blocks any note edit / delete /
  back-dated move / cancel that would make stock mismatch), customer page **📦 Goods in store now**, Stock page **🏢 Warehouse report** (each warehouse +
  overall, PDF `buildWhStock` / Excel), and access only for the owners + people ticked on People "⇄ Move goods & warehouse reports" (`users.mvgo`,
  `A.canMove()`, any role – owner: "including supervisor and above, only if I allow them").
- **Waiting on the owner:** publish the latest `firestore.rules` (mtjobs respUid 8.9.24, mtplans + mtpay + verify 8.9.20, mtcost 8.9.19, mtjobs + mtphotos 8.9.18, whtransfers + mvgo + clockOn + earlier qmkeys / qmout / qmlog / stockalerts / whitems –
  sent 2026-12-10, not confirmed); tick "⇄ Move goods & warehouse reports" for the chosen people; tick "⏱ Clocks in / out (CEO)" for Harichandra;
  `firebase deploy --only functions` (mailbox, QuickMove); App settings → Item list → Everyone when he decides.
- Owner's preferences: replies in short simple English; screenshots from him are the usual way he reports issues; he wants modern, attractive,
  animated screens (EZ red), user friendly, and exact numbers; "only me / people I allow" controls go on People as owner-only ticks
  (field in both protected lists in rules). Don't put his name on documents sent out ("EZ Management").
- Test setup used today: emulator project demo-ezfuel, boss@test.com / secret123 (admin + owner), customers c1 Al Zooba / c2 OTIS,
  note n1 IN-2026-0020 at Shuaiba (Table 10, Chair 5, Cabinet 3) – scripts in the scratchpad may be gone in a new session; rebuild from section 5.

### Earlier (2026-12-09)
- **QuickMove API (2026-12-10, WAITING on QuickMove):** the owner sent QuickMove a 1-page request PDF (signed "EZ Management", no personal name)
  asking for: API key (privately), API documentation, API address, test account, technical contact; use = read job orders (customer + item lines) and
  create Goods IN (GRN) / Goods OUT (DO). The owner will share their reply here. Then: read their docs, adapt `functions/quickmove.js` (`postOut` /
  `outPayload`, and pull job orders from their API if they have no webhook), ask the owner to allow their host in the environment for testing, and take
  the key only through `request_credential` or App settings → QuickMove (never in chat). Our side (8.9.1) still needs: rules published + functions deployed.
- **Warehouse goods notes (8.7.11–8.7.18, done):** Pcs / Qty package (`pq`, "Qty inside each pcs", Units = qty × each + loose), unique Pallet IDs,
  goods table PDF / note page with "Location / Pallet ID", "Loose pcs", "Units" columns and item photos. Owner is happy with these.
- **Item list (SKU) DEMO (8.7.19–8.7.24):** App settings → "📋 Item list (SKU)" Off / 🧪 Only me / Everyone (`settings/appcfg.items`). Customer page
  "📋 Item list" (`#/wh/items/<cid>`, `whitems` docs: code, name, pkg, per, l/w/h, barcode, note, active). Goods IN / OUT "📋 Item" picker + scan button
  (`skuScan`: item barcode / QR / code AND location code in any order). Stock key `EZInv.keyOf` (sku first). Owner will add customers' items when he
  has time and decide later whether to switch it to Everyone ("go final"). **Rules with `whitems` must be published** (sent 2026-12-09 – not confirmed).
- **Zebra ZT411 labels (8.7.22–8.7.28):** owner's roll is **65 × 36 mm** (size "65x36", default for item labels). Styled ZPL layout (black band
  "EZ STORAGE · LABEL 1 / 2", QR left, CUSTOMER / PALLET ID box / JOB NO / GOODS IN right; item labels CUSTOMER / ITEM CODE). Everything else
  (item, qty, CBM, location, warehouse) is inside the QR – owner's choice: no location / description / warehouse printed.
  Printing: Windows shows .zpl as a media playlist (Zune) – don't double-click; USB stick → printer front port → Print from USB, or Zebra Setup
  Utilities → Send file. **8.7.28 "🖨 Print on Zebra (this PC)" via Zebra Browser Print – NOT yet tried with the real printer**: owner was told to install
  Browser Print, set the ZT411 as default, open https://127.0.0.1:9101/ssl_support once, allow local network access. Next: ask for a photo of the result /
  of the message under the button and fix. Unknown yet: printer dpi (203 or 300) and whether the first printed sticker lines up.
  Test files online: https://app.ez-storages.com/zebra/test-pallet-65x36-203dpi.zpl (and -300dpi).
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
- 8.9.35 (owner: overtime approval row looked collapsed – name / details squeezed into a narrow column beside 3 buttons): Time → Overtime to approve rows
  (`otRow` in app.js) are now cards `.day-row.ot-row`: name + date | OT + KD on top, Worked / shift chips, customer + details full width (red bar), checked-by line,
  buttons along the bottom (equal width on phones, See time entries under them). CSS `.ot-*`. No rules change, no APK.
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
- 8.9.30 (owner: "within 30 days of expiry have to show higher, with red"): the Home / dashboard "Customer goods expiring" card (inventory.js `banners()`)
  is now a red card with a pulsing dot ("⚠ Customer goods expiring within 30 days" / "expired / expiring") and sits right under the announcement and
  expiry sliders, above the task board (module flag `bannersHigh`, app.js `banners()`: top + high + rest). Expiry chips ≤ 30 days are red (`.exp-soon`),
  expired = solid red with white text (`.exp-bad`), everywhere (Stock Expiry tab, notes). No rules change.
- 8.9.29 (owner: "remove the MFG date for now – too many dates, staff get confused; or put it in App settings"): the 🏭 MFG box is **off by default**;
  App settings → "🏭 Manufacturing (MFG) date" Off / On (`settings/appcfg.mfg`, main owner; warehouse.js `W.mfgOn`). Off = Goods IN shows only Received +
  Expiry; lines that already have an MFG date still show it (note page, PDF, stock). No rules change (appcfg is main-owner write already).
- 8.9.28 (owner: "can we use the received date as a manufacturer date?" – no: Received drives age / FIFO): Goods IN lines have an optional
  **🏭 MFG date** (`it.mfg`, beside Received; Expiry gets its own row on phones; shown on OUT lines only when it already has one, read-only from stock).
  Information only – age / FIFO still use Received, FEFO the Expiry. Stock buckets keep the earliest `b.mfg` (moves carry it); shown on the note page
  ("🏭 MFG"), goods note PDF ("MFG: dd/mm/yyyy"), Stock → Expiry tab (MFG column), stock item page (MFG + Expiry KPIs), Stock Excel ("MFG date"). No rules change.
- APK 8.9.27 (versionCode 112, 2026-12-11): built with the owner's key (same certificate), includes everything up to 8.9.27.
- 8.9.27 (owner: "everyone reports – staff or supervisors only inform management what happened; management follows up: company or person, paid, or under
  service (regular or not) – management takes over everything"): everyone still reports; the staff form says "Just tell management what happened … you don't
  need to do anything more" and after sending "📣 Sent to management – they take it from here". The assign sheet (now "👷 Change who / cost / due") has
  **Cost / service**: 🔁 Under service contract / warranty (optional "contract / warranty with"), 🆓 Free – no cost, 💰 Paid job, ❓ Not decided yet →
  `mtjobs.cover` service|free|paid|"" + `coverNote` (service-plan jobs count as service). Shown on the job page, list rows, job PDF, monthly report PDF,
  WhatsApp text and Excel; office banners "Cost / service not decided yet" and "Paid job – send the cost with 💰 Needs money". Rules (publish!): only office
  changes `cover` / `coverNote`. Tested on the emulator: staff report, staff setting cover refused, owner sets service + note, then paid.
- 8.9.26 (owner: "the job must be done by the company, not our staff – too many things, confusion; make it easy for everyone"): the assign sheet is now one
  question **"Who does the work?"** with two big buttons – 👷 **Our staff** (who does it + optional "More people helping") or 🏗️ **Outside company** (company name,
  phone optional, **our person who follows up**) – plus "Finish by" and a plain sentence of what that person will do. That ONE person = `assignUid` = `respUid`
  (the separate ⭐ / team / in-charge boxes are gone). Their button is **"✅ Done – sign and submit"**: notes + at least one photo + the company's name and
  signature (company jobs) + their own signature → status `closed` at once (done + confirmed fields), ping the owner to verify, plan moves on. Older jobs without
  `respUid` keep the old two-step flow. Job details show "Company / Our person following up" or "Done by / Submits it". No rules change. Tested on the emulator.
- 8.9.25 (owner: "with his signature; if a company did it, their side also signs"): confirming / submitting a job needs a signature (`confirmSig`; "Use my
  saved signature" when the profile has one, else a pad – `A.signaturePad`); outside-company jobs also need the company person's name + signature (`vendorSig`,
  `vendorSigName`, `vendorSigAt`), taken when the follow-up person marks it fixed (optional there) or, if missing, required at submit. Job page "Checked and
  signed" shows both; job PDF has a SIGNATURES block. No rules change.
- 8.9.24 (owner: "a responsible person – after the job is done he marks and submits everything"; "his phone / everyone's display shows what needs to be done;
  once finished only that person opens and submits"): assign sheet (and service plans) "✅ In charge – checks the work and submits it as done" (`respUid`,
  `respName`); when set, **only** that person gets "✅ Checked – submit as done" / "↩ Not fixed" (the owner changes who is in charge to override); fixed / report
  pings go to them; then the owner verifies as before. Home for **everyone**: card "🛠️ Maintenance – to do" (red "🚨 … urgent" when any) with up to 5 open jobs
  (urgent, overdue first; place, due, who, in charge, status; "👉 You are in charge – open and submit it" / "👷 This job is yours" highlighted). Rules (publish!):
  mtjobs update also by `respUid`. Tested on the emulator.
- **APK 8.9.23** (versionCode 111) sent 2026-12-11 – includes everything up to 8.9.23 (maintenance, services, checks, urgent card, reports).
- 8.9.23 (owner's example: Ardiya staff report the frozen room temperature as urgent with proof and a company name; it shows on Home; the owner sends the
  report to that company; the staff member marks it done and shares the report on WhatsApp): report form "Company to call (optional)" + phone (`suggestVendor`,
  `suggestPhone`); office Home / dashboard red pulsing card "🚨 Urgent maintenance" (`.mt-urgent`, up to 4 rows with the first photo, place, reporter, time,
  who / status, company); assign sheet for an outside company: company name + phone (`vendorPhone`, prefilled from the suggestion) + "Our person who follows up
  and marks it done" (default the reporter) → saved as `assignUid` with `vendor`, so that person starts / marks fixed (rules unchanged); job page "📄 Job report PDF"
  / "↗ Share PDF" (`jobPdf`: details, company, problem photos, work done + after photos, checked / verified, no KD) and "📲 WhatsApp <company>" (wa.me with the
  number, 8 digits → +965). Tested on the emulator.
- 8.9.22 (owner: "sometimes I give a check / follow-up to one person or a team; the responsible person submits the report back with evidence; it goes to the
  maintenance report; then I mark done or keep it open"): office "🔍 Give a check / follow-up" (`#/mt/new/check`, form "What is it" 🔧 fix / 🔍 check → `mtjobs.kind`
  "check"); after saving, the office's assign sheet opens by itself. Assign sheet (all jobs): ⭐ responsible person + optional 👥 team ticks (`team` [uids], `teamNames`;
  team members see the job under Mine, get the ping, but only ⭐ changes it – rules unchanged). Check jobs: steps Given → Assigned → Working → Report sent →
  Reviewed → Verified; "📝 Submit report" needs a note + ≥ 1 evidence photo; review only by the giver or the owner: "✅ Mark done" (owner = closed + verified at once)
  or "↩ Keep open – follow more" (back to assigned with the note). Report PDF lists them as "Check: …". No rules change.
- 8.9.21 (owner: "paid maintenance and expenses together, details what for, month-wise and overall"): owner page `#/mt/pay` "💵 Maintenance & expenses"
  (🔒 main owner only): month chips + "📊 Overall (12 months)", tick "Add company expenses" (paid `expenses`, read once / 60 s); KPIs Maintenance / Expenses /
  Total / Approved not paid; What for + Where bars; every payment; PDF (A. month by month (overall), B. what for, C. every payment, signatures) / Share / Excel
  (Month by month, What for, Every payment). PDFs use `safeDoc()` (drops emoji / non-Latin-1 so nothing prints as garbage).
- 8.9.20 (owner: "services like the water dispenser filter, frozen room… report through me, verified and submitted by me to accounts / boss"; "before
  boss / accounts approve I send them what has to be done"; "if paid, into an expenses list – only me, only I mark paid"):
  **Services** `mtplans/{id}` {name, place, placeName, area, cat, every, unit days|weeks|months, next, assignUid/Name or vendor, notes, active, lastDone, lastJobId}
  (`#/mt/plans`, `#/mt/plan/<id|new>`, presets incl. water dispenser filter / frozen room / AC filters / pest control / fire extinguishers / forklift / generator;
  rules read active, write office). `LEAD` = 3 days before `next` an office app makes the job by itself (`runPlans` → `makePlanJob`, transaction, fixed id
  `pl_<plan>_<date>`, status assigned, ping the person); done + checked (or verified) moves `next` on from the done day (`advancePlan`).
  **Owner verification**: closed jobs show "✓ Done – to verify"; owner "🔍 Verify – all correct" (`verifiedAt/By/Note`) or "↩ Not OK – open again"; tab / banner /
  dashboard / bell "to verify"; steps end with "Verified ✔"; checking a job pings the owner (`settings/appcfg.mtOwner`).
  **Report to accounts / boss** (owner, `reportSheet` → `buildPdf`): month, To, only not sent, costs (approved + paid), before / after photos, signatures;
  "✅ Mark as sent" → `submittedAt/To`, `reportNo` MR-YYYYMM-HHMM, chip "📤 Sent to Accounts".
  **Approval request before work**: on a waiting cost "📨 Ask boss / accounts" (or "📨 Ask … (N)" for all waiting) → PDF (what to do, KD, quotations, problem
  photo, approve / not approve signature lines) → "Mark as sent" (`mtcost.asked {to, at, note}`, job `moneyAsk` – staff see "The cost is with Boss");
  then "✅ Boss approved" / "❌ Boss said no" (`decide(…, byBoss)`, reason "Approved by Boss: …").
  **Paid**: owner "💵 Mark paid" on the job (amount, date, Cash / Link / WAMD / Bank / Card, paid to, ref, note, ≤ 2 receipt photos) → `mtpay/{id}` (rules: main owner only).
  Rules (publish!): mtplans, mtpay, mtjobs create may be 'assigned' by office, only the main owner changes verifiedAt / submittedAt / moneyAsk.
  Tested on the emulator: plan → auto job → money asked → sent to Boss → Boss approved → fixed → checked → verified → paid → plan next 3 months on → report → sent;
  staff reading mtpay / mtcost → permission-denied.
- 8.9.19 (owner: "any financial thing has to be my side" – chose: every cost, only he sees KD, approval only / no payment record): Maintenance job
  "💰 Needs money" (assigned person or office): amount, for, details, ≤ 2 quotation photos → `mtcost/{id}` (rules: read / decide main owner only, create
  own with status waiting); the job keeps only `money` waiting | approved | rejected (+ `moneyNote`) – Start / Mark fixed hidden while waiting; rules: only the
  main owner sets approved / rejected. Owner: red "💰 Money – only you see this" card with ✅ Approve / ❌ Not approved (reason), tab "💰 Approve (N)", banner,
  dashboard action, bell, "approved this month KD", Excel sheet "Costs (owner only)". Pings with KD go only to the owner's uid, which his app writes to
  `settings/appcfg.mtOwner`. The old "Cost KD" box on Mark as fixed is gone. Tested on the emulator (staff read / self-approve → permission-denied).
- 8.9.18 (owner: "maintenance for all our facilities including staff accommodation – report, follow, re-confirm done or not"): `web/maintenance.js`
  More → "🛠️ Maintenance" (`#/mt`, every active person). `mtjobs` MT-YYYY-NNNN (expcounters/mt-YYYY): place (warehouses + Staff accommodation + Office + Other typed),
  exact spot, kind (`CATS`), urgent, title, details, photos (`mtphotos`, read by all active). Status open → assigned (office: our staff or outside company + due date,
  ping) → working → done ("✅ Mark as fixed" with note, after photos, cost for office; ping reporter + assigner) → closed ("👍 Yes, it is fixed" by the reporter or
  office, never the person who fixed it) or "↩ Not fixed" (back to assigned, reopened +1, urgent ping). Tabs Open / To check / Mine / Done / All, place filter,
  search, overdue, Excel, WhatsApp; Home banners "job for you" / "fixed – please check"; dashboard actions + Quick action; bell. Rules (publish!): mtjobs read active,
  create own + status open, update office or the assigned person / reporter (no / reporter fixed), delete admin; mtphotos read active. Tested on the emulator (3 users).
- 8.9.17 (owner: "total CBM and total qty in the details section too"): goods note PDF `buildWhNote` A. DETAILS has a row Total Qty
  ("11 + N loose pcs (= 51 units) · 2 lines") / Total CBM, from the note's lines (`pcsN` for units). No rules change.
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
- **Ideas offered, not started:** stock count + adjustment (cycle count), expiry / batch per item, optional OUT approval (owner's step 2–4 after SKU).
- APK 8.8 (versionCode 108) sent 2026-12-09 (includes everything up to 8.7.36). Online version to release: **8.8-10ae45c8**.
- Local preview of ZPL (no internet ZPL viewer here – labelary.com is blocked): draw the ^FO / ^A0 / ^FB / ^GB / ^BQN fields on a canvas with
  `vendor/qrcode.min.js` in Playwright; Arial is wider than Zebra font A0, so keep text-fit factors conservative (0.7 per character).
- UI tests this session used Playwright pages with stubbed `window.EZApp` / `A.S.db()` (load `warehouse.js` / `scan.js` into a blank page served from a
  scratchpad folder – never serve the scratchpad root, the signing key is there).


- Publish the rules (509 lines, 8.7.2 added `whcap` for Warehouse capacity), then fill each warehouse's total CBM / SQM and customers' start CBM.

- **IN PROGRESS – Gmail sign-in setup (8.7 Email, `#/mail`), step by step with photos:** Google Cloud project done: Gmail API enabled,
  OAuth consent screen (External, testing) with the owner's own Gmail as test user, Web client "EZ-STORAGES web" (origin
  https://app.ez-storages.com, Client ID starts `996581712381-`). The Client ID is saved in the app (`settings/company.gmailClientId`).
  Last screen: Google's "hasn't verified this app" → told him: Continue → tick all boxes → Continue → Inbox should open. Next: confirm the inbox
  loads, reading / sending works. He must NOT share the Client secret (the app doesn't use it).
- Later: company mail arun@ezstorages.com is NOT a Google account (can't be a test user) → use "Other email" (IMAP/SMTP via the `mailbox`
  function: deploy functions from `fuel-app/firebase/ez-storages-server.zip` with `npm install` + `firebase deploy --only functions`) or
  Outlook (Azure app registration → `msClientId`). Asked how he opens company mail (Outlook/M365, webmail like privateemail/GoDaddy/Zoho, or
  phone settings photo) – not answered yet. Other staff Gmail addresses must be added as test users on the consent screen.
- Real IMAP never tested against a live server – test with the owner after the functions deploy.
- Generators: set tank sizes and record each generator's last service. Google Cloud billing: click Upgrade before 27 Feb 2027.

- Publish the rules file (505 lines, last changed in 8.6.3: `otPerson()` – managers / admins never get overtime; also `mainOwner`). Nothing
  changed in the rules after 8.6.3. If unsure whether he published it, send `fuel-app/firebase/firestore.rules` again.
- Deploy the functions from `fuel-app/firebase/ez-storages-server.zip` (second owners, `deleteUserAccount`).
- Release the newest web version to Android phones (Profile → Release). Latest APK sent: **8.6.15 (versionCode 105)**.
- Make Harichandra an Admin, then add him as second owner (People → "👑 Add a second owner"); he will do all OT approval steps.
- Set each person's shift on People (Regular 08:00–17:00 / Regular 6–5 pm = no overtime).
- Fill each vehicle: Kuwait registration card (Edit), Driver / user, and Service (every 5000 km + last service, or first service at 1000 km
  for a new vehicle). A vehicle with a service plan but no service recorded shows "Service not recorded yet" in the Home slider.
- Offered, not answered: a one-tap "✅ Approve all steps" OT button for owners.

## 7. Owner's preferences (keep them)

- Simple, short English in the app and in replies; the owner usually sends phone screenshots with a short message.
- Owner-only control of people's access (People ticks, protected in the rules). Management = monitors only. No payroll in the app
  (Hours & OT report for HR). Schedule: everyone sees it, only supervisors and above or ticked staff update it.
- Announcement slider version 7.16-fb40d519 is settled; never add global touch / hashchange listeners without asking.
- Email (8.7): supervisors and above only; each person reads / writes only their own mailbox – nothing from a mailbox is stored in Firestore.
- Teach setup steps one small step at a time, simple words, ask for a photo after each step.
- No pull requests unless asked. No secrets in the repository. Don't share the owner's email anywhere.
- Each time he asks "new APK and rules?": build a new APK (bump versionCode / versionName), send it plus the rules file, and say clearly whether the rules changed.
- Show reminders in the Home expiry slider (same place as the Civil ID reminder), not as separate banners.

## 8. Latest changes (newest first)

- 8.7.4 Warehouse capacity back to the simple page (owner's choice): per warehouse only Total shelves CBM + Loading area total CBM (+ SQM), total = sum. The 8.7.3 location Excel upload is removed.
- 8.7.5 Warehouse capacity in the owner's Excel dashboard format (sections, loading areas, CBM tiles, occupancy, animated), typed in "⚙ Set up".
- 8.7.2 Warehouse capacity (`#/cap`, main owner only): total CBM / SQM per warehouse, customers' start CBM + IN − OUT since, space left. **Rules changed (whcap) – owner must publish.**
- 8.7.1 Gmail inside the app with a Google app password (IMAP via the `mailbox` function) – owner doesn't want the browser. Needs functions deployed.
- 8.7 Email (`web/mail.js`, `functions/mail.js`): Gmail, Outlook / Microsoft 365, other email by IMAP / SMTP. 8.6.21 generator month summary PDF.

- 8.6.17 generator = diesel pumps only (date, hour meter, litres, 0.140 KD / L editable); litres / hour, hours a day, cost, next pump, animated page.
- 8.6.18 animated Generator tile at the top of the Fuel tab (spinning fan icon, tank rings, next-pump chips); litres / hour, litres / day, KD / hour, KD / day worked out automatically.
- 8.6.19 generator service every 300 running hours (hour meter): next service, hours left, about date, + Service done, history.
- 8.6.20 photos (up to 6) on each diesel pump and each generator service.
- 8.6.21 generator month summary PDF (download / share).
- 8.7 Email (More → Email, supervisors and above): own Gmail / Outlook / other email (IMAP via the new `mailbox` server function). Owner to do: Gmail client ID, Outlook client ID, deploy functions.

- 8.6.16 vehicle service only in the Home expiry slider (the office banner "N vehicles need a service" is gone; "Service not recorded yet" slide).
- 8.6.15 company vehicle service reminders on everyone's Home slider; pop-up to the assigned driver + `_managers` once per service and level (from a manager's / admin's app).
- 8.6.13 / 8.6.14 **My car service** (More, staff with Fuel allowance): own car, new or used ("Don't know? Count from today's km"), km from own fuel bills, "✅ I did the service". Private to the person.
- 8.6.12 schedule orders: **⏩ Postpone** (new date / time + reason, "Postponed 7 Dec → 8 Dec" everywhere, team + office pinged).
- 8.6.11 vehicle km comes from the fuel bills: a lower reading than the vehicle's last one is refused, a jump of 1,500+ km asks once; own-car bills never move a company vehicle.
- 8.6.10 service due / overdue in the Home expiry slider ("350 KM LEFT" / "KM OVER"); driver always sees "next service at …" on Home.
- 8.6.9 vehicle "First service at (km)" (e.g. 1,000), then every N km from the last recorded service.
- 8.6.5 second built-in Regular shift 06:00–17:00 ("Regular 6 to 5 pm no O/T").

- 8.6.8 vehicle documents = the Kuwait registration card (daftar): its fields, one expiry date, card photo (take / choose); no rules change.
- 8.6.7 the CEO never clocks in (only monitors); an old open CEO clock-in is hidden from Who's in.
- 8.6.6 new versions open by themselves (no Reload tap; waits while someone is typing); Android re-checks every 31 min while open.
- 8.6.4 "Regular" shift (fixed time, clock in / out, no overtime) in the People shift picker and Company settings; no rules change.
- 8.6.3 managers, admins, CEO and second owners clock in / out (only the main owner never does); managers / admins never get overtime (app + rules `otPerson()`). **New rules – publish!**
- 8.6.2 second owners (Harichandra): main owner adds on People → "👑 Add a second owner". **New rules + functions – publish / deploy!**

- 8.6.1 web: tap an announcement photo → full-screen viewer with pinch / double-tap zoom, Save / Share, Back closes it.

- **8.6** APK versionCode 102 / versionName 8.6: location on for everyone while clocked in (Android even with the app closed, iPhone / PC while open); switching location off is detected → loud notice on the phone, `live.locOff`, urgent ping to managers after 3 min, red tile on the office dashboard + "⚠ Location OFF" on the Live map. No rules change. See CLAUDE.md "Location on for everyone".

- **8.5** APK versionCode 101 / versionName 8.5 (online "8.5-<hash>"): includes pallet IDs, shelves, Stock page.
- 8.4 web (no APK): **More → Stock is back** (owner; `inventory.js` module `#/inv`, was switched off in 7.16.27). Who: owner, CEO, and office
  people with the owner's People tick "📦 Stock reports" (`users.inv`, already protected in the rules). Stock on hand now shows totals
  **By customer** and **By warehouse** above the items (also in the PDF); filters warehouse / customer / search; PDF + Share PDF, Excel + Share
  Excel (sheets Stock on hand with Pallet IDs, By customer, By warehouse); Report (day / week / month / dates) and Locations tabs as in 7.13.
- 8.4 web (no APK): **one shipment on several shelves** (owner: 30 CBM shipment, shelves hold 8–10 CBM). IN note → "📍 Shelves" card:
  "Put on shelves – scan the shelf" → sheet for that shelf: scan the pallets put there (multi scan, own Pallet IDs or app labels) or type how
  many of each line, "All that is left"; saves `it.put` = [{loc, qty, pids}], rest of the line stays at `it.loc` ("" = not on a shelf);
  one shelf only → collapses back to `it.loc` + `m.loc`. × on a shelf takes its goods off. `EZInv.parts(it)` / `palletLoc(it, pid)` feed the
  stock engine (buckets per shelf, `b.pids`), pallet card, labels and Goods OUT. Location page (Home scan) grouped by customer with pallet IDs and
  "📤 Goods OUT" per customer; Goods OUT scan of a location with several goods → `pickMany` (tick goods, all quantities filled, one customer per
  note). Shelf size (CBM) warning not built – asked the owner. accuracy.js: only the old payroll checks fail (payroll removed in 7.16).
- 8.4 web (no APK): **Goods IN – Pallet ID per line, one shelf location per shipment** (owner): each IN line has "Pallet ID (barcode on the goods)"
  (`it.pid`, scan any barcode with `EZScan.open({raw:true})`, several IDs per line comma-separated, no duplicates on one note); the per-line
  location field is gone on IN (kept as a hidden input for old notes). One "📍 Shelf location – whole shipment" (`m.loc`) on the form, or later
  on the note ("Scan shelf location", `setNoteShelf` writes `loc` + every line's `loc`, creator / office as before). Note keeps `pids` (array) so
  a scanned Pallet ID finds its line (`EZWh.palletByCode`, array-contains) on Goods OUT / EZ Scan before treating a plain code as a location.
  Labels use the line's own Pallet ID when there is one. No rules change.
- **8.4** APK versionCode 100 / versionName 8.4 (online "8.4-<hash>"): includes the expiry slider for everyone.

- 8.3.3 everyone sees everyone's Civil ID / passport expiry (no numbers) in the slider; supervisors and above see the details and confirm Renewed / Done. **New rules: staffdocs + docexp – publish!**
- 8.3.2 expiry slider redesign: colours by urgency, big days counter, light sweep, progress bar, smooth entrance.
- 8.3.1 the expiry slider shows for everyone: staff see their own documents + all company vehicle papers (Done stays with the office).
- **8.3** APK versionCode 99 / versionName 8.3 (online "8.3-<hash>"): includes vehicles, fuel prices and expiry reminders.

- 8.2.2 expiry reminders run as a small auto slider under the announcements (4 s per slide, ✓ Done / ✅ Renewed on each slide).
- 8.2.1 (web only) **Expiry reminders** card on the office Home: staff Civil ID / passport / other documents and vehicle documents (registration,
  insurance + numbers, permits, port pass, extinguisher…) from 60 days before; stays until "✅ Renewed" (new date) or "✓ Done"; pop-ups to managers +
  the driver at 60 / 30 / 7 days and expired. No rules change.
- **8.2** APK versionCode 98 / versionName 8.2 (online "8.2-<hash>"): company vehicles (Car / Van / Lorry / Frozen lorry …, fuel type, tank, chassis, colour, odometer) and **fuel prices**
  (Fuel tab, 4 fuels, KD per litre): fuel bills pick a company vehicle or "my own vehicle", the person types only the amount and litres are worked
  out; km/L and odometer checks per vehicle; vehicle odometer follows the bills (new rule – publish!).
- 7.16.31 (owner) Goods OUT is never blocked by stock: `checkStock` only links lines / fills sizes, the note always saves; scans of a pallet
  not in stock still ask the quantity (no maximum), a location with nothing recorded adds a line with that location to type.
- **8.1** APK versionCode 97 / versionName 8.1 (online versions are now "8.1-<hash>"); TrackService allows 20 s intervals (LIVE sends 30 s).
- 7.16.30 rules fix: `whphotos` create back to `whStaff()` (7.16.5 changed it to `isOffice()` by mistake → warehouse staff got
  "You don't have permission" saving a Goods IN / OUT note with photos). Rules only, no app change.
- 7.16.29 **LIVE** clock-in for everyone (working outside: delivery, customer site): place typed, location shared with the office while on LIVE
  (Android: TrackService every ~60 s while moving; iPhone / PC: while the app is open). Rules: live / route no longer need the track tick (publish!).
- 7.16.28 "👔 Management – monitors only" counts only for supervisors / managers / admins (a Team Leader or staff member who still had
  the old tick had no clock card); choosing Staff or Team Leader clears it; the clock card is also on top of "My time".
- 7.16.27 office clock-in card at the top of the dashboard; Inventory pages, Customer movement ledger and Storage invoices removed;
  schedule jobs started / finished only by the responsible person, the booker, the owner or "🗓️ Updates the schedule" people (tick for all roles
  but the CEO); schedule card shows ⭐ responsible person and 👥 team.
- 7.16.26 **Team Leader** position (People role list: Driver / Staff, Team Leader, Supervisor, Manager, Admin, CEO, HR).
- Update check failures on Android show the real reason. APK versionCode 96.
- 7.16.25 operations schedule: everyone views; supervisors and above or "🗓️ Updates the schedule" staff start / finish.
- 7.16.24 generator running hours and diesel log (Fuel tab).
- 7.16.23 deactivate / delete staff accounts including the email (owner only).
- 7.16.20 – 7.16.22 Cargo Calculator: compact one-page layout, "Clear all", keyboard Enter / arrows on PC.

## 9. Known issue seen once

- A staff phone kept an old screen (before 7.4) and "Check for updates" failed; installing the new APK fixed it. If it happens again,
  the update toast now shows the reason – ask for a screenshot.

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
- 8.7.11 (owner: "data is so messy, make it clear"): note page 📍 Shelves card redone – per shelf: code + green CBM pill + × on top, one line per item ("150  Table", `shelfItems()`), pallet IDs small below; the "not on a shelf yet" box lists items the same way.
- 8.7.12: goods note PDF with item photos = one table with a Photo column per line (`photoTable()` in pdf.js), like the customer's Items List; the separate photo cards section is gone.
- 8.7.13: Goods IN line "Pieces inside each box" under the sizes with live "10 × 5 = 50 pcs total" (also OUT from stock, note page, PDF, form totals). Same `per` field as before.
- 8.7.14: that box only with the new package "Pcs / Qty" (`pq`): Qty box becomes "Pcs", "Qty inside each pcs", "10 × 5 = 50 total qty". Box and the rest as before.
- 8.7.15: a Pallet ID can be on one item only – Goods IN refuses one already on another line or another saved note (scan, typing warning, Save check).
- 8.7.16: goods note PDF + note page: Location, Pallet ID, Pcs, Qty each, Total qty in their own columns (not in the description); OUT picker / quantity sheet show the total qty.
- 8.7.17: one "Location / Pallet ID" column, separate "Loose pcs" column, no "Qty each" column (package says "(12 each)"), wider Description.
- 8.7.18: "Total qty" renamed "Units" everywhere (PDF, note page, form, Goods OUT sheets).
- 8.7.19 DEMO: item list (SKU) per customer – App settings → Item list Off / Only me / Everyone (`settings/appcfg.items`); `whitems` (rules: publish!); customer page "📋 Item list", Goods IN / OUT "📋 Item" picker fills the line; stock key `EZInv.keyOf` (sku first). Owner tries it alone first, then "Everyone" when happy.
- 8.7.20: items carry an optional barcode / QR (scan or type on the item sheet, one barcode per item); Goods IN / OUT "📋 Item" has a scan button that picks the item by its barcode or code.
- 8.7.21: the line's scan button takes both the item barcode and the location code, in any order; the camera reopens for whichever is still missing.
- 8.7.22: Item list → "🏷️ Print labels": QR label per item code (A4, 4 per page, copies per item) or Zebra ZPL / CSV; scanning it on Goods IN / OUT picks the item.
- 8.7.23: Zebra 65 × 36 mm item labels (owner's ZT411 roll): small-label ZPL layout, QR left, text right; default size for item labels.
- 8.7.24: item code (SKU) box on the item sheet can be scanned too; a Pallet ID is refused there (it belongs to one pallet, not a product).
- 8.7.25: Zebra pallet stickers show only customer, Pallet ID, job number, Goods IN date (item, qty, CBM, location, warehouse inside the QR); Zebra item stickers only customer + item code.
- 8.7.26: Zebra stickers in the A4 label style: black band (EZ STORAGE · LABEL 1 / 2), QR left, CUSTOMER / PALLET ID box / JOB NO / GOODS IN right.
- 8.7.27: Zebra box: "↗ Share (WhatsApp / PC)" first and always shown; remembers being open.
- 8.7.28: "🖨 Print on Zebra (this PC)" through Zebra Browser Print (local service 127.0.0.1:9101 / 9100) – not yet tried with the real ZT411.
