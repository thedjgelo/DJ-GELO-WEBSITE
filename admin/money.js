// DJ GELO v43 — money and tax arithmetic. No page or database code here, so it can be tested alone.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GeloMoney = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const num = (v) => Number(v) || 0;
  const cents = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
  const total = (rows, fn) => cents(rows.reduce((sum, row) => sum + fn(row), 0));

  // Line numbers are from the 2026 Schedule C (Form 1040).
  const LINE_NAMES = {
    '8': 'Advertising', '9': 'Car and truck expenses', '10': 'Commissions and fees', '11': 'Contract labor',
    '13': 'Depreciation and section 179', '15': 'Insurance (other than health)', '16c': 'Interest (other)',
    '17': 'Legal and professional services', '18': 'Office expense', '20a': 'Rent: vehicles and equipment',
    '20b': 'Rent: other business property', '21': 'Repairs and maintenance', '22': 'Supplies',
    '23': 'Taxes and licenses', '24a': 'Travel', '24b': 'Deductible meals', '25': 'Utilities', '27b': 'Other expenses'
  };
  const LINE_ORDER = Object.keys(LINE_NAMES).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  const CATEGORIES = [
    ['contract_labor', 'DJ, staff and contractor pay', '11'],
    ['venue_rent', 'Venue or room rental', '20b'],
    ['advertising', 'Promo, ads, flyers and photo/video', '8'],
    ['equipment', 'DJ gear and computers', '13'],
    ['equipment_rent', 'Equipment or vehicle rental', '20a'],
    ['repairs', 'Gear repairs', '21'],
    ['supplies', 'Cables, supplies and small items', '22'],
    ['music', 'Music, record pools and streaming', '27b'],
    ['software', 'Software and website', '27b'],
    ['phone_internet', 'Phone and internet (work share)', '25'],
    ['parking_tolls', 'Parking and tolls', '9'],
    ['travel', 'Flights, hotels and rideshare', '24a'],
    ['meals', 'Business meals (50% counted)', '24b'],
    ['fees', 'Payment, ticket and bank fees', '10'],
    ['insurance', 'Business insurance', '15'],
    ['legal', 'Tax preparer and legal', '17'],
    ['licenses', 'Licenses, permits and business name', '23'],
    ['office', 'Office expense', '18'],
    ['interest', 'Business loan or card interest', '16c'],
    ['other', 'Other', '27b']
  ].map(([key, label, line]) => ({ key, label, line }));
  const categoryOf = (key) => CATEGORIES.find((c) => c.key === key) || CATEGORIES[CATEGORIES.length - 1];

  const signedPayment = (p) => (p.kind === 'refund' ? -num(p.amount) : num(p.amount));
  const deductible = (e) => cents(num(e.amount) * (num(e.business_percent) || 100) / 100 * (e.category === 'meals' ? 0.5 : 1));
  const rateFor = (date, rates) => {
    const hit = rates.find((r) => date >= r.starts_on && date <= r.ends_on);
    return hit ? num(hit.cents_per_mile) : null;
  };

  // What one gig earned and cost, from dated payments and expenses.
  const gigTotals = (gig, payments, expenses) => {
    const mine = payments.filter((p) => p.booking_id === gig.id);
    const sumKind = (...kinds) => total(mine.filter((p) => kinds.includes(p.kind)), (p) => num(p.amount));
    const paid = cents(sumKind('deposit', 'gig_pay', 'other') - sumKind('refund'));
    const tickets = sumKind('tickets');
    const tips = sumKind('tips');
    const costs = cents(total(expenses.filter((e) => e.booking_id === gig.id), (e) => num(e.amount)) + total(mine, (p) => num(p.fee_amount)));
    const agreed = num(gig.agreed_price);
    const cancelled = gig.status === 'cancelled';
    const collected = cents(paid + tickets + tips);
    return {
      agreed, paid, tickets, tips, expenses: costs, collected,
      gross: cents((cancelled ? paid : Math.max(agreed, paid)) + tickets + tips),
      balance: cancelled ? 0 : cents(Math.max(0, agreed - paid)),
      net: cents(collected - costs), count: mine.length
    };
  };

  // Schedule C style summary for money that moved between two dates (cash method).
  const summary = ({ payments, expenses, trips, rates }, { start, end, brand = 'all' }) => {
    const keep = (date, row) => date >= start && date <= end && (brand === 'all' || row.brand === brand);
    const pay = payments.filter((p) => keep(p.received_on, p));
    const exp = expenses.filter((e) => keep(e.spent_on, e));
    const drive = trips.filter((t) => keep(t.trip_date, t));
    const receipts = total(pay.filter((p) => p.kind !== 'refund'), (p) => num(p.amount));
    const refunds = total(pay.filter((p) => p.kind === 'refund'), (p) => num(p.amount));
    const lines = {};
    const add = (line, amount) => { if (amount) lines[line] = cents((lines[line] || 0) + amount); };
    exp.forEach((e) => add(categoryOf(e.category).line, deductible(e)));
    add('10', total(pay, (p) => num(p.fee_amount)));
    let miles = 0, unratedMiles = 0, mileage = 0;
    drive.forEach((t) => {
      const rate = rateFor(t.trip_date, rates);
      miles += num(t.miles);
      if (rate === null) unratedMiles += num(t.miles); else mileage += num(t.miles) * rate / 100;
    });
    mileage = cents(mileage);
    add('9', mileage);
    const deductions = cents(Object.values(lines).reduce((a, b) => a + b, 0));
    const spent = cents(total(exp, (e) => num(e.amount)) + total(pay, (p) => num(p.fee_amount)));
    return {
      payments: pay, expenses: exp, trips: drive, receipts, refunds, income: cents(receipts - refunds),
      tips: total(pay.filter((p) => p.kind === 'tips'), (p) => num(p.amount)),
      lines, mileage, miles: Math.round(miles * 10) / 10, unratedMiles: Math.round(unratedMiles * 10) / 10,
      deductions, profit: cents(receipts - refunds - deductions), spent, cashNet: cents(receipts - refunds - spent)
    };
  };

  // Deliberately simple and on the high side: no Social Security wage cap, no QBI or standard deduction.
  const setAside = (profit, settings) => {
    const base = Math.max(0, num(profit));
    const seBase = base * 0.9235;
    const selfEmployment = seBase < 400 ? 0 : cents(seBase * 0.153);
    const taxable = Math.max(0, base - selfEmployment / 2);
    const federal = cents(taxable * num(settings.federal_percent) / 100);
    const state = cents(taxable * num(settings.state_percent) / 100);
    return { selfEmployment, federal, state, irs: cents(selfEmployment + federal), ftb: state, all: cents(selfEmployment + federal + state) };
  };

  const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  // Moves a due date off weekends, Martin Luther King Jr. Day and DC Emancipation Day.
  const businessDay = (y, m, day) => {
    const d = new Date(Date.UTC(y, m - 1, day));
    const holiday = (x) => {
      const mo = x.getUTCMonth(), dt = x.getUTCDate(), wd = x.getUTCDay();
      if (mo === 0 && wd === 1 && dt >= 15 && dt <= 21) return true;
      return mo === 3 && ((dt === 16 && wd > 0 && wd < 6) || (dt === 15 && wd === 5) || (dt === 17 && wd === 1));
    };
    while ([0, 6].includes(d.getUTCDay()) || holiday(d)) d.setUTCDate(d.getUTCDate() + 1);
    return iso(d);
  };
  // IRS asks for even quarters; California asks for 30%, 40%, 0% and 30%.
  const estimatedDates = (year) => [
    { label: 'Q1', due: businessDay(year, 4, 15), irs: 0.25, ftb: 0.3 },
    { label: 'Q2', due: businessDay(year, 6, 15), irs: 0.25, ftb: 0.4 },
    { label: 'Q3', due: businessDay(year, 9, 15), irs: 0.25, ftb: 0 },
    { label: 'Q4', due: businessDay(year + 1, 1, 15), irs: 0.25, ftb: 0.3 }
  ];
  // Paying last year's tax (110% of it above the income limit) avoids the underpayment penalty.
  const safeHarbor = (settings, agency) => {
    const prior = agency === 'irs' ? settings.prior_federal_tax : settings.prior_state_tax;
    if (prior === null || prior === undefined || prior === '') return null;
    const withheld = num(agency === 'irs' ? settings.federal_withheld : settings.state_withheld);
    return cents(Math.max(0, num(prior) * (settings.prior_income_high ? 1.1 : 1) - withheld));
  };

  const necThreshold = (year) => (year >= 2026 ? 2000 : 600);
  // Card and PayPal payments are reported by the payment company on a 1099-K instead.
  const NOT_ON_1099 = ['Card', 'PayPal'];
  const contractorTotals = (contractors, expenses, year) => contractors.map((c) => {
    const rows = expenses.filter((e) => e.contractor_id === c.id && e.spent_on.startsWith(String(year)));
    const paid = total(rows, (e) => num(e.amount));
    const reportable = total(rows.filter((e) => !NOT_ON_1099.includes(e.method)), (e) => num(e.amount));
    return {
      contractor: c, paid, reportable,
      needs1099: c.tax_type !== 'corporation' && reportable >= necThreshold(year),
      checkDe542: ['unknown', 'individual', 'single_llc'].includes(c.tax_type) && reportable >= 600
    };
  }).filter((r) => r.paid > 0).sort((a, b) => b.paid - a.paid);

  const nextInvoiceNumber = (rows, year) => {
    const used = rows.map((r) => String(r.invoice_number || '').match(new RegExp(`^GELO-${year}-(\\d+)$`))).filter(Boolean).map((m) => Number(m[1]));
    return `GELO-${year}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
  };
  // Quotes every cell, and stops text from strangers running as a spreadsheet formula.
  const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  return { LINE_NAMES, LINE_ORDER, CATEGORIES, categoryOf, signedPayment, deductible, rateFor, gigTotals, summary, setAside, estimatedDates, safeHarbor, necThreshold, contractorTotals, nextInvoiceNumber, csvCell, cents, num };
});
