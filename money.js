'use strict';

/* Budgeto — money & dates.
   Pure calculation and domain data. No DOM access in this file, so it can be
   unit-tested headless. All amounts are whole centavos (integer ₱ × 100). */

const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const CATEGORIES = [
  { id: 'food',      name: 'Food & Groceries',    type: 'expense', icon: 'food',      color: '#b4632a', hint: 'Ulam, rice, groceries, merienda…' },
  { id: 'transport', name: 'Transport',           type: 'expense', icon: 'transport', color: '#1f6fb2', hint: 'Jeepney, tricycle, MRT/LRT, Grab…' },
  { id: 'load',      name: 'Load & Mobile',       type: 'expense', icon: 'phone',     color: '#5a7d9a', hint: 'Promo load, data, Wi-Fi…' },
  { id: 'utilities', name: 'Utilities',           type: 'expense', icon: 'bolt',      color: '#a8791f', hint: 'Meralco, Maynilad, internet…' },
  { id: 'rent',      name: 'Rent & Housing',      type: 'expense', icon: 'home',      color: '#3f6d5b', hint: 'Upa, bedspace, condo dues, association fees…' },
  { id: 'health',    name: 'Health & Medicine',   type: 'expense', icon: 'health',    color: '#b23a48', hint: 'Pharmacy, clinic, check-up…' },
  { id: 'education', name: 'School & Tuition',    type: 'expense', icon: 'education', color: '#6a5a95', hint: 'Tuition, projects, books…' },
  { id: 'savings',   name: 'Savings / Ipon',      type: 'expense', icon: 'savings',   color: '#2e7d6b', hint: 'Bank deposit, ipon, paluwagan, alkansya…' },
  { id: 'other-out', name: 'Other',               type: 'expense', icon: 'dots',      color: '#7b848f', hint: 'Anything that does not fit above' },
  { id: 'salary',    name: 'Salary',              type: 'income',  icon: 'salary',    color: '#12795a', hint: 'Take-home pay, sweldo…' },
  { id: 'allowance', name: 'Allowance & Bonus',   type: 'income',  icon: 'allowance', color: '#0f5fa8', hint: '13th month, per diem, allowance…' },
  { id: 'business',  name: 'Business / Side Job', type: 'income',  icon: 'business',  color: '#5e7a3a', hint: 'Online sell, freelance, tubo…' },
  { id: 'gift',      name: 'Gift & Pasalubong',   type: 'income',  icon: 'gift',      color: '#a4553f', hint: 'Birthday money, pasalubong…' },
  { id: 'other-in',  name: 'Other income',        type: 'income',  icon: 'dots',      color: '#7b848f', hint: 'Refund, sale of old stuff…' }
];
const CAT_BY_ID = new Map(CATEGORIES.map(c => [c.id, c]));
const FALLBACK_CAT = { id: 'other', name: 'Other', icon: 'dots', color: '#7b848f' };
/* Older exports and backups called the savings category "Savings & IP Fund";
   those files must still import into the same category. */
const CAT_ALIASES = new Map([['savings & ip fund', 'savings']]);

const AMOUNT_CAP = 99999999;      // pesos, matches the form's validation
const DATE_MIN = '2000-01-01';
const DATE_MAX = '2100-12-31';

/* Currency is a display choice — switching never converts stored amounts. */
const CURRENCIES = {
  PHP: { code: 'PHP', symbol: '₱', label: 'Philippine peso (₱)' },
  USD: { code: 'USD', symbol: '$', label: 'US dollar ($)' },
  EUR: { code: 'EUR', symbol: '€', label: 'Euro (€)' },
  GBP: { code: 'GBP', symbol: '£', label: 'Pound sterling (£)' },
  JPY: { code: 'JPY', symbol: '¥', label: 'Japanese yen (¥)' },
  SGD: { code: 'SGD', symbol: 'S$', label: 'Singapore dollar (S$)' }
};
let CURRENCY = CURRENCIES.PHP;

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const clip = (s, n = 40) => {
  s = String(s == null ? '' : s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

class Dates {
  static iso(d) {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + String(d.getDate()).padStart(2, '0');
  }
  static today() { return Dates.iso(new Date()); }
  static parse(iso) {
    const p = String(iso || '').split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) || 1);
  }
  static monthKey(iso) { return String(iso || '').slice(0, 7); }
  static monthKeyOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  static label(key) {
    if (key === 'all') return 'All time';
    const p = key.split('-');
    return MONTHS_FULL[Number(p[1]) - 1] + ' ' + p[0];
  }
  static labelShort(key) {
    if (key === 'all') return 'All time';
    const p = key.split('-');
    return MONTHS_ABBR[Number(p[1]) - 1] + ' ' + p[0];
  }
  static shift(key, delta) {
    const p = key.split('-');
    return Dates.monthKeyOf(new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1));
  }
  static headline(iso, dayFirst) {
    const d = Dates.parse(iso);
    const t = Dates.parse(Dates.today());
    const diff = Math.round((t - d) / 86400000);
    const rel = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday'
      : diff === -1 ? 'Tomorrow' : DAYS_ABBR[d.getDay()] + ',';
    const monthDay = dayFirst
      ? d.getDate() + ' ' + MONTHS_ABBR[d.getMonth()]
      : MONTHS_ABBR[d.getMonth()] + ' ' + d.getDate();
    return rel + ' ' + monthDay +
      (d.getFullYear() !== t.getFullYear() ? (dayFirst ? ' ' : ', ') + d.getFullYear() : '');
  }
}

/* All values passed in and out are whole centavos (integers). */
class Money {
  static setCurrency(code) { if (CURRENCIES[code]) CURRENCY = CURRENCIES[code]; }
  static currency() { return CURRENCY; }
  static fmt(centavos) {
    return (Math.abs(Number(centavos) || 0) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }
  static peso(centavos) {
    const n = Number(centavos) || 0;
    return (n < 0 ? '\u2212' + CURRENCY.symbol : CURRENCY.symbol) + Money.fmt(n);
  }
  static signed(centavos, type) {
    return (type === 'income' ? '+' : '\u2212') + CURRENCY.symbol + Money.fmt(centavos);
  }
  static fromCentavos(centavos) { return (Number(centavos) || 0) / 100; }
  /* Form input ("1,200.50", "250", "₱ 88") -> pesos, up to 2 decimals. */
  static parse(raw) {
    let s = String(raw || '').replace(/\s/g, '').replace(/^₱/, '');
    if (s.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(s)) return NaN;
    s = s.replace(/,/g, '');
    if (!/^\d*(\.\d{0,2})?$/.test(s) || s === '' || s === '.') return NaN;
    return parseFloat(s);
  }
  static parseToCentavos(raw) {
    const pesos = Money.parse(raw);
    return Number.isNaN(pesos) ? NaN : Math.round(pesos * 100);
  }
  /* Sum a list of entries (centavos in, centavos out — integers add exactly). */
  static totals(list) {
    let inc = 0, exp = 0;
    for (const t of list) t.type === 'income' ? inc += t.amountC : exp += t.amountC;
    return { incomeC: inc, expenseC: exp, balanceC: inc - exp };
  }
}

/* ------------------------------------------------------------------
 * Import / export helpers (pure).
 * ------------------------------------------------------------------ */

/* The CSV export prefixes ' to cells a spreadsheet could read as a formula.
   Import strips exactly that mark. */
const stripFormulaGuard = s => String(s == null ? '' : s).replace(/^'(?=[=+\-@\t\r])/, '');

function validIsoDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Dates.iso(d) === iso && iso >= DATE_MIN && iso <= DATE_MAX;
}

function normalizeDate(raw, dayFirst) {
  const s = stripFormulaGuard(raw).trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) {
    const iso = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    return validIsoDate(iso) ? iso : null;
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    let a = Number(m[1]), b = Number(m[2]);
    let month, day;
    if (dayFirst) { month = b; day = a; }                    // D/M/YYYY preferred
    else { month = a; day = b; }                             // M/D/YYYY preferred
    if (month > 12 && day <= 12) { const t = month; month = day; day = t; } // the other reading, if only it is valid
    const iso = m[3] + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    return validIsoDate(iso) ? iso : null;
  }
  return null;
}

function normalizeType(raw) {
  const t = stripFormulaGuard(raw).trim().toLowerCase();
  return t === 'income' || t === 'in' ? 'income'
    : t === 'expense' || t === 'out' ? 'expense' : null;
}

function parseCsvAmount(raw) {
  const s = stripFormulaGuard(raw).trim()
    .replace(/^₱\s*/i, '')
    .replace(/^\+/, '')                     // a hand-typed "+100" is still 100
    .replace(/(\d),(?=\d{3}(\D|$))/g, '$1') // 1,420.50 -> 1420.50 (only real thousands groups)
    .replace(/\s/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return parseFloat(s);
}

function categoryFromName(rawName, type) {
  const key = stripFormulaGuard(rawName).trim().toLowerCase();
  if (key) {
    const byName = CATEGORIES.find(c => c.name.toLowerCase() === key);
    if (byName && byName.type === type) return { id: byName.id };
    const byId = CAT_BY_ID.get(key);
    if (byId && byId.type === type) return { id: byId.id };
    const alias = CAT_ALIASES.get(key);
    if (alias && CAT_BY_ID.get(alias) && CAT_BY_ID.get(alias).type === type) return { id: alias };
  }
  return { id: type === 'income' ? 'other-in' : 'other-out', repaired: true };
}

/* Stable fingerprint used to keep the same transaction out twice. */
const fingerprint = t => [t.date, t.type, Money.fromCentavos(t.amountC).toFixed(2), t.category,
  String(t.note).trim().toLowerCase().replace(/\s+/g, ' ')].join('|');

function quoted(raw) {
  const t = stripFormulaGuard(raw).trim();
  return t ? ` ("${clip(t, 24)}")` : '';
}

function sanitizeCsvRow(raw, opts) {
  const date = normalizeDate(raw.date, opts && opts.dayFirst);
  if (!date) return { skip: 'Unrecognized date' + quoted(raw.date) };
  const type = normalizeType(raw.type);
  if (!type) return { skip: 'Type must be income or expense' + quoted(raw.type) };
  const pesos = parseCsvAmount(raw.amount);
  if (Number.isNaN(pesos)) return { skip: 'Amount is not a number' + quoted(raw.amount) };
  if (pesos <= 0) return { skip: 'Amount must be more than 0' + quoted(raw.amount) };
  if (pesos > AMOUNT_CAP) return { skip: 'Amount is too large' + quoted(raw.amount) };
  const cat = categoryFromName(raw.category, type);
  const note = stripFormulaGuard(raw.note).trim().slice(0, 90) || 'No description';
  return {
    txn: { id: uid(), type, amountC: Math.round(pesos * 100), category: cat.id, date, note, createdAt: Date.now() },
    repaired: cat.repaired
  };
}

function sanitizeBackupTxn(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return { skip: 'Not an entry' };
  const type = t.type === 'income' || t.type === 'expense' ? t.type : null;
  if (!type) return { skip: 'Type must be income or expense' + (t.type != null ? ` ("${clip(String(t.type), 24)}")` : '') };
  /* v2 backups carry whole centavos; version-1 backups carry decimal pesos. */
  let cents = NaN;
  if (typeof t.amountC === 'number' && isFinite(t.amountC)) cents = Math.round(t.amountC);
  else if (typeof t.amount === 'number' && isFinite(t.amount)) cents = Math.round(t.amount * 100);
  if (!(cents > 0)) return { skip: 'Amount must be a positive number' };
  if (cents > AMOUNT_CAP * 100) return { skip: 'Amount is too large' };
  if (typeof t.date !== 'string' || !validIsoDate(t.date.trim())) {
    return { skip: 'Invalid date' + (t.date != null ? ` ("${clip(String(t.date), 24)}")` : '') };
  }
  const cat = CAT_BY_ID.get(t.category);
  const note = String(t.note == null ? '' : t.note).trim().slice(0, 90) || 'No description';
  const txn = {
    id: typeof t.id === 'string' && /^[\w-]+$/.test(t.id) ? t.id : uid(),
    type, amountC: cents,
    category: cat ? t.category : (type === 'income' ? 'other-in' : 'other-out'),
    date: t.date.trim(), note,
    createdAt: typeof t.createdAt === 'number' && isFinite(t.createdAt) ? t.createdAt : Date.now()
  };
  Object.assign(txn, repeatFields(t));
  return { txn, repaired: !cat };
}

/* Minimal RFC-4180-style CSV reader: handles quotes, "" escapes, CRLF, BOM. */
function parseCSV(text) {
  text = String(text).replace(/^\ufeff/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => !(r.length === 1 && String(r[0]).trim() === ''));
}

function parseBackupPayload(text) {
  let obj = null;
  try { obj = JSON.parse(String(text)); }
  catch { return { error: 'not-json' }; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !Array.isArray(obj.transactions)) {
    return { error: 'not-backup' };
  }
  if (typeof obj.version === 'number' && obj.version > 2) return { error: 'newer-version' };
  return { transactions: obj.transactions, plans: cleanPlans(obj) };
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/* Validated optional repeat-series fields, shared by storage and import. */
function repeatFields(t) {
  const out = {};
  if (t.repeat === 'monthly') out.repeat = 'monthly';
  if (typeof t.seriesId === 'string' && /^[\w-]+$/.test(t.seriesId)) out.seriesId = t.seriesId;
  if (typeof t.seriesOfMonth === 'string' && MONTH_KEY_RE.test(t.seriesOfMonth)) out.seriesOfMonth = t.seriesOfMonth;
  if (Array.isArray(t.seriesSkipped)) {
    const skipped = [...new Set(t.seriesSkipped.filter(m => typeof m === 'string' && MONTH_KEY_RE.test(m)))].slice(0, 120);
    if (skipped.length) out.seriesSkipped = skipped;
  }
  return out;
}

/* Same calendar day inside another month, clamped to the month's length. */
function dateInMonth(monthKey, isoDate) {
  const day = Math.max(1, Number(String(isoDate).slice(8, 10)) || 1);
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  const lastDay = new Date(year, month, 0).getDate();
  return monthKey + '-' + String(Math.min(day, lastDay)).padStart(2, '0');
}

/* Create the missing monthly occurrences for every entry marked
   repeat: 'monthly'. Runs are idempotent and never create the same
   entry twice: a month is skipped when the series already has it
   (seriesId + month) or when an existing entry matches it exactly
   (same date, type, amount, category and note). */
function materializeRepeats(transactions, currentMonth) {
  const list = transactions.slice();
  const created = [];
  const parents = list.filter(t => t.repeat === 'monthly');
  for (const parent of parents) {
    const skipped = new Set(parent.seriesSkipped || []);
    /* the parent itself covers its own month — occurrences start the next one */
    let month = Dates.shift(Dates.monthKey(parent.date), 1);
    while (month <= currentMonth) {
      if (!skipped.has(month)) {
        const hasOwn = list.some(t => t !== parent && t.seriesId === parent.id &&
          (t.seriesOfMonth || Dates.monthKey(t.date)) === month);
        if (!hasOwn) {
          const candidateDate = dateInMonth(month, parent.date);
          const ghost = { date: candidateDate, type: parent.type, amountC: parent.amountC,
            category: parent.category, note: parent.note };
          const coversIt = list.some(t => t !== parent && fingerprint(t) === fingerprint(ghost));
          if (!coversIt) {
            const occurrence = {
              id: uid(), type: parent.type, amountC: parent.amountC, category: parent.category,
              note: parent.note, date: candidateDate, createdAt: Date.now(),
              seriesId: parent.id, seriesOfMonth: month
            };
            list.push(occurrence);
            created.push(occurrence);
          }
        }
      }
      if (month === currentMonth) break;
      month = Dates.shift(month, 1);
    }
  }
  return { transactions: list, created };
}

/* Monthly category limit status. near = 80% or more, over = past the limit. */
function limitState(spentC, limitC) {
  if (!Number.isInteger(limitC) || limitC <= 0) return { ratio: null, near: false, over: false };
  const ratio = spentC / limitC;
  return { ratio, near: ratio >= 0.8, over: ratio > 1 };
}

/* Progress of each savings goal: deposits in the savings category made in
   the goal's start month or later count toward it. */
function goalProgress(goals, transactions) {
  return (goals || []).map(goal => {
    let savedC = 0;
    for (const t of transactions) {
      if (t.type === 'expense' && t.category === 'savings' &&
          Dates.monthKey(t.date) >= goal.startedOn) savedC += t.amountC;
    }
    const pct = goal.targetC > 0 ? Math.floor(savedC / goal.targetC * 100) : 0;
    return { goal, savedC, pct: Math.min(pct, 100), reached: savedC >= goal.targetC && goal.targetC > 0 };
  });
}

/* rows: [{ label, raw }] — returns the entries to add and why others were skipped. */
function planImport(rows, source, existing, opts) {
  const existingById = new Map(existing.map(t => [t.id, t]));
  /* How many ledger entries of each kind are not matched to a file row yet. */
  const unmatched = new Map();
  const count = (fp, d) => unmatched.set(fp, (unmatched.get(fp) || 0) + d);
  for (const t of existing) count(fingerprint(t), 1);
  /* Backup rows matched by id use up their ledger entry first. */
  if (source === 'json') {
    for (const id of new Set(rows.map(r => r.raw && r.raw.id))) {
      if (existingById.has(id)) count(fingerprint(existingById.get(id)), -1);
    }
  }
  const seen = new Set();   // backup: ids. CSV has no ids: fingerprints.
  const add = [];
  const skips = [];
  let repaired = 0;
  for (const { label, raw } of rows) {
    const res = source === 'json' ? sanitizeBackupTxn(raw) : sanitizeCsvRow(raw, opts);
    if (res.skip) { skips.push({ row: label, reason: res.skip }); continue; }
    const t = res.txn;
    const fp = fingerprint(t);
    const inLedger = source === 'json' && existingById.has(t.id);
    if (inLedger || unmatched.get(fp) > 0) {
      /* A backup row uses up its match. CSV rows never do (documented rule). */
      if (!inLedger && source === 'json') count(fp, -1);
      skips.push({ row: label, reason: 'Duplicate — this entry is already in your ledger' });
      continue;
    }
    /* Two equal backup entries with different ids are two real entries. */
    const key = source === 'json' ? t.id : fp;
    if (seen.has(key)) {
      skips.push({ row: label, reason: 'Duplicate — it appears twice in this file' });
      continue;
    }
    seen.add(key);
    if (res.repaired) repaired++;
    add.push(t);
  }
  return { add, skips, repaired };
}

/* ------------------------------------------------------------------
 * Export builders (pure). Sample entries never leave the app.
 * ------------------------------------------------------------------ */

function sortedForExport(transactions) {
  return transactions.filter(t => !t.sample).slice().sort((a, b) =>
    a.date === b.date ? (a.createdAt || 0) - (b.createdAt || 0) : (a.date < b.date ? -1 : 1));
}

function csvEscapeCell(cell) {
  const s = String(cell).replace(/^([=+\-@\t\r])/, "'$1");
  return '"' + s.replace(/"/g, '""') + '"';
}

function buildCsv(transactions) {
  const rows = [['Date', 'Type', 'Category', 'Amount ' + CURRENCY.code, 'Description']];
  for (const t of sortedForExport(transactions)) {
    const c = CAT_BY_ID.get(t.category) || FALLBACK_CAT;
    rows.push([t.date, t.type, c.name, Money.fromCentavos(t.amountC).toFixed(2), t.note]);
  }
  return rows.map(r => r.map(csvEscapeCell).join(',')).join('\r\n');
}

/* Keeps only usable limits and goals from a backup file. */
function cleanPlans(obj) {
  const cents = n => Number.isInteger(n) && n > 0 && n <= AMOUNT_CAP * 100;
  const limits = {};
  for (const [id, v] of Object.entries((obj && obj.limits) || {})) if (CAT_BY_ID.has(id) && cents(v)) limits[id] = v;
  const goals = (Array.isArray(obj && obj.goals) ? obj.goals : []).filter(g => g && /^[\w-]+$/.test(g.id) &&
    typeof g.name === 'string' && cents(g.targetC) && MONTH_KEY_RE.test(g.startedOn))
    .map(g => ({ id: g.id, name: g.name.slice(0, 40), targetC: g.targetC, startedOn: g.startedOn }));
  return { limits, goals };
}

function buildBackupPayload(transactions, exportedAt, prefs) {
  return {
    app: 'budgeto',
    version: 2,
    exportedAt,
    ...cleanPlans(prefs),
    transactions: sortedForExport(transactions).map(t => ({
      id: t.id, type: t.type, amountC: t.amountC, category: t.category,
      date: t.date, note: t.note, createdAt: t.createdAt,
      ...repeatFields(t)
    }))
  };
}

/* ------------------------------------------------------------------
 * The roll-up calculations behind the screen (pure).
 * Savings deposits are money set aside: out of "spent", out of the
 * breakdown and the meter, reported on their own. They still reduce
 * the balance: balance = income − spent − saved.
 * ------------------------------------------------------------------ */

function computeModel(state) {
  const s = state;
  const period = [];
  const months = new Set();
  const byMonth = new Map();
  const byCat = new Map();
  const counts = {};
  let income = 0, spent = 0, saved = 0, allIncome = 0, allExpense = 0;

  for (const t of s.transactions) {
    const mk = Dates.monthKey(t.date);
    months.add(mk);
    const isIn = t.type === 'income';
    const isSaved = !isIn && t.category === 'savings';
    if (isIn) allIncome += t.amountC; else allExpense += t.amountC;
    let bucket = byMonth.get(mk);
    if (!bucket) byMonth.set(mk, bucket = { income: 0, expense: 0 });
    if (isIn) bucket.income += t.amountC;
    else if (!isSaved) bucket.expense += t.amountC;
    if (s.period === 'all' || mk === s.period) {
      period.push(t);
      if (isIn) income += t.amountC;
      else if (isSaved) saved += t.amountC;
      else {
        spent += t.amountC;
        byCat.set(t.category, (byCat.get(t.category) || 0) + t.amountC);
      }
    }
  }

  const q = s.query.trim().toLowerCase();
  const visible = period.filter(t => {
    if (s.category !== 'all' && t.category !== s.category) return false;
    if (!q) return true;
    const cat = CAT_BY_ID.get(t.category);
    return t.note.toLowerCase().includes(q) || (cat && cat.name.toLowerCase().includes(q));
  }).sort((a, b) => {
    if (a.date === b.date) return (b.createdAt || 0) - (a.createdAt || 0);
    return a.date < b.date ? 1 : -1;
  });

  for (const t of period) counts[t.category] = (counts[t.category] || 0) + 1;
  if (s.category !== 'all' && !counts[s.category]) counts[s.category] = 0;

  const breakdown = [...byCat]
    .map(([id, value]) => ({ cat: CAT_BY_ID.get(id) || FALLBACK_CAT, value }))
    .sort((a, b) => b.value - a.value);

  const monthKeys = [...months, Dates.monthKeyOf(new Date())];
  if (s.period !== 'all') monthKeys.push(s.period);
  const pickerMonths = [...new Set(monthKeys)].sort().reverse();

  return {
    period,
    totals: {
      incomeC: income,
      spentC: spent,
      savedC: saved,
      balanceC: income - spent - saved
    },
    allBalanceC: allIncome - allExpense,
    visible,
    visibleTotals: Money.totals(visible),
    breakdown,
    byMonth,
    chipIds: Object.keys(counts).sort((a, b) => counts[b] - counts[a]),
    chipCounts: counts,
    pickerMonths
  };
}
