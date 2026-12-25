// DJ GELO v43 — Money, Taxes and Security panels. Uses the shared helpers admin.js puts on window.GeloAdmin.
(() => {
  const A = window.GeloAdmin;
  const M = window.GeloMoney;
  if (!A || !M) return;
  const { db, esc, money, dateLabel, byId, ledger, downloadCSV, openPrivateFile, sanitizeFileName, todayKey } = A;

  const BRANDS = [['djgelo', 'DJ GELO (personal)'], ['b2tb', 'B2TB']];
  const brandName = (key) => (key === 'b2tb' ? 'B2TB' : 'DJ GELO');
  const KINDS = [['gig_pay', 'Gig pay'], ['deposit', 'Deposit'], ['tips', 'Tips'], ['tickets', 'Ticket or door sales'], ['other', 'Other income'], ['refund', 'Refund I gave back']];
  const kindName = (key) => (KINDS.find(([k]) => k === key) || [key, key])[1];
  const METHODS = ['Zelle', 'Cash', 'Venmo', 'Cash App', 'Check', 'ACH / bank transfer', 'Card', 'PayPal', 'Posh payout', 'Eventbrite payout', 'Other'].map((m) => [m, m]);
  const TAX_TYPES = [['unknown', 'Not sure yet'], ['individual', 'Individual or sole proprietor'], ['single_llc', 'Single-member LLC'], ['partnership', 'Partnership or multi-member LLC'], ['corporation', 'Corporation']];

  // ONE EDITOR FOR EVERY RECORD TYPE
  const dialog = byId('recordDialog'), form = byId('recordForm'), fieldsNode = byId('recordFields'), statusNode = byId('recordStatus'), deleteButton = byId('recordDelete');
  let current = null;
  const control = (f, value) => {
    const id = `record_${f.key}`, required = f.required ? ' required' : '';
    if (f.type === 'select') return `<select id="${id}"${required}>${f.blank !== undefined ? `<option value="">${esc(f.blank)}</option>` : ''}${f.options.map(([v, l]) => `<option value="${esc(v)}"${String(value ?? '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (f.type === 'textarea') return `<textarea id="${id}" rows="3"${required}>${esc(value ?? '')}</textarea>`;
    if (f.type === 'file') return `<input id="${id}" type="file" accept="image/*,application/pdf" />`;
    if (f.type === 'number') return `<input id="${id}" type="number" inputmode="decimal" min="${f.min ?? 0}" step="${f.step || '0.01'}"${f.max ? ` max="${f.max}"` : ''} value="${esc(value ?? '')}"${required} />`;
    return `<input id="${id}" type="${f.type || 'text'}" value="${esc(value ?? '')}"${required}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''} />`;
  };
  function openRecord(spec, values = {}) {
    current = spec;
    byId('recordEyebrow').textContent = spec.eyebrow || 'MONEY';
    byId('recordTitle').textContent = spec.title;
    fieldsNode.innerHTML = spec.fields.map((f) => (f.type === 'checkbox'
      ? `<label class="check-field wide"><input id="record_${f.key}" type="checkbox"${values[f.key] ? ' checked' : ''} /><span>${esc(f.label)}</span></label>`
      : `<label class="${f.wide ? 'wide' : ''}">${esc(f.label)}${control(f, values[f.key])}${f.help ? `<small>${esc(f.help)}</small>` : ''}</label>`)).join('');
    statusNode.textContent = '';
    statusNode.className = 'status';
    deleteButton.hidden = !spec.remove;
    if (spec.ready) spec.ready();
    dialog.showModal();
  }
  const fieldNode = (key) => byId(`record_${key}`);
  const readRecord = () => Object.fromEntries(current.fields.map((f) => {
    const el = fieldNode(f.key);
    if (f.type === 'checkbox') return [f.key, el.checked];
    if (f.type === 'file') return [f.key, el.files[0] || null];
    const v = el.value.trim();
    return [f.key, v === '' ? null : f.type === 'number' ? Number(v) : v];
  }));
  const fail = (message) => { statusNode.textContent = message; statusNode.className = 'status error'; };
  const must = ({ data, error }) => { if (error) throw error; return data; };
  async function runAndClose(work, label) {
    const buttons = form.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    statusNode.textContent = label;
    statusNode.className = 'status';
    try { await work(); dialog.close(); await A.refreshMoney(); } catch (error) { fail(error.message || 'Something went wrong. Nothing was changed.'); } finally { buttons.forEach((b) => { b.disabled = false; }); }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const values = readRecord(); runAndClose(() => current.save(values), 'Saving…'); });
  deleteButton.addEventListener('click', () => { if (confirm(current.removeText || 'Delete this record permanently?')) runAndClose(() => current.remove(), 'Deleting…'); });
  ['recordClose', 'recordCancel'].forEach((id) => byId(id).addEventListener('click', () => dialog.close()));

  const saveRow = async (table, id, values) => must(id ? await db.from(table).update(values).eq('id', id) : await db.from(table).insert(values));
  const removeRow = async (table, id) => must(await db.from(table).delete().eq('id', id));

  const gigOptions = () => [...A.bookings()].sort((a, b) => (b.event_date || '').localeCompare(a.event_date || '')).map((b) => [b.id, `${dateLabel(b.event_date)} · ${b.client_name}`]);
  const gigBrand = (gig) => (gig?.gig_kind === 'b2tb_event' ? 'b2tb' : 'djgelo');
  // Picking a gig fills in what the gig already knows.
  const followGig = (fill) => () => fieldNode('booking_id').addEventListener('change', () => {
    const gig = A.bookings().find((b) => b.id === fieldNode('booking_id').value);
    if (!gig) return;
    fieldNode('brand').value = gigBrand(gig);
    Object.entries(fill(gig)).forEach(([key, value]) => { const el = fieldNode(key); if (el && !el.value && value) el.value = value; });
  });

  // INCOME
  function editPayment(row = {}, preset = {}) {
    const values = { received_on: todayKey(), kind: 'gig_pay', brand: 'djgelo', ...preset, ...row };
    openRecord({
      eyebrow: 'INCOME', title: row.id ? 'Edit payment' : 'Record payment',
      fields: [
        { key: 'received_on', label: 'Date you got the money', type: 'date', required: true },
        { key: 'amount', label: 'Amount before fees', type: 'number', min: '0.01', required: true },
        { key: 'kind', label: 'Type', type: 'select', options: KINDS },
        { key: 'brand', label: 'Business', type: 'select', options: BRANDS },
        { key: 'booking_id', label: 'Gig', type: 'select', blank: 'Not tied to a gig', options: gigOptions(), wide: true },
        { key: 'payer', label: 'Paid by' },
        { key: 'method', label: 'Method', type: 'select', blank: 'Not set', options: METHODS },
        { key: 'fee_amount', label: 'Fees taken out', type: 'number', help: 'Posh, Eventbrite, card or app fees. Counted as an expense.' },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true }
      ],
      ready: followGig((gig) => ({ payer: gig.client_name })),
      save: (v) => saveRow('payments', row.id, { ...v, fee_amount: v.fee_amount || 0, invoice_id: row.invoice_id ?? preset.invoice_id ?? null, needs_review: false }),
      remove: row.id && (() => removeRow('payments', row.id)),
      removeText: 'Delete this payment permanently? Your income total will change.'
    }, values);
  }

  // EXPENSES
  function editExpense(row = {}, preset = {}) {
    const values = { spent_on: todayKey(), category: 'other', brand: 'djgelo', business_percent: 100, ...preset, ...row };
    openRecord({
      eyebrow: 'EXPENSE', title: row.id ? 'Edit expense' : 'Add expense',
      fields: [
        { key: 'spent_on', label: 'Date you paid', type: 'date', required: true },
        { key: 'amount', label: 'Total amount', type: 'number', min: '0.01', required: true },
        { key: 'category', label: 'Category', type: 'select', options: M.CATEGORIES.map((c) => [c.key, c.label]) },
        { key: 'brand', label: 'Business', type: 'select', options: BRANDS },
        { key: 'vendor', label: 'Paid to', placeholder: 'Store or company' },
        { key: 'contractor_id', label: 'DJ, staff or contractor', type: 'select', blank: 'Nobody', options: ledger.contractors.map((c) => [c.id, c.name]), help: 'Pick someone from your People list so 1099 totals add up.' },
        { key: 'business_percent', label: 'Work share %', type: 'number', min: 1, max: 100, step: '1', help: 'For example 60 if your phone is 60% work.' },
        { key: 'method', label: 'Method', type: 'select', blank: 'Not set', options: METHODS },
        { key: 'booking_id', label: 'Gig', type: 'select', blank: 'Not tied to a gig', options: gigOptions(), wide: true },
        { key: 'receipt', label: row.receipt_path ? 'Replace receipt' : 'Receipt photo or PDF', type: 'file', wide: true, help: '10 MB or smaller. Stored privately.' },
        { key: 'notes', label: 'Business reason or notes', type: 'textarea', wide: true, help: values.category === 'meals' ? 'For meals, write who you met and why.' : '' }
      ],
      ready: () => {
        followGig(() => ({}))();
        fieldNode('contractor_id').addEventListener('change', () => { if (fieldNode('contractor_id').value) fieldNode('category').value = 'contract_labor'; });
      },
      save: async ({ receipt, ...v }) => {
        let path = row.receipt_path || null;
        if (receipt) {
          if (receipt.size > 10 * 1024 * 1024) throw new Error('The receipt must be 10 MB or smaller.');
          path = `${v.spent_on.slice(0, 4)}/${crypto.randomUUID()}-${sanitizeFileName(receipt.name || 'receipt.jpg')}`;
          must(await db.storage.from('receipts').upload(path, receipt, { contentType: receipt.type, upsert: false }));
        }
        try {
          await saveRow('expenses', row.id, { ...v, business_percent: v.business_percent || 100, receipt_path: path, needs_review: false });
        } catch (error) {
          if (receipt) await db.storage.from('receipts').remove([path]);
          throw error;
        }
        if (receipt && row.receipt_path) await db.storage.from('receipts').remove([row.receipt_path]);
      },
      remove: row.id && (async () => { await removeRow('expenses', row.id); if (row.receipt_path) await db.storage.from('receipts').remove([row.receipt_path]); }),
      removeText: 'Delete this expense and its receipt permanently?'
    }, values);
  }

  // MILEAGE
  function editTrip(row = {}, preset = {}) {
    openRecord({
      eyebrow: 'MILEAGE', title: row.id ? 'Edit trip' : 'Add trip',
      fields: [
        { key: 'trip_date', label: 'Date', type: 'date', required: true },
        { key: 'miles', label: 'Total miles, there and back', type: 'number', min: '0.1', step: '0.1', required: true },
        { key: 'booking_id', label: 'Gig', type: 'select', blank: 'Not tied to a gig', options: gigOptions(), wide: true },
        { key: 'start_place', label: 'From', placeholder: 'Home' },
        { key: 'end_place', label: 'To' },
        { key: 'purpose', label: 'Business reason', required: true, placeholder: 'DJ set, venue walkthrough, gear pickup' },
        { key: 'brand', label: 'Business', type: 'select', options: BRANDS }
      ],
      ready: followGig((gig) => ({ end_place: gig.location, purpose: `Gig: ${gig.client_name}` })),
      save: (v) => saveRow('mileage_trips', row.id, v),
      remove: row.id && (() => removeRow('mileage_trips', row.id))
    }, { trip_date: todayKey(), brand: 'djgelo', ...preset, ...row });
  }

  // PEOPLE YOU PAY
  function editPerson(row = {}) {
    openRecord({
      eyebrow: 'PEOPLE', title: row.id ? 'Edit person' : 'Add person',
      fields: [
        { key: 'name', label: 'Name or DJ name', required: true },
        { key: 'legal_name', label: 'Legal name on W-9' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'phone', label: 'Phone' },
        { key: 'tax_type', label: 'Tax type from W-9', type: 'select', options: TAX_TYPES },
        { key: 'w9_received_on', label: 'W-9 received', type: 'date' },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true, help: 'Do not type Social Security or tax ID numbers here. Keep the W-9 itself somewhere private.' }
      ],
      save: (v) => {
        if (/\b\d{3}-\d{2}-\d{4}\b|\b\d{2}-\d{7}\b/.test(Object.values(v).join(' '))) throw new Error('That looks like a Social Security or tax ID number. Please leave it out.');
        return saveRow('contractors', row.id, v);
      },
      remove: row.id && (async () => {
        if (ledger.expenses.some((e) => e.contractor_id === row.id)) throw new Error('This person has payouts, so they can’t be deleted.');
        await removeRow('contractors', row.id);
      })
    }, { tax_type: 'unknown', ...row });
  }

  // MONEY PANEL
  let view = 'income';
  const moneyList = byId('moneyList'), moneyMeta = byId('moneyMeta');
  const filters = { year: byId('moneyYear'), brand: byId('moneyBrand'), search: byId('moneySearch'), review: byId('moneyReview') };
  const yearsInUse = () => {
    const years = new Set([new Date().getFullYear(), new Date().getFullYear() - 1]);
    [...ledger.payments.map((p) => p.received_on), ...ledger.expenses.map((e) => e.spent_on), ...ledger.trips.map((t) => t.trip_date), ...A.bookings().map((b) => b.event_date)].forEach((d) => { if (d) years.add(Number(d.slice(0, 4))); });
    return [...years].sort((a, b) => b - a);
  };
  const fillYears = (select, withAll) => {
    const keep = select.value || String(new Date().getFullYear());
    select.innerHTML = (withAll ? '<option value="all">All years</option>' : '') + yearsInUse().map((y) => `<option value="${y}">${y}</option>`).join('');
    select.value = keep;
    if (!select.value) select.value = String(new Date().getFullYear());
  };
  const gigName = (id) => A.bookings().find((b) => b.id === id)?.client_name || '';
  const personName = (id) => ledger.contractors.find((c) => c.id === id)?.name || '';
  const pill = (text, extra = '') => `<span class="quality-pill ${extra}">${esc(text)}</span>`;
  const rowHTML = ({ title, sub, pills = '', amount, actions }) => `<article class="money-row"><div><div class="row-title">${title}</div><div class="row-sub">${sub}</div>${pills}</div><strong class="money-amount">${amount}</strong><div class="row-actions">${actions}</div></article>`;
  const button = (action, id, label, style = 'ghost-button') => `<button class="${style}" type="button" data-act="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
  const joined = (parts) => parts.filter(Boolean).map(esc).join(' · ');

  const matches = (date, row, words) => {
    const q = filters.search.value.trim().toLowerCase();
    return (filters.year.value === 'all' || (date || '').startsWith(filters.year.value))
      && (filters.brand.value === 'all' || row.brand === filters.brand.value)
      && (!filters.review.checked || row.needs_review)
      && (!q || words.filter(Boolean).join(' ').toLowerCase().includes(q));
  };
  const VIEWS = {
    income: {
      add: 'Record payment', run: () => editPayment(), empty: 'No payments here yet. Record one each time money comes in.',
      rows: () => ledger.payments.filter((p) => matches(p.received_on, p, [p.payer, gigName(p.booking_id), p.method, p.notes, kindName(p.kind)])).sort((a, b) => b.received_on.localeCompare(a.received_on)),
      meta: (rows) => `${rows.length} payments · ${money(rows.reduce((s, p) => s + M.signedPayment(p), 0))} received · ${money(rows.reduce((s, p) => s + M.num(p.fee_amount), 0))} in fees`,
      html: (p) => rowHTML({
        title: esc(p.payer || gigName(p.booking_id) || kindName(p.kind)),
        sub: joined([dateLabel(p.received_on), kindName(p.kind), p.method, brandName(p.brand)]),
        pills: p.needs_review ? pill('check the date', 'warn') : '',
        amount: `${p.kind === 'refund' ? '−' : ''}${money(p.amount)}`,
        actions: (p.needs_review ? button('ok-payment', p.id, 'Date is right') : '') + button('edit-payment', p.id, 'Edit')
      })
    },
    expenses: {
      add: 'Add expense', run: () => editExpense(), empty: 'No expenses here yet. Snap the receipt and add it while you’re still at the counter.',
      rows: () => ledger.expenses.filter((e) => matches(e.spent_on, e, [e.vendor, personName(e.contractor_id), gigName(e.booking_id), M.categoryOf(e.category).label, e.notes])).sort((a, b) => b.spent_on.localeCompare(a.spent_on)),
      meta: (rows) => `${rows.length} expenses · ${money(rows.reduce((s, e) => s + M.num(e.amount), 0))} spent · ${money(rows.reduce((s, e) => s + M.deductible(e), 0))} counted for taxes`,
      html: (e) => rowHTML({
        title: esc(personName(e.contractor_id) || e.vendor || M.categoryOf(e.category).label),
        sub: joined([dateLabel(e.spent_on), M.categoryOf(e.category).label, brandName(e.brand), gigName(e.booking_id), M.num(e.business_percent) < 100 ? `${M.num(e.business_percent)}% work` : '']),
        pills: (e.needs_review ? pill('check the date', 'warn') : '') + (e.receipt_path ? '' : pill('no receipt', 'excluded')),
        amount: money(e.amount),
        actions: (e.needs_review ? button('ok-expense', e.id, 'Date is right') : '') + (e.receipt_path ? button('receipt', e.id, 'Receipt') : '') + button('copy-expense', e.id, 'Copy') + button('edit-expense', e.id, 'Edit')
      })
    },
    mileage: {
      add: 'Add trip', run: () => editTrip(), empty: 'No trips here yet. Log the miles for each gig, meeting and gear run.',
      rows: () => ledger.trips.filter((t) => matches(t.trip_date, t, [t.start_place, t.end_place, t.purpose, gigName(t.booking_id)])).sort((a, b) => b.trip_date.localeCompare(a.trip_date)),
      meta: (rows) => { const s = M.summary({ payments: [], expenses: [], trips: rows, rates: ledger.rates }, { start: '0000', end: '9999' }); return `${rows.length} trips · ${s.miles} miles · ${money(s.mileage)} deduction${s.unratedMiles ? ` · ${s.unratedMiles} miles waiting for an IRS rate` : ''}`; },
      html: (t) => { const rate = M.rateFor(t.trip_date, ledger.rates); return rowHTML({
        title: esc(t.purpose), sub: joined([dateLabel(t.trip_date), [t.start_place, t.end_place].filter(Boolean).join(' to '), brandName(t.brand)]),
        pills: rate === null ? pill('no IRS rate yet', 'warn') : '', amount: `${M.num(t.miles)} mi`, actions: button('edit-trip', t.id, 'Edit')
      }); }
    },
    people: {
      add: 'Add person', run: () => editPerson(), empty: 'Nobody here yet. Add the DJs, hosts, photographers and staff you pay.',
      rows: () => { const q = filters.search.value.trim().toLowerCase(); return ledger.contractors.filter((c) => !q || [c.name, c.legal_name, c.email].filter(Boolean).join(' ').toLowerCase().includes(q)); },
      meta: (rows) => `${rows.length} people`,
      html: (c) => { const year = filters.year.value; const paid = ledger.expenses.filter((e) => e.contractor_id === c.id && (year === 'all' || e.spent_on.startsWith(year))).reduce((s, e) => s + M.num(e.amount), 0); return rowHTML({
        title: esc(c.name), sub: joined([c.legal_name, c.email, c.phone, (TAX_TYPES.find(([k]) => k === c.tax_type) || [])[1]]),
        pills: c.w9_received_on ? pill('W-9 on file') : pill('needs W-9', 'warn'), amount: money(paid),
        actions: button('pay-person', c.id, 'Record payout') + button('edit-person', c.id, 'Edit')
      }); }
    }
  };
  function renderMoney() {
    if (!ledger.ready) { moneyList.innerHTML = setupHTML(); moneyMeta.textContent = ''; return; }
    fillYears(filters.year, true);
    const v = VIEWS[view], rows = v.rows();
    byId('moneyAdd').textContent = `+ ${v.add}`;
    byId('moneyReviewWrap').hidden = !['income', 'expenses'].includes(view);
    document.querySelectorAll('.subtab').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on); });
    moneyMeta.textContent = v.meta(rows);
    moneyList.innerHTML = rows.map(v.html).join('') || `<div class="empty-state">${esc(filters.search.value || filters.review.checked ? 'Nothing matches these filters.' : v.empty)}</div>`;
  }
  const setupHTML = () => `<div class="empty-state"><strong>One setup step left.</strong> Run <code>supabase/v43-money-and-taxes.sql</code> in the Supabase SQL Editor, then refresh this page. Your current records stay as they are.${ledger.error ? `<br><br>Database says: ${esc(ledger.error)}` : ''}</div>`;
  document.querySelectorAll('.subtab').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; filters.review.checked = false; renderMoney(); }));
  Object.values(filters).forEach((el) => el.addEventListener(el === filters.search ? 'input' : 'change', renderMoney));
  byId('moneyAdd').addEventListener('click', () => ledger.ready && VIEWS[view].run());
  const showMoney = (next, review = false) => {
    view = next; filters.search.value = ''; filters.brand.value = 'all';
    A.activateTab('money');
    filters.review.checked = review; filters.year.value = byId('taxYear').value || filters.year.value;
    renderMoney();
  };

  // TAXES PANEL
  const taxBody = byId('taxBody'), taxYear = byId('taxYear'), taxBrand = byId('taxBrand');
  const settingsFor = (year) => ledger.taxYears.find((t) => t.tax_year === year) || { tax_year: year, federal_percent: 22, state_percent: 9.3, prior_income_high: false, federal_withheld: 0, state_withheld: 0 };
  const yearSummary = (year, brand) => M.summary(ledger, { start: `${year}-01-01`, end: `${year}-12-31`, brand });
  const missingPay = (year) => A.bookings().filter((b) => b.status !== 'cancelled' && !b.no_pay_confirmed && (b.event_date || '').startsWith(String(year)) && b.event_date < todayKey() && !ledger.payments.some((p) => p.booking_id === b.id)).sort((a, b) => b.event_date.localeCompare(a.event_date));
  const metric = (label, value, note = '') => `<article class="metric-card"><span>${esc(label)}</span><strong>${value}</strong>${note ? `<small>${esc(note)}</small>` : ''}</article>`;
  const card = (title, body, action = '') => `<section class="dashboard-card tax-card"><div class="dashboard-card-head"><h2>${esc(title)}</h2>${action}</div>${body}</section>`;
  const table = (head, rows) => `<div class="table-wrap"><table class="tax-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  let missingOpen = false;
  function renderTaxes() {
    missingOpen = byId('missingPay')?.open || false;
    if (!ledger.ready) { taxBody.innerHTML = setupHTML(); return; }
    fillYears(taxYear, false);
    const year = Number(taxYear.value), brand = taxBrand.value;
    const s = yearSummary(year, brand), everything = brand === 'all' ? s : yearSummary(year, 'all');
    const settings = settingsFor(year), aside = M.setAside(everything.profit, settings);
    const paid = (agency) => M.cents(ledger.taxPayments.filter((t) => t.tax_year === year && t.agency === agency).reduce((sum, t) => sum + M.num(t.amount), 0));
    const paidIrs = paid('irs'), paidFtb = paid('ftb');

    const gigs = missingPay(year);
    const unnamed = everything.expenses.filter((e) => e.category === 'contract_labor' && !e.contractor_id);
    const noReceipt = everything.expenses.filter((e) => !e.receipt_path && M.num(e.amount) >= 75);
    const people = M.contractorTotals(ledger.contractors, ledger.expenses, year);
    const noW9 = people.filter((p) => p.needs1099 && !p.contractor.w9_received_on);
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const fixes = [
      [everything.payments.filter((p) => p.needs_review).length, (n) => `${plural(n, 'payment uses', 'payments use')} the gig date. Check when the money really arrived.`, 'fix-income'],
      [gigs.length, (n) => `${plural(n, 'past gig has', 'past gigs have')} no pay recorded.`, 'fix-gigs'],
      [everything.expenses.filter((e) => e.needs_review).length, (n) => `${plural(n, 'expense uses', 'expenses use')} the gig date. Check when you really paid.`, 'fix-expenses'],
      [unnamed.length, (n) => `${plural(n, 'payout isn’t', 'payouts aren’t')} linked to a person, so 1099 totals are missing ${n === 1 ? 'it' : 'them'}.`, 'fix-payouts'],
      [noReceipt.length, (n) => `${plural(n, 'expense', 'expenses')} of $75 or more ${n === 1 ? 'has' : 'have'} no receipt.`, 'fix-receipts'],
      [noW9.length, (n) => `${plural(n, 'person needs', 'people need')} a W-9 before you can file their 1099.`, 'fix-people'],
      [everything.unratedMiles, (n) => `${n} miles aren’t counted because the IRS rate isn’t saved yet.`, 'add-rate']
    ].filter(([n]) => n > 0);

    const lines = M.LINE_ORDER.filter((l) => s.lines[l]).map((l) => [`Line ${l}`, esc(M.LINE_NAMES[l]), money(s.lines[l])]);
    const targets = { irs: M.safeHarbor(settings, 'irs'), ftb: M.safeHarbor(settings, 'ftb') };
    const share = (agency, part) => { const whole = targets[agency] ?? aside[agency]; return part ? money(whole * part) : 'None due'; };
    const quarters = M.estimatedDates(year).map((q) => [`${q.label}${q.due < todayKey() ? ' (past)' : ''}`, esc(dateLabel(q.due)), share('irs', q.irs), share('ftb', q.ftb)]);
    const basis = (agency) => (targets[agency] === null ? 'this year’s profit so far' : 'last year’s tax');
    const recorded = ledger.taxPayments.filter((t) => t.tax_year === year).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
    const filing = (id) => ledger.filings.find((f) => f.contractor_id === id && f.tax_year === year) || {};

    taxBody.innerHTML = `
      <div class="metric-grid">
        ${metric('Income', money(s.income), 'By the date you were paid')}
        ${metric('Deductions', money(s.deductions), `Includes ${s.miles} miles`)}
        ${metric('Profit', money(s.profit), 'What you’re taxed on')}
        ${metric('Tips', money(s.tips), 'Already in income')}
      </div>
      ${card('Fix before filing', fixes.length ? `<ul class="fix-list">${fixes.map(([n, text, act]) => `<li><span>${esc(text(n))}</span>${button(act, '', 'Fix')}</li>`).join('')}</ul>` : '<p class="panel-copy">Nothing to fix for this year.</p>')}
      ${gigs.length ? `<details id="missingPay" class="dashboard-card tax-card"${missingOpen ? ' open' : ''}><summary>Gigs with no pay recorded (${gigs.length})</summary>${gigs.map((g) => `<div class="fix-gig"><div><strong>${esc(g.client_name)}</strong><span>${esc(dateLabel(g.event_date))}${M.num(g.agreed_price) ? ` · agreed ${money(g.agreed_price)}` : ''}</span></div><div class="row-actions">${button('pay-gig', g.id, 'Record payment')}${button('no-pay', g.id, 'Free gig')}</div></div>`).join('')}</details>` : ''}
      <div class="dashboard-grid">
        ${card('Set aside for taxes', `
          <p class="big-money">${money(Math.max(0, aside.all - paidIrs - paidFtb))}</p>
          <p class="panel-copy">Still to set aside on ${year} profit so far, with DJ GELO and B2TB combined because you file both yourself.</p>
          ${table(['', 'Estimate', 'Paid'], [['IRS', money(aside.irs), money(paidIrs)], ['California', money(aside.ftb), money(paidFtb)]])}
          <p class="panel-copy">Uses 15.3% self-employment tax plus ${M.num(settings.federal_percent)}% federal and ${M.num(settings.state_percent)}% California. It runs high on purpose. This is an estimate, not tax advice.</p>`, button('tax-settings', '', 'Settings'))}
        ${card('Estimated tax payments', `
          ${table(['', 'Due', 'IRS', 'California'], quarters)}
          <p class="panel-copy">IRS amounts are based on ${basis('irs')}, and California on ${basis('ftb')}. Add last year’s tax in Settings to get the amounts that usually avoid a penalty.</p>
          ${recorded.map((t) => `<div class="fix-gig"><div><strong>${t.agency === 'irs' ? 'IRS' : 'California'} ${money(t.amount)}</strong><span>Paid ${esc(dateLabel(t.paid_on))}${t.confirmation ? ` · ${esc(t.confirmation)}` : ''}</span></div>${button('edit-tax-payment', t.id, 'Edit')}</div>`).join('')}
          <p class="panel-copy"><a href="https://www.irs.gov/payments" target="_blank" rel="noreferrer">Pay the IRS</a> · <a href="https://www.ftb.ca.gov/pay/" target="_blank" rel="noreferrer">Pay California</a></p>`, button('add-tax-payment', '', 'Record tax payment'))}
      </div>
      ${card(`Schedule C summary, ${brand === 'all' ? 'both businesses' : brandName(brand)}`, table(['2026 form', 'What', 'Amount'], [
        ['Line 1', 'Money received', money(s.receipts)], ...(s.refunds ? [['Line 2', 'Refunds you gave', money(s.refunds)]] : []),
        ...lines, ['Line 28', 'Total expenses', money(s.deductions)], ['Line 31', '<strong>Net profit</strong>', `<strong>${money(s.profit)}</strong>`]
      ]) + '<p class="panel-copy">Line 9 uses the IRS mileage rate, so leave gas and car repairs out. Big gear purchases (line 13) may be spread over years, and a home office (line 30) isn’t included. Ask your tax preparer about both, and whether DJ GELO and B2TB go on one Schedule C or two.</p>')}
      ${card(`People you paid in ${year}`, people.length ? table(['Name', 'Paid', 'W-9', '1099-NEC', 'CA DE 542'], people.map((p) => [
        esc(p.contractor.name), money(p.paid), p.contractor.w9_received_on ? 'Yes' : 'No',
        filing(p.contractor.id).nec_filed_on ? 'Filed' : p.needs1099 ? button('filing', p.contractor.id, 'Needed') : 'Not needed',
        filing(p.contractor.id).de542_filed_on ? 'Filed' : p.checkDe542 ? button('filing', p.contractor.id, 'Check') : 'Not needed'
      ])) + `<p class="panel-copy">1099s start at ${money(M.necThreshold(year))} for ${year}${year > 2026 ? ' or higher, so confirm this year’s figure' : ''}, not counting card or PayPal payments. California’s contractor report lists $600 and is due within 20 days when a 1099 is required. Ask your tax preparer about anyone between the two amounts.</p>` : '<p class="panel-copy">No payouts linked to people yet.</p>')}
      ${card('Filings and renewals', (ledger.renewals.map((r) => `<div class="fix-gig"><div><strong>${esc(r.name)}</strong><span>${joined([r.reference, r.expires_on ? `${r.expires_on < todayKey() ? 'Expired' : 'Expires'} ${dateLabel(r.expires_on)}` : 'No expiry date'])}</span></div>${button('edit-renewal', r.id, 'Edit')}</div>`).join('') || '<p class="panel-copy">Keep your business name filing, city business tax and insurance dates here.</p>'), button('add-renewal', '', 'Add'))}`;
  }
  [taxYear, taxBrand].forEach((el) => el.addEventListener('change', renderTaxes));

  function editTaxSettings(year) {
    const s = settingsFor(year);
    openRecord({
      eyebrow: 'TAXES', title: `${year} tax settings`,
      fields: [
        { key: 'federal_percent', label: 'Federal income tax %', type: 'number', max: 60, step: '0.1', required: true, help: 'Your top federal bracket. Your last return or tax preparer can tell you.' },
        { key: 'state_percent', label: 'California income tax %', type: 'number', max: 30, step: '0.1', required: true },
        { key: 'prior_federal_tax', label: `Total federal tax on your ${year - 1} return`, type: 'number', help: 'Form 1040, “total tax” line.' },
        { key: 'prior_state_tax', label: `Total tax on your ${year - 1} California return`, type: 'number', help: 'Form 540, “total tax” line.' },
        { key: 'federal_withheld', label: `Federal tax a job will withhold in ${year}`, type: 'number' },
        { key: 'state_withheld', label: `California tax a job will withhold in ${year}`, type: 'number' },
        { key: 'prior_income_high', label: `My ${year - 1} income was over $150,000 ($75,000 if married filing separately)`, type: 'checkbox' }
      ],
      save: async (v) => must(await db.from('tax_years').upsert({ ...v, tax_year: year, federal_withheld: v.federal_withheld || 0, state_withheld: v.state_withheld || 0 }))
    }, s);
  }
  function editTaxPayment(row = {}) {
    openRecord({
      eyebrow: 'TAXES', title: row.id ? 'Edit tax payment' : 'Record tax payment',
      fields: [
        { key: 'agency', label: 'Paid to', type: 'select', options: [['irs', 'IRS (federal)'], ['ftb', 'California FTB']] },
        { key: 'tax_year', label: 'For tax year', type: 'number', min: 2020, max: 2100, step: '1', required: true, help: 'The January payment counts for the year before.' },
        { key: 'paid_on', label: 'Date paid', type: 'date', required: true },
        { key: 'amount', label: 'Amount', type: 'number', min: '0.01', required: true },
        { key: 'confirmation', label: 'Confirmation number', wide: true }
      ],
      save: (v) => saveRow('tax_payments', row.id, v),
      remove: row.id && (() => removeRow('tax_payments', row.id))
    }, { agency: 'irs', tax_year: Number(taxYear.value), paid_on: todayKey(), ...row });
  }
  function editRenewal(row = {}) {
    openRecord({
      eyebrow: 'FILINGS', title: row.id ? 'Edit filing' : 'Add filing or renewal',
      fields: [
        { key: 'name', label: 'What is it?', required: true, wide: true, placeholder: 'Business name (FBN), city business tax, insurance' },
        { key: 'reference', label: 'File or policy number' },
        { key: 'issued_on', label: 'Filed or started', type: 'date' },
        { key: 'expires_on', label: 'Expires', type: 'date' },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true }
      ],
      save: (v) => saveRow('renewals', row.id, v),
      remove: row.id && (() => removeRow('renewals', row.id))
    }, row);
  }
  function editFiling(id) {
    const year = Number(taxYear.value), row = ledger.filings.find((f) => f.contractor_id === id && f.tax_year === year) || {};
    openRecord({
      eyebrow: 'FILINGS', title: `${personName(id)}, ${year}`,
      fields: [{ key: 'nec_filed_on', label: '1099-NEC filed on', type: 'date' }, { key: 'de542_filed_on', label: 'California DE 542 filed on', type: 'date' }],
      save: async (v) => must(await db.from('contractor_filings').upsert({ ...v, contractor_id: id, tax_year: year }))
    }, row);
  }
  function addRate() {
    const year = Number(taxYear.value);
    openRecord({
      eyebrow: 'MILEAGE', title: 'Add IRS mileage rate',
      fields: [
        { key: 'starts_on', label: 'From', type: 'date', required: true },
        { key: 'ends_on', label: 'To', type: 'date', required: true },
        { key: 'cents_per_mile', label: 'Business rate, in cents per mile', type: 'number', min: 1, step: '0.1', required: true, help: 'Look for “IRS standard mileage rates” on irs.gov.' }
      ],
      save: async (v) => {
        if (v.ends_on < v.starts_on) throw new Error('The end date is before the start date.');
        if (ledger.rates.some((r) => r.starts_on !== v.starts_on && r.starts_on <= v.ends_on && r.ends_on >= v.starts_on)) throw new Error('Those dates overlap a rate that’s already saved.');
        must(await db.from('mileage_rates').upsert(v));
      }
    }, { starts_on: `${year}-01-01`, ends_on: `${year}-12-31` });
  }

  // EXPORTS
  const exportName = (what) => `djgelo-${taxYear.value}-${taxBrand.value === 'all' ? 'all' : taxBrand.value}-${what}.csv`;
  const EXPORTS = {
    summary: (s) => [['Schedule C line (2026 form)', 'Description', 'Amount'], [['1', 'Gross receipts', s.receipts], ['2', 'Returns and allowances', s.refunds], ...M.LINE_ORDER.filter((l) => s.lines[l]).map((l) => [l, M.LINE_NAMES[l], s.lines[l]]), ['28', 'Total expenses', s.deductions], ['31', 'Net profit', s.profit], ['', 'Tips included in receipts', s.tips], ['', 'Business miles', s.miles], ['', 'Mileage deduction included in line 9', s.mileage], ['', 'Payments with unconfirmed dates', s.payments.filter((p) => p.needs_review).length], ['', 'Past gigs with no pay recorded, both businesses', missingPay(Number(taxYear.value)).length]]],
    income: (s) => [['Date received', 'Business', 'Type', 'Paid by', 'Gig', 'Method', 'Amount', 'Fees', 'Date confirmed', 'Notes'], s.payments.map((p) => [p.received_on, brandName(p.brand), kindName(p.kind), p.payer, gigName(p.booking_id), p.method, M.signedPayment(p), p.fee_amount, p.needs_review ? 'No' : 'Yes', p.notes])],
    expenses: (s) => [['Date paid', 'Business', 'Category', 'Schedule C line', 'Paid to', 'Gig', 'Method', 'Amount', 'Work share %', 'Counted for taxes', 'Receipt', 'Notes'], s.expenses.map((e) => { const c = M.categoryOf(e.category); return [e.spent_on, brandName(e.brand), c.label, c.line, personName(e.contractor_id) || e.vendor, gigName(e.booking_id), e.method, e.amount, e.business_percent, M.deductible(e), e.receipt_path ? 'Yes' : 'No', e.notes]; })],
    mileage: (s) => [['Date', 'Business', 'From', 'To', 'Business reason', 'Miles', 'Cents per mile', 'Deduction'], s.trips.map((t) => { const r = M.rateFor(t.trip_date, ledger.rates); return [t.trip_date, brandName(t.brand), t.start_place, t.end_place, t.purpose, t.miles, r, r === null ? '' : M.cents(t.miles * r / 100)]; })],
    people: () => [['Name', 'Legal name', 'Tax type', 'W-9 received', 'Total paid', 'Paid outside card and PayPal', '1099-NEC needed'], M.contractorTotals(ledger.contractors, ledger.expenses, Number(taxYear.value)).map((p) => [p.contractor.name, p.contractor.legal_name, p.contractor.tax_type, p.contractor.w9_received_on, p.paid, p.reportable, p.needs1099 ? 'Yes' : 'No'])]
  };
  byId('taxExport').addEventListener('change', (e) => {
    const what = e.target.value; e.target.value = '';
    if (!what || !ledger.ready) return;
    const [head, rows] = EXPORTS[what](yearSummary(Number(taxYear.value), taxBrand.value));
    downloadCSV(exportName(what), head, rows);
  });

  // BUTTONS INSIDE LISTS
  const find = (rows, id) => rows.find((r) => r.id === id);
  const quick = async (work) => { const { error } = await work; if (error) alert(error.message); else await A.refreshMoney(); };
  const ACTIONS = {
    'edit-payment': (id) => editPayment(find(ledger.payments, id)),
    'ok-payment': (id) => quick(db.from('payments').update({ needs_review: false }).eq('id', id)),
    'edit-expense': (id) => editExpense(find(ledger.expenses, id)),
    'ok-expense': (id) => quick(db.from('expenses').update({ needs_review: false }).eq('id', id)),
    'copy-expense': (id) => { const { amount, category, brand, vendor, contractor_id, business_percent, method } = find(ledger.expenses, id); editExpense({}, { amount, category, brand, vendor, contractor_id, business_percent, method }); },
    receipt: (id) => openPrivateFile('receipts', find(ledger.expenses, id).receipt_path),
    'edit-trip': (id) => editTrip(find(ledger.trips, id)),
    'edit-person': (id) => editPerson(find(ledger.contractors, id)),
    'pay-person': (id) => editExpense({}, { contractor_id: id, category: 'contract_labor', brand: 'b2tb' }),
    'pay-gig': (id) => recordForGig(id),
    'no-pay': (id) => quick(db.from('bookings').update({ no_pay_confirmed: true }).eq('id', id)),
    'fix-income': () => showMoney('income', true),
    'fix-expenses': () => showMoney('expenses', true),
    'fix-payouts': () => { showMoney('expenses'); filters.search.value = 'contractor pay'; renderMoney(); },
    'fix-receipts': () => showMoney('expenses'),
    'fix-people': () => showMoney('people'),
    'fix-gigs': () => { byId('missingPay').open = true; byId('missingPay').scrollIntoView({ behavior: 'smooth' }); },
    'add-rate': addRate,
    'tax-settings': () => editTaxSettings(Number(taxYear.value)),
    'add-tax-payment': () => editTaxPayment(),
    'edit-tax-payment': (id) => editTaxPayment(find(ledger.taxPayments, id)),
    'add-renewal': () => editRenewal(),
    'edit-renewal': (id) => editRenewal(find(ledger.renewals, id)),
    filing: editFiling
  };
  [moneyList, taxBody, byId('bookingLedger')].forEach((node) => node.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act](b.dataset.id);
  }));

  // LINKS FROM GIGS AND INVOICES
  function recordForGig(id, preset = {}) {
    const gig = A.bookings().find((b) => b.id === id);
    if (!gig) return;
    const { balance } = M.gigTotals(gig, ledger.payments, ledger.expenses);
    editPayment({}, { booking_id: id, brand: gigBrand(gig), payer: gig.client_name, method: gig.payment_method, amount: balance || '', kind: gig.gig_kind === 'b2tb_event' && !balance ? 'tickets' : 'gig_pay', ...preset });
  }
  function expenseForGig(id) {
    const gig = A.bookings().find((b) => b.id === id);
    if (gig) editExpense({}, { booking_id: id, brand: gigBrand(gig), category: gig.gig_kind === 'b2tb_event' ? 'contract_labor' : 'other' });
  }
  function payInvoice(invoice) {
    recordForGig(invoice.booking_id, { invoice_id: invoice.id, amount: Math.max(0, M.num(invoice.balance_due)) || '', kind: 'gig_pay' });
  }
  function gigLedgerHTML(id) {
    const pays = ledger.payments.filter((p) => p.booking_id === id), costs = ledger.expenses.filter((e) => e.booking_id === id);
    const line = (title, sub, amount, act, rowId) => `<div class="fix-gig"><div><strong>${esc(title)} ${amount}</strong><span>${sub}</span></div>${button(act, rowId, 'Edit')}</div>`;
    return pays.map((p) => line(kindName(p.kind), joined([dateLabel(p.received_on), p.method, p.needs_review ? 'check the date' : '']), money(p.amount), 'edit-payment', p.id)).join('')
      + costs.map((e) => line(personName(e.contractor_id) || e.vendor || M.categoryOf(e.category).label, joined([dateLabel(e.spent_on), M.categoryOf(e.category).label]), `−${money(e.amount)}`, 'edit-expense', e.id)).join('')
      || '<p class="panel-copy">No payments or expenses recorded for this gig yet.</p>';
  }

  // SECURITY PANEL
  const securityBody = byId('securityBody');
  async function renderSecurity() {
    const { data, error } = await db.auth.mfa.listFactors();
    if (error) { securityBody.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`; return; }
    const factors = data.totp || [];
    securityBody.innerHTML = `
      <p id="securityStatus" class="status" role="status"></p>
      ${card('Two-step login', `
        <p class="panel-copy">${factors.length ? 'On. You need a 6-digit code from your authenticator app to open your records.' : 'Off. Turn it on so a stolen password alone can’t open your client and money records.'}</p>
        ${factors.map((f) => `<div class="fix-gig"><div><strong>${esc(f.friendly_name || 'Authenticator app')}</strong><span>Added ${esc(new Date(f.created_at).toLocaleDateString())}</span></div>${button('mfa-remove', f.id, 'Remove')}</div>`).join('')}
        ${factors.length === 1 ? '<p class="panel-copy">Add a second device as a backup in case you lose this one.</p>' : ''}
        <div id="mfaSetup"></div>`, button('mfa-add', '', factors.length ? 'Add backup device' : 'Turn on'))}
      ${card('Backup', '<p class="panel-copy">Download every record as one file. Do this monthly and keep it somewhere private, because it has client details. Receipt and invoice files aren’t included.</p>', button('backup', '', 'Download backup'))}
      ${card('Signed-in devices', '<p class="panel-copy">Sign out everywhere except this device.</p>', button('sign-out-others', '', 'Sign out others'))}`;
  }
  const say = (text, bad) => { const node = byId('securityStatus'); node.textContent = text; node.className = `status${bad ? ' error' : ''}`; };
  async function startMfa() {
    const { data: existing } = await db.auth.mfa.listFactors();
    for (const f of (existing?.all || []).filter((x) => x.status !== 'verified')) await db.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Device ${(existing?.totp?.length || 0) + 1} ${Date.now().toString(36)}`, issuer: 'DJ GELO Admin' });
    if (error) { say(error.message, true); return; }
    byId('mfaSetup').innerHTML = `<form id="mfaForm" class="mfa-setup"><img src="${esc(data.totp.qr_code)}" alt="QR code for your authenticator app" width="180" height="180" /><div><p class="panel-copy">Scan this with your authenticator app, or on this phone type in the key: <code>${esc(data.totp.secret)}</code></p><label>6-digit code<input id="mfaNewCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required /></label><button class="primary-button" type="submit">Confirm</button></div></form>`;
    byId('mfaForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const result = await db.auth.mfa.challengeAndVerify({ factorId: data.id, code: byId('mfaNewCode').value.trim() });
      if (result.error) { say(result.error.message, true); return; }
      await renderSecurity();
      say('Two-step login is on for this device.');
    });
  }
  async function removeMfa(id) {
    if (!confirm('Remove this device from two-step login?')) return;
    const { error } = await db.auth.mfa.unenroll({ factorId: id });
    if (error) { say(error.message, true); return; }
    await db.auth.refreshSession();
    renderSecurity();
  }
  async function backup() {
    say('Collecting your records…');
    try {
      const tables = ['events', 'inquiries', 'clients', 'bookings', 'invoices', ...(ledger.ready ? A.LEDGER_TABLES.map(([, name]) => name) : [])];
      const parts = await Promise.all(tables.map((t) => A.fetchAll(t)));
      const file = { made_at: new Date().toISOString(), tables: Object.fromEntries(tables.map((t, i) => [t, parts[i]])) };
      A.downloadFile(`djgelo-backup-${todayKey()}.json`, JSON.stringify(file, null, 2), 'application/json');
      say('Backup downloaded.');
    } catch (error) { say(`Backup failed: ${error.message}`, true); }
  }
  securityBody.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'mfa-add') startMfa();
    if (act === 'mfa-remove') removeMfa(b.dataset.id);
    if (act === 'backup') backup();
    if (act === 'sign-out-others') { const { error } = await db.auth.signOut({ scope: 'others' }); say(error ? error.message : 'Other devices are signed out.', Boolean(error)); }
  });
  byId('securityButton').addEventListener('click', () => A.activateTab('security'));

  Object.assign(A, { renderMoney, renderTaxes, renderSecurity, recordForGig, expenseForGig, payInvoice, gigLedgerHTML });
})();
