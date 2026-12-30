'use strict';

/* Budgeto — vanilla JS, class-based. One IIFE-free module, nothing global. */

const TXN_KEY = 'budgeto.transactions.v1';
const PREF_KEY = 'budgeto.prefs.v1';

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
  { id: 'rent',      name: 'Rent & Housing',      type: 'expense', icon: 'home',      color: '#3f6d5b', hint: 'Upa, condo dues, gemina…' },
  { id: 'health',    name: 'Health & Medicine',   type: 'expense', icon: 'health',    color: '#b23a48', hint: 'Pharmacy, clinic, check-up…' },
  { id: 'education', name: 'School & Tuition',    type: 'expense', icon: 'education', color: '#6a5a95', hint: 'Tuition, projects, books…' },
  { id: 'savings',   name: 'Savings & IP Fund',   type: 'expense', icon: 'savings',   color: '#2e7d6b', hint: 'Bank deposit, paluwagan, coins…' },
  { id: 'other-out', name: 'Other',               type: 'expense', icon: 'dots',      color: '#7b848f', hint: 'Anything that does not fit above' },
  { id: 'salary',    name: 'Salary',              type: 'income',  icon: 'salary',    color: '#12795a', hint: 'Take-home pay, sweldo…' },
  { id: 'allowance', name: 'Allowance & Bonus',   type: 'income',  icon: 'allowance', color: '#0f5fa8', hint: '13th month, per diem, allowance…' },
  { id: 'business',  name: 'Business / Side Job', type: 'income',  icon: 'business',  color: '#5e7a3a', hint: 'Online sell, freelance, tubo…' },
  { id: 'gift',      name: 'Gift & Pasalubong',   type: 'income',  icon: 'gift',      color: '#a4553f', hint: 'Birthday money, pasalubong…' },
  { id: 'other-in',  name: 'Other income',        type: 'income',  icon: 'dots',      color: '#7b848f', hint: 'Refund, sale of old stuff…' }
];
const CAT_BY_ID = new Map(CATEGORIES.map(c => [c.id, c]));
const FALLBACK_CAT = { id: 'other', name: 'Other', icon: 'dots', color: '#7b848f' };

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const esc = str => String(str == null ? '' : str)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const icon = (name, cls) =>
  `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-${name}"></use></svg>`;

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  static headline(iso) {
    const d = Dates.parse(iso);
    const t = Dates.parse(Dates.today());
    const diff = Math.round((t - d) / 86400000);
    const rel = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday'
      : diff === -1 ? 'Tomorrow' : DAYS_ABBR[d.getDay()] + ',';
    return rel + ' ' + MONTHS_ABBR[d.getMonth()] + ' ' + d.getDate() +
      (d.getFullYear() !== t.getFullYear() ? ', ' + d.getFullYear() : '');
  }
}

class Money {
  static fmt(v) {
    return Math.abs(Number(v) || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }
  static peso(v) {
    const n = Number(v) || 0;
    return (n < -0.004 ? '\u2212\u20B1' : '\u20B1') + Money.fmt(n);
  }
  static signed(v, type) {
    return (type === 'income' ? '+' : '\u2212') + '\u20B1' + Money.fmt(v);
  }
  static round(v) { return Math.round(v * 100) / 100; }
  static parse(raw) {
    let s = String(raw || '').replace(/\s/g, '').replace(/^₱/, '');
    if (s.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(s)) return NaN;
    s = s.replace(/,/g, '');
    if (!/^\d*(\.\d{0,2})?$/.test(s) || s === '' || s === '.') return NaN;
    return parseFloat(s);
  }
  static totals(list) {
    let inc = 0, exp = 0;
    for (const t of list) t.type === 'income' ? inc += t.amount : exp += t.amount;
    inc = Money.round(inc);
    exp = Money.round(exp);
    return { income: inc, expense: exp, balance: Money.round(inc - exp) };
  }
}

class Store {
  load() {
    let raw;
    try { raw = localStorage.getItem(TXN_KEY); } catch { return null; }
    if (!raw) return null;
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    const good = Array.isArray(data) ? data.filter(t =>
      t && /^[\w-]+$/.test(t.id) && typeof t.amount === 'number' && isFinite(t.amount) && t.amount > 0 &&
      (t.type === 'income' || t.type === 'expense') && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
    ) : [];
    good.forEach(t => { t.note = String(t.note || 'No description'); });
    if (!Array.isArray(data) || good.length !== data.length) {
      try { localStorage.setItem(TXN_KEY + '.backup', raw); } catch { /* ignore */ }
    }
    return good;
  }
  save(list) {
    try { localStorage.setItem(TXN_KEY, JSON.stringify(list)); return true; }
    catch { return false; }
  }
  loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; }
    catch { return {}; }
  }
  savePrefs(obj) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(obj)); } catch { /* ignore */ }
  }
}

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
      btn.addEventListener('click', () => { action.run(); this.dismiss(node); });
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
    this.desktop = window.matchMedia('(min-width: 760px)');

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
    const onMql = mql => { if (mql.matches) this.setOpen(false); };
    this.desktop.addEventListener ? this.desktop.addEventListener('change', onMql)
                                   : this.desktop.addListener(onMql);

    this.links.forEach(link => link.addEventListener('click', () => this.setActive(link.hash.slice(1))));
    const spy = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.setActive(entry.target.id);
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
    this.links.forEach(link => {
      const on = link.hash === '#' + id;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }
}

class EntryForm {
  constructor(root) {
    this.form = root;
    this.amount = $('#amount', root);
    this.amountErr = $('#amount-error');
    this.note = $('#note', root);
    this.noteErr = $('#note-error');
    this.date = $('#date', root);
    this.dateErr = $('#date-error');
    this.category = $('#category', root);
    this.seg = $('#seg');
    this.composer = root.closest('.composer');
    this.flag = $('#form-flag');
    this.submitLabel = $('#submit-label');
  }
  type() {
    const checked = this.form.querySelector('input[name="type"]:checked');
    return checked ? checked.value : 'expense';
  }
  fillCategories(preferredId) {
    const type = this.type();
    const opts = CATEGORIES.filter(c => c.type === type);
    this.category.innerHTML = opts.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    if (preferredId && opts.some(c => c.id === preferredId)) this.category.value = preferredId;
    this.composer.dataset.type = type;
    this.seg.dataset.type = type;
    this.flag.textContent = type === 'income' ? 'Income' : 'Expense';
    this.submitLabel.textContent = type === 'income' ? 'Add income' : 'Add expense';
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
      this.setFieldError(this.amount, this.amountErr, 'Amount must be more than ₱0.00');
      ok = false;
    } else if (amount > 99999999) {
      this.setFieldError(this.amount, this.amountErr, 'That is too large — keep it under ₱100M');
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
  resetForNextEntry() {
    this.amount.value = '';
    this.note.value = '';
    this.amount.focus();
  }
}

function seedSampleData() {
  const days = [0, 1, 2, 4, 6, 9, 12, 15, 22, 28, 33, 38, 47, 58, 64, 71];
  const plan = [
    ['expense', 1420.50, 'food',      'Groceries run at SM Hypermarket'],
    ['expense', 285.00,  'transport', 'Grab ride to BGC'],
    ['expense', 99.00,   'load',      'Smart 99 load promo'],
    ['income',  12500.00, 'salary',   'Half-month pay'],
    ['expense', 3210.00, 'utilities', 'Meralco bill'],
    ['expense', 640.00,  'food',      'Team lunch, Jollibee'],
    ['expense', 9000.00, 'rent',      'Upa + association dues'],
    ['expense', 2000.00, 'savings',   'Auto-deposit to savings account'],
    ['income',  25000.00, 'salary',   'Salary'],
    ['expense', 512.75,  'health',    'Pharmacy — maintenance meds'],
    ['income',  25000.00, 'salary',   'Salary'],
    ['expense', 120.00,  'transport', 'MRT + jeepney fare'],
    ['expense', 9000.00, 'rent',      'Upa'],
    ['income',  25000.00, 'salary',   'Salary'],
    ['expense', 6500.00, 'education', 'Tuition installment'],
    ['income',  1500.00, 'gift',      'Pasalubong from Tita']
  ];
  const now = new Date();
  return plan.map((row, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days[i]);
    return {
      id: uid(), type: row[0], amount: row[1], category: row[2],
      note: row[3], date: Dates.iso(d), createdAt: d.getTime(), sample: true
    };
  });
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
    this.meter = $('#meter');
    this.meterOut = $('#meter-out');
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

    this.animate(this.balance, model.totals.balance);
    this.balance.classList.toggle('is-negative', model.totals.balance < -0.004);
    this.animate(this.income, model.totals.income);
    this.animate(this.expense, model.totals.expense);
    this.allTime.textContent = Money.peso(model.allBalance);

    const t = model.totals;
    const pctOut = t.income > 0 ? Math.min(100, t.expense / t.income * 100) : (t.expense > 0 ? 100 : 0);
    this.meterOut.style.width = pctOut.toFixed(2) + '%';
    this.meterIn.style.width = (t.income > 0 ? 100 - pctOut : 0).toFixed(2) + '%';
    this.meter.setAttribute('aria-label', `Spent ${Money.peso(t.expense)} of ${Money.peso(t.income)} income`);

    const rate = t.income > 0 ? Math.round(((t.income - t.expense) / t.income) * 100) : null;
    if (rate === null) {
      this.rate.textContent = t.expense > 0 ? 'No income logged' : '—';
      this.rate.classList.toggle('is-bad', t.expense > 0);
    } else {
      this.rate.textContent = rate + '% kept';
      this.rate.classList.toggle('is-bad', rate < 0);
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
    this.list.addEventListener('click', e => {
      const row = e.target.closest('.bd-row');
      if (!row) return;
      handlers.onToggleCategory(row.dataset.cat);
      const again = $(`.bd-row[data-cat="${row.dataset.cat}"]`, this.list);
      if (again) again.focus({ preventScroll: true });
    });
  }
  update(model, state) {
    this.scope.textContent = state.period === 'all' ? 'All time' : Dates.labelShort(state.period);
    this.empty.hidden = model.breakdown.length > 0;
    this.list.innerHTML = model.breakdown.map(r => {
      const pct = model.totals.expense > 0 ? (r.value / model.totals.expense) * 100 : 0;
      const active = state.category === r.cat.id;
      return `<button type="button" class="bd-row${active ? ' is-active' : ''}"` +
        ` data-cat="${r.cat.id}" aria-pressed="${active}" style="--c:${r.cat.color}">` +
        `<span class="bd-icon">${icon(r.cat.icon)}</span>` +
        '<span class="bd-mid">' +
          `<span class="bd-name">${esc(r.cat.name)}</span>` +
          `<span class="bd-track"><span class="bd-fill" style="--w:${Math.max(pct, 1.5).toFixed(1)}%"></span></span>` +
        '</span>' +
        '<span class="bd-end">' +
          `<span class="bd-amt num">${Money.peso(r.value)}</span>` +
          `<span class="bd-pct num">${pct.toFixed(0)}%</span>` +
        '</span>' +
        '</button>';
    }).join('');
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
    `<span class="txn-amt ${isIn ? 'in' : 'out'}">${Money.signed(txn.amount, txn.type)}</span>` +
    `<button type="button" class="txn-del" data-del="${txn.id}" title="Delete entry" ` +
      `aria-label="Delete ${esc(txn.note)}, ${Money.signed(txn.amount, txn.type)}">` +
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
      const del = e.target.closest('[data-del]');
      if (del) handlers.onDelete(del.dataset.del);
    });
    this.empty.addEventListener('click', e => {
      if (e.target.closest('[data-clear-empty]')) handlers.onClearFilters();
      else if (e.target.closest('[data-goto-all]')) handlers.onShowAll();
    });
  }
  update(model, state) {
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
    this.ledgerTotal.textContent = Money.peso(model.visibleTotals.balance);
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
      const net = Money.round(items.reduce(
        (acc, x) => acc + (x.type === 'income' ? x.amount : -x.amount), 0));
      return `<section class="day-group">` +
        `<h3 class="day-head"><span>${esc(Dates.headline(date))}</span>` +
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

class BudgetoApp {
  constructor() {
    this.store = new Store();
    this.toaster = new Toaster($('#toast-stack'));
    this.prefs = this.store.loadPrefs();
    const loaded = this.store.load();
    this.state = {
      transactions: loaded || seedSampleData(),
      period: Dates.monthKeyOf(new Date()),
      category: 'all',
      query: '',
      lastAdded: null
    };
    if (!loaded) this.store.save(this.state.transactions);

    this.sampleBar = $('#sample-bar');
    this.sampleClear = $('#sample-clear');
    this.live = $('#live-region');
    this.statCount = $('#stat-count');
    this.statSaved = $('#stat-saved');
    this.dialog = $('#confirm-dialog');
    this.confirmText = $('#confirm-text');

    this.form = new EntryForm($('#txn-form'));
    this.theme = new ThemeManager(this.store, $('#theme-toggle'), $$('meta[name="theme-color"]'));
    this.nav = new NavMenu(
      $('#site-nav'), $('#nav-toggle'), $('#nav-panel'),
      ['overview', 'add-entry', 'insights', 'ledger'].map(id => $('#' + id))
    );
    this.wallet = new WalletView(this.handlers());
    this.insights = new InsightsView(this.handlers());
    this.ledger = new LedgerView(this.handlers());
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
      onDelete: id => this.removeTransaction(id)
    };
  }
  model() {
    const s = this.state;
    const period = [];
    const months = new Set();
    const byMonth = new Map();
    const byCat = new Map();
    const counts = {};
    let income = 0, expense = 0, allIncome = 0, allExpense = 0;

    for (const t of s.transactions) {
      const mk = Dates.monthKey(t.date);
      months.add(mk);
      const isIn = t.type === 'income';
      if (isIn) allIncome += t.amount; else allExpense += t.amount;
      let bucket = byMonth.get(mk);
      if (!bucket) byMonth.set(mk, bucket = { income: 0, expense: 0 });
      bucket[isIn ? 'income' : 'expense'] += t.amount;
      if (s.period === 'all' || mk === s.period) {
        period.push(t);
        if (isIn) income += t.amount;
        else {
          expense += t.amount;
          byCat.set(t.category, (byCat.get(t.category) || 0) + t.amount);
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
      totals: Money.totals(period),
      allBalance: Money.round(allIncome - allExpense),
      visible,
      visibleTotals: Money.totals(visible),
      breakdown,
      byMonth,
      chipIds: Object.keys(counts).sort((a, b) => counts[b] - counts[a]),
      chipCounts: counts,
      pickerMonths
    };
  }
  render() {
    const m = this.model();
    this.wallet.update(m, this.state);
    this.insights.update(m, this.state);
    this.ledger.update(m, this.state);
    this.renderFooter();
    this.sampleBar.hidden = !this.state.transactions.some(t => t.sample);
    const say = Dates.label(this.state.period) +
      `: balance ${Money.peso(m.totals.balance)}, income ${Money.peso(m.totals.income)},` +
      ` expenses ${Money.peso(m.totals.expense)}.`;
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
  addTransaction(event) {
    event.preventDefault();
    if (!this.form.validate()) {
      const bad = this.form.form.querySelector('[aria-invalid="true"]');
      if (bad) bad.focus();
      return;
    }
    const txn = {
      id: uid(),
      type: this.form.type(),
      amount: Money.round(Money.parse(this.form.amount.value)),
      category: this.form.category.value,
      date: this.form.date.value,
      note: this.form.note.value.trim(),
      createdAt: Date.now()
    };
    this.state.transactions.push(txn);
    this.state.lastAdded = txn.id;
    this.persist();

    const mk = Dates.monthKey(txn.date);
    if (this.state.period !== 'all' && this.state.period !== mk) this.state.period = mk;
    this.state.category = 'all';
    this.state.query = '';
    this.ledger.search.value = '';

    this.render();
    this.state.lastAdded = null;
    this.toaster.show('Added ' + Money.signed(txn.amount, txn.type) + ' · ' +
      (CAT_BY_ID.get(txn.category) || FALLBACK_CAT).name);
    this.form.resetForNextEntry();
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
    this.persist();
    this.render();
    this.toaster.show('Restored');
  }
  exportCSV() {
    if (!this.state.transactions.length) {
      this.toaster.show('Nothing to export yet', 'warn');
      return;
    }
    const rows = [['Date', 'Type', 'Category', 'Amount PHP', 'Description']];
    this.state.transactions.slice()
      .sort((a, b) => a.date === b.date
        ? (a.createdAt || 0) - (b.createdAt || 0)
        : (a.date < b.date ? -1 : 1))
      .forEach(t => {
        const c = CAT_BY_ID.get(t.category) || FALLBACK_CAT;
        rows.push([t.date, t.type, c.name, t.amount.toFixed(2), t.note]);
      });
    const csv = rows.map(r => r.map(cell => {
      const s = String(cell).replace(/^([=+\-@\t\r])/, "'$1");
      return '"' + s.replace(/"/g, '""') + '"';
    }).join(',')).join('\r\n');

    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'budgeto-' + Dates.today() + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toaster.show('CSV downloaded');
  }
  clearAll() {
    this.toaster.clear();
    this.state.transactions = [];
    this.state.category = 'all';
    this.state.query = '';
    this.ledger.search.value = '';
    this.persist();
    this.render();
    this.toaster.show('All entries erased', 'warn');
  }
  bind() {
    this.form.form.addEventListener('submit', e => this.addTransaction(e));
    this.form.date.addEventListener('change', () =>
      this.form.setFieldError(this.form.date, this.form.dateErr, ''));
    this.sampleClear.addEventListener('click', () => {
      const gone = this.state.transactions.filter(t => t.sample);
      this.state.transactions = this.state.transactions.filter(t => !t.sample);
      this.persist();
      this.render();
      this.form.amount.focus();
      this.toaster.show('Samples removed', 'warn', { label: 'Undo', run: () => this.restore(gone) });
    });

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

    $('#export-btn').addEventListener('click', () => this.exportCSV());
    $('#clear-btn').addEventListener('click', () => {
      if (!this.state.transactions.length) {
        this.toaster.show('Nothing to reset', 'warn');
        return;
      }
      this.confirmText.textContent = `This deletes all ${this.state.transactions.length}` +
        ' entries saved in this browser. It cannot be undone.';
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
      this.render();
    });

    document.addEventListener('keydown', e => {
      const tag = (document.activeElement || {}).tagName || '';
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (this.dialog.open || /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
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
    this.form.date.value = Dates.today();
    this.form.fillCategories('food');
    this.bind();
    this.render();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new BudgetoApp().init());
} else {
  new BudgetoApp().init();
}
