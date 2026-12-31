'use strict';

/* Budgeto — screens.
   Everything that touches the page: small DOM helpers, the views and the
   forms. Calculations live in money.js, persistence in storage.js. */

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const esc = str => String(str == null ? '' : str)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const icon = (name, cls) =>
  `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-${name}"></use></svg>`;

const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

class Toaster {
  constructor(stack) { this.stack = stack; }
  show(message, kind, action) {
    const node = document.createElement('div');
    node.className = 'toast' + (kind === 'warn' ? ' warn' : '');
    node.innerHTML = icon(kind === 'warn' ? 'trash' : 'check') +
      `<span class="toast-msg">${esc(message)}</span>`;
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-btn';
      btn.innerHTML = icon('undo') + `<span>${esc(action.label)}</span>`;
      btn.addEventListener('click', () => {
        if (node.dataset.leaving) return; // a double tap must not run it twice
        action.run();
        this.dismiss(node);
      });
      node.appendChild(btn);
    }
    this.stack.appendChild(node);

    const life = action ? 8000 : 3500;
    let timer = window.setTimeout(() => this.dismiss(node), life);
    const pause = () => window.clearTimeout(timer);
    const resume = () => { pause(); timer = window.setTimeout(() => this.dismiss(node), life); };
    node.addEventListener('mouseenter', pause);
    node.addEventListener('mouseleave', resume);
    node.addEventListener('focusin', pause);
    node.addEventListener('focusout', resume);
    while (this.stack.children.length > 3) {
      const spare = $$('.toast', this.stack).find(n => !n.querySelector('button'));
      (spare || this.stack.firstElementChild).remove();
    }
  }
  dismiss(node) {
    if (!node || node.dataset.leaving) return;
    node.dataset.leaving = '1';
    node.classList.add('is-leaving');
    window.setTimeout(() => { if (node.isConnected) node.remove(); }, 220);
  }
  clear() { this.stack.textContent = ''; }
}

class ThemeManager {
  constructor(store, toggleBtn, metas) {
    this.store = store;
    this.toggle = toggleBtn;
    this.metas = metas;
    this.toggle.addEventListener('click', () => this.toggleNow());
  }
  apply(theme, save) {
    document.documentElement.dataset.theme = theme;
    const color = theme === 'dark' ? '#0e1116' : '#f2f3f5';
    this.metas.forEach(m => { m.content = color; });
    this.toggle.setAttribute('aria-label',
      theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    if (save) {
      const p = this.store.loadPrefs();
      p.theme = theme;
      this.store.savePrefs(p);
    }
  }
  toggleNow() {
    this.apply(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  }
}

class NavMenu {
  constructor(root, toggle, panel, sections) {
    this.root = root;
    this.toggle = toggle;
    this.links = $$('a', panel);
    this.desktop = window.matchMedia('(min-width: 940px)');

    toggle.addEventListener('click', () => this.setOpen(!root.classList.contains('is-open')));
    this.links.forEach(link => link.addEventListener('click', () => this.setOpen(false)));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && root.classList.contains('is-open')) {
        this.setOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener('click', e => {
      if (root.classList.contains('is-open') && !root.contains(e.target)) this.setOpen(false);
    });
    root.addEventListener('focusout', e => {
      if (!root.contains(e.relatedTarget)) this.setOpen(false);
    });
    const onMql = mql => {
      if (mql.matches) this.setOpen(false);
      if (this.current) this.setActive(this.current);
    };
    this.desktop.addEventListener ? this.desktop.addEventListener('change', onMql)
                                   : this.desktop.addListener(onMql);

    /* A clicked link stays highlighted until the person scrolls or acts again. A short
       section like Insights never reaches the middle of the screen, so the observer
       would highlight the section after it. */
    this.links.forEach(link => link.addEventListener('click', () => {
      this.pinned = true;
      this.setActive(link.hash.slice(1));
    }));
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(type =>
      window.addEventListener(type, () => { this.pinned = false; }, { passive: true }));
    const spy = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && !this.pinned) this.setActive(entry.target.id);
      }
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(s => spy.observe(s));
  }
  setOpen(open) {
    this.root.classList.toggle('is-open', open);
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.setAttribute('aria-label', open ? 'Close sections menu' : 'Open sections menu');
  }
  setActive(id) {
    this.current = id;
    if (this.desktop.matches && id === 'insights') id = 'add-entry';
    this.links.forEach(link => {
      const on = link.hash === '#' + id;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }
}

/* One class powers both the Add composer and the Edit dialog.
   Every element is looked up inside its own root via data-f / data-e hooks. */
class EntryForm {
  constructor(root, mode) {
    this.form = root;
    this.mode = mode || 'add';
    this.amount = $('[data-f="amount"]', root);
    this.amountErr = $('[data-e="amount"]', root);
    this.note = $('[data-f="note"]', root);
    this.noteErr = $('[data-e="note"]', root);
    this.date = $('[data-f="date"]', root);
    this.dateErr = $('[data-e="date"]', root);
    this.category = $('[data-f="category"]', root);
    this.repeat = $('[data-f="repeat"]', root);
    this.repeatRow = this.repeat ? this.repeat.closest('.repeat-field') : null;
    this.seg = $('.seg', root);
    this.host = root.closest('.composer') || root.closest('.dialog');
    /* the flag chip lives in the card/dialog header, outside the <form> root */
    this.flag = $('[data-f="flag"]', root) || (this.host ? $('[data-f="flag"]', this.host) : null);
    this.submitLabel = $('[data-f="submit-label"]', root) || (this.host ? $('[data-f="submit-label"]', this.host) : null);
  }
  type() {
    const checked = this.form.querySelector('input[type="radio"]:checked');
    return checked ? checked.value : 'expense';
  }
  fillCategories(preferredId) {
    const type = this.type();
    const opts = CATEGORIES.filter(c => c.type === type);
    this.category.innerHTML = opts.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    if (preferredId && opts.some(c => c.id === preferredId)) this.category.value = preferredId;
    if (this.host) this.host.dataset.type = type;
    this.seg.dataset.type = type;
    if (this.mode === 'edit') {
      if (this.flag) this.flag.textContent = 'Editing';
      if (this.submitLabel) this.submitLabel.textContent = 'Save changes';
    } else {
      if (this.flag) this.flag.textContent = type === 'income' ? 'Income' : 'Expense';
      if (this.submitLabel) this.submitLabel.textContent = type === 'income' ? 'Add income' : 'Add expense';
    }
    this.updateHint();
  }
  updateHint() {
    const c = CAT_BY_ID.get(this.category.value);
    this.note.placeholder = c ? c.hint : 'What was this for?';
  }
  setFieldError(input, node, message) {
    node.textContent = message || '';
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }
  validate() {
    let ok = true;
    const amount = Money.parse(this.amount.value);
    if (!isFinite(amount) || isNaN(amount)) {
      this.setFieldError(this.amount, this.amountErr, 'Enter a number, e.g. 250 or 1,200.50');
      ok = false;
    } else if (amount <= 0) {
      this.setFieldError(this.amount, this.amountErr, 'Amount must be more than ' + Money.peso(0));
      ok = false;
    } else if (amount > AMOUNT_CAP) {
      this.setFieldError(this.amount, this.amountErr, 'That is too large — keep it under ' + Money.currency().symbol + '100M');
      ok = false;
    } else {
      this.setFieldError(this.amount, this.amountErr, '');
    }

    if (!this.note.value.trim()) {
      this.setFieldError(this.note, this.noteErr, 'A short description is required');
      ok = false;
    } else {
      this.setFieldError(this.note, this.noteErr, '');
    }

    const d = this.date.value;
    const badDate = !d || d < this.date.min || d > this.date.max;
    this.setFieldError(this.date, this.dateErr, badDate ? 'Pick a date from 2000 to 2100' : '');
    if (badDate) ok = false;
    return ok;
  }
  setValues(txn) {
    const radio = this.form.querySelector(`input[type="radio"][value="${txn.type}"]`);
    if (radio) radio.checked = true;
    this.fillCategories(txn.category);
    this.amount.value = Money.fromCentavos(txn.amountC).toFixed(2);
    this.date.value = txn.date;
    this.note.value = txn.note === 'No description' ? '' : txn.note;
    if (this.repeat) this.repeat.checked = txn.repeat === 'monthly';
    /* occurrences are part of a series — they cannot start their own */
    if (this.repeatRow) this.repeatRow.hidden = !!txn.seriesId;
    this.setFieldError(this.amount, this.amountErr, '');
    this.setFieldError(this.note, this.noteErr, '');
    this.setFieldError(this.date, this.dateErr, '');
  }
  resetForNextEntry() {
    this.amount.value = '';
    this.note.value = '';
    if (this.repeat) this.repeat.checked = false;
    this.amount.focus();
  }
}

class WalletView {
  constructor(handlers) {
    this.scope = $('#period-scope');
    this.prev = $('#prev-month');
    this.next = $('#next-month');
    this.picker = $('#period-picker');
    this.balance = $('#balance');
    this.allTime = $('#all-time-balance');
    this.income = $('#total-income');
    this.expense = $('#total-expense');
    this.saved = $('#total-saved');
    this.meter = $('#meter');
    this.meterOut = $('#meter-out');
    this.meterSaved = $('#meter-saved');
    this.meterIn = $('#meter-in');
    this.rate = $('#savings-rate');
    this.trend = $('#trend');
    this.pickerKey = null;

    this.prev.addEventListener('click', () => handlers.onShift(-1));
    this.next.addEventListener('click', () => handlers.onShift(1));
    this.picker.addEventListener('change', () => handlers.onPeriod(this.picker.value));
    this.trend.addEventListener('click', e => {
      const col = e.target.closest('.tcol');
      if (!col) return;
      handlers.onPeriod(col.dataset.month);
      const again = $(`.tcol[data-month="${col.dataset.month}"]`, this.trend);
      if (again) again.focus({ preventScroll: true });
    });
  }
  update(model, state) {
    const isAll = state.period === 'all';
    this.scope.textContent = isAll ? ' · all time' : ' · ' + Dates.labelShort(state.period);
    this.prev.disabled = this.next.disabled = isAll;
    this.setPicker(model.pickerMonths, state.period, isAll);

    this.animate(this.balance, model.totals.balanceC);
    this.balance.classList.toggle('is-negative', model.totals.balanceC < 0);
    this.animate(this.income, model.totals.incomeC);
    this.animate(this.expense, model.totals.spentC);
    this.animate(this.saved, model.totals.savedC);
    this.allTime.textContent = Money.peso(model.allBalanceC);

    /* One idea for title, value and legend: how income splits into
       Spent / Saved / Kept. Kept = income − spent − saved. */
    const t = model.totals;
    let pctOut, pctSaved, pctKept;
    if (t.incomeC > 0) {
      pctOut = Math.max(0, Math.min(100, t.spentC / t.incomeC * 100));
      pctSaved = Math.max(0, Math.min(100 - pctOut, t.savedC / t.incomeC * 100));
      pctKept = Math.max(0, 100 - pctOut - pctSaved);
    } else {
      const anyOut = t.spentC > 0 || t.savedC > 0;
      pctOut = anyOut ? 100 : 0;
      pctSaved = 0;
      pctKept = 0;
    }
    this.meterOut.style.width = pctOut.toFixed(2) + '%';
    this.meterSaved.style.width = pctSaved.toFixed(2) + '%';
    this.meterIn.style.width = pctKept.toFixed(2) + '%';
    this.meter.setAttribute('aria-label',
      `Of ${Money.peso(t.incomeC)} income: spent ${Money.peso(t.spentC)} (${Math.round(pctOut)}%), ` +
      `saved ${Money.peso(t.savedC)} (${Math.round(pctSaved)}%), ` +
      `kept ${Money.peso(t.balanceC)} (${Math.round(pctKept)}%)`);

    const over = t.incomeC > 0 && (t.spentC + t.savedC) > t.incomeC;
    if (t.incomeC > 0) {
      this.rate.textContent = Math.round(pctKept) + '% kept';
      this.rate.classList.toggle('is-bad', over);
    } else {
      this.rate.textContent = over ? 'No income logged' : '—';
      this.rate.classList.toggle('is-bad', over);
    }
    this.setTrend(model, state);
  }
  setPicker(months, selected, isAll) {
    const key = isAll + '|' + months.join(',');
    if (key !== this.pickerKey) {
      this.pickerKey = key;
      let html = `<option value="all"${isAll ? ' selected' : ''}>All time</option>`;
      html += months.map(m =>
        `<option value="${m}"${m === selected ? ' selected' : ''}>${Dates.label(m)}</option>`).join('');
      this.picker.innerHTML = html;
    } else if (this.picker.value !== selected) {
      this.picker.value = selected;
    }
  }
  setTrend(model, state) {
    const current = Dates.monthKeyOf(new Date());
    const endKey = state.period !== 'all' &&
      (state.period > current || state.period < Dates.shift(current, -5))
      ? state.period : current;

    const cols = [];
    for (let i = 5; i >= 0; i--) {
      const key = Dates.shift(endKey, -i);
      const bucket = model.byMonth.get(key) || { income: 0, expense: 0 };
      cols.push({ key, income: bucket.income, expense: bucket.expense });
    }
    let max = 0;
    for (const c of cols) max = Math.max(max, c.income, c.expense);
    max = max || 1;

    this.trend.innerHTML = cols.map(c => {
      const hIn = Math.max(c.income > 0 ? 4 : 0, (c.income / max) * 100);
      const hOut = Math.max(c.expense > 0 ? 4 : 0, (c.expense / max) * 100);
      const empty = c.income === 0 && c.expense === 0;
      const active = c.key === state.period;
      const label = Dates.labelShort(c.key);
      return `<button type="button" class="tcol${active ? ' is-active' : ''}${empty ? ' is-empty' : ''}"` +
        ` data-month="${c.key}" aria-pressed="${active}"` +
        ` aria-label="${esc(label)}: in ${Money.peso(c.income)}, out ${Money.peso(c.expense)}">` +
        '<span class="tbars">' +
          `<span class="tbar tbar-in" style="height:${hIn.toFixed(1)}%"></span>` +
          `<span class="tbar tbar-out" style="height:${hOut.toFixed(1)}%"></span>` +
        '</span>' +
        `<span class="tlabel">${MONTHS_ABBR[Number(c.key.split('-')[1]) - 1]}</span>` +
        '</button>';
    }).join('');
  }
  animate(el, target) {
    if (!el) return;
    const from = el._shown || 0;
    cancelAnimationFrame(el._raf);
    if (reduceMotion || from === target) {
      el._shown = target;
      el.textContent = Money.peso(target);
      return;
    }
    const start = performance.now();
    const dur = 520;
    const step = now => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el._shown = from + (target - from) * eased;
      el.textContent = Money.peso(el._shown);
      if (p < 1) el._raf = requestAnimationFrame(step);
      else { el._shown = target; el.textContent = Money.peso(target); }
    };
    el._raf = requestAnimationFrame(step);
  }
}

class InsightsView {
  constructor(handlers) {
    this.scope = $('#insights-scope');
    this.list = $('#breakdown');
    this.empty = $('#breakdown-empty');
    this.emptyText = $('#breakdown-empty-text');
    this.showAll = $('#breakdown-all');
    this.showAll.addEventListener('click', () => handlers.onShowAll());
    this.list.addEventListener('click', e => {
      const limitBtn = e.target.closest('[data-limit]');
      if (limitBtn) { handlers.onEditLimit(limitBtn.dataset.limit); return; }
      const row = e.target.closest('.bd-row');
      if (!row) return;
      handlers.onToggleCategory(row.dataset.cat);
      const again = $(`.bd-row[data-cat="${row.dataset.cat}"]`, this.list);
      if (again) again.focus({ preventScroll: true });
    });
  }
  update(model, state, opts) {
    const limits = (opts && opts.limits) || {};
    const monthly = state.period !== 'all';
    this.scope.textContent = state.period === 'all' ? 'All time' : Dates.labelShort(state.period);
    this.empty.hidden = model.breakdown.length > 0;
    const elsewhere = state.period !== 'all' && [...model.byMonth.values()].some(b => b.expense > 0);
    const when = state.period === 'all' ? 'yet' : 'in ' + Dates.labelShort(state.period);
    this.emptyText.textContent = `No spending ${when}.` +
      (model.totals.savedC ? ' Savings show under Saved, not here.' : '') +
      (elsewhere ? ' Other months have spending.' : '');
    this.showAll.hidden = !elsewhere;
    let near = 0, over = 0;
    this.list.innerHTML = model.breakdown.map(r => {
      const spent = model.totals.spentC;
      const basePct = spent > 0 ? (r.value / spent) * 100 : 0;
      const limitC = monthly && Number.isInteger(limits[r.cat.id]) ? limits[r.cat.id] : null;
      let barPct = Math.max(basePct, 1.5);
      let pctText = basePct.toFixed(0) + '%';
      let cls = '';
      if (limitC) {
        const st = limitState(r.value, limitC);
        barPct = Math.max(Math.min(st.ratio * 100, 100), 1.5);
        pctText = Math.round(st.ratio * 100) + '%';
        cls = st.over ? ' is-over' : st.near ? ' is-near' : '';
        if (st.over) over++;
        else if (st.near) near++;
      }
      const active = state.category === r.cat.id;
      const limitBtn = monthly
        ? `<button type="button" class="bd-limit${limitC ? ' has-limit' : ''}" data-limit="${r.cat.id}"` +
          ` title="${limitC ? 'Change' : 'Set'} monthly limit"` +
          ` aria-label="${limitC ? 'Edit' : 'Set'} limit for ${esc(r.cat.name)}, monthly">` +
          `${icon('gauge')}<span>${limitC ? 'Edit' : 'Set'} limit</span></button>`
        : '';
      return '<div class="bd-row-wrap">' +
        `<button type="button" class="bd-row${active ? ' is-active' : ''}"` +
        ` data-cat="${r.cat.id}" aria-pressed="${active}" style="--c:${r.cat.color}">` +
        `<span class="bd-icon">${icon(r.cat.icon)}</span>` +
        '<span class="bd-mid">' +
          `<span class="bd-name">${esc(r.cat.name)}</span>` +
          `<span class="bd-track"><span class="bd-fill${cls}" style="--w:${barPct.toFixed(1)}%"></span></span>` +
        '</span>' +
        '<span class="bd-end">' +
          `<span class="bd-amt num">${Money.peso(r.value)}</span>` +
          `<span class="bd-pct num${cls}"${limitC ? ` title="of ${Money.peso(limitC)} limit"` : ''}>${pctText}</span>` +
        '</span>' +
        '</button>' +
        limitBtn +
        '</div>';
    }).join('');
    this.scope.textContent += monthly && (near || over)
      ? ` · ${over ? over + ' over budget' : ''}${over && near ? ' · ' : ''}${near ? near + ' near limit' : ''}` : '';
  }
}

function rowHTML(txn, lastAddedId) {
  const c = CAT_BY_ID.get(txn.category) || FALLBACK_CAT;
  const isIn = txn.type === 'income';
  return `<li class="txn${txn.id === lastAddedId ? ' is-new' : ''}" data-id="${txn.id}">` +
    `<span class="txn-tile" style="--c:${c.color}">${icon(c.icon)}</span>` +
    '<span class="txn-main">' +
      `<span class="txn-note">${esc(txn.note)}</span>` +
      `<span class="txn-meta">${esc(c.name)}</span>` +
    '</span>' +
    `<span class="txn-amt ${isIn ? 'in' : 'out'}">${Money.signed(txn.amountC, txn.type)}</span>` +
    `<button type="button" class="txn-edit" data-edit="${txn.id}" title="Edit entry" ` +
      `aria-label="Edit ${esc(txn.note)}, ${Money.signed(txn.amountC, txn.type)}">` +
      `${icon('edit')}</button>` +
    `<button type="button" class="txn-del" data-del="${txn.id}" title="Delete entry" ` +
      `aria-label="Delete ${esc(txn.note)}, ${Money.signed(txn.amountC, txn.type)}">` +
      `${icon('trash')}</button>` +
    '</li>';
}

class LedgerView {
  constructor(handlers) {
    this.chips = $('#chips');
    this.list = $('#ledger-body');
    this.count = $('#ledger-count');
    this.ledgerTotal = $('#ledger-total');
    this.empty = $('#ledger-empty');
    this.emptyTitle = $('#empty-title');
    this.emptyText = $('#empty-text');
    this.clearFilter = $('#clear-filter');
    this.search = $('#search');

    this.chips.addEventListener('click', e => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      handlers.onToggleCategory(chip.dataset.cat);
      const again = $(`.chip[data-cat="${chip.dataset.cat}"]`, this.chips);
      if (again) again.focus({ preventScroll: true });
    });
    this.clearFilter.addEventListener('click', () => handlers.onClearFilters());
    this.list.addEventListener('click', e => {
      const edit = e.target.closest('[data-edit]');
      if (edit) { handlers.onEdit(edit.dataset.edit); return; }
      const del = e.target.closest('[data-del]');
      if (del) handlers.onDelete(del.dataset.del);
    });
    this.empty.addEventListener('click', e => {
      if (e.target.closest('[data-clear-empty]')) handlers.onClearFilters();
      else if (e.target.closest('[data-goto-all]')) handlers.onShowAll();
    });
  }
  update(model, state, opts) {
    let html = `<button type="button" class="chip" data-cat="all" aria-pressed="${state.category === 'all'}">` +
      `<span>All</span><span class="chip-num">${model.period.length}</span></button>`;
    for (const id of model.chipIds) {
      const c = CAT_BY_ID.get(id) || FALLBACK_CAT;
      html += `<button type="button" class="chip" data-cat="${id}" style="--c:${c.color}"` +
        ` aria-pressed="${state.category === id}">` +
        '<span class="chip-dot" aria-hidden="true"></span>' +
        `${esc(c.name)}<span class="chip-num">${model.chipCounts[id]}</span></button>`;
    }
    this.chips.innerHTML = html;

    const filtering = state.category !== 'all' || state.query.trim() !== '';
    this.clearFilter.hidden = !filtering;
    if (filtering) {
      const bits = [];
      if (state.category !== 'all' && CAT_BY_ID.get(state.category)) bits.push(CAT_BY_ID.get(state.category).name);
      if (state.query.trim()) bits.push(`"${state.query.trim()}"`);
      this.clearFilter.innerHTML = icon('close') + `<span>Clear filter · ${esc(bits.join(' + '))}</span>`;
    }

    this.count.textContent = model.visible.length;
    this.ledgerTotal.textContent = Money.peso(model.visibleTotals.balanceC);
    this.list.textContent = '';
    this.empty.hidden = true;

    if (!model.visible.length) {
      this.empty.hidden = false;
      const nothingAtAll = state.transactions.length === 0;
      this.emptyTitle.textContent = nothingAtAll ? 'Start your first entry' : 'Nothing matches yet';
      this.emptyText.textContent = nothingAtAll
        ? 'Add an income or expense with the form and it lands here, saved in this browser.'
        : (state.category !== 'all' || state.query
            ? 'No transactions in this period match the current filters.'
            : `No entries for ${state.period === 'all' ? 'any period' : Dates.labelShort(state.period)} yet. Use the arrows or the month picker.`);
      this.empty.querySelectorAll('[data-empty-action]').forEach(b => b.remove());
      if (!nothingAtAll && (state.category !== 'all' || state.query)) {
        this.addEmptyAction('data-clear-empty', 'Clear filters');
      } else if (!nothingAtAll && state.period !== 'all') {
        this.addEmptyAction('data-goto-all', 'Show all time');
      }
      return;
    }

    const groups = new Map();
    for (const txn of model.visible) {
      if (!groups.has(txn.date)) groups.set(txn.date, []);
      groups.get(txn.date).push(txn);
    }
    this.list.innerHTML = [...groups].map(([date, items]) => {
      const net = items.reduce(
        (acc, x) => acc + (x.type === 'income' ? x.amountC : -x.amountC), 0);
      return `<section class="day-group">` +
        `<h3 class="day-head"><span>${esc(Dates.headline(date, opts && opts.dayFirst))}</span>` +
        `<span class="day-total">${Money.signed(net, net >= 0 ? 'income' : 'expense')}</span></h3>` +
        `<ul class="txn-list" role="list">${items.map(t => rowHTML(t, state.lastAdded)).join('')}</ul>` +
        '</section>';
    }).join('');
  }
  addEmptyAction(attr, label) {
    this.empty.insertAdjacentHTML('beforeend',
      `<button type="button" class="ghost-btn" ${attr} data-empty-action>${esc(label)}</button>`);
  }
}

class GoalsView {
  constructor(handlers) {
    this.list = $('#goals');
    this.empty = $('#goals-empty');
    $('#goal-add').addEventListener('click', () => handlers.onAdd());
    this.list.addEventListener('click', e => {
      const edit = e.target.closest('[data-goal-edit]');
      if (edit) { handlers.onEdit(edit.dataset.goalEdit); return; }
      const rm = e.target.closest('[data-goal-remove]');
      if (rm) handlers.onRemove(rm.dataset.goalRemove);
    });
  }
  update(rows) {
    this.empty.hidden = rows.length > 0;
    this.list.innerHTML = rows.map(r => {
      const pct = Math.min(Math.round(r.pct), 100);
      const done = r.reached ? ' · Goal reached, abot na!' : '';
      return `<div class="goal-row${r.reached ? ' is-done' : ''}">` +
        '<span class="goal-info">' +
          `<span class="goal-name">${esc(r.goal.name)}${r.reached ? ' <span class="goal-badge">Reached!</span>' : ''}</span>` +
          `<span class="goal-num num">${Money.peso(r.savedC)} of ${Money.peso(r.goal.targetC)} · ${pct}%${done}</span>` +
          `<span class="goal-track"><span class="goal-fill" style="--w:${Math.max(Math.min(pct, 100), 1.5).toFixed(1)}%"></span></span>` +
        '</span>' +
        `<button type="button" class="icon-btn sm" data-goal-edit="${r.goal.id}" ` +
          `aria-label="Edit goal ${esc(r.goal.name)}">${icon('edit')}</button>` +
        `<button type="button" class="icon-btn sm" data-goal-remove="${r.goal.id}" ` +
          `aria-label="Remove goal ${esc(r.goal.name)}">${icon('trash')}</button>` +
        '</div>';
    }).join('');
  }
}
