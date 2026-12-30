/* ==========================================================================
   BUDGETO — app logic
   Plain vanilla JavaScript. Everything is wrapped in an IIFE so nothing
   leaks into the global namespace. Sections:
     1. Constants & Philippine category data
     2. Small helpers (dates, money, DOM, escaping)
     3. Store          -> localStorage read/write
     4. Filters/state  -> the single source of truth for the UI
     5. Render         -> summary, trend, breakdown, ledger
     6. Form & validation
     7. Events, toasts, theme, export
   ========================================================================== */
(function () {
  'use strict';

  /* ======================== 1. CONSTANTS ======================== */

  var TXN_KEY  = 'budgeto.transactions.v1';
  var PREF_KEY = 'budgeto.prefs.v1';

  var MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June',
                     'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                     'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS_ABBR   = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /** Philippine-flavoured categories. `type` drives which side of the ledger they hit. */
  var CATEGORIES = [
    { id: 'food',      name: 'Food & Groceries',   type: 'expense', icon: 'food',      color: '#b4632a', hint: 'Ulam, rice, groceries, merienda…' },
    { id: 'transport', name: 'Transport',          type: 'expense', icon: 'transport', color: '#1f6fb2', hint: 'Jeepney, tricycle, MRT/LRT, Grab…' },
    { id: 'load',      name: 'Load & Mobile',      type: 'expense', icon: 'phone',     color: '#5a7d9a', hint: 'Promo load, data, Wi-Fi…' },
    { id: 'utilities', name: 'Utilities',          type: 'expense', icon: 'bolt',      color: '#a8791f', hint: 'Meralco, Maynilad, internet…' },
    { id: 'rent',      name: 'Rent & Housing',     type: 'expense', icon: 'home',      color: '#3f6d5b', hint: 'Upa, condo dues, gemina…' },
    { id: 'health',    name: 'Health & Medicine',  type: 'expense', icon: 'health',    color: '#b23a48', hint: 'Pharmacy, clinic, check-up…' },
    { id: 'education', name: 'School & Tuition',   type: 'expense', icon: 'education', color: '#6a5a95', hint: 'Tuition, projects, books…' },
    { id: 'savings',   name: 'Savings & IP Fund',  type: 'expense', icon: 'savings',   color: '#2e7d6b', hint: 'Bank deposit, paluwagan, coins…' },
    { id: 'other-out', name: 'Other',              type: 'expense', icon: 'dots',      color: '#7b848f', hint: 'Anything that does not fit above' },
    { id: 'salary',    name: 'Salary',             type: 'income',  icon: 'salary',    color: '#12795a', hint: 'Take-home pay, sweldo…' },
    { id: 'allowance', name: 'Allowance & Bonus',  type: 'income',  icon: 'allowance', color: '#0f5fa8', hint: '13th month, per diem, allowance…' },
    { id: 'business',  name: 'Business / Side Job',type: 'income',  icon: 'business',  color: '#5e7a3a', hint: 'Online sell, freelance, tubo…' },
    { id: 'gift',      name: 'Gift & Pasalubong',  type: 'income',  icon: 'gift',      color: '#a4553f', hint: 'Birthday money, pasalubong…' },
    { id: 'other-in',  name: 'Other income',       type: 'income',  icon: 'dots',      color: '#7b848f', hint: 'Refund, sale of old stuff…' }
  ];

  var CAT_BY_ID = {};
  CATEGORIES.forEach(function (c) { CAT_BY_ID[c.id] = c; });

  /* ======================== 2. HELPERS ======================== */

  var $  = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /** Escape user text before it goes into innerHTML. */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** ₱1,234.56 — always 2 decimals, thousands separators, real peso sign. */
  function peso(value) {
    var v = Number(value) || 0;
    var body = Math.abs(v).toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
    return (v < -0.004 ? '\u2212\u20B1' : '\u20B1') + body;
  }

  /** Same but with an explicit +/− sign, used for ledger rows. */
  function signedPeso(value, type) {
    var body = Math.abs(value).toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
    return (type === 'income' ? '+' : '\u2212') + '\u20B1' + body;
  }

  /** Local (timezone-safe) yyyy-mm-dd for a Date. */
  function isoDate(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function todayISO() { return isoDate(new Date()); }

  /** Parse 'yyyy-mm-dd' as a LOCAL date (never shifted by UTC). */
  function parseISO(iso) {
    var p = String(iso || '').split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) || 1);
  }
  function monthKey(iso) { return String(iso || '').slice(0, 7); }
  function monthKeyOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

  /** '2026-12' -> 'December 2026' */
  function monthLabel(key) {
    if (key === 'all') return 'All time';
    var p = key.split('-');
    return MONTHS_FULL[Number(p[1]) - 1] + ' ' + p[0];
  }
  /** '2026-12' -> 'Dec 2026' */
  function monthLabelShort(key) {
    if (key === 'all') return 'All time';
    var p = key.split('-');
    return MONTHS_ABBR[Number(p[1]) - 1] + ' ' + p[0];
  }
  function shiftMonth(key, delta) {
    var p = key.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1);
    return monthKeyOf(d);
  }
  /** 'Today · Fri, Dec 4' style heading for a date group. */
  function dayHeadline(iso) {
    var d = parseISO(iso);
    var t = parseISO(todayISO());
    var diff = Math.round((t - d) / 86400000);
    var rel = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday'
            : diff === -1 ? 'Tomorrow' : DAYS_ABBR[d.getDay()] + ',';
    return rel + ' ' + MONTHS_ABBR[d.getMonth()] + ' ' + d.getDate() +
           (d.getFullYear() !== t.getFullYear() ? ', ' + d.getFullYear() : '');
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function icon(name, cls) {
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-' + name + '"></use></svg>';
  }

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Tween a money value in an element for a bit of life on every re-render. */
  function animateMoney(el, target) {
    if (!el) return;
    var from = el._shown || 0;
    el._val = target;
    cancelAnimationFrame(el._raf);
    if (reduceMotion || from === target) { el._shown = target; el.textContent = peso(target); return; }
    var start = performance.now(), dur = 520;
    (function step(now) {
      var p = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el._shown = from + (target - from) * eased;
      el.textContent = peso(el._shown);
      if (p < 1) el._raf = requestAnimationFrame(step);
      else { el._shown = target; el.textContent = peso(target); }
    })(start);
  }

  /* ======================== 3. STORE ======================== */

  var Store = {
    /** Read transactions from localStorage, tolerating corrupt data. */
    load: function () {
      var raw;
      try { raw = localStorage.getItem(TXN_KEY); } catch (e) { return null; }
      if (!raw) return null;
      var data, good = [];
      try { data = JSON.parse(raw); } catch (e) { data = null; }
      if (Array.isArray(data)) good = data.filter(function (t) {
        return t && /^[\w-]+$/.test(t.id) && isFinite(t.amount) && typeof t.amount === 'number' && t.amount > 0 &&
          (t.type === 'income' || t.type === 'expense') && /^\d{4}-\d{2}-\d{2}$/.test(t.date);
      });
      good.forEach(function (t) { t.note = String(t.note || 'No description'); });
      /* never silently destroy unreadable data: keep a copy */
      if (!Array.isArray(data) || good.length !== data.length) {
        try { localStorage.setItem(TXN_KEY + '.backup', raw); } catch (e) {}
      }
      return good;
    },
    save: function (list) {
      try {
        localStorage.setItem(TXN_KEY, JSON.stringify(list));
        return true;
      } catch (e) {
        toast('Storage is full or blocked — changes may not persist.', 'warn');
        return false;
      }
    },
    loadPrefs: function () {
      try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; }
      catch (e) { return {}; }
    },
    savePrefs: function (obj) {
      try { localStorage.setItem(PREF_KEY, JSON.stringify(obj)); } catch (e) { /* ignore */ }
    }
  };

  /** First-run sample data so the dashboard is never a blank slate. */
  function seedSampleData() {
    var days = [0, 1, 2, 4, 6, 9, 12, 15, 22, 28, 33, 38, 47, 58, 64, 71];
    var plan = [
      ['expense', 1420.50, 'food',      'Groceries run at SM Hypermarket'],
      ['expense', 285.00,  'transport', 'Grab ride to BGC'],
      ['expense', 99.00,   'load',      'Smart 99 load promo'],
      ['income',  12500.00,'salary',    'Half-month pay'],
      ['expense', 3210.00, 'utilities', 'Meralco bill'],
      ['expense', 640.00,  'food',      'Team lunch, Jollibee'],
      ['expense', 9000.00, 'rent',      'Upa + association dues'],
      ['expense', 2000.00, 'savings',   'Auto-deposit to savings account'],
      ['income',  25000.00,'salary',    'Salary'],
      ['expense', 512.75,  'health',    'Pharmacy — maintenance meds'],
      ['income',  25000.00,'salary',    'Salary'],
      ['expense', 120.00,  'transport', 'MRT + jeepney fare'],
      ['expense', 9000.00, 'rent',      'Upa'],
      ['income',  25000.00,'salary',    'Salary'],
      ['expense', 6500.00, 'education', 'Tuition installment'],
      ['income',  1500.00, 'gift',      'Pasalubong from Tita']
    ];
    var now = new Date();
    return plan.map(function (row, i) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days[i]);
      return {
        id: uid(), type: row[0], amount: row[1], category: row[2],
        note: row[3], date: isoDate(d), createdAt: d.getTime(), sample: true
      };
    });
  }

  /* ======================== 4. STATE ======================== */

  var prefs = Store.loadPrefs();
  var loaded = Store.load();

  var state = {
    transactions: loaded || seedSampleData(),
    period: monthKeyOf(new Date()),   // 'yyyy-mm' or 'all'
    category: 'all',
    query: '',
    lastAdded: null                   // id of a just-added row, for the flash animation
  };

  if (!loaded) Store.save(state.transactions);

  /* Cached DOM refs */
  var el = {
    balance: $('#balance'), periodScope: $('#period-scope'), 
    prevMonth: $('#prev-month'), nextMonth: $('#next-month'),
    allTime: $('#all-time-balance'), income: $('#total-income'), expense: $('#total-expense'),
    meter: $('#meter'), meterIn: $('#meter-in'), meterOut: $('#meter-out'),
    rate: $('#savings-rate'), trend: $('#trend'), picker: $('#period-picker'),
    form: $('#txn-form'), amount: $('#amount'), amountErr: $('#amount-error'),
    note: $('#note'), noteErr: $('#note-error'), date: $('#date'), category: $('#category'),
    seg: $('#seg'), composer: $('#txn-form').closest('.composer'), flag: $('#form-flag'),
    submitLabel: $('#submit-label'), submitBtn: $('#submit-btn'),
    breakdown: $('#breakdown'), breakdownEmpty: $('#breakdown-empty'), insightsScope: $('#insights-scope'),
    chips: $('#chips'), list: $('#ledger-body'), count: $('#ledger-count'),
    ledgerTotal: $('#ledger-total'), empty: $('#ledger-empty'), emptyTitle: $('#empty-title'),
    emptyText: $('#empty-text'), clearFilter: $('#clear-filter'), search: $('#search'),
    toasts: $('#toast-stack'), live: $('#live-region'), statCount: $('#stat-count'),
    statSaved: $('#stat-saved'), dialog: $('#confirm-dialog'), confirmText: $('#confirm-text')
  };

  /* ---------- derived collections ---------- */

  function inPeriod(t) {
    return state.period === 'all' || monthKey(t.date) === state.period;
  }
  function periodTransactions() { return state.transactions.filter(inPeriod); }

  function visibleTransactions() {
    var q = state.query.trim().toLowerCase();
    return periodTransactions().filter(function (t) {
      if (state.category !== 'all' && t.category !== state.category) return false;
      if (!q) return true;
      var cat = CAT_BY_ID[t.category];
      return t.note.toLowerCase().indexOf(q) > -1 ||
             (cat && cat.name.toLowerCase().indexOf(q) > -1);
    }).sort(function (a, b) {
      if (a.date === b.date) return (b.createdAt || 0) - (a.createdAt || 0);
      return a.date < b.date ? 1 : -1;                    // newest first
    });
  }

  function totals(list) {
    var inc = 0, exp = 0;
    list.forEach(function (t) {
      if (t.type === 'income') inc += t.amount; else exp += t.amount;
    });
    var c = function (n) { return Math.round(n * 100) / 100; };   // no float drift
    return { income: c(inc), expense: c(exp), balance: c(inc - exp) };
  }

  /** Every month that actually has data, newest first. */
  function availableMonths() {
    var seen = {};
    state.transactions.forEach(function (t) { seen[monthKey(t.date)] = true; });
    return Object.keys(seen).sort().reverse();
  }

  /* ======================== 5. RENDER ======================== */

  function renderAll() {
    renderPeriodUI();
    renderSummary();
    renderTrend();
    renderBreakdown();
    renderChips();
    renderLedger();
    renderFooter();
    $('#sample-bar').hidden = !state.transactions.some(function (t) { return t.sample; });
  }

  /* ---- 5a. Period label + picker ---- */
  function renderPeriodUI() {
    var isAll = state.period === 'all';
    el.periodScope.textContent = isAll ? ' · all time' : ' · ' + monthLabelShort(state.period);
    el.insightsScope.textContent = isAll ? 'All time' : monthLabelShort(state.period);
    el.nextMonth.disabled = el.prevMonth.disabled = isAll;

    var months = availableMonths();
    var current = monthKeyOf(new Date());
    if (months.indexOf(current) === -1) months.unshift(current);
    if (!isAll && months.indexOf(state.period) === -1) months.push(state.period);
    months.sort().reverse();

    var html = '<option value="all"' + (isAll ? ' selected' : '') + '>All time</option>';
    months.forEach(function (m) {
      html += '<option value="' + m + '"' + (m === state.period ? ' selected' : '') + '>' +
              monthLabel(m) + '</option>';
    });
    el.picker.innerHTML = html;
  }

  /* ---- 5b. Dashboard summary ---- */
  function renderSummary() {
    var list = periodTransactions();
    var t = totals(list);
    var all = totals(state.transactions);

    animateMoney(el.balance, t.balance);
    el.balance.classList.toggle('is-negative', t.balance < -0.004);
    animateMoney(el.income, t.income);
    animateMoney(el.expense, t.expense);
    el.allTime.textContent = peso(all.balance);

    /* out-vs-in meter */
    var pctOut = t.income > 0 ? Math.min(100, t.expense / t.income * 100) : (t.expense > 0 ? 100 : 0);
    el.meterOut.style.width = pctOut.toFixed(2) + '%';
    el.meterIn.style.width = (t.income > 0 ? 100 - pctOut : 0).toFixed(2) + '%';
    el.meter.setAttribute('aria-label', 'Spent ' + peso(t.expense) + ' of ' + peso(t.income) + ' income');

    var rate = t.income > 0 ? Math.round(((t.income - t.expense) / t.income) * 100) : null;
    if (rate === null) {
      el.rate.textContent = t.expense > 0 ? 'No income logged' : '—';
      el.rate.classList.toggle('is-bad', t.expense > 0);
    } else {
      el.rate.textContent = rate + '% kept';
      el.rate.classList.toggle('is-bad', rate < 0);
    }

    var say = monthLabel(state.period) + ': balance ' + peso(t.balance) +
      ', income ' + peso(t.income) + ', expenses ' + peso(t.expense) + '.';
    if (el.live.textContent !== say) el.live.textContent = say;
  }

  /* ---- 5c. Six-month trend ---- */
  function renderTrend() {
    var endKey = monthKeyOf(new Date());
    if (state.period !== 'all' && (state.period > endKey || state.period < shiftMonth(endKey, -5))) endKey = state.period;

    var cols = [];
    for (var i = 5; i >= 0; i--) {
      var key = shiftMonth(endKey, -i);
      var t = totals(state.transactions.filter(function (tk) { return monthKey(tk.date) === key; }));
      cols.push({ key: key, income: t.income, expense: t.expense });
    }

    var max = 0;
    cols.forEach(function (c) { max = Math.max(max, c.income, c.expense); });
    max = max || 1;

    el.trend.innerHTML = cols.map(function (c) {
      var hIn = Math.max(c.income > 0 ? 4 : 0, (c.income / max) * 100);
      var hOut = Math.max(c.expense > 0 ? 4 : 0, (c.expense / max) * 100);
      var empty = c.income === 0 && c.expense === 0;
      var active = c.key === state.period;
      var label = monthLabelShort(c.key);
      return '<button type="button" class="tcol' + (active ? ' is-active' : '') + (empty ? ' is-empty' : '') + '"' +
        ' data-month="' + c.key + '"' +
        ' aria-label="' + esc(label) + ': in ' + peso(c.income) + ', out ' + peso(c.expense) + '"' +
        ' aria-pressed="' + active + '">' +
        '<span class="tbars">' +
          '<span class="tbar tbar-in"  style="height:' + hIn.toFixed(1) + '%"></span>' +
          '<span class="tbar tbar-out" style="height:' + hOut.toFixed(1) + '%"></span>' +
        '</span>' +
        '<span class="tlabel">' + MONTHS_ABBR[Number(c.key.split('-')[1]) - 1] + '</span>' +
        '</button>';
    }).join('');
  }

  /* ---- 5d. Category breakdown ---- */
  function renderBreakdown() {
    var rows = {};
    var totalOut = 0;
    periodTransactions().forEach(function (t) {
      if (t.type !== 'expense') return;
      rows[t.category] = (rows[t.category] || 0) + t.amount;
      totalOut += t.amount;
    });

    var list = Object.keys(rows).map(function (id) {
      return { cat: CAT_BY_ID[id] || { id: id, name: 'Other', icon: 'dots', color: '#7b848f' }, value: rows[id] };
    }).sort(function (a, b) { return b.value - a.value; });

    el.breakdownEmpty.hidden = list.length > 0;

    el.breakdown.innerHTML = list.map(function (r) {
      var pct = totalOut > 0 ? (r.value / totalOut) * 100 : 0;
      var active = state.category === r.cat.id;
      return '<button type="button" class="bd-row' + (active ? ' is-active' : '') + '"' +
        ' data-cat="' + r.cat.id + '" aria-pressed="' + active + '"' +
        ' style="--c:' + r.cat.color + '">' +
        '<span class="bd-icon">' + icon(r.cat.icon) + '</span>' +
        '<span class="bd-mid">' +
          '<span class="bd-name">' + esc(r.cat.name) + '</span>' +
          '<span class="bd-track"><span class="bd-fill" style="--w:' + Math.max(pct, 1.5).toFixed(1) + '%"></span></span>' +
        '</span>' +
        '<span class="bd-end">' +
          '<span class="bd-amt num">' + peso(r.value) + '</span>' +
          '<span class="bd-pct num">' + pct.toFixed(0) + '%</span>' +
        '</span>' +
        '</button>';
    }).join('');
  }

  /* ---- 5e. Category filter chips ---- */
  function renderChips() {
    var counts = {};
    periodTransactions().forEach(function (t) {
      counts[t.category] = (counts[t.category] || 0) + 1;
    });
    if (state.category !== 'all' && !counts[state.category]) counts[state.category] = 0;
    var ids = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });

    var html = '<button type="button" class="chip" data-cat="all" aria-pressed="' +
      (state.category === 'all') + '">All<span class="chip-num">' +
      periodTransactions().length + '</span></button>';

    ids.forEach(function (id) {
      var c = CAT_BY_ID[id] || { name: 'Other', color: '#7b848f' };
      html += '<button type="button" class="chip" data-cat="' + id + '" style="--c:' + c.color +
        '" aria-pressed="' + (state.category === id) + '">' +
        '<span class="chip-dot" aria-hidden="true"></span>' + esc(c.name) +
        '<span class="chip-num">' + counts[id] + '</span></button>';
    });
    el.chips.innerHTML = html;

    var filtering = state.category !== 'all' || state.query.trim() !== '';
    el.clearFilter.hidden = !filtering;
    if (filtering) {
      var bits = [];
      if (state.category !== 'all' && CAT_BY_ID[state.category]) bits.push(CAT_BY_ID[state.category].name);
      if (state.query.trim()) bits.push('"' + state.query.trim() + '"');
      el.clearFilter.innerHTML = icon('close') + '<span>Clear filter · ' + esc(bits.join(' + ')) + '</span>';
    }
  }

  /* ---- 5f. Ledger, grouped by day ---- */
  function renderLedger() {
    var list = visibleTransactions();
    var t = totals(list);

    el.count.textContent = list.length;
    el.ledgerTotal.textContent = peso(t.income - t.expense);
    el.list.innerHTML = '';

    if (!list.length) {
      el.empty.hidden = false;
      var nothingAtAll = state.transactions.length === 0;
      el.emptyTitle.textContent = nothingAtAll ? 'Start your first entry' : 'Nothing matches yet';
      el.emptyText.textContent = nothingAtAll
        ? 'Add an income or expense with the form and it lands here, saved in this browser.'
        : (state.category !== 'all' || state.query
            ? 'No transactions in this period match the current filters.'
            : 'No entries for ' + monthLabelShort(state.period) + ' yet. Use the arrows or the month picker.');

      /* contextual escape-hatch button inside the empty state */
      var stale = el.empty.querySelector('[data-empty-action]');
      if (stale) stale.parentNode.removeChild(stale);
      var cta = '';
      if (!nothingAtAll && (state.category !== 'all' || state.query)) cta = 'data-clear-empty|Clear filters';
      else if (!nothingAtAll && state.period !== 'all') cta = 'data-goto-all|Show all time';
      if (cta) {
        var bits = cta.split('|');
        el.empty.insertAdjacentHTML('beforeend',
          '<button type="button" class="ghost-btn" ' + bits[0] + ' data-empty-action>' + esc(bits[1]) + '</button>');
      }
      return;
    }
    el.empty.hidden = true;

    /* group by date, newest first */
    var groups = [], index = {};
    list.forEach(function (txn) {
      if (!index[txn.date]) { index[txn.date] = { date: txn.date, items: [] }; groups.push(index[txn.date]); }
      index[txn.date].items.push(txn);
    });

    var html = groups.map(function (g) {
      var dayNet = g.items.reduce(function (acc, x) {
        return acc + (x.type === 'income' ? x.amount : -x.amount);
      }, 0);
      return '<section class="day-group">' +
        '<h3 class="day-head"><span>' + esc(dayHeadline(g.date)) + '</span>' +
        '<span class="day-total">' + signedPeso(dayNet, dayNet >= 0 ? 'income' : 'expense') + '</span></h3>' +
        '<ul class="txn-list" role="list">' + g.items.map(rowHTML).join('') + '</ul>' +
        '</section>';
    }).join('');

    el.list.innerHTML = html;
  }

  function rowHTML(txn) {
    var c = CAT_BY_ID[txn.category] || { name: 'Other', icon: 'dots', color: '#7b848f' };
    var isIn = txn.type === 'income';
    return '<li class="txn' + (txn.id === state.lastAdded ? ' is-new' : '') + '" data-id="' + txn.id + '">' +
      '<span class="txn-tile" style="--c:' + c.color + '">' + icon(c.icon) + '</span>' +
      '<span class="txn-main">' +
        '<span class="txn-note">' + esc(txn.note) + '</span>' +
        '<span class="txn-meta">' + esc(c.name) + '</span>' +
      '</span>' +
      '<span class="txn-amt ' + (isIn ? 'in' : 'out') + '">' + signedPeso(txn.amount, txn.type) + '</span>' +
      '<button type="button" class="txn-del" data-del="' + txn.id + '" title="Delete entry" ' +
        'aria-label="Delete ' + esc(txn.note) + ', ' + signedPeso(txn.amount, txn.type) + '">' +
        icon('trash') + '</button>' +
      '</li>';
  }

  function renderFooter() {
    el.statCount.textContent = state.transactions.length;
    var saved = Store.loadPrefs().savedAt;
    el.statSaved.textContent = saved ? new Date(saved).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  }

  /* ======================== 6. FORM + VALIDATION ======================== */

  function currentType() {
    var checked = el.form.querySelector('input[name="type"]:checked');
    return checked ? checked.value : 'expense';
  }

  /** Rebuild the category <select> whenever income/expense changes. */
  function fillCategories(preferredId) {
    var type = currentType();
    var opts = CATEGORIES.filter(function (c) { return c.type === type; });
    el.category.innerHTML = opts.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
    if (preferredId && opts.some(function (c) { return c.id === preferredId; })) el.category.value = preferredId;
    if (preferredId) updateHint();

    el.composer.dataset.type = type;
    el.seg.dataset.type = type;
    el.flag.textContent = type === 'income' ? 'Income' : 'Expense';
    el.submitLabel.textContent = type === 'income' ? 'Add income' : 'Add expense';
  }

  /** Placeholder hint that matches the chosen category. */
  function updateHint() {
    var c = CAT_BY_ID[el.category.value];
    el.note.placeholder = c ? c.hint : 'What was this for?';
  }

  function setError(input, node, message) {
    node.textContent = message || '';
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  /** Accepts "1,234.50", "1234", " 12.5 ". Rejects anything else. */
  function parseAmount(raw) {
    var cleaned = String(raw || '').replace(/\s/g, '').replace(/^₱/, '');
    if (cleaned.indexOf(',') > -1 && !/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(cleaned)) return NaN;   // "12,50" is not 1250
    cleaned = cleaned.replace(/,/g, '');
    if (!/^\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === '' || cleaned === '.') return NaN;
    return parseFloat(cleaned);
  }

  function validate() {
    var ok = true;
    var amount = parseAmount(el.amount.value);

    if (!isFinite(amount) || isNaN(amount)) {
      setError(el.amount, el.amountErr, 'Enter a number, e.g. 250 or 1,200.50'); ok = false;
    } else if (amount <= 0) {
      setError(el.amount, el.amountErr, 'Amount must be more than ₱0.00'); ok = false;
    } else if (amount > 99999999) {
      setError(el.amount, el.amountErr, 'That is too large — keep it under ₱100M'); ok = false;
    } else {
      setError(el.amount, el.amountErr, '');
    }

    if (!el.note.value.trim()) {
      setError(el.note, el.noteErr, 'A short description is required'); ok = false;
    } else {
      setError(el.note, el.noteErr, '');
    }

    var d = el.date.value;
    var badDate = !d || d < el.date.min || d > el.date.max;
    setError(el.date, $('#date-error'), badDate ? 'Pick a date from 2000 to 2100' : '');
    if (badDate) ok = false;
    return ok;
  }

  function addTransaction(event) {
    event.preventDefault();
    if (!validate()) {
      var bad = el.form.querySelector('[aria-invalid="true"]');
      if (bad) bad.focus();
      return;
    }

    var txn = {
      id: uid(),
      type: currentType(),
      amount: Math.round(parseAmount(el.amount.value) * 100) / 100,
      category: el.category.value,
      date: el.date.value,
      note: el.note.value.trim(),
      createdAt: Date.now()
    };
    state.transactions.push(txn);
    state.lastAdded = txn.id;
    persist();

    /* Make sure the new row is actually visible. */
    var mk = monthKey(txn.date);
    if (state.period !== 'all' && state.period !== mk) state.period = mk;
    state.category = 'all';
    state.query = '';
    el.search.value = '';

    renderAll();
    state.lastAdded = null;              // animation class already baked into the markup
    toast('Added ' + signedPeso(txn.amount, txn.type) + ' · ' + (CAT_BY_ID[txn.category] || {}).name);

    /* Reset amount + note, keep date and category for fast repeat entry. */
    el.amount.value = '';
    el.note.value = '';
    el.amount.focus();
  }

  function removeTransaction(id) {
    var row = el.list.querySelector('[data-id="' + id + '"]');
    if (row && row.classList.contains('is-leaving')) return;
    if (row) row.classList.add('is-leaving');
    window.setTimeout(function () {
      var idx = state.transactions.findIndex(function (t) { return t.id === id; });
      if (idx === -1) return;
      var pos = $$('[data-del]', el.list).findIndex(function (b) { return b.dataset.del === id; });
      var removed = state.transactions.splice(idx, 1)[0];
      persist(); renderAll();
      var left = $$('[data-del]', el.list);
      (left[Math.min(pos, left.length - 1)] || el.search).focus({ preventScroll: true });
      toast('Deleted ' + removed.note, 'warn', { label: 'Undo', action: function () { restore([removed]); } });
    }, row && !reduceMotion ? 180 : 0);
  }

  function restore(items) {
    state.transactions = state.transactions.concat(items);
    persist(); renderAll(); toast('Restored');
  }

  function persist() {
    if (!Store.save(state.transactions)) return;
    var p = Store.loadPrefs();
    p.savedAt = Date.now();
    Store.savePrefs(p);
  }

  /* ======================== 7. UI WIRING ======================== */

  /* ---- toasts ---- */
  function toast(message, kind, action) {
    var node = document.createElement('div');
    node.className = 'toast' + (kind === 'warn' ? ' warn' : '');
    node.innerHTML = icon(kind === 'warn' ? 'trash' : 'check') + '<span class="toast-msg">' + esc(message) + '</span>';
    if (action) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-btn';
      btn.innerHTML = icon('undo') + '<span>' + esc(action.label) + '</span>';
      btn.addEventListener('click', function () { action.action(); dismiss(); });
      node.appendChild(btn);
    }
    el.toasts.appendChild(node);

    var life = action ? 8000 : 3500;
    var timer = window.setTimeout(dismiss, life);
    ['mouseenter', 'focusin'].forEach(function (n) { node.addEventListener(n, function () { window.clearTimeout(timer); }); });
    ['mouseleave', 'focusout'].forEach(function (n) { node.addEventListener(n, function () { window.clearTimeout(timer); timer = window.setTimeout(dismiss, life); }); });
    function dismiss() {
      window.clearTimeout(timer);
      node.classList.add('is-leaving');
      window.setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 220);
    }
    while (el.toasts.children.length > 3) el.toasts.removeChild($$('.toast', el.toasts).filter(function (n) { return !n.querySelector('button'); })[0] || el.toasts.firstChild);
  }

  /* ---- theme ---- */
  function setTheme(next, save) {
    document.documentElement.dataset.theme = next;
    if (save) { var p = Store.loadPrefs(); p.theme = next; Store.savePrefs(p); }
    $('meta[name="theme-color"]').content = next === 'dark' ? '#0e1116' : '#f2f3f5';
    $('#theme-toggle').setAttribute('aria-label', next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  /* ---- CSV export ---- */
  function exportCSV() {
    if (!state.transactions.length) { toast('Nothing to export yet', 'warn'); return; }
    var rows = [['Date', 'Type', 'Category', 'Amount PHP', 'Description']];
    state.transactions.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })
      .forEach(function (t) {
        var c = CAT_BY_ID[t.category] || { name: 'Other' };
        rows.push([t.date, t.type, c.name, t.amount.toFixed(2), t.note]);
      });
    var csv = rows.map(function (r) {
      return r.map(function (cell) { var s = String(cell).replace(/^([=+\-@\t\r])/, "'$1"); return '"' + s.replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');

    var url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'budgeto-' + todayISO() + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('CSV downloaded');
  }

  function clearAll() {
    el.toasts.innerHTML = '';   // old Undo must not bring erased rows back
    state.transactions = [];
    state.category = 'all';
    state.query = '';
    el.search.value = '';
    persist();
    renderAll();
    toast('All entries erased', 'warn');
  }

  /* ---- events ---- */
  function bind() {
    el.form.addEventListener('submit', addTransaction);
    el.date.addEventListener('change', function () { setError(el.date, $('#date-error'), ''); });
    $('#sample-clear').addEventListener('click', function () {
      var gone = state.transactions.filter(function (t) { return t.sample; });
      state.transactions = state.transactions.filter(function (t) { return !t.sample; });
      persist(); renderAll(); el.amount.focus();
      toast('Samples removed', 'warn', { label: 'Undo', action: function () { restore(gone); } });
    });
    /* another tab changed the data: reload it instead of overwriting */
    window.addEventListener('storage', function (e) {
      if (e.key === TXN_KEY) { state.transactions = Store.load() || []; el.toasts.innerHTML = ''; renderAll(); }
    });
    var day = todayISO();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || day === todayISO()) return;
      if (el.date.value === day) el.date.value = todayISO();
      day = todayISO(); renderAll();
    });

    /* Switching expense <-> income swaps the category list (and keeps a sensible default). */
    $$('input[name="type"]', el.form).forEach(function (radio) {
      radio.addEventListener('change', function () {
        var fallback = radio.value === 'income' ? 'salary' : 'food';
        fillCategories(fallback);
        updateHint();
      });
    });

    el.category.addEventListener('change', updateHint);
    el.amount.addEventListener('input', function () {
      if (el.amount.getAttribute('aria-invalid') === 'true') validate();
    });
    el.note.addEventListener('input', function () {
      if (el.note.getAttribute('aria-invalid') === 'true' && el.note.value.trim()) setError(el.note, el.noteErr, '');
    });

    /* period controls */
    $('#prev-month').addEventListener('click', function () {
      state.period = shiftMonth(state.period === 'all' ? monthKeyOf(new Date()) : state.period, -1);
      renderAll();
    });
    $('#next-month').addEventListener('click', function () {
      state.period = shiftMonth(state.period === 'all' ? monthKeyOf(new Date()) : state.period, 1);
      renderAll();
    });
    el.picker.addEventListener('change', function () { state.period = el.picker.value; renderAll(); });
    /* delegated clicks: trend columns, breakdown rows, chips, delete buttons */
    function refocus(sel) { var n = $(sel); if (n) n.focus({ preventScroll: true }); }
    document.body.addEventListener('click', function (e) {
      if (e.target.closest('[data-goto-all]')) { state.period = 'all'; renderAll(); return; }
      if (e.target.closest('[data-clear-empty]')) {
        state.category = 'all'; state.query = ''; el.search.value = ''; renderAll(); return;
      }

      var monthBtn = e.target.closest('.tcol');
      if (monthBtn) { state.period = monthBtn.dataset.month; renderAll(); refocus('.tcol[data-month="' + state.period + '"]'); return; }

      var bd = e.target.closest('.bd-row');
      if (bd) { toggleCategory(bd.dataset.cat); refocus('.bd-row[data-cat="' + bd.dataset.cat + '"]'); return; }

      var chip = e.target.closest('.chip');
      if (chip) { toggleCategory(chip.dataset.cat); refocus('.chip[data-cat="' + chip.dataset.cat + '"]'); return; }

      var del = e.target.closest('[data-del]');
      if (del) { removeTransaction(del.dataset.del); }
    });

    el.clearFilter.addEventListener('click', function () {
      state.category = 'all'; state.query = ''; el.search.value = ''; renderAll();
    });

    var searchTimer;
    el.search.addEventListener('input', function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () { state.query = el.search.value; renderLedger(); renderChips(); }, 140);
    });

    /* footer + dialog */
    $('#export-btn').addEventListener('click', exportCSV);
    $('#clear-btn').addEventListener('click', function () {
      if (!state.transactions.length) { toast('Nothing to reset', 'warn'); return; }
      el.confirmText.textContent = 'This deletes all ' + state.transactions.length +
        ' entries saved in this browser. It cannot be undone.';
      if (typeof el.dialog.showModal === 'function') el.dialog.showModal();
      else if (window.confirm(el.confirmText.textContent)) clearAll();
    });
    $('#confirm-cancel').addEventListener('click', function () { el.dialog.close(); });
    $('#confirm-accept').addEventListener('click', function () { el.dialog.close(); clearAll(); });
    el.dialog.addEventListener('click', function (e) { if (e.target === el.dialog) el.dialog.close(); });

    /* theme toggle */
    $('#theme-toggle').addEventListener('click', function () {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
    });

    /* keyboard shortcuts: ← → change month, / focus search */
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement || {}).tagName || '';
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;   // keep browser Back
      if (el.dialog.open || /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
      if (e.key === 'ArrowLeft')  { e.preventDefault(); el.prevMonth.click(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); el.nextMonth.click(); }
      if (e.key === '/') { e.preventDefault(); el.search.focus(); }
      if (e.key === 'Escape' && (state.category !== 'all' || state.query)) {
        state.category = 'all'; state.query = ''; el.search.value = ''; renderAll();
      }
    });
  }

  function toggleCategory(id) {
    state.category = state.category === id ? 'all' : id;
    renderBreakdown();
    renderChips();
    renderLedger();
  }

  /* ======================== BOOT ======================== */

  function init() {
    /* theme: saved preference wins, otherwise the OS setting */
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(prefs.theme || (prefersDark ? 'dark' : 'light'), false);

    el.date.value = todayISO();
    fillCategories('food');
    updateHint();
    renderAll();
    bind();

  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
