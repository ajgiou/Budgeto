'use strict';

/* Budgeto — app start.
   Wires the views (screens.js) to the store (storage.js) and the pure
   calculations (money.js), then boots. */

function seedSampleData() {
  const days = [0, 1, 2, 4, 6, 9, 12, 15, 22, 28, 33, 38, 47, 58, 64, 71];
  const plan = [ // amounts in whole centavos
    ['expense', 142050,   'food',      'Groceries run at SM Hypermarket'],
    ['expense', 28500,    'transport', 'Grab ride to BGC'],
    ['expense', 9900,     'load',      'Smart 99 load promo'],
    ['income',  1250000,  'salary',    'Half-month pay'],
    ['expense', 321000,   'utilities', 'Meralco bill'],
    ['expense', 64000,    'food',      'Team lunch, Jollibee'],
    ['expense', 900000,   'rent',      'Upa + association dues'],
    ['expense', 200000,   'savings',   'Auto-deposit to savings account'],
    ['income',  2500000,  'salary',    'Salary'],
    ['expense', 51275,    'health',    'Pharmacy — maintenance meds'],
    ['income',  2500000,  'salary',    'Salary'],
    ['expense', 12000,    'transport', 'MRT + jeepney fare'],
    ['expense', 900000,   'rent',      'Upa'],
    ['income',  2500000,  'salary',    'Salary'],
    ['expense', 650000,   'education', 'Tuition installment'],
    ['income',  150000,   'gift',      'Pasalubong from Tita']
  ];
  const now = new Date();
  return plan.map((row, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days[i]);
    return {
      id: uid(), type: row[0], amountC: row[1], category: row[2],
      note: row[3], date: Dates.iso(d), createdAt: d.getTime(), sample: true
    };
  });
}

class BudgetoApp {
  constructor() {
    this.store = new Store();
    this.toaster = new Toaster($('#toast-stack'));
    this.prefs = this.store.loadPrefs();
    const loaded = this.store.load();
    /* First use = storage key never existed. Current users (even with an
       emptied ledger) keep their data and are never shown the welcome. */
    this.firstUse = !loaded;
    this.state = {
      transactions: loaded || [],
      period: Dates.monthKeyOf(new Date()),
      category: 'all',
      query: '',
      lastAdded: null
    };
    this.editing = null;
    this.pendingImport = null;
    this.editingLimit = null;
    this.editingGoal = null;

    /* Currency and date format are display choices from settings. */
    Money.setCurrency(this.prefs.currency || 'PHP');
    this.dayFirst = this.prefs.dateFormat === 'dmy';

    /* Bring repeating entries up to date (idempotent, never duplicates). */
    if (loaded) {
      const res = materializeRepeats(this.state.transactions, Dates.monthKeyOf(new Date()));
      if (res.created.length) {
        this.state.transactions = res.transactions;
        this.store.save(this.state.transactions);
        this.pendingRepeatToast = res.created.length;
      }
    }

    this.welcome = $('#welcome');
    this.sampleBar = $('#sample-bar');
    this.sampleClear = $('#sample-clear');
    this.live = $('#live-region');
    this.statCount = $('#stat-count');
    this.statSaved = $('#stat-saved');
    this.dialog = $('#confirm-dialog');
    this.dialogEdit = $('#edit-dialog');
    this.dialogImport = $('#import-dialog');
    this.dialogSamples = $('#samples-dialog');
    this.confirmText = $('#confirm-text');
    this.fileInput = $('#import-file');
    this.importEls = {
      summary: $('#import-summary'),
      skips: $('#import-skips'),
      ask: $('#import-ask'),
      add: $('#import-add'),
      replace: $('#import-replace'),
      cancel: $('#import-cancel')
    };

    this.form = new EntryForm($('#txn-form'), 'add');
    this.editForm = new EntryForm($('#edit-form'), 'edit');
    this.theme = new ThemeManager(this.store, $('#theme-toggle'), $$('meta[name="theme-color"]'));
    this.nav = new NavMenu(
      $('#site-nav'), $('#nav-toggle'), $('#nav-panel'),
      ['overview', 'add-entry', 'insights', 'ledger'].map(id => $('#' + id))
    );
    this.wallet = new WalletView(this.handlers());
    this.insights = new InsightsView(this.handlers());
    this.ledger = new LedgerView(this.handlers());
    this.goals = new GoalsView({
      onAdd: () => this.openGoalDialog(),
      onEdit: id => this.openGoalDialog(id),
      onRemove: id => this.removeGoal(id)
    });

    this.dialogLimit = $('#limit-dialog');
    this.dialogGoal = $('#goal-dialog');
    this.dialogSettings = $('#settings-dialog');
  }
  handlers() {
    return {
      onPeriod: key => { this.state.period = key; this.render(); },
      onShift: delta => {
        this.state.period = Dates.shift(
          this.state.period === 'all' ? Dates.monthKeyOf(new Date()) : this.state.period, delta);
        this.render();
      },
      onToggleCategory: id => {
        this.state.category = this.state.category === id ? 'all' : id;
        const m = this.model();
        this.insights.update(m, this.state);
        this.ledger.update(m, this.state);
      },
      onClearFilters: () => {
        this.state.category = 'all';
        this.state.query = '';
        this.ledger.search.value = '';
        const m = this.model();
        this.insights.update(m, this.state);
        this.ledger.update(m, this.state);
      },
      onShowAll: () => { this.state.period = 'all'; this.render(); },
      onDelete: id => this.removeTransaction(id),
      onEdit: id => this.editTransaction(id),
      onEditLimit: id => this.openLimitDialog(id)
    };
  }
  limits() { return this.prefs.limits || {}; }
  goalList() { return this.prefs.goals || []; }
  /* The roll-up math lives in money.js so it can be tested without a page. */
  model() {
    return computeModel(this.state);
  }
  render() {
    const m = this.model();
    const opts = { limits: this.limits(), dayFirst: this.dayFirst };
    this.wallet.update(m, this.state);
    this.insights.update(m, this.state, opts);
    this.ledger.update(m, this.state, opts);
    this.goals.update(goalProgress(this.goalList(), this.state.transactions));
    this.renderFooter();
    this.sampleBar.hidden = !this.state.transactions.some(t => t.sample);
    const say = Dates.label(this.state.period) +
      `: balance ${Money.peso(m.totals.balanceC)}, income ${Money.peso(m.totals.incomeC)},` +
      ` spent ${Money.peso(m.totals.spentC)}, saved ${Money.peso(m.totals.savedC)}.`;
    if (this.live.textContent !== say) this.live.textContent = say;
  }
  renderFooter() {
    this.statCount.textContent = this.state.transactions.length;
    const saved = this.store.loadPrefs().savedAt;
    this.statSaved.textContent = saved
      ? new Date(saved).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : '—';
  }
  persist() {
    if (!this.store.save(this.state.transactions)) {
      this.toaster.show('Storage is full or blocked — changes may not persist.', 'warn');
      return;
    }
    const p = this.store.loadPrefs();
    p.savedAt = Date.now();
    this.store.savePrefs(p);
  }
  setPref(key, value) {
    const p = this.store.loadPrefs();
    p[key] = value;
    this.store.savePrefs(p);
    this.prefs = p;
  }
  realEntries() {
    return this.state.transactions.filter(t => !t.sample);
  }

  /* ---------- first use ---------- */

  showWelcomeIfNeeded() {
    if (this.firstUse && this.prefs.onboarded !== true) {
      this.welcome.hidden = false;
      $('#welcome-sample').focus();
    } else {
      this.welcome.hidden = true;
    }
  }
  startSamples() {
    this.state.transactions = seedSampleData();
    this.setPref('onboarded', true);
    this.welcome.hidden = true;
    this.persist();
    this.render();
    this.toaster.show('Samples loaded — they never appear in exports or backups');
    this.form.amount.focus();
  }
  startFresh() {
    this.state.transactions = [];
    this.setPref('onboarded', true);
    this.welcome.hidden = true;
    this.persist();
    this.render();
    this.toaster.show('Clean slate — ready for your first entry');
    this.form.amount.focus();
  }

  /* ---------- samples ---------- */

  removeSamples() {
    const gone = this.state.transactions.filter(t => t.sample);
    if (!gone.length) return;
    this.state.transactions = this.state.transactions.filter(t => !t.sample);
    this.persist();
    this.render();
    this.toaster.show('Samples removed', 'warn', { label: 'Undo', run: () => this.restore(gone) });
  }
  /* Never mix samples with real entries silently: ask once, remember the answer. */
  maybeAskAboutSamples(hadReal) {
    if (hadReal || this.prefs.samplesKept) return;
    if (!this.state.transactions.some(t => t.sample)) return;
    if (typeof this.dialogSamples.showModal !== 'function') return; // no removal without asking
    this.dialogSamples.showModal();
  }

  /* ---------- add / edit / delete ---------- */

  addTransaction(event) {
    event.preventDefault();
    if (!this.form.validate()) {
      const bad = this.form.form.querySelector('[aria-invalid="true"]');
      if (bad) bad.focus();
      return;
    }
    const hadReal = this.state.transactions.some(t => !t.sample);
    const amountC = Money.parseToCentavos(this.form.amount.value);
    if (!(amountC > 0)) { this.form.validate(); return; }
    const txn = {
      id: uid(),
      type: this.form.type(),
      amountC,
      category: this.form.category.value,
      date: this.form.date.value,
      note: this.form.note.value.trim(),
      createdAt: Date.now()
    };
    if (this.form.repeat && this.form.repeat.checked) txn.repeat = 'monthly';
    this.state.transactions.push(txn);
    this.state.lastAdded = txn.id;
    this.persist();

    const mk = Dates.monthKey(txn.date);
    if (this.state.period !== 'all' && this.state.period !== mk) this.state.period = mk;
    this.state.category = 'all';
    this.state.query = '';
    this.ledger.search.value = '';

    /* A repeat that starts in the past fills in its elapsed months right away. */
    let repeatsAdded = 0;
    if (txn.repeat === 'monthly') {
      const res = materializeRepeats(this.state.transactions, Dates.monthKeyOf(new Date()));
      if (res.created.length) {
        this.state.transactions = res.transactions;
        this.persist();
        repeatsAdded = res.created.length;
      }
    }

    this.render();
    this.state.lastAdded = null;
    this.toaster.show('Added ' + Money.signed(txn.amountC, txn.type) + ' · ' +
      (CAT_BY_ID.get(txn.category) || FALLBACK_CAT).name +
      (repeatsAdded ? ` — plus ${repeatsAdded} monthly ${repeatsAdded === 1 ? 'entry' : 'entries'}` : ''));
    this.maybeAskAboutSamples(hadReal);
    this.form.resetForNextEntry();
  }

  editTransaction(id) {
    const txn = this.state.transactions.find(t => t.id === id);
    if (!txn) return;
    if (typeof this.dialogEdit.showModal !== 'function') {
      this.toaster.show('Editing needs a newer browser', 'warn');
      return;
    }
    this.editing = { id, before: Object.assign({}, txn) };
    this.editForm.setValues(txn);
    this.dialogEdit.showModal();
    this.editForm.amount.focus();
  }
  onEditSubmit(event) {
    event.preventDefault();
    const f = this.editForm;
    if (!f.validate()) {
      const bad = f.form.querySelector('[aria-invalid="true"]');
      if (bad) bad.focus();
      return;
    }
    const editing = this.editing;
    if (!editing) { this.dialogEdit.close(); return; }
    const i = this.state.transactions.findIndex(t => t.id === editing.id);
    if (i === -1) { this.dialogEdit.close(); return; }
    const amountC = Money.parseToCentavos(f.amount.value);
    if (!(amountC > 0)) { f.validate(); return; }
    /* Same id and createdAt — only the editable fields move. */
    const updated = Object.assign({}, this.state.transactions[i], {
      type: f.type(),
      amountC,
      category: f.category.value,
      date: f.date.value,
      note: f.note.value.trim()
    });
    if (f.repeat && f.repeat.checked) updated.repeat = 'monthly';
    else delete updated.repeat;
    this.state.transactions[i] = updated;
    this.dialogEdit.close();
    const res = materializeRepeats(this.state.transactions, Dates.monthKeyOf(new Date()));
    this.state.transactions = res.transactions;
    this.persist();
    this.render();
    const btn = $(`[data-edit="${editing.id}"]`, this.ledger.list);
    if (btn) btn.focus({ preventScroll: true });
    this.toaster.show('Saved changes to "' + clip(updated.note, 30) + '"',
      null, { label: 'Undo', run: () => this.undoEdit(editing.before, res.created) });
  }
  undoEdit(before, created) {
    const added = new Set(created.map(t => t.id));
    this.state.transactions = this.state.transactions.filter(t => !added.has(t.id));
    const i = this.state.transactions.findIndex(t => t.id === before.id);
    if (i === -1) return;
    this.state.transactions[i] = before;
    this.persist();
    this.render();
    this.toaster.show('Edit undone');
  }
  removeTransaction(id) {
    const row = this.ledger.list.querySelector(`[data-id="${id}"]`);
    if (row && row.classList.contains('is-leaving')) return;
    if (row) row.classList.add('is-leaving');
    window.setTimeout(() => {
      const idx = this.state.transactions.findIndex(t => t.id === id);
      if (idx === -1) return;
      const pos = $$('[data-del]', this.ledger.list).findIndex(b => b.dataset.del === id);
      const removed = this.state.transactions.splice(idx, 1)[0];
      /* Deleting one month of a series tells the parent to skip that month,
         so the next run does not bring it back. */
      if (removed.seriesId) this.skipSeriesMonth(removed, true);
      this.persist();
      this.render();
      const left = $$('[data-del]', this.ledger.list);
      (left[Math.min(pos, left.length - 1)] || this.ledger.search).focus({ preventScroll: true });
      this.toaster.show('Deleted ' + removed.note, 'warn',
        { label: 'Undo', run: () => this.restore([removed]) });
    }, row && !reduceMotion ? 180 : 0);
  }
  restore(items) {
    this.state.transactions = this.state.transactions.concat(items);
    for (const it of items) if (it.seriesId) this.skipSeriesMonth(it, false);
    this.persist();
    this.render();
    this.toaster.show('Restored');
  }
  /* Book the month of a series occurrence as done (or undone) on its parent. */
  skipSeriesMonth(entry, skip) {
    const parent = this.state.transactions.find(t => t.id === entry.seriesId);
    if (!parent) return;
    const month = entry.seriesOfMonth || Dates.monthKey(entry.date);
    const set = new Set(parent.seriesSkipped || []);
    if (skip) set.add(month); else set.delete(month);
    if (set.size) parent.seriesSkipped = [...set];
    else delete parent.seriesSkipped;
  }

  /* ---------- export / backup ---------- */

  downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  exportCSV() {
    const real = this.realEntries();
    if (!real.length) {
      this.toaster.show(this.state.transactions.length
        ? 'Sample entries are never exported — no real entries yet'
        : 'Nothing to export yet', 'warn');
      return;
    }
    /* buildCsv also filters samples — belt and braces. */
    const csv = buildCsv(this.state.transactions);
    this.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }),
      'budgeto-' + Dates.today() + '.csv');
    this.toaster.show('CSV downloaded');
  }
  downloadBackup() {
    const real = this.realEntries();
    if (!real.length && !this.hasPlans()) {
      this.toaster.show(this.state.transactions.length
        ? 'Samples are never backed up — no real entries yet'
        : 'Nothing to back up yet', 'warn');
      return;
    }
    const payload = buildBackupPayload(this.state.transactions, new Date().toISOString(), this.prefs);
    this.downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      'budgeto-backup-' + Dates.today() + '.json');
    this.toaster.show('Backup downloaded — ' + real.length +
      (real.length === 1 ? ' entry' : ' entries') + '. Keep the file somewhere safe.');
  }

  /* ---------- import (CSV + backup JSON) ---------- */

  hasPlans() { return this.goalList().length > 0 || Object.keys(this.limits()).length > 0; }
  pickFile(accept) {
    this.fileInput.accept = accept;
    this.fileInput.value = '';
    this.fileInput.click();
  }
  async handleImportFile(file) {
    if (!file) return;
    let text;
    try { text = await file.text(); }
    catch { this.toaster.show('Could not read that file', 'warn'); return; }
    const looksJson = /\.json$/i.test(file.name) || /^\s*\{/.test(text);
    if (looksJson) this.previewBackup(text);
    else this.previewCsv(text);
  }
  previewBackup(text) {
    const res = parseBackupPayload(text);
    if (res.error === 'not-json' || res.error === 'not-backup') {
      this.toaster.show('That file is not a valid Budgeto backup', 'warn');
      return;
    }
    if (res.error === 'newer-version') {
      this.toaster.show('That backup is from a newer Budgeto — update the app first', 'warn');
      return;
    }
    const rows = res.transactions.map((t, i) => ({
      label: 'Entry ' + (i + 1) + (t && t.note ? ' · ' + clip(t.note, 32) : ''),
      raw: t
    }));
    this.planImportAndShow(rows, 'json', res.plans);
  }
  previewCsv(text) {
    const table = parseCSV(text);
    if (!table.length) { this.toaster.show('That CSV is empty', 'warn'); return; }

    let header = null;
    const first = table[0].map(c => String(c).trim().toLowerCase());
    const col = {};
    if (first.some(c => c === 'date') && first.some(c => c.startsWith('amount'))) {
      header = table[0];
      first.forEach((c, i) => {
        if (c === 'date') col.date = i;
        else if (c === 'type') col.type = i;
        else if (c.startsWith('category')) col.category = i;
        else if (c.startsWith('amount')) col.amount = i;
        else if (c.startsWith('desc') || c === 'note') col.note = i;
      });
    }
    const pos = { date: 0, type: 1, category: 2, amount: 3, note: 4 };
    const dataRows = header ? table.slice(1) : table;
    if (!dataRows.length) { this.toaster.show('That CSV has no entries to import', 'warn'); return; }
    const rows = dataRows.map((r, i) => {
      const get = key => {
        const idx = header ? col[key] : pos[key];
        return idx == null ? '' : String(r[idx] == null ? '' : r[idx]);
      };
      const note = get('note');
      return {
        label: 'Row ' + (header ? i + 2 : i + 1) + (note.trim() ? ' · ' + clip(note, 32) : ''),
        raw: { date: get('date'), type: get('type'), category: get('category'), amount: get('amount'), note }
      };
    });
    this.planImportAndShow(rows, 'csv');
  }
  planImportAndShow(rows, source, plans) {
    const opts = { dayFirst: this.dayFirst };
    this.pendingImport = planImport(rows, source, this.state.transactions, opts);
    /* Replace removes the ledger, so it must not skip rows the ledger has. */
    this.pendingImport.full = planImport(rows, source, [], opts).add;
    this.pendingImport.plans = plans || { limits: {}, goals: [] };
    this.renderImportPreview();
  }
  renderImportPreview() {
    const { add, skips, repaired, full, plans } = this.pendingImport;
    const newPlans = plans.goals.filter(g => !this.goalList().some(x => x.id === g.id)).length +
      Object.keys(plans.limits).filter(k => !this.limits()[k]).length;
    const bits = [add.length + (add.length === 1 ? ' entry ready to add' : ' entries ready to add')];
    if (skips.length) bits.push(skips.length + ' skipped');
    if (repaired) bits.push(repaired + (repaired === 1 ? ' category set to Other' : ' categories set to Other'));
    if (newPlans) bits.push(newPlans + ' goals or limits to restore');
    this.importEls.summary.textContent =
      (!add.length && !skips.length && !newPlans) ? 'Nothing importable was found in that file.'
        : bits.join(' · ') + '.';

    const MAX = 12;
    this.importEls.skips.innerHTML = skips.slice(0, MAX).map(s =>
      '<div class="import-skip">' +
        `<span class="import-skip-row">${esc(s.row)}</span>` +
        `<span class="import-skip-why">${esc(s.reason)}</span>` +
      '</div>'
    ).join('') + (skips.length > MAX ? `<div class="import-more">and ${skips.length - MAX} more…</div>` : '');
    this.importEls.skips.hidden = !skips.length;

    const empty = add.length === 0 && !newPlans;
    const hasSamples = this.state.transactions.some(t => t.sample);
    this.importEls.ask.textContent = 'Add new entries, or replace everything with the ' +
      full.length + (full.length === 1 ? ' entry' : ' entries') + ' in this file?' +
      (hasSamples ? ' (Sample entries are always kept.)' : '');
    this.importEls.ask.hidden = !full.length;
    this.importEls.add.hidden = empty;
    this.importEls.replace.hidden = !full.length;

    this.dialogImport.showModal();
    (empty ? this.importEls.cancel : this.importEls.add).focus();
  }
  applyImport(mode) {
    const plan = this.pendingImport;
    const list = plan && (mode === 'replace' ? plan.full : plan.add);
    if (!list || (!list.length && mode === 'replace')) { this.dialogImport.close(); return; }
    this.dialogImport.close();

    const hadReal = this.state.transactions.some(t => !t.sample);
    const previous = this.state.transactions.slice();
    const oldPlans = { limits: this.limits(), goals: this.goalList() };
    const { limits, goals } = plan.plans;
    /* Add keeps current limits and goals. Replace takes the ones in the file. */
    if (mode === 'replace') {
      if (Object.keys(limits).length) this.setPref('limits', limits);
      if (goals.length) this.setPref('goals', goals);
    } else {
      this.setPref('limits', Object.assign({}, limits, oldPlans.limits));
      this.setPref('goals', oldPlans.goals.concat(goals.filter(g => !oldPlans.goals.some(x => x.id === g.id))));
    }
    if (mode === 'replace') {
      /* Safety copy of everything currently saved, in case of regret. */
      this.store.saveBackup(this.state.transactions);
      const samples = this.state.transactions.filter(t => t.sample);
      this.state.transactions = samples.concat(list);
    } else {
      this.state.transactions = this.state.transactions.concat(list);
    }
    this.state.category = 'all';
    this.state.query = '';
    this.ledger.search.value = '';
    /* Open the newest month that has spending, so the list is not empty. */
    const spend = list.filter(t => t.type === 'expense' && t.category !== 'savings');
    const pool = spend.length ? spend : list;
    const past = pool.filter(t => t.date <= Dates.today());
    const newest = (past.length ? past : pool).reduce((a, t) => (!a || t.date > a.date ? t : a), null);
    if (newest && this.state.period !== 'all') this.state.period = Dates.monthKey(newest.date);
    this.persist();
    this.render();

    const n = list.length;
    this.toaster.show(mode === 'replace'
      ? 'Replaced your entries — imported ' + n + (n === 1 ? ' entry' : ' entries')
      : 'Imported ' + n + (n === 1 ? ' entry' : ' entries'),
      null, { label: 'Undo', run: () => {
        this.setPref('limits', oldPlans.limits);
        this.setPref('goals', oldPlans.goals);
        this.undoImport(previous, list);
      } });
    this.maybeAskAboutSamples(hadReal);
  }

  undoImport(previous, imported) {
    /* keep anything added after the import */
    const drop = new Set(previous.concat(imported));
    this.state.transactions = previous.concat(this.state.transactions.filter(t => !drop.has(t)));
    this.persist();
    this.render();
    this.toaster.show('Import undone');
  }

  /* ---------- monthly category limits ---------- */

  openLimitDialog(catId) {
    const cat = CAT_BY_ID.get(catId);
    if (!cat) return;
    this.editingLimit = catId;
    const limitC = this.limits()[catId];
    $('#limit-title').textContent = 'Monthly limit · ' + cat.name;
    $('#limit-sub').textContent = limitC
      ? 'Limit: ' + Money.peso(limitC) + ' a month. Budgeto warns near it and above it.'
      : 'Set a spending limit for this category each month.';
    $('#limit-symbol').textContent = Money.currency().symbol;
    $('#limit-amount').value = limitC ? Money.fromCentavos(limitC).toFixed(2) : '';
    $('#limit-remove').hidden = !limitC;
    this.setLimitError('');
    if (typeof this.dialogLimit.showModal === 'function') {
      this.dialogLimit.showModal();
      $('#limit-amount').focus();
    }
  }
  setLimitError(message) { $('#limit-error').textContent = message || ''; }
  saveLimit() {
    const catId = this.editingLimit;
    if (!catId) return;
    const raw = $('#limit-amount').value.trim();
    if (!raw) { this.setLimitError('Enter an amount, or use Remove limit'); return; }
    const pesos = Money.parse(raw);
    if (Number.isNaN(pesos) || pesos <= 0) { this.setLimitError('Enter an amount, e.g. 2,500'); return; }
    if (pesos > AMOUNT_CAP) { this.setLimitError('Keep it under ' + Money.currency().symbol + '100M'); return; }
    this.applyLimit(catId, Math.round(pesos * 100));
  }
  applyLimit(catId, cents) {
    const limits = Object.assign({}, this.limits());
    const cat = CAT_BY_ID.get(catId);
    if (cents) limits[catId] = cents; else delete limits[catId];
    this.setPref('limits', limits);
    if (typeof this.dialogLimit.showModal === 'function' && this.dialogLimit.open) this.dialogLimit.close();
    this.render();
    this.toaster.show(cents
      ? 'Monthly limit set for ' + (cat ? cat.name : 'category')
      : 'Limit removed', cents ? null : 'warn');
  }

  /* ---------- savings goals ---------- */

  openGoalDialog(goalId) {
    const goal = goalId ? this.goalList().find(g => g.id === goalId) : null;
    this.editingGoal = goalId || null;
    $('#goal-title').textContent = goal ? 'Edit goal' : 'New savings goal';
    $('#goal-name').value = goal ? goal.name : '';
    $('#goal-symbol').textContent = Money.currency().symbol;
    $('#goal-target').value = goal ? Money.fromCentavos(goal.targetC).toFixed(2) : '';
    $('#goal-remove').hidden = !goal;
    $('#goal-name-error').textContent = '';
    $('#goal-target-error').textContent = '';
    if (typeof this.dialogGoal.showModal === 'function') {
      this.dialogGoal.showModal();
      $('#goal-name').focus();
    }
  }
  saveGoal() {
    const name = $('#goal-name').value.trim();
    if (!name) { $('#goal-name-error').textContent = 'Give the goal a name'; $('#goal-name').focus(); return; }
    const pesos = Money.parse($('#goal-target').value);
    if (Number.isNaN(pesos) || pesos <= 0) { $('#goal-target-error').textContent = 'Enter a target amount, e.g. 25,000'; $('#goal-target').focus(); return; }
    if (pesos > AMOUNT_CAP) { $('#goal-target-error').textContent = 'Keep it under ' + Money.currency().symbol + '100M'; return; }
    const goals = this.goalList().slice();
    if (this.editingGoal) {
      const g = goals.find(x => x.id === this.editingGoal);
      if (g) { g.name = name; g.targetC = Math.round(pesos * 100); }
      this.setPref('goals', goals);
      this.toaster.show('Goal updated');
    } else {
      goals.push({ id: uid(), name, targetC: Math.round(pesos * 100), startedOn: Dates.monthKeyOf(new Date()) });
      this.setPref('goals', goals);
      this.toaster.show('Goal added — savings deposits count toward it');
    }
    if (this.dialogGoal.open) this.dialogGoal.close();
    this.render();
  }
  removeGoal(id) {
    const goals = this.goalList().slice();
    const idx = goals.findIndex(g => g.id === id);
    if (idx === -1) return;
    const gone = goals.splice(idx, 1)[0];
    this.setPref('goals', goals);
    if (this.dialogGoal.open) this.dialogGoal.close();
    this.render();
    this.toaster.show('Goal removed', 'warn', {
      label: 'Undo',
      run: () => {
        const back = this.goalList().slice();
        back.splice(Math.min(idx, back.length), 0, gone);
        this.setPref('goals', back);
        this.render();
      }
    });
  }

  /* ---------- settings ---------- */

  openSettings() {
    const select = $('#currency-select');
    if (!select.options.length) {
      select.innerHTML = Object.values(CURRENCIES)
        .map(c => `<option value="${c.code}">${c.label}</option>`).join('');
    }
    select.value = Money.currency().code;
    $('#datefmt-select').value = this.dayFirst ? 'dmy' : 'mdy';
    if (typeof this.dialogSettings.showModal === 'function') this.dialogSettings.showModal();
  }
  updateCurrencyChip() {
    $$('.amount-prefix').forEach(el => { el.textContent = Money.currency().symbol; });
    const chip = $('#currency-chip');
    if (!chip) return;
    const c = Money.currency();
    chip.textContent = c.symbol + ' ' + c.code;
    chip.setAttribute('aria-label', 'Currency: ' + c.label.replace(/\s*\([^)]*\)\s*$/, ''));
  }

  /* ---------- reset ---------- */

  clearAll() {
    this.toaster.clear();
    this.state.transactions = [];
    this.setPref('limits', {});
    this.setPref('goals', []);
    this.store.clearBackup();
    this.state.category = 'all';
    this.state.query = '';
    this.ledger.search.value = '';
    this.persist();
    this.render();
    this.toaster.show('All entries erased', 'warn');
  }

  /* ---------- wiring ---------- */

  bind() {
    this.form.form.addEventListener('submit', e => this.addTransaction(e));
    this.form.date.addEventListener('change', () =>
      this.form.setFieldError(this.form.date, this.form.dateErr, ''));

    /* Edit dialog */
    this.editForm.form.addEventListener('submit', e => this.onEditSubmit(e));
    this.editForm.date.addEventListener('change', () =>
      this.editForm.setFieldError(this.editForm.date, this.editForm.dateErr, ''));
    this.editForm.form.addEventListener('input', e => {
      const target = e.target;
      if (target.getAttribute && target.getAttribute('aria-invalid') === 'true') this.editForm.validate();
    });
    $('#edit-cancel').addEventListener('click', () => this.dialogEdit.close());
    this.dialogEdit.addEventListener('click', e => {
      if (e.target === this.dialogEdit) this.dialogEdit.close();
    });
    this.dialogEdit.addEventListener('close', () => { this.editing = null; });
    $$('input[name="edit-type"]', this.editForm.form).forEach(radio => {
      radio.addEventListener('change', () =>
        this.editForm.fillCategories(radio.value === 'income' ? 'salary' : 'food'));
    });

    /* First use */
    $('#welcome-sample').addEventListener('click', () => this.startSamples());
    $('#welcome-fresh').addEventListener('click', () => this.startFresh());

    /* Phone Add button: jumps to the form, hides itself while the form is on screen */
    const fab = $('#fab-add');
    fab.addEventListener('click', () => {
      $('#add-entry').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      this.form.amount.focus({ preventScroll: true });
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => {
        fab.classList.toggle('is-idle', entries[0].isIntersecting);
      }, { threshold: 0.2 }).observe($('#add-entry'));
    }

    /* Samples */
    this.sampleClear.addEventListener('click', () => {
      this.removeSamples();
      this.form.amount.focus();
    });
    $('#samples-keep').addEventListener('click', () => this.setPref('samplesKept', true));
    $('#samples-remove').addEventListener('click', () => {
      this.dialogSamples.close();
      this.removeSamples();
    });

    /* Monthly category limits */
    $('#limit-save').addEventListener('click', () => this.saveLimit());
    $('#limit-remove').addEventListener('click', () => this.applyLimit(this.editingLimit, null));
    $('#limit-cancel').addEventListener('click', () => this.dialogLimit.close());
    $('#limit-amount').addEventListener('input', () => this.setLimitError(''));
    this.dialogLimit.addEventListener('click', e => { if (e.target === this.dialogLimit) this.dialogLimit.close(); });

    /* Savings goals */
    $('#goal-save').addEventListener('click', () => this.saveGoal());
    $('#goal-remove').addEventListener('click', () => this.removeGoal(this.editingGoal));
    $('#goal-cancel').addEventListener('click', () => this.dialogGoal.close());
    this.dialogGoal.addEventListener('click', e => { if (e.target === this.dialogGoal) this.dialogGoal.close(); });

    /* Enter saves. Without this it closes the limit dialog and loses the value. */
    [['#limit-amount', () => this.saveLimit()],
      ['#goal-name', () => this.saveGoal()],
      ['#goal-target', () => this.saveGoal()]].forEach(([sel, save]) => {
      $(sel).addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        save();
      });
    });

    /* Settings: currency and date format apply immediately */
    $('#settings-btn').addEventListener('click', () => this.openSettings());
    $('#currency-select').addEventListener('change', e => {
      Money.setCurrency(e.target.value);
      this.setPref('currency', e.target.value);
      this.updateCurrencyChip();
      this.render();
    });
    $('#datefmt-select').addEventListener('change', e => {
      this.dayFirst = e.target.value === 'dmy';
      this.setPref('dateFormat', e.target.value);
      this.render();
    });

    /* Type switch on the add form */
    $$('input[name="type"]', this.form.form).forEach(radio => {
      radio.addEventListener('change', () =>
        this.form.fillCategories(radio.value === 'income' ? 'salary' : 'food'));
    });
    this.form.category.addEventListener('change', () => this.form.updateHint());
    this.form.amount.addEventListener('input', () => {
      if (this.form.amount.getAttribute('aria-invalid') === 'true') this.form.validate();
    });
    this.form.note.addEventListener('input', () => {
      if (this.form.note.getAttribute('aria-invalid') === 'true' && this.form.note.value.trim()) {
        this.form.setFieldError(this.form.note, this.form.noteErr, '');
      }
    });

    let searchTimer;
    this.ledger.search.addEventListener('input', () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        this.state.query = this.ledger.search.value;
        const m = this.model();
        this.insights.update(m, this.state);
        this.ledger.update(m, this.state);
      }, 140);
    });

    /* Export / backup / import / restore */
    $('#export-btn').addEventListener('click', () => this.exportCSV());
    $('#backup-btn').addEventListener('click', () => this.downloadBackup());
    $('#import-csv-btn').addEventListener('click', () => $('#csv-dialog').showModal());
    $('#csv-choose').addEventListener('click', () => { $('#csv-dialog').close(); this.pickFile('.csv,text/csv'); });
    $('#restore-btn').addEventListener('click', () => this.pickFile('.json,application/json'));
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files && this.fileInput.files[0];
      this.fileInput.value = '';
      if (f) this.handleImportFile(f);
    });
    this.importEls.add.addEventListener('click', () => this.applyImport('add'));
    this.importEls.replace.addEventListener('click', () => this.applyImport('replace'));
    this.importEls.cancel.addEventListener('click', () => this.dialogImport.close());
    this.dialogImport.addEventListener('click', e => {
      if (e.target === this.dialogImport) this.dialogImport.close();
    });
    this.dialogImport.addEventListener('close', () => { this.pendingImport = null; });

    $('#clear-btn').addEventListener('click', () => {
      if (!this.state.transactions.length && !this.hasPlans()) {
        this.toaster.show('Nothing to reset', 'warn');
        return;
      }
      this.confirmText.textContent = `This deletes all ${this.state.transactions.length}` +
        ' entries, and all goals and limits, in this browser. It cannot be undone.';
      if (typeof this.dialog.showModal === 'function') this.dialog.showModal();
      else if (window.confirm(this.confirmText.textContent)) this.clearAll();
    });
    $('#confirm-cancel').addEventListener('click', () => this.dialog.close());
    $('#confirm-accept').addEventListener('click', () => { this.dialog.close(); this.clearAll(); });
    this.dialog.addEventListener('click', e => { if (e.target === this.dialog) this.dialog.close(); });

    window.addEventListener('storage', e => {
      if (e.key !== TXN_KEY) return;
      this.state.transactions = this.store.load() || [];
      this.toaster.clear();
      this.render();
    });

    let day = Dates.today();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || day === Dates.today()) return;
      if (this.form.date.value === day) this.form.date.value = Dates.today();
      day = Dates.today();
      /* a new day can mean a new month: catch up on repeating entries */
      const res = materializeRepeats(this.state.transactions, Dates.monthKeyOf(new Date()));
      if (res.created.length) {
        this.state.transactions = res.transactions;
        this.persist();
        this.toaster.show('Added ' + res.created.length +
          (res.created.length === 1 ? ' monthly entry' : ' monthly entries'));
      }
      this.render();
    });

    document.addEventListener('keydown', e => {
      const tag = (document.activeElement || {}).tagName || '';
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const dialogOpen = !!document.querySelector('dialog[open]');
      if (dialogOpen || /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); this.wallet.prev.click(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); this.wallet.next.click(); }
      if (e.key === '/') { e.preventDefault(); this.ledger.search.focus(); }
      if (e.key === 'Escape' && (this.state.category !== 'all' || this.state.query)) {
        this.state.category = 'all';
        this.state.query = '';
        this.ledger.search.value = '';
        const m = this.model();
        this.insights.update(m, this.state);
        this.ledger.update(m, this.state);
      }
    });
  }
  init() {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    this.theme.apply(this.prefs.theme || (prefersDark ? 'dark' : 'light'), false);
    this.updateCurrencyChip();
    this.form.date.value = Dates.today();
    this.form.fillCategories('food');
    this.editForm.fillCategories('food');
    this.bind();
    /* Skip link and section menu: scroll and move focus, keep "#..." out of the URL. */
    const dropHash = () => history.replaceState(history.state, '', location.pathname + location.search);
    document.addEventListener('click', e => {
      const link = e.target.closest('a[href^="#"]');
      const target = link && document.getElementById(link.hash.slice(1));
      if (!target) return;
      e.preventDefault();
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      target.scrollIntoView();
    });
    /* An old link or bookmark can still carry a hash: go there, then remove it. */
    const start = document.getElementById(location.hash.slice(1));
    if (start) { start.scrollIntoView(); dropHash(); }
    window.addEventListener('hashchange', () => { if (location.hash) dropHash(); });
    this.showWelcomeIfNeeded();
    this.render();
    if (this.pendingRepeatToast) {
      const n = this.pendingRepeatToast;
      this.toaster.show('Filled in ' + n + (n === 1 ? ' monthly entry' : ' monthly entries') +
        ' from your repeating entries');
      this.pendingRepeatToast = null;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new BudgetoApp().init());
} else {
  new BudgetoApp().init();
}

/* Installable + offline on the published site. A folder opened with file://
   never registers a service worker — it simply keeps working as-is. */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline still works via cache */ });
  });
}
