// Run with: node tests/money.test.js   (made-up numbers only)
const M=require('../admin/money.js'),a=require('assert');
const rates=[{starts_on:'2026-01-01',ends_on:'2026-06-30',cents_per_mile:72.5},{starts_on:'2026-07-01',ends_on:'2026-12-31',cents_per_mile:76}];
const d={rates,payments:[{booking_id:1,received_on:'2027-01-03',amount:100,kind:'gig_pay',brand:'djgelo'},{booking_id:1,received_on:'2026-12-31',amount:'500.10',kind:'deposit',brand:'djgelo',fee_amount:5},{received_on:'2026-05-01',amount:50,kind:'refund',brand:'b2tb'},{received_on:'2026-05-01',amount:1000,kind:'tickets',brand:'b2tb'}],
expenses:[{spent_on:'2026-02-01',amount:100,category:'meals',brand:'djgelo',business_percent:100},{spent_on:'2026-02-01',amount:80,category:'phone_internet',brand:'djgelo',business_percent:60}],
trips:[{trip_date:'2026-06-30',miles:100,brand:'djgelo'},{trip_date:'2026-07-01',miles:100,brand:'djgelo'},{trip_date:'2027-01-01',miles:10,brand:'djgelo'}]};
const s=M.summary(d,{start:'2026-01-01',end:'2026-12-31'});
a.equal(s.income,1450.1);a.equal(s.lines['24b'],50);a.equal(s.lines['25'],48);a.equal(s.lines['9'],148.5);a.equal(s.lines['10'],5);a.equal(s.profit,1198.6);
a.equal(M.summary(d,{start:'2027-01-01',end:'2027-12-31'}).unratedMiles,10);
const g=M.gigTotals({id:1,agreed_price:700,status:'confirmed'},d.payments,d.expenses);a.equal(g.balance,99.9);a.equal(g.net,595.1);
a.deepEqual(M.estimatedDates(2026).map(q=>q.due),['2026-04-15','2026-06-15','2026-09-15','2027-01-15']);
a.equal(M.estimatedDates(2027)[3].due,'2028-01-18');a.equal(M.estimatedDates(2027)[0].due,'2027-04-15');a.equal(M.estimatedDates(2028)[0].due,'2028-04-18');
const x=M.setAside(10000,{federal_percent:22,state_percent:9.3});a.equal(x.selfEmployment,1412.96);a.equal(x.all,M.cents(1412.96+M.cents(9293.52*.22)+M.cents(9293.52*.093)));a.equal(M.setAside(-5,{}).all,0);
a.equal(M.safeHarbor({prior_federal_tax:1000,prior_income_high:true,federal_withheld:100},'irs'),1000);a.equal(M.safeHarbor({},'irs'),null);
const c=M.contractorTotals([{id:1,tax_type:'individual'},{id:2,tax_type:'corporation'}],[{contractor_id:1,spent_on:'2026-01-01',amount:1500,method:'Zelle'},{contractor_id:1,spent_on:'2026-01-01',amount:900,method:'Card'},{contractor_id:2,spent_on:'2026-01-01',amount:5000}],2026);
a.equal(c.find(r=>r.contractor.id==1).needs1099,false);a.equal(c.find(r=>r.contractor.id==1).checkDe542,true);a.equal(c.find(r=>r.contractor.id==2).needs1099,false);
a.equal(M.nextInvoiceNumber([{invoice_number:'GELO-2026-007'},{invoice_number:'x'}],2026),'GELO-2026-008');a.equal(M.csvCell('=HYPERLINK(1)'),`"'=HYPERLINK(1)"`);a.equal(M.csvCell(-5),'"-5"');
console.log('unit ok');
