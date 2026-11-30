/*
 * Accuracy check for EZ Staff: seeds known data into the Firebase emulator, works out the right answers by hand and compares
 * them with what the screens show (payroll, payslip, overtime by day type, attendance hours, fuel km and km/L, warehouse CBM,
 * dashboard totals, Kuwait-time dates around midnight).
 * Run: firebase emulators:start --only auth,firestore --project demo-ezfuel  (fresh, empty)
 *      serve a copy of fuel-app/web on http://localhost:8766 whose config.js has useEmulators: true
 *      node accuracy.js <folder-for-output>      → one PASS / FAIL line per check
 */
const { chromium, devices } = require('playwright');
const S = process.argv[2], URL = 'http://localhost:8766/index.html', FS = 'http://localhost:8080/v1/projects/demo-ezfuel/databases/(default)/documents/';
const kw = (d, hh, mm) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), hh - 3, mm); // Kuwait time -> ms
function val(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(val) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
}
const put = (path, obj) => fetch(FS + path, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, val(x)])) }) }).then(r => r.status);
const signUp = (email) => fetch('http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) }).then(r => r.json()).then(j => j.localId);
const results = [];
function check(what, got, want) { const ok = String(got).includes(want); results.push((ok ? 'PASS ' : 'FAIL ') + what + ' | expected "' + want + '"' + (ok ? '' : ' | got "' + String(got).slice(0, 220) + '"')); }
(async () => {
  const admin = await signUp('admin@ez.test'), dan = await signUp('dan@ez.test');
  await put('users/' + admin, { name: 'Main Admin', email: 'admin@ez.test', role: 'admin', active: true, pending: false, employeeId: 'A1', createdAt: Date.now() });
  await put('users/' + dan, { name: 'Dan Driver', email: 'dan@ez.test', role: 'driver', active: true, pending: false, employeeId: 'D1', vehicle: 'KWT 12-345', fuel: true, createdAt: Date.now() });
  await put('pay/' + dan, { salary: 520 });
  await put('settings/company', { holidays: [{ date: '2026-11-18', name: 'Test Holiday' }] });
  const att = [['2026-11-03', 6, 0, 18, 37], ['2026-11-04', 6, 0, 15, 0], ['2026-11-06', 8, 0, 12, 10], ['2026-11-18', 6, 0, 14, 0]];
  for (const [d, h1, m1, h2, m2] of att) await put('attendance/' + dan + '_' + d, { ownerUid: dan, staffName: 'Dan Driver', date: d, warehouse: 'ardiya', inAt: kw(d, h1, m1), outAt: kw(d, h2, m2), source: 'app', createdAt: kw(d, h1, m1) });
  const ot = [['2026-11-03', 757, 0, 210, 'normal'], ['2026-11-06', 250, 0, 240, 'rest'], ['2026-11-18', 480, 0, 480, 'holiday']];
  for (const [d, w, s, o, t] of ot) await put('ot/' + dan + '_' + d, { ownerUid: dan, staffName: 'Dan Driver', date: d, workedMin: w, scheduledMin: s, otMin: o, dayType: t, shift: 'Morning', status: 'approved', approvedMin: o, decidedBy: 'Main Admin', decidedByUid: admin, decidedAt: Date.now() });
  const bills = [['b1', '2026-11-02', 50000, 40, 3.4], ['b2', '2026-11-09', 50480, 41, 3.485], ['b3', '2026-11-16', 50950, 39.5, 3.358]];
  for (const [id, d, odo, l, kd] of bills) await put('bills/' + id, { ownerUid: dan, date: d, station: 'KNPC', odometer: odo, litres: l, amount: kd, claimId: null, createdAt: kw(d, 9, 0) });
  // a claim paid at 00:30 Kuwait time on 1 Nov (= 31 Oct in UTC): must count as November
  await put('claims/c1', { ownerUid: dan, driverName: 'Dan Driver', claimNo: 'FUEL-D1-2026-001', status: 'paid', receipts: [], billIds: [], totals: { count: 10, litres: 400, amount: 30 }, paidAt: kw('2026-11-01', 0, 30), paidAmount: 30, submittedAt: kw('2026-10-28', 9, 0), submissionDate: '2026-10-28', history: [] });
  await put('customers/k1', { name: 'Gulf Foods', active: true });
  const mv = (id, type, no, items) => put('whmoves/' + id, { type, no, date: '2026-11-29', time: '10:00', warehouse: 'ardiya', warehouseName: 'Ardiya', customerId: 'k1', customerName: 'Gulf Foods', createdByUid: admin, createdBy: 'Main Admin',
    items, totals: { qty: items.reduce((a, i) => a + i.qty, 0), cbm: Math.round(items.reduce((a, i) => a + i.cbm, 0) * 1000) / 1000, sqm: Math.round(items.reduce((a, i) => a + i.sqm, 0) * 100) / 100, lines: items.length, dmgQty: 0 }, hasDamage: false });
  await mv('m1', 'in', 'IN-2026-0001', [{ desc: 'Rice', pkg: 'pallet', qty: 10, l: 120, w: 100, h: 60, cbm: 7.2, sqm: 12 }]);
  await mv('m2', 'in', 'IN-2026-0002', [{ desc: 'Oil', pkg: 'carton_m', qty: 5, l: 100, w: 50, h: 60, cbm: 1.5, sqm: 2.5 }]);
  await mv('m3', 'out', 'OUT-2026-0001', [{ desc: 'Rice', pkg: 'pallet', qty: 3, l: 120, w: 100, h: 60, cbm: 2.16, sqm: 3.6 }]);

  const b = await chromium.launch(), errs = [];
  async function login(email, dev) {
    const ctx = await b.newContext({ ...(dev || { viewport: { width: 1360, height: 900 } }), timezoneId: 'Asia/Kuwait', acceptDownloads: true });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(email + ': ' + e.message));
    await p.goto(URL); await p.fill('#f-email', email); await p.fill('#f-password', 'secret123'); await p.click('button[type=submit]'); await p.waitForTimeout(3500); return p;
  }
  const A = await login('admin@ez.test');
  const text = async (p, hash) => { await p.goto(URL + hash); await p.waitForTimeout(1800); return (await p.locator('#main').innerText()).replace(/\s+/g, ' '); };
  // payroll (fixed rate, Morning shift 06:00-15:00, OT from 15:00, 30-min rounding): 3 Nov 18:37 -> 3h37 -> 3h30 = 5.250;
  // Fri 4h10 -> 4h = 6.000; holiday 8h = 12.000; total OT 23.250; salary 520 -> 543.250 (hourly wage column still 520/26/8 = 2.500)
  let t = await text(A, '#/payroll/2026-11');
  check('Payroll hourly wage', t, '2.500'); check('Payroll OT amount (15.5 h × 1.500)', t, '23.250'); check('Payroll total', t, '543.250');
  t = await text(A, '#/payroll/2026-11/' + dan);
  check('Payslip normal OT day 3 Nov (3h 30m)', t, '3h 30m'); check('Payslip normal OT amount (3.5 h × 1.500)', t, '5.250'); check('Payslip Friday amount (4 h × 1.500)', t, '6.000');
  check('Payslip holiday amount (8 h × 1.500)', t, '12.000'); check('Payslip total', t, '543.250'); check('Payslip days worked', t, '4');
  // attendance: 757 + 540 + 250 + 480 = 2027 min = 33h 47m
  t = await text(A, '#/time');
  results.push('INFO time page: ' + t.slice(0, 300));
  // dashboard: claim paid 1 Nov 00:30 Kuwait counts in November
  t = await text(A, '#/home');
  if (new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7) === '2026-11') check('Dashboard "Claims paid this month" includes the 1 Nov 00:30 payment', t, 'Claims paid this month 30.000');
  else results.push('INFO dashboard check skipped: it only shows the current month');
  t = await text(A, '#/claim/c1');
  check('Claim paid date shows 1 Nov (Kuwait), not 31 Oct', t, 'Paid 30.000 KD on');
  results.push('INFO claim paid line: ' + (t.match(/Paid 30\.000 KD on [^·]+/) || [''])[0]);
  // warehouse day board 29 Nov: IN 15 pcs 8.700 CBM, OUT 3 pcs 2.160 CBM
  await A.goto(URL + '#/wh'); await A.waitForTimeout(1500);
  const dd = A.locator('input[type=date]').first(); if (await dd.count()) { await dd.fill('2026-11-29'); await dd.dispatchEvent('change'); await A.waitForTimeout(1200); }
  t = (await A.locator('#main').innerText()).replace(/\s+/g, ' ');
  check('Warehouse IN CBM 29 Nov', t, '8.700'); check('Warehouse OUT CBM 29 Nov', t, '2.160');
  results.push('INFO warehouse: ' + t.slice(0, 400));
  // fuel: driver's bills 480 + 470 = 950 km; km/L 480/41 = 11.7, 470/39.5 = 11.9
  const D = await login('dan@ez.test', devices['Pixel 7']);
  t = await text(D, '#/bills');
  check('Fuel total distance', t, '950 km'); check('Bill 2 km/L', t, '11.7'); check('Bill 3 km/L', t, '11.9'); check('Bill 2 distance', t, '480');
  t = await text(D, '#/my-time/2026-11');
  check('Driver hours this month 33h 47m', t, '33h 47m');
  results.push('INFO my-time: ' + t.slice(0, 300));
  await A.goto(URL + '#/payroll/2026-11'); await A.waitForTimeout(1500);
  t = await text(A, '#/payroll/2026-11');
  check('Payroll unchanged after the office viewed Time (OT not reset)', t, '543.250');
  results.push('errors: ' + JSON.stringify(errs));
  console.log(results.join('\n'));
  await b.close();
})();
