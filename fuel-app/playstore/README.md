# EZ-STORAGES on Google Play – what to fill in

Upload file: `fuel-app/android/EZ-STORAGES.aab` (build with `android/build.sh`, then `android/build-aab.sh`; signed with the
upload key = the EZ Fuel signing key). Images in this folder.

## 1. Create the app (Play Console → Create app)
- App name: **EZ-STORAGES** · Default language: English (United Kingdom) · App · Free
- Declarations: tick both (developer programme policies, US export laws).

## 2. App signing
Choose **"Let Google manage and protect your app signing key"** (recommended). Our key becomes the *upload key*.
Phones that installed the APK from WhatsApp must uninstall it once and install from Play (all data is online, nothing is lost;
staff just sign in again).

## 3. Store listing (Grow → Store presence → Main store listing)
**Short description (max 80):**
Staff app for EZ Storage: attendance, overtime, warehouse IN/OUT, tasks and leave.

**Full description:**
EZ-STORAGES is the work app for EZ Storage employees in Kuwait. Only staff allowed by the company admin can use it.

• Attendance – clock in and out at your warehouse with GPS check; overtime worked out automatically.
• Overtime and payroll – supervisors approve overtime; payslips for the admin.
• Warehouse – Goods IN and OUT notes with customers, items, CBM/SQM, photos, damage records and signatures; daily and monthly reports as PDF for WhatsApp.
• Fuel claims – add fuel bills with photos, claim every 10 bills, approval steps.
• Vehicles – service, registration and insurance reminders; repair history.
• Expenses – claim back money paid for work with photo proof.
• Tasks – the office gives jobs; staff mark them started and done with photos.
• Leave – request leave, see your balance, approvals in the app.
• Documents – Civil ID, residency, passport and licence expiry reminders.
• Announcements and a notification bell.
• Live location on duty (Android, when the company turns it on): only while you are clocked in, with a visible notification.
• English and Arabic.

**Images:** app icon `icon-512.png` · feature graphic `feature-graphic.png` · phone screenshots `phone-1-home.png` … `phone-7-arabic.png`.
**Category:** Business · **Contact email:** sales@ezstorages.com · **Privacy policy:** https://arunratnam.github.io/Al-Shalfa/fuel-app/web/privacy.html

## 4. App content (Policy → App content)
- **Privacy policy:** the link above.
- **App access:** "All or some functionality is restricted" → add instructions and a **reviewer account**
  (create an account in the app, e.g. playreview@…, allow it on People as Driver/Staff with Fuel allowance on).
  Instructions: "Sign in with this account. Tap a warehouse on Home to clock in. More → Tasks, Leave, Expenses."
- **Ads:** No ads.
- **Content rating:** questionnaire → category "Utility, productivity, communication…" → answer **No** to everything → result: Everyone / 3+.
- **Target audience:** 18 and over only. Not appealing to children.
- **News app:** No. **Government app:** No. **Financial features:** none.
- **Health apps:** None.
- **Data safety:**
  - Collects data: **Yes**. Shared with third parties: **No**. Encrypted in transit: **Yes**. Users can request deletion: **Yes** (in-app: Profile → Delete my account).
  - Location → **Precise location** and **Approximate location**: collected, not shared, required, purpose **App functionality** (attendance check, live location on duty).
  - Personal info → **Name, Email address, User IDs** (employee ID): collected, App functionality, Account management.
  - Financial info → **Other financial info** (claims, expenses, salary): App functionality.
  - Photos and videos → **Photos**: App functionality (receipts, goods, documents).
  - Files and docs: not collected. App activity: not collected. Device IDs: not collected.
- **Foreground service (location):** declare "Location" → task: *"Drivers' live location while they are clocked in for work. The company
  sees where on-duty drivers are for deliveries and safety. It starts when the driver clocks in, shows a permanent notification, and stops
  at clock out. The user sees a notice explaining this before location is used."* A short screen recording (YouTube link, unlisted) of
  clock in → notification → clock out may be requested.

## 5. Testing then release
- **Personal developer account:** Play requires a **closed test with at least 12 testers for 14 days** before production.
  Testing → Closed testing → create track → add testers' Gmail addresses → upload the .aab → send them the opt-in link.
- **Organisation account (D-U-N-S):** can go straight to **Production** (or start with Internal testing to check).
- Each update: raise `versionCode` in `android/AndroidManifest.xml`, build again, upload the new .aab.
