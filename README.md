# A/MUAZU DIGITAL DATA — Render backend package

This version replaces the previous Netlify-only server and Netlify Identity dependency with a Node.js server suitable for Render, PostgreSQL (`DATABASE_URL`), and cookie-based customer sessions. It is still a **sandbox**: simulated funding/orders do not deliver mobile data. Rcards read-only plan and balance checks are enabled for admins. Rcards customer fulfilment and ASGByte remain disabled until their transaction/reconciliation behaviour and official API contracts are verified.

## Render Web Service settings

- Runtime: Node
- Node.js version: Node 24 major line via `.node-version` and `.nvmrc`
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Region: Frankfurt (same region as the existing PostgreSQL service)
- Health check path: `/api/health`

Set these environment variables on the Render web service:

- `DATABASE_URL`: use the **Internal Database URL** from the existing `Amuazu-digital-data` PostgreSQL service (keep it secret; do not paste it into chat).
- `SESSION_SECRET`: generate a random secret of at least 32 characters.
- `ADMIN_EMAIL`: leave unset for the first deployment. Create your own owner account first, then set this to that exact email and redeploy before sharing the site publicly. Important: registration does not currently verify email ownership. Keep the site private during first-owner setup; do not share the public URL until the owner account and admin access are confirmed.
- `PAYSTACK_TEST_SECRET_KEY`: optional Paystack **test** secret only. Do not use a live key in this sandbox.
- `RCARDS_API_TOKEN`: set this in Render Environment only (never in GitHub or the browser). Rcards plan lookup and balance checks are enabled; customer purchases remain blocked pending transaction verification and refund tests.
- `ASGBYTE_API_KEY`: keep server-side and do not enable vending until the exact endpoint and request/response fields are confirmed.

Registration currently has no email-ownership verification or login rate limiting; do not expose the app publicly until owner setup and security hardening are complete. The server automatically creates the required customer, plan and transaction tables (including enum types and indexes) on an empty database, and upgrades older databases by adding the `password_hash` column and case-insensitive unique email index. Existing Netlify Identity users do not have local passwords in this database. Do not allow them to claim an existing email row without an ownership-verification process; existing wallet/transaction records remain in the database.

## Local checks

Use the pinned Node.js 24.22.1 runtime. Run `npm install`, `npm run build`, then set `DATABASE_URL` and `SESSION_SECRET` before `npm start`.

## Current feature status

- Customer registration/login: local password hash (scrypt) and signed HttpOnly session cookie.
- PostgreSQL: Render `DATABASE_URL`; wallet/transaction data stored in integer kobo.
- Paystack: optional test checkout only; funding is credited after server-side verification.
- Data orders: still simulated. No data is delivered.
- Rcards and ASGByte: all provider calls remain disabled pending verification of official API endpoints, request/response fields, transaction status checks, and refund/reconciliation rules.
- Admin access: granted only to the email configured in `ADMIN_EMAIL`.

## Important database notice

The currently selected Render free PostgreSQL instance displays an expiry date of December 27, 2026. Arrange a paid or otherwise persistent database before that date and take a verified backup before any migration or upgrade. Do not use the free expiring database as the long-term store for customer funds or production records.
