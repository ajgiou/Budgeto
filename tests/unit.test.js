'use strict';

/* Budgeto unit tests — money, dates, totals, migration, import, export.
   Pure Node, no dependencies, no DOM. Run: node tests/unit.test.js */

const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = require('path').join(__dirname, '..');

/* Load money.js + storage.js (no DOM needed) into a sandbox and export them. */
const ctx = vm.createContext({ console });
const source = ['money.js', 'storage.js']
  .map(f => fs.readFileSync(require('path').join(ROOT, f), 'utf8'))
  .join('\n;\n');
vm.runInContext(source + '\n;globalThis.__x = { Money, Dates, Store, TXN_KEY, TXN_BACKUP_KEY, PREF_KEY,' +
  ' SCHEMA_VERSION, normalizeEntry, parseCSV, parseBackupPayload, planImport, sanitizeCsvRow,' +
  ' sanitizeBackupTxn, buildCsv, buildBackupPayload, categoryFromName, normalizeDate, normalizeType,' +
  ' parseCsvAmount, stripFormulaGuard, validIsoDate, fingerprint, computeModel, uid, clip,' +
  ' repeatFields, dateInMonth, materializeRepeats, limitState, goalProgress };', ctx);
const {
  Money, Dates, Store, TXN_KEY, TXN_BACKUP_KEY, SCHEMA_VERSION, normalizeEntry, parseCSV,
  parseBackupPayload, planImport, sanitizeCsvRow, sanitizeBackupTxn, buildCsv, buildBackupPayload,
  categoryFromName, normalizeDate, normalizeType, parseCsvAmount, stripFormulaGuard, validIsoDate,
  fingerprint, computeModel, uid, repeatFields, dateInMonth, materializeRepeats, limitState,
  goalProgress
} = ctx.__x;

let n = 0;
const ok = (name, cond) => { n++; assert.ok(cond, name); };
const norm = v => (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
const eq = (name, a, b) => { n++; assert.deepStrictEqual(norm(a), b, name + ' | got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); };

/* Fake localStorage for Store tests. */
function fakeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    _map: map
  };
}

/* ---------------- Money ---------------- */
eq('parse plain', Money.parse('250'), 250);
eq('parse commas', Money.parse('1,200.50'), 1200.5);
eq('parse peso sign', Money.parse('₱ 88.25'), 88.25);
eq('parse rejects letters', Money.parse('abc'), NaN);
eq('parse rejects 3 decimals', Money.parse('1.234'), NaN);
eq('parse rejects negative', Money.parse('-5'), NaN);
eq('parseToCentavos exact', Money.parseToCentavos('1420.5'), 142050);
eq('parseToCentavos 0.1+0.2 case', Money.parseToCentavos('0.3'), 30);
eq('parse rejects 3 decimals (form rule; noise is rounded at migration)', Money.parse('1420.499999'), NaN);
eq('parseToCentavos rejects garbage', Money.parseToCentavos('abc'), NaN);
eq('fmt groups', Money.fmt(123456789), '1,234,567.89');
eq('peso positive', Money.peso(142050), '₱1,420.50');
eq('peso zero', Money.peso(0), '₱0.00');
eq('peso negative', Money.peso(-500), '\u2212₱5.00');
eq('signed income', Money.signed(250000, 'income'), '+₱2,500.00');
eq('signed expense', Money.signed(250000, 'expense'), '\u2212₱2,500.00');
eq('fromCentavos', Money.fromCentavos(142050), 1420.5);
ok('centavos stay exact at large sums',
  (() => { const t = Money.totals([{ type: 'income', amountC: 9999999900 }, { type: 'expense', amountC: 1 }]); return t.balanceC === 9999999899; })());

/* ---------------- Dates ---------------- */
eq('iso pads', Dates.iso(new Date(2026, 0, 5)), '2026-01-05');
eq('monthKey', Dates.monthKey('2026-12-30'), '2026-12');
eq('shift across year back', Dates.shift('2026-01', -1), '2025-12');
eq('shift across year forward', Dates.shift('2025-12', 1), '2026-01');
eq('label', Dates.label('2026-12'), 'December 2026');
eq('labelShort', Dates.labelShort('2026-12'), 'Dec 2026');
eq('label all', Dates.label('all'), 'All time');
ok('validIsoDate real', validIsoDate('2026-12-30'));
ok('validIsoDate rejects impossible', !validIsoDate('2026-02-30'));
ok('validIsoDate rejects range', !validIsoDate('1999-12-31'));
eq('normalizeDate iso', normalizeDate('2026-12-30'), '2026-12-30');
eq('normalizeDate slashed iso', normalizeDate('2026/12/30'), '2026-12-30');
eq('normalizeDate US', normalizeDate('12/30/2026'), '2026-12-30');
eq('normalizeDate EU unambiguous', normalizeDate('30/12/2026'), '2026-12-30');
eq('normalizeDate garbage', normalizeDate('not a date'), null);
eq('normalizeType income', normalizeType('Income'), 'income');
eq('normalizeType out', normalizeType('out'), 'expense');
eq('normalizeType bad', normalizeType('transfer'), null);
eq('parseCsvAmount plain', parseCsvAmount('1420.50'), 1420.5);
eq('parseCsvAmount guard', parseCsvAmount("'+100"), 100);
eq('parseCsvAmount bad comma', parseCsvAmount('1,42'), NaN);
eq('stripFormulaGuard =', stripFormulaGuard("'=sum(A1)"), '=sum(A1)');
eq('stripFormulaGuard keeps apostrophes', stripFormulaGuard("'twas"), "'twas");

/* ---------------- Totals / computeModel ---------------- */
const decTxns = [
  { id: 'a', type: 'income', amountC: 3750000, category: 'salary', date: '2026-12-08', note: 'Salary', createdAt: 1 },
  { id: 'b', type: 'expense', amountC: 900000, category: 'rent', date: '2026-12-18', note: 'Upa', createdAt: 2 },
  { id: 'c', type: 'expense', amountC: 200000, category: 'savings', date: '2026-12-15', note: 'Ipon', createdAt: 3 },
  { id: 'd', type: 'expense', amountC: 616725, category: 'food', date: '2026-12-30', note: 'Groceries', createdAt: 4 },
  { id: 'e', type: 'expense', amountC: 500000, category: 'rent', date: '2026-11-01', note: 'Last month', createdAt: 5 }
];
eq('Money.totals sums centavos', Money.totals(decTxns), { incomeC: 3750000, expenseC: 2216725, balanceC: 1533275 });
const m = computeModel({ transactions: decTxns, period: '2026-12', category: 'all', query: '' });
eq('totals: income', m.totals.incomeC, 3750000);
eq('totals: spent excludes savings', m.totals.spentC, 1516725);
eq('totals: saved separate', m.totals.savedC, 200000);
eq('totals: balance = in − out − saved', m.totals.balanceC, 2033275);
eq('all-time balance includes savings', m.allBalanceC, 1533275);
eq('breakdown excludes savings', m.breakdown.map(r => r.cat.id), ['rent', 'food']);
eq('trend buckets exclude savings', m.byMonth.get('2026-12'), { income: 3750000, expense: 1516725 });
eq('picker has months', m.pickerMonths.includes('2026-12') && m.pickerMonths.includes('2026-11'), true);
const mAll = computeModel({ transactions: decTxns, period: 'all', category: 'all', query: '' });
eq('all-time spent also excludes savings', mAll.totals.spentC, 2016725);
ok('overspend gives negative balance', computeModel({
  transactions: [{ id: 'x', type: 'expense', amountC: 100, category: 'food', date: '2026-12-01', note: 'x', createdAt: 1 }],
  period: '2026-12', category: 'all', query: ''
}).totals.balanceC === -100);
eq('empty ledger', computeModel({ transactions: [], period: '2026-12', category: 'all', query: '' }).totals,
  { incomeC: 0, spentC: 0, savedC: 0, balanceC: 0 });

/* ---------------- Migration (Store + normalizeEntry) ---------------- */
const v1Payload = JSON.stringify([
  { id: 'old1', type: 'expense', amount: 1420.5, category: 'food', date: '2026-12-01', note: 'Old', createdAt: 1700000000000 },
  { id: 'old2', type: 'income', amount: 0.3, category: 'salary', date: '2026-12-02', note: 'Pay', createdAt: 1700000000001 },
  { id: 'old3', type: 'expense', amount: 99.9999, category: 'load', date: '2026-12-03', note: 'Rounding', createdAt: 1700000000002 }
]);
{
  const s = fakeStorage({ [TXN_KEY]: v1Payload });
  const store = new Store(s);
  const entries = store.load();
  n++;
  assert.ok(Array.isArray(entries) && entries.length === 3, 'migration keeps every valid entry');
  eq('migrated centavos 1420.5', entries[0].amountC, 142050);
  eq('migrated centavos 0.3 exact', entries[1].amountC, 30);
  eq('migrated centavos rounds float noise', entries[2].amountC, 10000);
  ok('migrated entries carry no decimal amount', !('amount' in entries[0]));
  ok('original raw data kept as a copy',
    s.getItem(TXN_BACKUP_KEY) === v1Payload);
  ok('storage now holds the v2 envelope',
    JSON.parse(s.getItem(TXN_KEY)).version === SCHEMA_VERSION);
  const second = new Store(s).load();
  eq('migration is idempotent', second.map(t => t.amountC), [142050, 30, 10000]);
  ok('idempotent load did not overwrite the original backup', s.getItem(TXN_BACKUP_KEY) === v1Payload);
}
{
  const s = fakeStorage({ [TXN_KEY]: JSON.stringify([
    { id: 'bad id!', type: 'expense', amount: 5, date: '2026-12-01' },
    { id: 'ok', type: 'expense', amount: 10, date: '2026-12-01', note: 'fine' },
    { id: 'noAmt', type: 'expense', date: '2026-12-01', note: 'x' },
    { id: 'badDate', type: 'expense', amount: 3, date: '12/2026', note: 'x' },
    { id: 'badType', type: 'transfer', amount: 3, date: '2026-12-01', note: 'x' }
  ]) });
  const entries = new Store(s).load();
  eq('invalid entries dropped on migration', entries.map(t => t.id), ['ok']);
  ok('repaired data backed up', s.getItem(TXN_BACKUP_KEY) !== null);
}
{
  const s = fakeStorage({ [TXN_KEY]: '{oops not json' });
  const entries = new Store(s).load();
  eq('corrupt payload starts clean', entries, []);
  ok('corrupt payload backed up first', s.getItem(TXN_BACKUP_KEY) === '{oops not json');
}
eq('missing key means first use', new Store(fakeStorage()).load(), null);
eq('v2 envelope round-trips', (() => {
  const s = fakeStorage();
  const store = new Store(s);
  store.save([{ id: 'r1', type: 'income', amountC: 500, category: 'gift', date: '2026-12-24', note: 'x', createdAt: 9 }]);
  const back = store.load();
  return [back.length, back[0].amountC, back[0].createdAt];
})(), [1, 500, 9]);
eq('normalizeEntry keeps sample flag', normalizeEntry({ id: 's', type: 'expense', amount: 5, date: '2026-12-01', sample: true }).sample, true);
eq('normalizeEntry rejects junk', normalizeEntry('nope'), null);
eq('prefs round-trip', (() => {
  const s = fakeStorage();
  const store = new Store(s);
  store.savePrefs({ theme: 'dark', onboarded: true });
  const p = new Store(s).loadPrefs();
  return [p.theme, p.onboarded];
})(), ['dark', true]);

/* ---------------- Import ---------------- */
eq('parseCSV basic', parseCSV('a,b\r\nc,d\r\n'), [['a', 'b'], ['c', 'd']]);
eq('parseCSV quoted', parseCSV('"x,1","he said ""hi"""\r\n'), [['x,1', 'he said "hi"']]);
eq('parseCSV newline in quotes', parseCSV('"l1\nl2",b'), [['l1\nl2', 'b']]);
eq('parseCSV BOM', parseCSV('\ufeffDate,Type\r\n'), [['Date', 'Type']]);
const goodRow = sanitizeCsvRow({ date: '2026-12-30', type: 'expense', category: 'Food & Groceries', amount: '250.00', note: 'Lunch' });
ok('csv row becomes centavos', goodRow.txn.amountC === 25000);
eq('csv row maps category', goodRow.txn.category, 'food');
eq('csv skip zero', sanitizeCsvRow({ date: '2026-12-30', type: 'expense', category: 'food', amount: '0.00', note: 'x' }).skip,
  'Amount must be more than 0 ("0.00")');
eq('csv skip huge', sanitizeCsvRow({ date: '2026-12-30', type: 'expense', category: 'food', amount: '999999999', note: 'x' }).skip,
  'Amount is too large ("999999999")');
eq('csv empty note default', sanitizeCsvRow({ date: '2026-12-30', type: 'expense', category: 'food', amount: '1', note: '' }).txn.note, 'No description');
eq('csv formula note restored', sanitizeCsvRow({ date: '2026-12-30', type: 'expense', category: 'food', amount: '1', note: "'=goat" }).txn.note, '=goat');
const v1BackupRow = sanitizeBackupTxn({ id: 'v1-1', type: 'expense', amount: 12.34, category: 'food', date: '2026-12-05', note: 'old backup' });
eq('v1 backup amount converted', v1BackupRow.txn.amountC, 1234);
eq('v1 backup id kept', v1BackupRow.txn.id, 'v1-1');
eq('v2 backup amount kept', sanitizeBackupTxn({ id: 'v2', type: 'income', amountC: 2500000, category: 'salary', date: '2026-12-08', note: 'S' }).txn.amountC, 2500000);
ok('backup sample flag stripped', !('sample' in sanitizeBackupTxn({ id: 's', type: 'expense', amountC: 5, date: '2026-12-01', sample: true }).txn));
ok('backup bad version of entry skipped', !!sanitizeBackupTxn({ type: 'income', amountC: 5, date: '20260101' }).skip);
eq('parseBackupPayload v1 ok', parseBackupPayload('{"app":"budgeto","version":1,"transactions":[]}').transactions.length, 0);
eq('parseBackupPayload v2 ok', parseBackupPayload('{"app":"budgeto","version":2,"transactions":[1]}').transactions.length, 1);
eq('parseBackupPayload future refused', parseBackupPayload('{"version":9,"transactions":[]}').error, 'newer-version');
eq('parseBackupPayload garbage refused', parseBackupPayload('hello').error, 'not-json');
eq('parseBackupPayload not a backup refused', parseBackupPayload('{"foo":1}').error, 'not-backup');

const existing = [{ id: 'e1', type: 'expense', amountC: 25000, category: 'food', date: '2026-12-30', note: 'Lunch', createdAt: 1 }];
const csvRows = [
  { label: 'Row 2', raw: { date: '2026-12-30', type: 'expense', category: 'Food & Groceries', amount: '250.00', note: 'Lunch' } },
  { label: 'Row 3', raw: { date: '2026-12-30', type: 'expense', category: 'Food & Groceries', amount: '250.00', note: 'Lunch' } },
  { label: 'Row 4', raw: { date: '2026-12-31', type: 'income', category: 'Salary', amount: '1000', note: 'Pay' } },
  { label: 'Row 5', raw: { date: 'xx', type: 'expense', category: 'Food', amount: '1', note: 'Bad date' } }
];
const plan = planImport(csvRows, 'csv', existing);
eq('plan: duplicates skipped', plan.add.length, 1);
eq('plan: skip reasons counted', plan.skips.length, 3);
ok('plan: ledger-duplicate reason', plan.skips.every(s => !s.reason.includes('twice in this file')));
eq('plan: added entry is centavos', plan.add[0].amountC, 100000);
const twinPlan = planImport([
  { label: 'Row 2', raw: { date: '2027-01-05', type: 'expense', category: 'food', amount: '50', note: 'Twin' } },
  { label: 'Row 3', raw: { date: '2027-01-05', type: 'expense', category: 'food', amount: '50', note: 'Twin' } }
], 'csv', existing);
eq('plan: twin rows -> one add', twinPlan.add.length, 1);
ok('plan: within-file duplicate has its own reason', twinPlan.skips[0].reason.includes('twice in this file'));
eq('plan json duplicate by id', planImport(
  [{ label: 'E1', raw: { id: 'e1', type: 'expense', amount: 250, date: '2026-12-30', note: 'Lunch' } }],
  'json', existing).skips.length, 1);
const twin = id => ({ id, type: 'expense', amountC: 1300, category: 'transport', date: '2027-02-01', note: 'Jeep' });
const asRows = list => list.map(raw => ({ label: raw.id, raw }));
eq('restore keeps equal entries with different ids', planImport(asRows([twin('a'), twin('b')]), 'json', []).add.length, 2);
eq('restore adds only the missing twin', planImport(asRows([twin('b'), twin('a')]), 'json', [twin('a')]).add.length, 1);
const movedParent = Object.assign(twin('p'), { date: '2027-01-05', repeat: 'monthly' });
const moved = Object.assign(twin('o'), { date: '2027-03-01', seriesId: 'p', seriesOfMonth: '2027-02' });
eq('moved occurrence is not recreated', materializeRepeats([movedParent, moved], '2027-02').created.length, 0);
eq('legacy savings name maps', categoryFromName('Savings & IP Fund', 'expense').id, 'savings');
ok('legacy alias no repair', !categoryFromName('Savings & IP Fund', 'expense').repaired);
eq('new savings name maps', categoryFromName('Savings / Ipon', 'expense').id, 'savings');
eq('legacy name wrong type -> other', categoryFromName('Savings & IP Fund', 'income'), { id: 'other-in', repaired: true });

/* ---------------- Export ---------------- */
{
  const txns = [
    { id: 'b', type: 'expense', amountC: 25000, category: 'food', date: '2026-12-30', note: 'B row', createdAt: 2 },
    { id: 'a', type: 'income', amountC: 100000, category: 'salary', date: '2026-12-30', note: 'A row', createdAt: 1 },
    { id: 's', type: 'expense', amountC: 999, category: 'food', date: '2026-12-29', note: 'sample', createdAt: 3, sample: true }
  ];
  const csv = buildCsv(txns);
  const lines = csv.split('\r\n');
  eq('csv header', lines[0], '"Date","Type","Category","Amount PHP","Description"');
  eq('csv sorted by date then createdAt', lines[1].includes('"A row"'), true);
  eq('csv centavos formatted', lines[1].includes('"1000.00"'), true);
  eq('csv 250 row', lines[2].includes('"250.00"') && lines[2].includes('"B row"'), true);
  ok('csv excludes samples', !csv.includes('sample'));
  const guarded = buildCsv([{ id: 'g', type: 'expense', amountC: 100, category: 'food', date: '2026-12-30', note: '=1+1 danger', createdAt: 1 }]);
  ok('csv formula guard', guarded.includes('"\'=1+1 danger"'));
  const quotedNote = buildCsv([{ id: 'q', type: 'expense', amountC: 100, category: 'food', date: '2026-12-30', note: 'Quoted "note" here', createdAt: 1 }]);
  ok('csv quotes doubled', quotedNote.includes('"Quoted ""note"" here"'));
  const payload = buildBackupPayload(txns, '2026-12-30T00:00:00.000Z');
  eq('backup version', payload.version, 2);
  eq('backup app tag', payload.app, 'budgeto');
  eq('backup exportedAt passthrough', payload.exportedAt, '2026-12-30T00:00:00.000Z');
  eq('backup excludes samples', payload.transactions.length, 2);
  ok('backup carries centavos', payload.transactions.every(t => Number.isInteger(t.amountC) && !('amount' in t)));
  ok('backup keeps ids', payload.transactions.map(t => t.id).join() === 'a,b');
}

/* uid sanity */
ok('uid shape', /^[\w-]+$/.test(uid()) && uid() !== uid());

/* ---------------- Phase 4: currency ---------------- */
eq('default currency is peso', Money.currency().code, 'PHP');
Money.setCurrency('USD');
eq('peso uses the chosen symbol', Money.peso(142050), '$1,420.50');
eq('signed uses the chosen symbol', Money.signed(100, 'income'), '+$1.00');
eq('csv header follows the currency', buildCsv([{ id: 'x', type: 'expense', amountC: 100, category: 'food', date: '2026-12-30', note: 'x', createdAt: 1 }]).includes('"Amount USD"'), true);
Money.setCurrency('PHP');
eq('currency switch does not convert amounts', Money.peso(142050), '₱1,420.50');
ok('unknown currency code ignored', (Money.setCurrency('XXX'), Money.currency().code === 'PHP'));

/* ---------------- Phase 4: date format ---------------- */
eq('MDY: 05/03/2026 is May 3', normalizeDate('05/03/2026', false), '2026-05-03');
eq('DMY: 05/03/2026 is Mar 5', normalizeDate('05/03/2026', true), '2026-03-05');
eq('unambiguous date unaffected by dayFirst', normalizeDate('30/12/2026', true), '2026-12-30');
ok('headline MDY', /^Today [A-Z][a-z]{2} \d{1,2}$/.test(Dates.headline(Dates.today(), false)));
ok('headline DMY', /^Today \d{1,2} [A-Z][a-z]{2}$/.test(Dates.headline(Dates.today(), true)));
ok('headline with other year DMY', Dates.headline('2025-01-05', true).includes('5 Jan 2025'));

/* ---------------- Phase 4: repeating entries ---------------- */
eq('repeatFields keeps valid monthly', repeatFields({ repeat: 'monthly' }), { repeat: 'monthly' });
eq('repeatFields drops junk repeat', repeatFields({ repeat: 'weekly' }), {});
eq('repeatFields validates seriesSkipped', repeatFields({ seriesSkipped: ['2026-12', 'x', 5, '2026-13'] }), { seriesSkipped: ['2026-12'] });
eq('dateInMonth clamps to month length', dateInMonth('2026-02', '2026-01-31'), '2026-02-28');

const rentParent = { id: 'rent1', type: 'expense', amountC: 900000, category: 'rent', date: '2025-10-05', note: 'Upa', createdAt: 1, repeat: 'monthly' };
const res1 = materializeRepeats([rentParent], '2025-12');
eq('fills elapsed months plus none beyond current', res1.created.length, 2);
eq('occurrence months', res1.created.map(t => t.seriesOfMonth), ['2025-11', '2025-12']);
eq('occurrence day follows the parent', res1.created[0].date, '2025-11-05');
eq('occurrence keeps amountC', res1.created[0].amountC, 900000);
ok('occurrence links to parent', res1.created.every(t => t.seriesId === 'rent1'));
ok('parent keeps repeat flag', res1.transactions[0].repeat === 'monthly');
const res2 = materializeRepeats(res1.transactions, '2025-12');
eq('second run adds nothing', res2.created.length, 0);
const manual = { id: 'manual', type: 'expense', amountC: 900000, category: 'rent', date: '2026-01-05', note: 'Upa', createdAt: 9 };
const res3 = materializeRepeats([rentParent, manual], '2026-01');
eq('earlier months still fill', res3.created.length, 2);
ok('manual entry covering a month prevents a duplicate', res3.created.every(t => t.seriesOfMonth !== '2026-01'));
const skipParent = Object.assign({}, rentParent, { seriesSkipped: ['2025-11'] });
const res4 = materializeRepeats([skipParent], '2025-12');
eq('skipped month not recreated', res4.created.map(t => t.seriesOfMonth), ['2025-12']);
const futureParent = Object.assign({}, rentParent, { date: '2026-06-05' });
eq('future parent fills nothing yet', materializeRepeats([futureParent], '2025-12').created.length, 0);
const day31 = { id: 'm31', type: 'expense', amountC: 100, category: 'food', date: '2026-01-31', note: 'x', createdAt: 1, repeat: 'monthly' };
eq('Jan 31 clamps to Feb 28', materializeRepeats([day31], '2026-02').created[0].date, '2026-02-28');

/* ---------------- Phase 4: limits ---------------- */
eq('no limit', limitState(50000, null), { ratio: null, near: false, over: false });
eq('limit 0 ignored', limitState(50000, 0), { ratio: null, near: false, over: false });
eq('under limit', limitState(50000, 100000).near, false);
eq('80% is near', limitState(80000, 100000).near, true);
eq('79.9% not near', limitState(79900, 100000).near, false);
eq('100% is near, not over', (() => { const s = limitState(100000, 100000); return s.near && !s.over; })(), true);
eq('past limit is over', limitState(100001, 100000).over, true);

/* ---------------- Phase 4: savings goals ---------------- */
const goals = [{ id: 'g1', name: 'Emergency fund', targetC: 500000, startedOn: '2025-11' }];
const goalTxns = [
  { id: 's1', type: 'expense', amountC: 100000, category: 'savings', date: '2025-10-05', note: 'before the goal', createdAt: 1 },
  { id: 's2', type: 'expense', amountC: 200000, category: 'savings', date: '2025-11-15', note: 'deposit', createdAt: 2 },
  { id: 's3', type: 'expense', amountC: 150000, category: 'savings', date: '2025-12-05', note: 'deposit', createdAt: 3 },
  { id: 's4', type: 'expense', amountC: 900000, category: 'rent', date: '2025-12-05', note: 'not savings', createdAt: 4 }
];
const prog = goalProgress(goals, goalTxns);
eq('goal counts deposits from its start month', prog[0].savedC, 350000);
eq('goal pct', prog[0].pct, 70);
ok('goal not reached', !prog[0].reached);
const done = goalProgress([{ id: 'g2', name: 'x', targetC: 300000, startedOn: '2025-11' }], goalTxns);
ok('goal reached', done[0].reached && done[0].pct === 100);
eq('no goals -> empty', goalProgress([], goalTxns).length, 0);

/* ---------------- Phase 4: repeat fields survive storage + backup ---------------- */
ok('normalizeEntry keeps repeat + series', (() => {
  const n = normalizeEntry({ id: 'r1', type: 'expense', amountC: 900000, date: '2025-10-05', repeat: 'monthly', seriesId: 'p1', seriesOfMonth: '2025-11', seriesSkipped: ['2025-09', 'junk'] });
  return n.repeat === 'monthly' && n.seriesId === 'p1' && n.seriesOfMonth === '2025-11' && JSON.stringify(n.seriesSkipped) === '["2025-09"]';
})());
ok('normalizeEntry strips junk series', (() => {
  const n = normalizeEntry({ id: 'r2', type: 'expense', amountC: 5, date: '2025-10-05', repeat: 'weekly', seriesId: 'bad id!', seriesOfMonth: '2025-1' });
  return !('repeat' in n) && !('seriesId' in n) && !('seriesOfMonth' in n);
})());
ok('backup payload carries repeat fields', (() => {
  const p = buildBackupPayload([rentParent, Object.assign({}, rentParent, { id: 'occ', seriesId: 'rent1', seriesOfMonth: '2025-11' })], 'x');
  const parent = p.transactions.find(t => t.id === 'rent1');
  const occ = p.transactions.find(t => t.id === 'occ');
  return parent.repeat === 'monthly' && occ.seriesId === 'rent1' && occ.seriesOfMonth === '2025-11';
})());
ok('backup import restores a series parent', (() => {
  const r = sanitizeBackupTxn({ id: 'p9', type: 'expense', amountC: 900000, category: 'rent', date: '2025-10-05', note: 'Upa', repeat: 'monthly' });
  return r.txn.repeat === 'monthly' && !r.txn.seriesId;
})());

ok('backup keeps goals and limits, drops junk', (() => {
  const prefs = { limits: { food: 500, nope: 1 }, goals: [{ id: 'g1', name: 'Fund', targetC: 900, startedOn: '2026-12' }, { id: 'bad' }] };
  const r = parseBackupPayload(JSON.stringify(buildBackupPayload([], 'x', prefs)));
  return JSON.stringify(r.plans.limits) === '{"food":500}' && r.plans.goals.length === 1;
})());

console.log('UNIT OK —', n, 'assertions passed (money, dates, totals, migration, import, export, repeats, limits, goals, currency)');
