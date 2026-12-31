'use strict';

/* Budgeto — storage.
   Reads and writes localStorage and owns the schema migration.
   No DOM access. A storage backend can be injected for unit tests. */

const TXN_KEY = 'budgeto.transactions.v1';       // key name kept stable across schema changes
const TXN_BACKUP_KEY = TXN_KEY + '.backup';      // safety copies of raw data
const PREF_KEY = 'budgeto.prefs.v1';

const SCHEMA_VERSION = 2; // v1: bare array, decimal `amount`. v2: envelope, integer `amountC`.

/* Accepts a v1 entry (decimal pesos) or a v2 entry (whole centavos) and
   returns a canonical v2 entry, or null when the entry is not usable. */
function normalizeEntry(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  if (typeof t.id !== 'string' || !/^[\w-]+$/.test(t.id)) return null;
  const type = t.type === 'income' || t.type === 'expense' ? t.type : null;
  if (!type) return null;
  if (typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return null;
  let cents;
  if (typeof t.amountC === 'number' && isFinite(t.amountC)) {
    cents = Math.round(t.amountC); // already whole centavos
  } else if (typeof t.amount === 'number' && isFinite(t.amount)) {
    cents = Math.round(t.amount * 100); // legacy decimal pesos (1420.5 -> 142050)
  } else {
    return null;
  }
  if (!(cents > 0)) return null;
  return {
    id: t.id,
    type,
    amountC: cents,
    category: String(t.category == null ? '' : t.category),
    date: t.date,
    note: String(t.note == null ? '' : t.note) || 'No description',
    createdAt: typeof t.createdAt === 'number' && isFinite(t.createdAt) ? t.createdAt : 0,
    ...(t.sample === true ? { sample: true } : {}),
    ...repeatFields(t)
  };
}

class Store {
  /* storage: injectable backend with getItem/setItem (defaults to localStorage). */
  constructor(storage) {
    this.storage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  }
  /* Returns the entries, [] when the data was unreadable, or null when this
     browser has never saved anything (first use). Migrates v1 data in place,
     keeping a copy of the original raw payload in the backup key. */
  load() {
    if (!this.storage) return null;
    let raw = null;
    try { raw = this.storage.getItem(TXN_KEY); } catch { return null; }
    if (!raw) return null;
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }

    const isLegacyArray = Array.isArray(data);
    const isEnvelope = data && typeof data === 'object' && !isLegacyArray && Array.isArray(data.entries);
    if (!isLegacyArray && !isEnvelope) {
      /* Unreadable — keep a copy, start clean, never throw away silently. */
      this.snapshot(raw);
      return [];
    }

    const incoming = isLegacyArray ? data : data.entries;
    const good = [];
    for (const t of incoming) {
      const n = normalizeEntry(t);
      if (n) good.push(n);
    }
    /* Anything we repaired or migrated is backed up as the exact original text. */
    if (isLegacyArray || good.length !== incoming.length) this.snapshot(raw);
    if (isLegacyArray) this.save(good); // run the v1 -> v2 migration once
    return good;
  }
  snapshot(raw) {
    try { this.storage.setItem(TXN_BACKUP_KEY, raw); } catch { /* best effort */ }
  }
  save(list) {
    try {
      this.storage.setItem(TXN_KEY, JSON.stringify({ version: SCHEMA_VERSION, entries: list }));
      return true;
    } catch { return false; }
  }
  /* Safety copy kept before anything replaces the whole ledger. */
  saveBackup(list) {
    try {
      this.storage.setItem(TXN_BACKUP_KEY, JSON.stringify({ version: SCHEMA_VERSION, entries: list }));
      return true;
    } catch { return false; }
  }
  clearBackup() {
    try { this.storage.removeItem(TXN_BACKUP_KEY); } catch { /* best effort */ }
  }
  loadPrefs() {
    if (!this.storage) return {};
    try { return JSON.parse(this.storage.getItem(PREF_KEY) || '{}') || {}; }
    catch { return {}; }
  }
  savePrefs(obj) {
    if (!this.storage) return;
    try { this.storage.setItem(PREF_KEY, JSON.stringify(obj)); } catch { /* ignore */ }
  }
}
