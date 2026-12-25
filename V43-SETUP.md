# DJ GELO v43: money, taxes and two-step login

Your current admin keeps working until step 2 is done. The new Money and Taxes tabs show a setup note until then.

## 1. Back up first
In the current admin, use **Export CSV** on Gigs, Invoices and Inquiries. Keep the files off GitHub.

## 2. Update the database
Supabase > SQL Editor > New query. Paste all of `supabase/v43-money-and-taxes.sql` and run it.
- It adds tables for payments, expenses, mileage, people, taxes and renewals, plus a private receipts folder.
- Money already on your gigs is copied over and marked "check the date". The old gig columns are not changed.
- It is safe to run again, and it stops without changing anything if a step fails.

## 3. Redeploy send-invoice
Supabase > Edge Functions > send-invoice. Replace the code with `supabase/functions/send-invoice/index.ts` and deploy.
Do not redeploy `submit-inquiry`. Its file here was damaged and is now readable again, and the live one already works.

## 4. Turn off public sign-ups
Supabase > Authentication > Sign In / Providers. Turn off **Allow new users to sign up**. Only you use this login.

## 5. Turn on two-step login
Admin > Security > Turn on. Scan the code with an authenticator app, then add a second device as a backup.
If you lose every device, remove the factor from your user in the Supabase dashboard, then sign in with your password.

## Rules for this repository
It is public. Never commit client names, pay, receipts, W-9s, backups or exports.

## Checking the arithmetic
`node tests/money.test.js`

Tax figures were checked on 2026-12-25 against irs.gov, ftb.ca.gov and edd.ca.gov. The 2027 mileage rate was not out yet; add it from the Taxes tab. The set-aside is an estimate, not tax advice.
