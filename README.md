# A/MUAZU DIGITAL DATA — Render backend package

This version replaces the previous Netlify-only server and Netlify Identity dependency with a Node.js server suitable for Render, PostgreSQL (`DATABASE_URL`), and cookie-based customer sessions. It is still a **sandbox**: simulated funding/orders do not deliver mobile data. Supplier adapters remain deliberately disabled until the supplier API contracts, account permissions, and live credentials have been verified.

## Render Web Service settings

- Runtime: Node
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Region: Frankfurt (same region as the existing PostgreSQL service)
- Health check path: `/api/health`

Set these environment variables on the Render web service:

- `DATABASE_URL`: use the **Internal Database URL** from the existing `Amuazu-digital-data` PostgreSQL service (keep it secret; do not paste it into chat).
- `SESSION_SECRET`: generate a random secret of at least 32 characters.
- `ADMIN_EMAIL`: leave unset for the first deployment. Create your own owner account first, then set this to that exact email and redeploy before sharing the site publicly. This prevents someone else from claiming the admin email first.
- `PAYSTACK_TEST_SECRET_KEY`: optional Paystack **test** secret only. Do not use a live key in this sandbox.

The server automatically adds the `password_hash` column and a case-insensitive unique email index at startup. Existing Netlify Identity users do not have local passwords in this database. Do not allow them to claim an existing email row without an ownership-verification process; existing wallet/transaction records remain in the database.

## Local checks

Use Node 22 or newer. Run `npm install`, `npm run build`, then set `DATABASE_URL` and `SESSION_SECRET` before `npm start`.

## Current feature status

- Customer registration/login: local password hash (scrypt) and signed HttpOnly session cookie.
- PostgreSQL: Render `DATABASE_URL`; wallet/transaction data stored in integer kobo.
- Paystack: optional test checkout only; funding is credited after server-side verification.
- Data orders: still simulated. No data is delivered.
- ASGByte and Rcards: disabled placeholders. Do not enable real vending until verified API docs, credentials, plan mapping, and supplier response/reconciliation tests are completed.
- Admin access: granted only to the email configured in `ADMIN_EMAIL`.

## Important database notice

The currently selected Render free PostgreSQL instance displays an expiry date of December 27, 2026. Arrange a paid or otherwise persistent database before that date and take a verified backup before any migration or upgrade. Do not use the free expiring database as the long-term store for customer funds or production records.
