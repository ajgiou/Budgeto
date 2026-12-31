'use strict';

/* Budgeto browser tests — real page, real localStorage, opened from file://
   exactly like a user opening index.html from a folder.
   Covers: first use, add, edit, delete, undo, restore, migration.
   Dev-only: needs `npm install` (playwright) and `npx playwright install chromium`.
   Run: node tests/browser.test.js */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP = 'file://' + path.join(ROOT, 'index.html');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'budgeto-test-'));

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

async function freshPage(browser, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1200, height: 900 } });
  /* keep tests deterministic: no webfont network waits, capture downloads */
  await ctx.route('**/fonts.googleapis.com/**', r => r.abort());
  await ctx.route('**/fonts.gstatic.com/**', r => r.abort());
  await ctx.addInitScript(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = blob => { window.__blobs.push(blob); return orig(blob); };
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  return { ctx, page };
}

const entries = page => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('budgeto.transactions.v1') || '[]');
  return Array.isArray(p) ? p : (p.entries || []);
});
const lastBlob = page => page.evaluate(() => window.__blobs[window.__blobs.length - 1].text());
const lastToast = page => page.evaluate(() => {
  const t = document.querySelectorAll('.toast .toast-msg');
  return t.length ? t[t.length - 1].textContent : '';
});

async function addEntry(page, { amount, note, type }) {
  if (type === 'income') await page.check('#txn-form input[value="income"]');
  await page.fill('#amount', amount);
  await page.fill('#note', note);
  await page.click('#submit-btn');
  await page.waitForTimeout(120);
}
async function resetData(page) {
  await page.click('#clear-btn');
  await page.click('#confirm-accept');
  await page.waitForTimeout(120);
}
async function assertNoErrors(page) {
  assert.deepStrictEqual(page.errors, [], 'no uncaught page errors: ' + page.errors.join(' | '));
}

/* ---------------- first use ---------------- */
test('first use: welcome is offered, nothing is seeded, storage untouched', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('budgeto.transactions.v1')), null, 'no key yet');
  assert.strictEqual(await page.evaluate(() => document.getElementById('welcome').hidden), false, 'welcome visible');
  assert.strictEqual((await entries(page)).length, 0, 'no entries');
  await page.click('#welcome-sample');
  await page.waitForTimeout(150);
  const list = await entries(page);
  assert.strictEqual(list.length, 16, 'samples seeded on request');
  assert.ok(list.every(t => t.sample === true), 'flagged as samples');
  await page.reload(); await page.waitForTimeout(250);
  assert.strictEqual(await page.evaluate(() => document.getElementById('welcome').hidden), true, 'no welcome after choice');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- add ---------------- */
test('add: entry saved as whole centavos, appears with the right numbers', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '1,420.50', note: 'Groceries run' });
  await page.waitForTimeout(800); // number animation settles
  const list = await entries(page);
  assert.strictEqual(list.length, 1, 'one entry');
  assert.strictEqual(list[0].amountC, 142050, 'stored as whole centavos');
  assert.ok(!('amount' in list[0]), 'no decimal amount field');
  assert.strictEqual(await page.textContent('#balance'), '\u2212₱1,420.50', 'balance: an expense leaves a negative balance');
  assert.strictEqual(await page.textContent('#total-expense'), '₱1,420.50', 'money out');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- edit + undo ---------------- */
test('edit: prefilled dialog, same id/createdAt, centavos updated, undo restores', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '250', note: 'Original note' });
  const before = (await entries(page))[0];

  await page.click('.txn [data-edit]');
  await page.waitForTimeout(150);
  assert.strictEqual(await page.inputValue('#edit-amount'), '250.00', 'amount prefilled from centavos');
  assert.strictEqual(await page.inputValue('#edit-note'), 'Original note', 'note prefilled');
  await page.fill('#edit-amount', '480.75');
  await page.fill('#edit-note', 'Edited note');
  await page.click('#edit-form button[type="submit"]');
  await page.waitForTimeout(200);

  const after = (await entries(page)).find(t => t.id === before.id);
  assert.ok(after, 'same id kept');
  assert.strictEqual(after.createdAt, before.createdAt, 'createdAt kept');
  assert.strictEqual(after.amountC, 48075, 'amount updated in centavos');
  assert.strictEqual(after.note, 'Edited note', 'note updated');

  await page.click('.toast-btn'); // Undo
  await page.waitForTimeout(200);
  const undone = (await entries(page)).find(t => t.id === before.id);
  assert.strictEqual(undone.amountC, 25000, 'undo restored amount');
  assert.strictEqual(undone.note, 'Original note', 'undo restored note');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- edit validation ---------------- */
test('edit: same validation as add (bad amount stays, dialog stays open)', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '42', note: 'Lunch' });
  await page.click('.txn [data-edit]');
  await page.fill('#edit-amount', '0');
  await page.click('#edit-form button[type="submit"]');
  await page.waitForTimeout(120);
  assert.strictEqual(await page.evaluate(() => document.getElementById('edit-dialog').open), true, 'dialog still open');
  assert.notStrictEqual(await page.textContent('#edit-amount-error'), '', 'error shown');
  assert.strictEqual((await entries(page))[0].amountC, 4200, 'nothing saved');
  await page.keyboard.press('Escape');
  await ctx.close();
});

/* ---------------- delete + undo ---------------- */
test('delete: row removed, undo puts it back intact', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '123.45', note: 'Delete me' });
  await page.waitForTimeout(250);
  const before = (await entries(page))[0];
  await page.click('.txn [data-del]');
  await page.waitForTimeout(400);
  assert.strictEqual((await entries(page)).length, 0, 'deleted');
  await page.click('.toast-btn'); // Undo
  await page.waitForTimeout(250);
  const back = (await entries(page))[0];
  assert.strictEqual(back.id, before.id, 'same id restored');
  assert.strictEqual(back.amountC, 12345, 'amount intact');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- restore (backup round-trip) ---------------- */
test('restore: backup -> reset -> restore gives back identical data', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '123.45', note: 'Keep me' });
  await addEntry(page, { amount: '2000', note: 'Bonus', type: 'income' });
  const original = await entries(page);

  await page.click('#backup-btn');
  await page.waitForTimeout(150);
  const json = await lastBlob(page);
  const obj = JSON.parse(json);
  assert.strictEqual(obj.version, 2, 'backup carries schema version 2');
  assert.ok(obj.transactions.every(t => Number.isInteger(t.amountC)), 'backup carries centavos');
  const file = path.join(TMP, 'backup.json');
  fs.writeFileSync(file, json);

  await resetData(page);
  assert.strictEqual((await entries(page)).length, 0, 'emptied');
  await page.setInputFiles('#import-file', file);
  await page.waitForTimeout(250);
  await page.click('#import-add');
  await page.waitForTimeout(300);

  const restored = await entries(page);
  assert.strictEqual(restored.length, 2, 'restored count');
  for (const t of original) {
    const r = restored.find(x => x.id === t.id);
    assert.ok(r, 'id preserved');
    assert.strictEqual(r.amountC, t.amountC, 'amountC preserved');
    assert.strictEqual(r.createdAt, t.createdAt, 'createdAt preserved');
    assert.strictEqual(r.note, t.note, 'note preserved');
  }
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- CSV round-trip (export format stays readable) ---------------- */
test('import: export -> reset -> import round-trips through the same CSV format', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '123.45', note: '=1+1 danger' });
  await addEntry(page, { amount: '500', note: 'Groceries run' });
  await page.click('#export-btn');
  await page.waitForTimeout(150);
  const csv = (await lastBlob(page)).replace(/^\ufeff/, '');
  const file = path.join(TMP, 'roundtrip.csv');
  fs.writeFileSync(file, csv);

  await resetData(page);
  await page.setInputFiles('#import-file', file);
  await page.waitForTimeout(250);
  const summary = await page.textContent('#import-summary');
  assert.ok(summary.includes('2 entries ready to add'), 'preview: ' + summary);
  await page.click('#import-add');
  await page.waitForTimeout(250);
  const list = await entries(page);
  assert.strictEqual(list.length, 2, 'two imported');
  assert.ok(list.some(t => t.note === '=1+1 danger' && t.amountC === 12345), 'formula mark stripped, centavos kept');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- migration ---------------- */
test('migration: v1 decimal data upgrades in place, keeps a copy, shows the same pesos', async ({ browser }) => {
  const v1 = [
    { id: 'old1', type: 'expense', amount: 123.45, category: 'food', date: '2026-12-01', note: 'Old entry', createdAt: 1700000000000 },
    { id: 'old2', type: 'income', amount: 1000, category: 'salary', date: '2026-12-02', note: 'Old pay', createdAt: 1700000000001 }
  ];
  const { ctx, page } = await freshPage(browser, undefined);
  await ctx.addInitScript(s => {
    localStorage.setItem('budgeto.transactions.v1', JSON.stringify(s));
  }, v1);
  await page.reload(); await page.waitForTimeout(350);

  assert.strictEqual(await page.evaluate(() => document.getElementById('welcome').hidden), true, 'no welcome for a current user');
  const list = await entries(page);
  assert.strictEqual(list.length, 2, 'both entries survive');
  assert.strictEqual(list[0].amountC, 12345, '123.45 pesos -> 12345 centavos');
  assert.ok(!('amount' in list[0]), 'decimal field gone after migration');
  const rawBackup = await page.evaluate(() => localStorage.getItem('budgeto.transactions.v1.backup'));
  assert.ok(rawBackup && JSON.parse(rawBackup)[0].amount === 123.45, 'original v1 raw data kept as a copy');
  const envelope = await page.evaluate(() => JSON.parse(localStorage.getItem('budgeto.transactions.v1')));
  assert.strictEqual(envelope.version, 2, 'storage upgraded to the v2 envelope');
  assert.strictEqual(await page.textContent('#stat-count'), '2', 'footer count');
  await page.reload(); await page.waitForTimeout(300);
  assert.strictEqual((await entries(page)).length, 2, 'second load is idempotent');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- samples never exported / no sideways scroll ---------------- */
test('guards: samples stay out of exports; page fits 375px; no page errors', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser, { width: 375, height: 812 });
  await page.click('#welcome-sample');
  const nBefore = await page.evaluate(() => window.__blobs.length);
  await page.click('#export-btn');
  await page.waitForTimeout(150);
  assert.strictEqual(await page.evaluate(n => window.__blobs.length), nBefore, 'no CSV for samples-only ledger');
  assert.ok((await lastToast(page)).includes('never exported'), 'toast explains why');

  const overflow = await page.evaluate(() => {
    const de = document.documentElement;
    return { sw: de.scrollWidth, cw: de.clientWidth };
  });
  assert.strictEqual(overflow.sw, overflow.cw, 'no sideways scroll at 375px');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- Phase 4: repeating entries ---------------- */
test('repeat: a rent entry fills elapsed months and never duplicates', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  const past = new Date();
  past.setMonth(past.getMonth() - 2);
  const iso = past.getFullYear() + '-' + String(past.getMonth() + 1).padStart(2, '0') + '-' + String(past.getDate()).padStart(2, '0');
  await page.fill('#amount', '9000');
  await page.fill('#note', 'Upa');
  await page.fill('#date', iso);
  await page.check('#txn-form [data-f="repeat"]');
  await page.click('#submit-btn');
  await page.waitForTimeout(250);
  const list = await entries(page);
  assert.strictEqual(list.length, 3, 'parent + two elapsed months: ' + list.length);
  assert.strictEqual(list.filter(t => t.repeat === 'monthly').length, 1, 'one parent');
  const occ = list.filter(t => t.seriesId);
  assert.strictEqual(occ.length, 2, 'two occurrences linked to the parent');
  assert.ok(occ.every(t => t.amountC === 900000 && t.note === 'Upa'), 'occurrences match the parent');
  const months = occ.map(t => t.seriesOfMonth).sort();
  assert.notStrictEqual(months[1], months[0], 'different months, never the same entry twice');
  await page.reload(); await page.waitForTimeout(350);
  assert.strictEqual((await entries(page)).length, 3, 'reload is idempotent');
  // deleting one month keeps it deleted after reload
  await page.click('.txn [data-del]');
  await page.waitForTimeout(400);
  await page.click('.toast-btn'); // undo -> restore, keeps it present
  await page.waitForTimeout(250);
  assert.strictEqual((await entries(page)).length, 3, 'undo brings the month back');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- Phase 4: category limits ---------------- */
test('limit: warning near 80%, red over 100%, persists after reload', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await addEntry(page, { amount: '1000', note: 'Food run' });
  await page.click('.bd-limit[data-limit="food"]');
  await page.waitForTimeout(150);
  assert.strictEqual(await page.evaluate(() => document.getElementById('limit-dialog').open), true, 'limit dialog opens');
  await page.fill('#limit-amount', '1200');
  await page.click('#limit-save');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => document.getElementById('limit-dialog').open), false, 'saved and closed');
  const cls = await page.getAttribute('.bd-row-wrap .bd-fill', 'class');
  assert.ok(cls.includes('is-near'), '83% spent shows the near warning: ' + cls);
  assert.strictEqual((await page.textContent('.bd-row-wrap .bd-pct')).trim(), '83%', 'percent of limit');
  await addEntry(page, { amount: '400', note: 'More food' });
  await page.waitForTimeout(200);
  const cls2 = await page.getAttribute('.bd-row-wrap .bd-fill', 'class');
  assert.ok(cls2.includes('is-over'), 'past the limit turns red: ' + cls2);
  await page.reload(); await page.waitForTimeout(300);
  const cls3 = await page.getAttribute('.bd-row-wrap .bd-fill', 'class');
  assert.ok(cls3.includes('is-over'), 'limit persists after reload');
  await page.click('.bd-limit[data-limit="food"]');
  await page.click('#limit-remove');
  await page.waitForTimeout(200);
  const cls4 = await page.getAttribute('.bd-row-wrap .bd-fill', 'class');
  assert.ok(!cls4.includes('is-over') && !cls4.includes('is-near'), 'limit removed');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- Phase 4: savings goals ---------------- */
test('goal: progress follows savings deposits and survives a reload', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-fresh');
  await page.click('#goal-add');
  await page.waitForTimeout(150);
  await page.fill('#goal-name', 'Emergency fund');
  await page.fill('#goal-target', '5000');
  await page.click('#goal-save');
  await page.waitForTimeout(200);
  let row = await page.textContent('.goal-row');
  assert.ok(row.includes('Emergency fund') && row.includes('₱0.00 of ₱5,000.00'), 'goal listed: ' + row);
  await addEntry(page, { amount: '2000', note: 'Deposit' });
  await page.selectOption('#category', 'savings');
  await page.fill('#amount', '2000');
  await page.fill('#note', 'Deposit');
  await page.click('#submit-btn');
  await page.waitForTimeout(300);
  row = await page.textContent('.goal-row');
  assert.ok(row.includes('₱2,000.00 of ₱5,000.00 · 40%'), 'progress at 40%: ' + row);
  await page.reload(); await page.waitForTimeout(300);
  row = await page.textContent('.goal-row');
  assert.ok(row.includes('40%'), 'goal persists after reload');
  await page.click('[data-goal-remove]');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.goal-row').length), 0, 'goal removed');
  await page.click('.toast-btn'); // undo
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.goal-row').length), 1, 'undo restores the goal');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- Phase 4: settings (currency + date format) ---------------- */
test('settings: currency changes the symbol without converting; date format reorders the ledger', async ({ browser }) => {
  const { ctx, page } = await freshPage(browser);
  await page.click('#welcome-sample');
  await page.waitForTimeout(900);
  assert.strictEqual(await page.textContent('#balance'), '₱20,332.75', 'peso before');
  await page.click('#settings-btn');
  await page.waitForTimeout(150);
  await page.selectOption('#currency-select', 'USD');
  await page.waitForTimeout(700);
  assert.strictEqual(await page.textContent('#balance'), '$20,332.75', 'same amount, dollar symbol');
  assert.strictEqual(await page.textContent('#total-saved'), '$2,000.00', 'saved shows dollars');
  assert.strictEqual((await page.textContent('#currency-chip')).trim(), '$ USD', 'chip updated');
  await page.selectOption('#datefmt-select', 'dmy');
  await page.waitForTimeout(300);
  const head = await page.textContent('.day-head');
  assert.ok(/\d{1,2} Dec/.test(head), 'day-first headline: ' + head);
  await page.click('#settings-done');
  await page.waitForTimeout(150);
  await page.reload(); await page.waitForTimeout(1000); // let the count-up animation settle
  assert.strictEqual(await page.textContent('#balance'), '$20,332.75', 'currency persists after reload');
  await addEntry(page, { amount: '5', note: 'Real entry for export' });
  await page.waitForTimeout(150);
  if (await page.evaluate(() => document.getElementById('samples-dialog').open)) {
    await page.click('#samples-keep'); // the mixing prompt blocks clicks until answered
  }
  await page.click('#export-btn');
  await page.waitForTimeout(150);
  const csv = await lastBlob(page);
  assert.ok(csv.includes('"Amount USD"'), 'export header follows the currency');
  await assertNoErrors(page);
  await ctx.close();
});

/* ---------------- Phase 4: installable + offline ---------------- */
test('pwa: service worker caches the app and serves it offline', async ({ browser }) => {
  const http = require('http');
  const mime = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
    '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2'
  };
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end('nope'); return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(400);
  const cachesList = await page.evaluate(() => caches.keys());
  assert.ok(cachesList.some(k => k.startsWith('budgeto-')), 'app shell precached: ' + cachesList.join(','));
  const cachedFonts = await page.evaluate(async () => {
    const keys = await caches.keys();
    const cache = await caches.open(keys.find(k => k.startsWith('budgeto-')));
    return (await cache.keys()).length;
  });
  assert.ok(cachedFonts >= 7, 'shell + requested fonts/icons cached: ' + cachedFonts);

  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  assert.strictEqual(await page.evaluate(() => document.getElementById('welcome').hidden), false, 'app boots offline');
  assert.deepStrictEqual(page.errors, [], 'no errors while offline: ' + page.errors.join(' | '));
  await ctx.setOffline(false);
  await ctx.close();
  server.close();
});

/* ---------------- Phase 4+: automatic accessibility (axe) ---------------- */
test('a11y: axe reports no violations on mobile light, desktop dark, and in dialogs', async ({ browser }) => {
  const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const states = [
    ['375 light samples', { width: 375, height: 812 }, 'light', async p => { await p.click('#welcome-sample'); }],
    ['1440 dark samples', { width: 1440, height: 900 }, 'dark', async p => { await p.click('#welcome-sample'); }],
    ['375 light empty', { width: 375, height: 812 }, 'light', async p => { await p.click('#welcome-fresh'); }],
    ['1440 light edit dialog', { width: 1440, height: 900 }, 'light', async p => {
      await p.click('#welcome-fresh');
      await p.fill('#amount', '250'); await p.fill('#note', 'Axe row');
      await p.click('#submit-btn'); await p.waitForTimeout(200);
      await p.click('.txn [data-edit]'); await p.waitForTimeout(200);
    }],
    ['1440 light settings', { width: 1440, height: 900 }, 'light', async p => {
      await p.click('#welcome-fresh'); await p.click('#settings-btn'); await p.waitForTimeout(150);
    }]
  ];
  for (const [name, viewport, colorScheme, setup] of states) {
    const ctx = await browser.newContext({ viewport, colorScheme });
    await ctx.route('**/fonts.googleapis.com/**', r => r.abort());
    await ctx.route('**/fonts.gstatic.com/**', r => r.abort());
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await setup(page);
    await page.waitForTimeout(250);
    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(() => axe.run({ resultTypes: ['violations'] }));
    const summary = results.violations
      .map(v => `${v.id} (${v.impact}) at ${v.nodes[0].target.join(' ')}`)
      .join('; ');
    assert.strictEqual(results.violations.length, 0, `${name}: ${summary}`);
    await ctx.close();
  }
});

/* ---------------- run ---------------- */
(async () => {
  const browser = await chromium.launch(); // resolved from the devDependency's managed browser
  for (const [name, fn] of tests) {
    try {
      await fn({ browser });
      passed++;
      console.log('PASS', name);
    } catch (e) {
      console.log('FAIL', name, '\n   ', String(e.message || e).split('\n')[0]);
    }
  }
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed}/${tests.length} browser tests passed`);
  if (passed !== tests.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
