-- DJ GELO v43 money, taxes and two-step login
-- Run once in the Supabase SQL Editor after v42. Safe to run again.
-- Contains structure only. Never put client names or amounts in this file: the repository is public.

begin;

-- 1. ONE ADMIN CHECK -------------------------------------------------------
-- Signed in as the admin, and, once two-step login is on, past the second step.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'email', '') = 'thedjgelo@gmail.com'
    and (
      coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status = 'verified'
      )
    );
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

-- 2. NEW TABLES ------------------------------------------------------------
alter table public.bookings
  add column if not exists no_pay_confirmed boolean not null default false;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  received_on date not null,
  amount numeric(10,2) not null check (amount > 0),
  fee_amount numeric(10,2) not null default 0 check (fee_amount >= 0),
  kind text not null default 'gig_pay' check (kind in ('deposit','gig_pay','tips','tickets','other','refund')),
  brand text not null check (brand in ('djgelo','b2tb')),
  method text,
  payer text,
  booking_id uuid references public.bookings(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  notes text,
  needs_review boolean not null default false,
  legacy_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_received_on_idx on public.payments (received_on);
create index if not exists payments_booking_idx on public.payments (booking_id);
create index if not exists payments_invoice_idx on public.payments (invoice_id);

-- People you pay. Never store a Social Security or tax ID number here; keep the W-9 itself offline.
create table if not exists public.contractors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  email text,
  phone text,
  tax_type text not null default 'unknown' check (tax_type in ('unknown','individual','single_llc','partnership','corporation')),
  w9_received_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  amount numeric(10,2) not null check (amount > 0),
  category text not null,
  brand text not null check (brand in ('djgelo','b2tb')),
  business_percent numeric(5,2) not null default 100 check (business_percent > 0 and business_percent <= 100),
  vendor text,
  method text,
  booking_id uuid references public.bookings(id) on delete set null,
  contractor_id uuid references public.contractors(id) on delete restrict,
  receipt_path text,
  notes text,
  needs_review boolean not null default false,
  legacy_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_spent_on_idx on public.expenses (spent_on);
create index if not exists expenses_booking_idx on public.expenses (booking_id);
create index if not exists expenses_contractor_idx on public.expenses (contractor_id);

create table if not exists public.mileage_trips (
  id uuid primary key default gen_random_uuid(),
  trip_date date not null,
  miles numeric(7,1) not null check (miles > 0),
  start_place text,
  end_place text,
  purpose text not null,
  brand text not null check (brand in ('djgelo','b2tb')),
  booking_id uuid references public.bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mileage_trips_date_idx on public.mileage_trips (trip_date);
create index if not exists mileage_trips_booking_idx on public.mileage_trips (booking_id);

create table if not exists public.mileage_rates (
  starts_on date primary key,
  ends_on date not null,
  cents_per_mile numeric(5,2) not null check (cents_per_mile > 0),
  check (ends_on >= starts_on)
);
-- irs.gov/tax-professionals/standard-mileage-rates, checked 2026-12-25. 2027 was not published yet.
insert into public.mileage_rates (starts_on, ends_on, cents_per_mile) values
  ('2023-01-01','2023-12-31',65.5),
  ('2024-01-01','2024-12-31',67),
  ('2025-01-01','2025-12-31',70),
  ('2026-01-01','2026-06-30',72.5),
  ('2026-07-01','2026-12-31',76)
on conflict (starts_on) do nothing;

create table if not exists public.tax_years (
  tax_year int primary key check (tax_year between 2020 and 2100),
  federal_percent numeric(5,2) not null default 22 check (federal_percent between 0 and 60),
  state_percent numeric(5,2) not null default 9.3 check (state_percent between 0 and 30),
  prior_federal_tax numeric(10,2) check (prior_federal_tax >= 0),
  prior_state_tax numeric(10,2) check (prior_state_tax >= 0),
  prior_income_high boolean not null default false,
  federal_withheld numeric(10,2) not null default 0 check (federal_withheld >= 0),
  state_withheld numeric(10,2) not null default 0 check (state_withheld >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.tax_payments (
  id uuid primary key default gen_random_uuid(),
  tax_year int not null check (tax_year between 2020 and 2100),
  agency text not null check (agency in ('irs','ftb')),
  paid_on date not null,
  amount numeric(10,2) not null check (amount > 0),
  confirmation text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contractor_filings (
  contractor_id uuid not null references public.contractors(id) on delete cascade,
  tax_year int not null check (tax_year between 2020 and 2100),
  nec_filed_on date,
  de542_filed_on date,
  updated_at timestamptz not null default now(),
  primary key (contractor_id, tax_year)
);

-- Business name (FBN), city business tax, insurance and anything else that expires.
create table if not exists public.renewals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  reference text,
  issued_on date,
  expires_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. ACCESS RULES ----------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['payments','contractors','expenses','mileage_trips','mileage_rates','tax_years','tax_payments','contractor_filings','renewals',
                           'events','inquiries','bookings','invoices','clients'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'admin manage ' || t, t);
    execute format('create policy %I on public.%I for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', 'admin manage ' || t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t <> 'events' then
      execute format('revoke all on public.%I from anon', t);
    end if;
  end loop;
  foreach t in array array['payments','contractors','expenses','mileage_trips','tax_years','tax_payments','contractor_filings','renewals'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;

-- Visitors only ever receive events that are published AND public.
drop policy if exists "public read published events" on public.events;
create policy "public read published events" on public.events for select to anon
using (status = 'published' and visibility = 'public');

-- Private storage: invoices and receipts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admin read invoice files" on storage.objects;
drop policy if exists "admin upload invoice files" on storage.objects;
drop policy if exists "admin update invoice files" on storage.objects;
drop policy if exists "admin delete invoice files" on storage.objects;
drop policy if exists "admin manage private files" on storage.objects;
create policy "admin manage private files" on storage.objects for all to authenticated
using (bucket_id in ('invoices','receipts') and (select private.is_admin()))
with check (bucket_id in ('invoices','receipts') and (select private.is_admin()));

-- 4. KEEP INVOICES IN STEP WITH PAYMENTS -----------------------------------
create or replace function public.apply_payment_to_invoice() returns trigger
language plpgsql set search_path = '' as $$
declare
  signed numeric;
begin
  if tg_op in ('UPDATE','DELETE') and old.invoice_id is not null then
    signed := case when old.kind = 'refund' then -old.amount else old.amount end;
    update public.invoices set
      balance_due = balance_due + signed,
      status = case when balance_due + signed <= 0 then 'paid' when status = 'paid' then 'sent' else status end
    where id = old.invoice_id;
  end if;
  if tg_op in ('INSERT','UPDATE') and new.invoice_id is not null then
    signed := case when new.kind = 'refund' then -new.amount else new.amount end;
    update public.invoices set
      balance_due = balance_due - signed,
      status = case when balance_due - signed <= 0 then 'paid' when status = 'paid' then 'sent' else status end
    where id = new.invoice_id;
  end if;
  return null;
end; $$;

drop trigger if exists payments_apply_to_invoice on public.payments;
create trigger payments_apply_to_invoice
after insert or delete or update of amount, kind, invoice_id on public.payments
for each row execute function public.apply_payment_to_invoice();

-- 5. COPY EXISTING GIG MONEY INTO THE NEW TABLES ---------------------------
-- The old gig columns are left untouched as a backup. Copies use the gig date and are
-- flagged "check the date" until confirmed. Gigs left out of the old totals are copied too,
-- because money that was received counts as income. Re-running only refreshes rows still flagged.
insert into public.payments (received_on, amount, kind, brand, method, payer, booking_id, needs_review, legacy_key)
select b.event_date, x.amount, x.kind,
       case when b.gig_kind = 'b2tb_event' then 'b2tb' else 'djgelo' end,
       b.payment_method, b.client_name, b.id, true, b.id || ':' || x.kind
from public.bookings b
cross join lateral (values ('gig_pay', b.paid_amount), ('tickets', b.ticket_revenue), ('tips', b.tips_amount)) as x(kind, amount)
where x.amount > 0
on conflict (legacy_key) do update
  set amount = excluded.amount, received_on = excluded.received_on, method = excluded.method, brand = excluded.brand
  where public.payments.needs_review;

insert into public.expenses (spent_on, amount, category, brand, vendor, booking_id, needs_review, legacy_key)
select b.event_date, x.amount, x.category,
       case when b.gig_kind = 'b2tb_event' then 'b2tb' else 'djgelo' end,
       x.label, b.id, true, b.id || ':' || x.key
from public.bookings b
cross join lateral (values
  ('general', 'other', 'General gig costs', b.expenses_amount),
  ('djs', 'contract_labor', 'DJ costs', b.b2tb_dj_costs),
  ('staff', 'contract_labor', 'Staff costs', b.b2tb_staff_costs),
  ('venue', 'venue_rent', 'Venue costs', b.b2tb_venue_costs),
  ('marketing', 'advertising', 'Marketing costs', b.b2tb_marketing_costs),
  ('b2tb_other', 'other', 'Other event costs', b.b2tb_other_costs)
) as x(key, category, label, amount)
where x.amount > 0
on conflict (legacy_key) do update
  set amount = excluded.amount, spent_on = excluded.spent_on, brand = excluded.brand
  where public.expenses.needs_review;

commit;
